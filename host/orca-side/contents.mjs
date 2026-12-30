/**
 * What is said in the sessions that somebody has open on the left of their Orca: read from the team server when it is first
 * asked for, kept up as it goes on, older pages as Orca scrolls up; and the way in for what they write. A session here is the
 * object that names.mjs makes and machine.mjs reads; this fills in `epoch`, `items`, `head`, `hasOlder`, `isComing`, `submissions`, `turn`,
 * `latestPrompt`, `said`, `tool` and `asks`.
 *
 * Why something did not go in, the server says in words that anybody can read. Orca never shows what is said with a
 * refusal: so those words stand as a line under the conversation, and what was written goes back into the box.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { isUnclear, mayHaveArrived } from '../link.mjs'
import { signatureOf } from '../message.mjs'
import { isToldOf, nameOfSent, plainRows, rowsOf } from './rows.mjs'

/** So much is read when a session is opened, and with each older page; and at first of what came since, which mostly is one item. */
export const [PAGE, NEWEST] = [80, 12]
/** The server gives no more at once. */
const MOST = 200
/** Several changes of one moment are read once. */
const A_MOMENT = 120
/** What could not be read is read again after so long: no other change may come that would have it read. */
const AGAIN = 3_000
/** So long nobody is asked again who is in the team, for a name that nobody there has. */
const A_MINUTE = 60_000
/** Of a message of which nobody knows whether it got in, it is asked so often, and for so long. */
const [LOOK_AGAIN, LOOKS_LAST] = [5_000, 15 * A_MINUTE]
/** Orca gives a message up after 30 seconds. Until then it hears that this one is still on its way. */
const PATIENCE = 20_000
/** Orca has a menu of these, and they are for whoever runs the agent. */
const COMMAND = /^\/[a-z][\w:-]*(?=\s|$)/i
/** What the owner has to choose for others to write as well: `ROLES.edit` in src/view/logic/share-form.ts. */
export const MAY_WRITE = '还能往里发话'
const NOT_SHARED = (owner) => `${owner} 不再共享这个会话了，或者它已经删掉`
/** What somebody shared goes with them as they are removed from the team. The server and the panel say it in the same words. */
const OWNER_LEFT = (owner) => `${owner} 已不在团队，这个会话已经删掉`
/** Of a message that waits in the queue: how many go in before it, as soon as that is known. */
const WAITS = (before = 0) => (before > 0 ? `先排着，前面还有 ${before} 条，轮到了就送进去。` : '先排着，前面的做完就送进去。')
/** On the tab of one that is still open then: its title is not for this person any more either. */
const GONE = '已经收回的会话'
const REMEMBERED = 40

/** Something was not sent, and never will be: Orca puts the words back into the box. */
export class NotSent extends Error {}

/**
 * @param {object} about
 * @param {import('../link.mjs').ServerLink} about.link
 * @param {{ id: string, name: string }} about.me
 * @param {(what: { sessionId: string }) => void} about.changed
 */
