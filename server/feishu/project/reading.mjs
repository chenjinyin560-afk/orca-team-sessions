/**
 * Shares out the work of looking what changed: the server has no login for Feishu Project, so the computers of whoever is
 * connected read, each with its person's own. Each of them lists what they see, as only that says what they may hear of;
 * the records and the comments of one defect are read by one of them, for all.
 */
import { randomUUID } from 'node:crypto'
import { now } from '../../clock.mjs'
import { Refusal, text } from '../../http.mjs'

const MINUTE = 60_000
/** A list is asked for as a whole this often: a defect that went elsewhere, or that somebody may not see any more, is missing from it. */
const WHOLE_EVERY = 60 * MINUTE
/** What happened right before a computer read last is read once more: its clock, or Feishu's, may be a little off. It counts once all the same. */
const OVERLAP = 10 * MINUTE
/** Who reads a defect has so long for it; then it is somebody else's. */
const READING_FOR = 5 * MINUTE
/** So many for one computer in one round. */
const AT_ONCE = 40
/** Of an iteration. */
const MOST_DEFECTS = 1_000
/** When nobody who sees a defect has listed it for so long, whoever lists it now is heard, though it is not as it was known. */
const FORSAKEN = 2 * WHOLE_EVERY
/** A new comment changes nothing on the defect, so each has to be asked for them: more often where something goes on. */
const [LIVELY, COMMENTS_LIVELY, COMMENTS_QUIET] = [7 * 24 * 60 * MINUTE, 10 * MINUTE, 60 * MINUTE]
/** With each look of a computer, which is every minute, those of the defects of its own person that a session of theirs waits for: they are few, and whoever wrote on one waits for an answer. */
const COMMENTS_OWN = 50_000

/** Whoever asks the bot in a group about a defect hears what was said last on it: only for that the words of a comment come here. */
const answersFor = ({ isOn, kind, chat }) => isOn && kind === 'group' && Boolean(chat)

const LEFT = '这次登录已经退出了，读到的不算'
const KINDS = ['new', 'reopen', 'state', 'comment', 'note', 'made']

export const isNumber = (value) => typeof value === 'string' && /^\d{1,20}$/.test(value)
const short = (value, most = 300) => (typeof value === 'string' ? value.slice(0, most) : '')
const time = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0)
export const personFrom = (value) => (isNumber(value?.key) ? { key: value.key, name: short(value.name, 60) || value.key } : null)
const peopleFrom = (values) => (Array.isArray(values) ? values.slice(0, 30).map(personFrom).filter(Boolean) : [])
const listOf = (values, most) => (Array.isArray(values) ? values.slice(0, most) : [])
/** A defect as somebody's computer tells of it. A list gives its time to the second, and one page of it more exactly. */
export const defectFrom = (one, at) => ({
  number: one.number, title: short(one.title), state: short(one.state, 60), isDone: Boolean(one.isDone), isBack: Boolean(one.isBack), severity: short(one.severity, 30),
  waits: peopleFrom(one.waits), fixers: peopleFrom(one.fixers), reporter: personFrom(one.reporter), link: /^https:\/\/project\.feishu\.cn\//.test(one.link) ? short(one.link) : '',
  // One from the future would stand there as the newest for good.
  updatedAt: Math.floor(Math.min(time(one.updatedAt), at) / 1_000) * 1_000
})