export function createContents({ link, me, changed }) {
  /** Session (by its name here) -> what is kept of it while somebody looks at it. */
  const kept = new Map()
  /** Everybody's name, and when that was asked for. */
  const team = { names: new Set([me.name]), askedAt: -Infinity }
  /** Who is in the team now, while that is asked: all the sessions of one who has left go at once. */
  let asking = null

  /** `era`: raised as the session is taken back. `hasOwnerLeft`: that is why. `isOpen`: somebody has it on their screen; a conversation can be there and have nothing in it yet. @returns {{ era: number, hasOwnerLeft: boolean, isOpen: boolean, opening: Promise<void> | null, raw: object[], sent: object[], known: Map<string, string>, note: object | null, rows: Map<string, object>, reading: Promise<void> | null, isStale: boolean, isAnew: boolean, times: number, timer?: NodeJS.Timeout, notes: number, drawnAs?: string }} `drawnAs`: the epoch. `times`: how often it was brought anew */
  const ofSession = ({ id }) => kept.get(id) ?? kept.set(id, { era: 0, hasOwnerLeft: false, isOpen: false, opening: null, raw: [], sent: [], known: new Map(), note: null, notes: 0, rows: new Map(), reading: null, isStale: false, isAnew: false, times: 0 }).get(id)
  const path = ({ sharedId }, rest) => `/api/sessions/${encodeURIComponent(sharedId)}/${rest}`
  async function page(session, { before, limit }) {
    const ask = () => link.call('GET', path(session, `items?limit=${limit}&withEarlier=1${before ? `&before=${before}` : ''}`))
    const said = await ask().catch((error) => {
      if (error.code !== 'not_found' || session.isGone) throw error
      return ask() // it can be shared again by now, and this was the answer from before
    }).catch((error) => {
      if (error.code === 'not_found') isNotTheirs(session)
      throw error
    })
    const { items, earlier = null } = Array.isArray(said) ? { items: said } : said // a server from before gives the items alone
    session.isComing = earlier === 'coming'
    await learnNames(items)
    return items
  }

  /** The server gives it to this person no more. The list says so as well, but that can come later, or not at all when it could not be read just then. */
  function isNotTheirs(session) {
    if (session.isGone) return
    session.isGone = true
    withdrawn(session)
    changed({ sessionId: session.id, list: true })
  }

  /** What a colleague wrote through the team has their name in front, 【小张】; so has what somebody calls 【紧急】, whom nobody knows. */
  async function learnNames(items) {
    const isNew = ({ kind, blocks }) => kind === 'user' && blocks.some(({ t, text }) => t === 'text' && !team.names.has(signatureOf(text)?.name ?? me.name))
    if (Date.now() - team.askedAt < A_MINUTE || !items.some(isNew)) return
    team.askedAt = Date.now()
    const people = await link.call('GET', '/api/users').catch(() => null) // then the words stay as they stand, name and all
    if (people) team.names = new Set(people.map(({ name }) => name))
  }

  // ----- reading -----

  /** Of a list alone: enough for the row on the left, without a word read of the conversation. */
  function glance(session, { preview, doing } = {}) {
    if (kept.get(session.id)?.isOpen) return
    session.latestPrompt = preview?.from === 'person' ? preview.text : session.title
    session.said = preview?.from === 'agent' && !preview.failed ? preview.text : undefined
    session.doing = doing
    Object.assign(session, whatItIsAt(session))
    session.items ??= []
    session.epoch ??= newEpoch(session)
  }

  function open(session) {
    const known = ofSession(session)
    if (known.isOpen) return Promise.resolve()
    known.opening ??= readFirst(session, known).finally(() => { known.opening = null })
    return known.opening
  }

  /** Whether what was asked for is still wanted once it is there: meanwhile the session can have been taken back, and then nothing of it may come in any more. */
  const stillWanted = ({ id }, known, era = known.era) => () => kept.get(id) === known && known.era === era

  /** What the server gave out before all of it was brought anew can have in it what is taken out by now, and come later: then it is asked once more. */
  async function asOfNow(known, read) {
    for (;;) {
      const { times } = known
      const items = await read()
      if (known.times === times) return items
    }
  }

  async function readFirst(session, known) {
    const isWanted = stillWanted(session, known)
    const items = await asOfNow(known, () => page(session, { limit: PAGE })).catch((error) => {
      if (!session.isGone) throw error // else the line that says so is what there is to see
    })
    // Taken back while this was read. If it is shared again by now, whoever waits for this is given what there is now.
    if (!isWanted()) return kept.get(session.id) === known && !session.isGone ? readFirst(session, known) : undefined
    known.raw = items
    known.isOpen = true
    session.hasOlder = items.length === PAGE || session.isComing
    session.epoch = newEpoch(session)
    known.rows.clear()
    draw(session)
    if (known.isStale) heard(session)
  }

  /** One page more in front. Where its computer still brings that, whoever asks waits a while for it: so it stands there once it came, and nothing on their screen moves. @returns {Promise<boolean>} whether there was one */
  async function older(session) {
    const known = ofSession(session)
    const [first] = known.raw
    if (!first || !session.hasOlder) return false
    let items = []
    for (const end = Date.now() + PATIENCE; ;) {
      const comes = new Promise((resolve) => { known.comes = resolve })
      items = await asOfNow(known, () => page(session, { before: first.seq, limit: PAGE }))
      if (known.raw[0] !== first) return false // it was read anew meanwhile
      if (items.length > 0 || !session.isComing || Date.now() >= end) break
      await Promise.race([comes, sleep(end - Date.now(), undefined, { ref: false })])
    }
    known.raw = [...items, ...known.raw]
    session.hasOlder = items.length === PAGE || session.isComing
    if (items.length === 0) return false
    draw(session)
    changed({ sessionId: session.id })
    return items.length > 0
  }

  /**
   * The server says that something was said. One reading after the other; what comes while one is under way is read once more after it.
   * @param {{ isAnew?: boolean, isEarlier?: boolean }} [about] `isEarlier`: more of what was said before what is there. `isAnew`: its computer brought all of it anew, as something that was said before is
   *   known to be a password by now. That is gone from the server then, from an item in the same place: so all that was read is read again
   */
  function heard(session, { isAnew = false, isEarlier = false } = {}) {
    const known = kept.get(session.id)
    if (!known) return
    if (isEarlier) return known.comes?.() // nothing that was read is another one by that
    known.isStale = true
    known.isAnew ||= isAnew
    known.times += Number(isAnew)
    if (isAnew) void askAfter(session, known) // what was told while this Orca was away was missed as well
    if (known.isOpen) readSoon(session, known, A_MOMENT) // while it is being opened: what was asked for may be from before this
  }

  function readSoon(session, known, wait) {
    clearTimeout(known.timer)
    known.timer = setTimeout(() => { known.reading ??= readOn(session, known).finally(() => { known.reading = null }) }, wait)
    known.timer.unref?.()
  }

  async function readOn(session, known) {
    while (known.isStale && known.isOpen) {
      const { isAnew } = known
      Object.assign(known, { isStale: false, isAnew: false })
      const isWanted = stillWanted(session, known)
      const next = await (isAnew ? allAgain(session, known) : newest(session, known)).catch((error) => {
        if (!isWanted() || !isUnclear(error)) return null // one that it may not read is taken off the list
        Object.assign(known, { isStale: true, isAnew: isAnew || known.isAnew })
        readSoon(session, known, AGAIN)
        return null
      })
      if (!next || !isWanted()) return
      if (known.isAnew) continue // while this was read
      if (next.isAnew) Object.assign(session, { epoch: newEpoch(session), hasOlder: next.hasOlder })
      if (next.isAnew) known.rows.clear()
      known.raw = next.items
      draw(session)
      changed({ sessionId: session.id })
    }
  }

  /** What there is now, with what was read before as far as it still stands in front of it: an older page can come meanwhile. */
  async function newest(session, known) {
    for (const limit of [NEWEST, PAGE]) {
      const items = await page(session, { limit })
      const at = items.length > 0 ? placeOf(items[0], known.raw) : -1
      if (at >= 0) return { items: [...known.raw.slice(0, at), ...asBefore(items, known.raw.slice(at))], isAnew: false }
      if (limit === PAGE || items.length < limit) return { items, isAnew: true, hasOlder: items.length === limit || session.isComing }
    }
  }

  /** As far back as it was read before, if it still begins there. */
  async function allAgain(session, known) {
    if (known.raw.length === 0) return newest(session, known)
    let items = await page(session, { limit: MOST })
    let isMore = items.length === MOST
    while (isMore && items[0].seq > known.raw[0].seq) {
      const older = await page(session, { before: items[0].seq, limit: MOST })
      items = [...older, ...items]
      isMore = older.length === MOST
    }
    const at = placeOf(known.raw[0], items)
    if (at >= 0) return { items: asBefore(items.slice(at), known.raw), isAnew: false }
    return { items: items.slice(-PAGE), isAnew: true, hasOlder: items.length > PAGE || session.isComing }
  }

  const placeOf = (one, items) => items.findIndex(({ seq, id }) => seq === one.seq && id === one.id)
  /** What says the same is the same object as before: nothing of it is made or sent anew. */
  const asBefore = (items, raw) => items.map((item, nth) => (raw[nth] && JSON.stringify(raw[nth]) === JSON.stringify(item) ? raw[nth] : item))

  /** The list says something else of a session than before: whether its agent is at work decides how its last steps are drawn. */
  function restated(session) {
    if (kept.get(session.id)?.isOpen) draw(session)
  }

  /** It is not shared with this person any more: nothing of it stays here, but a line that says so. */
  function withdrawn(session) {
    const known = ofSession(session)
    clearTimeout(known.timer)
    const notIn = known.sent.filter(({ state }) => state !== 'in').map(({ words }) => `“${words}”`)
    Object.assign(known, { era: known.era + 1, hasOwnerLeft: false, isOpen: false, isStale: false, isAnew: false, raw: [], sent: [], known: new Map(), rows: new Map() })
    Object.assign(session, { epoch: newEpoch(session), hasOlder: false, state: 'closed', lost: '', doing: null, said: undefined, model: undefined, title: GONE, shownAs: undefined, now: undefined, latestPrompt: GONE })
    known.note = forNow(session, known, `${NOT_SHARED(session.owner)}。这里的内容已经收起来，这个标签可以关了。${notIn.length > 0 ? `\n你写了、没确认送到的话：${notIn.join('、')}` : ''}`)
    draw(session)
    void learnWhy(session, known)
  }

  /** Of a session that is not there the server does not say why: whether its owner still is has to be asked. Until that is answered, and where it is not, the line says what is true in both cases. */
  async function learnWhy(session, known) {
    const isWanted = stillWanted(session, known)
    asking ??= link.call('GET', '/api/users').catch(() => null).finally(() => { asking = null })
    const people = await asking
    if (!people || !isWanted() || !session.isGone || people.some(({ id }) => id === session.ownerId)) return
    known.hasOwnerLeft = true
    if (known.note) known.note.text = known.note.text.replace(NOT_SHARED(session.owner), () => OWNER_LEFT(session.owner))
    tell(session)
  }

  /** Nobody looks at it any more. What this person sent and nobody has answered for yet is kept. */
  function close({ id }) {
    const known = kept.get(id)
    if (!known) return
    clearTimeout(known.timer)
    if (known.sent.some(({ state }) => ['going', 'waits', 'unsure'].includes(state))) Object.assign(known, { isOpen: false, raw: [], rows: new Map() })
    else kept.delete(id)
  }

  // ----- as Orca draws it -----

  function draw(session) {
    const known = ofSession(session)
    if (known.note?.while !== undefined && known.note.while !== whatHolds(session)) known.note = null
    /** Drawn once more where a message is in by now that was said to wait. */
    const draws = () => rowsOf(session, known.raw, { me: me.name, team: team.names, sent: known.sent, known: known.known, note: known.note })
    let drawn = draws()
    const arrived = new Set(known.known.values())
    for (const one of known.sent) if (arrived.has(one.clientMessageId)) one.state = 'in'
    if (known.note?.until && arrived.has(known.note.until)) {
      known.note = null
      drawn = draws()
    }
    const before = known.rows
    known.rows = new Map()
    session.items = plainRows(drawn.rows).map((row) => {
      const old = before.get(row.itemId)
      const now = old && isSame(old, row) ? old : { ...row, revision: (old?.revision ?? 0) + 1 }
      known.rows.set(row.itemId, now)
      return now
    })
    // Orca drops all news from in front of where it was. So the end stays where it was when the last line is taken away.
    const last = session.items.at(-1)?.sequence ?? 0
    session.head = known.drawnAs === session.epoch ? Math.max(session.head, last) : last
    known.drawnAs = session.epoch
    session.turn = drawn.turn
    session.submissions = known.sent.filter(isToldOf).map(submissionOf)
    session.latestPrompt = lastWords(session.items, 'user') ?? session.latestPrompt ?? session.title
    session.said = lastWords(session.items, 'assistant') ?? session.said
    Object.assign(session, whatItIsAt(session))
  }

  // ----- writing -----

  /**
   * What somebody typed in Orca. It has the same name there, on the way and on the server, so that it goes in once,
   * however often it is brought.
   * @param {string} [text] the same as it goes to the agent, where something in it has another path on its computer: see `wordsOf` in files.mjs
   * @param {{ isCommand?: (session: object, words: string) => boolean }} [listed] whether these words are a command that its owner's Orca offers, see acts.mjs: any other is only for them
   * @returns {Promise<{ submission: object }>} fails with why it is not in there and will not be: then the words are theirs again
   */
  async function say(session, words, clientMessageId, payloadFingerprint = '', text = words, { isCommand = () => false } = {}) {
    const known = ofSession(session)
    const before = known.sent.find((one) => one.clientMessageId === clientMessageId)
    if (before) return { submission: submissionOf(before) }
    if (session.isGone) throw refused(session, `没有送出去：${(known.hasOwnerLeft ? OWNER_LEFT : NOT_SHARED)(session.owner)}。`)
    if (session.mayWrite === false) throw refused(session, `没有送出去：你只能看。要发话，请 ${session.owner} 在共享设置里选“${MAY_WRITE}”。`)
    const command = COMMAND.exec(words.trim())?.[0]
    const isListed = Boolean(command) && isCommand(session, words)
    if (command && !isListed) throw refused(session, `「${command}」没有送出去：这是 ${session.owner} 的会话，这类命令只有他自己能用。`)
    const one = { clientMessageId, payloadFingerprint, words, text, ...(isListed && { isCommand: true }), at: Date.now(), after: known.raw.at(-1)?.seq ?? 0, state: 'going', why: '' }
    known.sent = [...known.sent.slice(-REMEMBERED), one]
    known.note = null
    tell(session)
    const going = bring(session, known, one).catch((error) => {
      one.why = error.message
      one.state = 'failed'
      if (one.isLate) return tell(session) // Orca has it as its own by now: it says under the words why they did not get there
      known.sent = known.sent.filter((other) => other !== one)
      throw refused(session, `没有送出去：${error.message}`)
    })
    const late = new Promise((resolve) => setTimeout(resolve, PATIENCE, 'late').unref?.())
    if (await Promise.race([going, late]) === 'late') {
      one.isLate = true
      going.catch(() => {})
      tell(session)
    }
    return { submission: submissionOf(one) }
  }

  async function bring(session, known, one) {
    try {
      const { queued, repeated } = await link.call('POST', path(session, 'messages'), { text: one.text, messageId: one.clientMessageId, ...(one.isCommand && { isCommand: true }) })
      one.isRepeated = Boolean(repeated)
      // It can stand in the conversation before the answer comes that it is in.
      if (one.state === 'going') one.state = queued ? 'waits' : 'in'
      if (queued) Object.assign(one, { waitsAs: queued.id })
      if (one.state === 'waits') known.note = { ...noteOf(known, queued.why ? `先排着：${queued.why}。` : WAITS()), until: one.clientMessageId, isInLine: !queued.why }
    } catch (error) {
      // Nobody knows whether it is in: that is what is said, and not that it failed.
      if (!mayHaveArrived(error) && !['timeout', 'unsure'].includes(error.code)) throw error
      if (one.state === 'going') Object.assign(one, { state: 'unsure', why: error.message })
      if (one.state === 'unsure') lookLater(session, one)
    }
    tell(session)
    heard(session)
  }

  /** Of one of which nobody knows it comes out by itself: the computer of the session is asked for it by its name, as the panel does it (src/worker/unsure.ts). */
  function lookLater(session, one, since = Date.now()) {
    setTimeout(async () => {
      if (one.state !== 'unsure') return
      const { hasArrived, lost } = await link.call('POST', path(session, 'messages/arrived'), { messageId: one.clientMessageId, text: one.text }).catch(() => ({}))
      if (hasArrived || lost) became(session, { id: one.clientMessageId, fate: hasArrived ? 'in' : 'withdrawn', why: lost ?? '' })
      else if (Date.now() - since < LOOKS_LAST) lookLater(session, one, since)
    }, LOOK_AGAIN).unref()
  }

  /** What became of those that wait here, where nobody heard it. */
  async function askAfter(session, known) {
    const ids = known.sent.flatMap(({ state, waitsAs }) => (state === 'waits' ? [waitsAs] : []))
    if (ids.length === 0) return
    const { fates = {} } = await link.call('POST', path(session, 'queue/fates'), { ids }).catch(() => ({})) // then it is asked the next time
    for (const id of ids) if (fates[id] && fates[id].fate !== 'waits') became(session, { id, ...fates[id] })
  }

  /** What became of one that waited, as the server tells its author. */
  function became(session, { id, fate, why, isLost }) {
    const known = kept.get(session.id)
    const one = known?.sent.find(({ clientMessageId, waitsAs }) => [clientMessageId, waitsAs].includes(id))
    if (!one || one.state === 'in') return
    Object.assign(one, { state: { in: 'in', withdrawn: 'failed' }[fate] ?? (isLost ? 'failed' : 'unsure'), why: why || (fate === 'withdrawn' ? '它被拿出了队伍' : '') })
    known.note = null
    tell(session)
    heard(session)
  }

  /** What this person wrote here and that is not in yet: it stands in the conversation, and need not stand in the queue as well. */
  const waiting = ({ id }) => kept.get(id)?.sent.filter(({ state }) => ['going', 'waits', 'unsure'].includes(state)) ?? []

  /** How many go in before one of these. That is said of the one that was written last. @param {{ id: string, sentAs?: string }} entry as the queue has it */
  function isBehind(session, { id, sentAs }, before) {
    const { note } = ofSession(session)
    const one = waiting(session).find(({ waitsAs, clientMessageId }) => waitsAs === id || clientMessageId === sentAs)
    if (!note?.isInLine || note.until !== one?.clientMessageId || note.text === WAITS(before)) return
    note.text = WAITS(before)
    tell(session)
  }

  /** A line for this person under the conversation, as it is: about something else than a message, like that they cannot stop the agent. */
  function remark(session, text) {
    const known = ofSession(session)
    known.note = forNow(session, known, text)
    tell(session)
  }

  function refused(session, text) {
    remark(session, text)
    return new NotSent(text)
  }

  /** It stands where the conversation was when it was said; the next one takes its place. */
  const noteOf = (known, text) => ({ n: known.notes++, text, at: Date.now(), after: known.raw.at(-1)?.seq ?? 0 })
  /** One that is true for as long as nothing changes about who may write there, and whether that gets anywhere. */
  const forNow = (session, known, text) => ({ ...noteOf(known, text), while: whatHolds(session) })

  function tell(session) {
    draw(session)
    changed({ sessionId: session.id })
  }

  /** For what machine.mjs itself cannot take, like a picture. @returns {NotSent} to be thrown */
  const refuse = (session, why) => refused(session, `没有送出去：${why}`)

  /** Whether somebody has it on their screen, or had until a moment ago. */
  const isOpen = ({ id }) => Boolean(kept.get(id)?.isOpen)

  return { glance, isOpen, open, older, heard, restated, withdrawn, close, say, refuse, remark, became, waiting, isBehind }
}

/** What decides whether words get into a session. Why some did not is no news any more once that is another. */
const whatHolds = ({ lost = '', state, mayWrite = true, isGone = false }) => [lost, state === 'waiting', mayWrite, isGone].join()

let epochs = 0
/** Under another one Orca forgets what it had of a session. */
const newEpoch = ({ sharedId }) => `${sharedId}-${Date.now().toString(36)}-${epochs++}`

/** `accepted`: it is in the session. `unknown`: Orca says that nobody knows. With `handoverRecorded` one that is not in yet waits, in Orca's words. */
function submissionOf({ clientMessageId, payloadFingerprint, at, state, why }) {
  const isOver = state === 'in' || state === 'failed'
  return {
    clientMessageId, fence: 1, payloadFingerprint, dispatchState: { going: 'pending', waits: 'pending', in: 'accepted', failed: 'rejected', unsure: 'unknown' }[state],
    providerItemId: state === 'in' ? nameOfSent(clientMessageId) : null, reason: state === 'failed' || state === 'unsure' ? `没有送到：${why}` : null, submittedAt: at, resolvedAt: isOver ? at : null, ...(state === 'waits' && { handoverRecorded: true })
  }
}

/** The step that its agent is at, or that its owner is asked about. */
function whatItIsAt({ state, doing }) {
  const step = doing ? { name: doing.name, input: doing.about } : undefined
  return { tool: state === 'working' ? step : undefined, asks: state === 'waiting' ? { tool: step?.name ?? '', input: doing?.asks?.[0]?.text ?? step?.input ?? '' } : undefined }
}

const lastWords = (rows, role) => {
  const last = rows.findLast(({ body }) => body.kind === 'message' && body.role === role)
  return last && (last.body.blocks.find(({ type }) => type === 'text')?.text ?? '［图片］')
}

/** What a step was given, and what came of it, are the same objects for as long as the item is: see rows.mjs. */
function isSame(one, other) {
  if (one.sequence !== other.sequence || one.turnScope?.turnItemId !== other.turnScope?.turnItemId) return false
  const names = Object.keys(other.body)
  return names.length === Object.keys(one.body).length && names.every((name) => one.body[name] === other.body[name] || (name !== 'input' && name !== 'output' && name !== 'patch' && JSON.stringify(one.body[name]) === JSON.stringify(other.body[name])))
}