/** @param {{ known: import('./tables.mjs').ProjectTables, made: ReturnType<typeof import('./made.mjs').madeDefects>, changed: (numbers: string[]) => void }} parts `changed`: something happened to these */
export function createReading({ known, made, changed }) {
  return { begin, takeLists, takeChanges, leave, forgetMember }

  /** Which iterations a computer is to list, and since when. Those that are over are looked at no longer. */
  function begin(user, { me, login }) {
    const person = personFrom(me)
    if (!person) throw new Refusal(400, 'bad_input', 'me 不对')
    const id = text(login, 'login', 60)
    const had = known.login(id)
    if (had && (had.isOver || had.userId !== user.id || had.key !== person.key)) throw new Refusal(409, 'feishu_left', LEFT)
    // What the one before could see, this one has to list for themselves.
    if ((known.person(user.id)?.key ?? person.key) !== person.key) forget(user)
    known.noteLogin(id, user.id, person.key, now())
    known.notePerson(user.id, { ...person, login: id }, now())
    const iterations = new Map([...made.iterations(), ...known.subsOn()].map(({ iteration, space }) => [iteration, space]))
    return {
      watched: [...iterations].filter(([id]) => !known.iteration(id)?.isDone).map(([iteration, space]) => {
        const list = known.listOf(user.id, iteration)
        return { space, iteration, since: !list || now() - list.wholeAt >= WHOLE_EVERY ? null : list.listedAt - OVERLAP }
      })
    }
  }

  /**
   * What was read by somebody counts only while they are signed in: a list that was on its way when they left would let
   * them hear of defects again.
   */
  function requireLogin(user, login) {
    const had = typeof login === 'string' ? known.login(login) : undefined
    if (!had || had.isOver || had.userId !== user.id || had.key !== known.person(user.id)?.key) throw new Refusal(409, 'feishu_left', LEFT)
  }

  /** Somebody has signed out of Feishu Project on one computer. Where they have signed in anew since, or on another one, that goes on. */
  function leave(user, { login }) {
    const id = text(login, 'login', 60)
    known.endLogin(id, user.id, now())
    if (known.person(user.id)?.login === id) forget(user)
  }

  /** Somebody has left the team: who they are in Feishu Project is nobody's business here any more, on whichever computers they were signed in. */
  function forgetMember(userId) {
    known.endLoginsOf(userId, now())
    forget({ id: userId })
  }

  /** They are nobody in Feishu Project from now on, or somebody else: they hear of nothing that they do not list anew. */
  function forget(user) {
    known.together(() => {
      known.endSeen(user.id)
      known.forgetList(user.id)
      known.forgetPerson(user.id)
    })
  }

  /** What is on somebody's list by now. @returns what of it their computer is to read closer */
  function takeLists(user, { login, lists }) {
    requireLogin(user, login)
    known.together(() => {
      for (const list of listOf(lists, 50)) takeList(user, list)
      // Only then: what is missing in one of them may have gone to another.
      for (const { iteration, isWhole, isRefused, defects } of listOf(lists, 50)) if (isWhole && !isRefused) known.endSeen(user.id, iteration, listOf(defects, MOST_DEFECTS).map(({ number }) => number).filter(isNumber))
    })
    const due = listOf(lists, 50).filter(({ iteration }) => isNumber(iteration)).flatMap(({ iteration }) => dueIn(user, iteration))
    // One that is in several iterations is read once. What changed comes first; of those that are only asked for comments, the one that was asked longest ago, so that each has its turn.
    const turn = ({ one, records }) => (records === null ? one.commentsAt : 0)
    return { toRead: [...new Map(due.map((each) => [each.one.number, each])).values()].toSorted((one, other) => turn(one) - turn(other)).slice(0, AT_ONCE).map(begun) }
  }

  /** `isRefused`: Feishu does not let this person look into it any more. */
  function takeList(user, { space, iteration, isWhole, isDone, isRefused, defects }) {
    if (!isNumber(iteration)) throw new Refusal(400, 'bad_input', 'iteration 不对')
    if (isRefused) {
      known.endSeen(user.id, iteration)
      return known.forgetList(user.id, iteration)
    }
    const at = now()
    const before = known.iteration(iteration)
    known.noteIteration(iteration, text(space, 'space'), at, isWhole ? Boolean(isDone) : null)
    // Each once: nobody tries several titles in one go.
    const listed = new Map(listOf(defects, MOST_DEFECTS).filter((one) => isNumber(one?.number)).map((one) => [one.number, one]))
    // Of the first list of all, nothing is news.
    for (const one of listed.values()) {
      const iterations = [...new Set([iteration, ...listOf(one.iterations, 20).filter(isNumber)])]
      takeOne(user, defectFrom(one, at), { space, iteration, iterations, at, from: before?.firstAt ?? null })
    }
    known.noteList(user.id, iteration, at, Boolean(isWhole))
  }

  /**
   * One defect on somebody's list. Whoever names only its number has shown nothing: they belong to those who see it once
   * their list has it with the same title, changed last at the same moment, as it is known from the others. Until then
   * nothing of it is told to them, and what they say of it is not taken. The first one has nobody to hear anything from;
   * and when none of the others is there any more, it begins anew with whoever is.
   */
  function takeOne(user, one, { space, iteration, iterations, at, from }) {
    const had = known.defect(one.number)
    const isSame = had?.title === one.title && had.updatedAt === one.updatedAt
    // What comes late says how it was before, and nothing about now.
    const isAnew = !isSame && (!had || one.updatedAt < had.updatedAt || !known.sees(user.id, one.number))
    if (had && isAnew) {
      if (at - had.listedAt < FORSAKEN) return
      known.forgetDefect(one.number)
    }
    const line = isAnew ? randomUUID() : had.line
    known.noteDefect(one, { line, space, iterations, at, from })
    known.noteSeen(user.id, { number: one.number, line, iteration }, at)
    made.seen(one)
  }

  /** The defects of an iteration that somebody has to look at closer, as far as this person sees them. */
  function dueIn(user, iteration) {
    const at = now()
    const subs = known.subsOf(iteration).filter(({ isOn }) => isOn)
    if (subs.length === 0) return []
    const wantsWords = subs.some(answersFor)
    const wantsComments = wantsWords || subs.some(({ what }) => what.includes('comment'))
    const mine = subs.find(({ kind, userId }) => kind === 'session' && userId === user.id)?.userKey
    /** How long ago its comments may have been read. */
    const allowed = ({ waits, fixers, updatedAt, last }) => {
      const isLively = at - Math.max(updatedAt, last?.at ?? 0) < LIVELY
      if (mine && [...waits, ...fixers].some(({ key }) => key === mine)) return isLively ? COMMENTS_OWN : COMMENTS_LIVELY
      return isLively ? COMMENTS_LIVELY : COMMENTS_QUIET
    }
    return known.defectsOf(iteration).flatMap((one) => {
      if (one.readingUntil > at || !known.sees(user.id, one.number)) return []
      const records = one.updatedAt > one.recordsFor
      const comments = wantsComments && (records || (!one.isDone && at - one.commentsAt >= allowed(one)))
      const isFirst = wantsWords && !one.isDone && !one.hasWords
      if (!records && !comments && !isFirst) return []
      return [{ one, wantsWords, records: records ? one.recordsAt - OVERLAP : null, comments: isFirst ? 0 : comments ? one.commentsAt - OVERLAP : null }]
    })
  }

  function begun({ one, ...how }) {
    const lease = randomUUID()
    known.beginReading(one.number, { lease, updatedAt: one.updatedAt, until: now() + READING_FOR })
    return { space: one.space, number: one.number, lease, ...how }
  }

  /** What one computer read of these. Only of what is on its person's own list, and only since the iteration is watched: nobody is told of what was before. */
  function takeChanges(user, { login, found }) {
    requireLogin(user, login)
    const news = known.together(() => listOf(found, AT_ONCE).flatMap((one) => (isNumber(one?.number) && known.sees(user.id, one.number) ? takeFound(user, one) : [])))
    if (news.length > 0) changed(news)
  }

  /** `isGone`: Feishu says that there is no such defect for this person. @returns the number, if there was something new */
  function takeFound(user, { number, lease, isGone, upTo = {}, changes, last }) {
    const name = short(lease, 60) || 'none'
    if (isGone) {
      known.endSeenOf(user.id, number)
      known.noteRead(number, name, {}) // somebody else may see it still, and need not wait
      return []
    }
    const defect = known.defect(number)
    const since = Math.min(...(defect?.iterations ?? []).map((id) => known.iteration(id)?.firstAt ?? Infinity))
    if (since === Infinity) return []
    /** Of a comment Feishu tells the time to the second only. */
    const isSince = (what, when) => time(when) >= (what === 'comment' ? since - (since % 1_000) : since)
    const at = now()
    const added = listOf(changes, 200).filter(({ what, at: when, id }) => KINDS.includes(what) && isSince(what, when) && typeof id === 'string' && id.startsWith(`${number} `)).map((change) => known.addChange({
      id: short(change.id), number, line: defect.line, iterations: defect.iterations, what: change.what, at: Math.min(change.at, at), foundAt: at, by: personFrom(change.by), from: short(change.from, 60), to: short(change.to, 60),
      whom: peopleFrom(change.whom), waits: defect.waits
    }))
    const by = personFrom(last?.by)
    const keepsLast = defect.iterations.flatMap(known.subsOf).some(answersFor)
    known.noteRead(number, name, {
      records: time(upTo.records) ? at : null, comments: time(upTo.comments) ? at : null, last: !keepsLast ? null : by ? { by, at: time(last.at), text: short(last.text) } : upTo.comments && !defect.hasWords ? {} : null
    })
    return added.some(Boolean) ? [number] : []
  }
}
