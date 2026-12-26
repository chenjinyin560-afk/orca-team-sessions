/**
 * What goes on around the session that is open: its conversation is read and kept up to date, and older pages are asked
 * for. These are the acts for it; `acts.ts` makes them part of all the panel does. What is written into it: sending.ts.
 */
import type { Change, Failure, Page, Shortened, TextPlace } from '../protocol'
import type { Asker } from './ask'
import { everySecond, onceQuiet, paced, type Clock } from './clock'
import * as conversation from './logic/conversation'
import { follow, START, type Moved } from './logic/following'
import { wordsIn } from './logic/markdown'
import { stillSent, unsureIn } from './logic/outgoing'
import { draftIn } from './logic/composer'
import { movedTo, withKey } from './logic/own-keys'
import { fromServer, readAs, withoutServer, withRecords } from './logic/records'
import { newestOf } from './logic/now-line'
import { isRunning } from './logic/states'
import { createLeft } from './left'
import { justOpened, type Opened } from './opened'
import { pageIn } from './shell/pages'
import { withLast, type Notice, type Read, type Store } from './store'
import { createWayBack } from './way-back'

/** A session that runs changes all the time; its conversation and what it is at are each read this often at most. */
const READ_EVERY = 1_000
/** Of a session that is only on this computer nobody tells when more was said: while it goes on, it is looked for so often. */
const HERE_AGAIN = 5_000

type Needs = {
  store: Store
  asker: Asker
  clock: Clock
  tell(tone: Notice['tone'], text: string): void
  /** The same of what is on screen: it goes away with that. */
  tellHere(tone: Notice['tone'], text: string): void
  /** The session is not there any more for this person: says so. */
  tellGone(id: string): unknown
  /** The same of one of their own, which goes on without the server, see off-server.ts. @returns whether it does */
  goesOn(key: string): boolean
}

export type Reader = ReturnType<typeof createReader>

export function createReader({ store, asker, clock, tell, tellHere, tellGone, goesOn }: Needs) {
  const { get, set } = store
  /** Counts the times a session was opened or closed: what was asked before the last one is for a session that is not on screen any more. */
  let visit = 0
  /** The newest question for the newest page; an answer to an older one comes too late. */
  let newest = 0
  /** What opens the session that is open: there until something of it was read, which can take several tries, as without a network. Each goes this way, so that its reader is brought to where they were. */
  let openOnceMore: (() => Promise<void>) | null = null
  /** Whether this person may still see the session that is open: of a colleague's, the server has to say that first. */
  let maySee: Promise<boolean> = Promise.resolve(true)
  /** The sessions that were open before. */
  const left = createLeft(store, clock)
  /** The page before that was asked for last. Who else wants it while it is on its way waits for the same one. */
  let olderPage = Promise.resolve()

  const recOf = () => {
    const { opened, records } = get()
    return opened ? records[opened.key] : undefined
  }
  /** What to ask for its conversation by. */
  const nameToRead = () => {
    const rec = recOf()
    return rec ? readAs(rec) : null
  }
  const change = (now: Partial<Opened>): void => set(({ opened }) => (opened ? { opened: { ...opened, ...now } } : {}))
  const me = () => get().status.value?.me?.id ?? ''

  const { goTo, goBack } = createWayBack({ opened: () => get().opened, change, visit: () => visit, readOlder: () => readOlder() })

  // ----- reading -----

  /**
   * It is asked for by another name from now on: shared, a session is read as the server has it, and else as its file here
   * says. Nothing of the one is in the other's place, and no answer to what was asked by the name before counts any more. All
   * is read anew, and whoever read back in it is brought there again. One that no list had told of yet when it was opened, as
   * after the panel was closed, is read once one does. So is one that goes by another key from now on, see own-keys.ts:
   * that is changed first of all, and what comes of it is seen to when that change comes through here.
   */
  store.watch(() => {
    const [{ opened, records }, name] = [get(), nameToRead()]
    const key = opened && movedTo(records, opened.key)
    if (key) return set((state) => withKey(state, opened.key, key))
    if (!opened || !name || opened.readAs === name) return
    if (opened.readAs === null) {
      const { value, reading, failure } = opened.conversation
      if (value !== null || reading || failure) return
      change({ conversation: { value, reading: true, failure } }) // before anything else changes, too
      return void (openOnceMore ?? readNewest)()
    }
    change({ readAs: name }) // before anything else changes, as each change comes through here
    left.leave() // which writes down where its reader is
    left.drop(opened.key)
    const place = get().marks[opened.key]?.place
    change({ conversation: { value: null, reading: true, failure: null }, older: { reading: false, failure: null }, wholes: {}, following: START, replaced: false })
    void readNewest().then(() => (place && nameToRead() === name ? goBack(place) : undefined))
  })

  store.watch(() => {
    const [{ opened }, rec] = [get(), recOf()]
    if (!opened || !rec || opened.runs === isRunning(rec.state)) return
    const runs = isRunning(rec.state)
    // One that runs as its page is opened has done so since nobody knows when.
    change({ runs, ...(runs && opened.runs !== null && { wentOn: clock.now(), newestThen: newestOf(rec, opened.conversation.value ? conversation.turnsOf(opened.conversation.value) : []) }) })
  })

  /** The words the list it was opened from was searched for, if it is among what they found. */
  function soughtFor(key: string): string[] {
    const { tab, inSettings, team } = get()
    const found = pageIn(get()) === 'sessions' && tab === 'team' && !inSettings && team.value?.searched && team.value.listed.includes(key)
    return found ? wordsIn(team.value!.searched) : []
  }

  /**
   * A colleague's session that no list has told of yet, as after the panel was closed, is asked for by its key, which
   * is what the server calls it. One of this person's own is known by the name it has in their files; what the server
   * calls it, only a list tells. One that was open before is as it was left: whoever read back in it is there again,
   * and hears whether more was said since; at its end, a line stands over what is new. Not a colleague's before the server
   * has said that this person may still see it: its owner can have taken that back, and what is kept here is theirs. The
   * one that is open already stays as it is; only what it was searched for may be another word by now.
   */
  function openSession(asked: string): void {
    const { opened: now, records, drafts, marks } = get()
    const key = movedTo(records, asked) ?? asked
    if (now?.key === key && (now.conversation.value || now.conversation.reading)) {
      const again = soughtFor(key)
      return again.length > 0 ? change({ sought: again }) : undefined
    }
    left.leave()
    const during = ++visit
    const id = records[key]?.id ?? (key.includes('/') ? null : key)
    const draft = records[key] ? draftIn(drafts, records[key]) : drafts[id ?? '']
    const [before, mark] = [left.of(key), marks[key]]
    const anew = justOpened(key, soughtFor(key), Boolean(draft))
    const { sought, fromBefore, older } = anew
    const asLeft = before && { ...before, sought, fromBefore, older, conversation: { ...before.conversation, reading: !before.place, failure: null } }
    const isTheirs = records[key] ? !records[key].mine : !key.includes('/')
    const waits = isTheirs && asLeft ? { ...anew, conversation: { ...anew.conversation, reading: true } } : null
    set({ open: key, opened: { ...waits ?? asLeft ?? anew, line: mark?.seen ?? null } })
    let isShown = waits === null
    openOnceMore = read
    void read()

    async function read(): Promise<void> {
      const record = id ? readRecord(id) : undefined
      maySee = isTheirs ? Promise.resolve(record).then((failure) => !failure) : Promise.resolve(true)
      if (!isShown || !records[key]?.id) { // under what name to ask for its conversation; or whether at all
        if (!isShown) change({ conversation: { value: null, reading: true, failure: null } })
        const failure = await record
        if (during !== visit) return
        if (!isShown && failure) return change({ conversation: { value: null, reading: false, failure } })
        if (!isShown) change({ ...asLeft, line: mark?.seen ?? null })
        isShown = true
      }
      if (before?.place) {
        openOnceMore = null
        if (!recOf()?.id) lookAgain.ask() // nobody tells of what is said there
        await record
        return tellWhatChanged(before.asOf)
      }
      await readNewest()
      if (!before && mark?.place && during === visit) await goBack(mark.place)
    }
  }

  /** Nothing of it is there yet, and the last try to read it failed. */
  const isUnread = ({ conversation: { value, failure } }: Opened) => value === null && failure !== null
  /** For whoever tries again: with nothing read yet, all of the opening. */
  function readAgain(): Promise<void> {
    const { opened } = get()
    return opened && isUnread(opened) && openOnceMore ? openOnceMore() : readNewest()
  }

  function closeSession(): void {
    left.leave()
    visit++
    openOnceMore = null
    set({ open: null, opened: null })
  }

  /** Reads what was said since, or tells whoever reads back that there is more; `asOf`: when the session was used last as far as they have it. */
  function tellWhatChanged(asOf: number): void {
    if (get().opened && recOf()?.updatedAt !== asOf) changed()
  }

  function changed(): void {
    const { opened } = get()
    if (!opened) return
    const { next, read } = follow(opened.following, { kind: 'changed' })
    change({ following: next })
    if (read) void readAgain()
  }

  /** The server is back, or the panel is in sight again: the open session is read as it is now, and what could not be read of it may be asked for again. */
  async function cameBack(): Promise<void> {
    const { opened } = get()
    if (!opened) return
    if (isUnread(opened)) return readAgain()
    const [during, asOf] = [visit, recOf()?.updatedAt ?? 0]
    if (opened.older.failure || opened.older.waits) change({ older: { reading: false, failure: null } })
    const end = opened.following.atNewest ? readNewest() : undefined
    if (!end && opened.conversation.failure) change({ conversation: { ...opened.conversation, failure: null } })
    await Promise.all([end, readRecord()])
    if (during === visit && !get().opened?.following.atNewest) tellWhatChanged(asOf)
  }

  /** The newest page, in the place of the one that is shown; the older pages stay while they still end where it begins. */
  async function readNewest(): Promise<void> {
    const [id, now] = [nameToRead(), get().opened]
    if (!now) return
    if (!id) return change({ conversation: { ...now.conversation, reading: false } })
    const [mine, lookedFor] = [++newest, unsure()]
    change({ readAs: id, conversation: { ...now.conversation, reading: true } })
    const isWanted = () => mine === newest && get().opened !== null && nameToRead() === id
    // As it was the last time that it was open, until there is something newer.
    const show = async (page: Page) => {
      if (await maySee && isWanted()) set(({ opened }) => (opened ? { opened: { ...opened, conversation: opened.conversation.value ? opened.conversation : withLast(opened.conversation, conversation.opened(page)) } } : {}))
    }
    const answer = await (now.conversation.value ? asker.ask('session.page', { id }) : asker.askWithLast('session.page', { id }, (page) => void show(page)))
    const { opened } = get()
    if (!isWanted() || !opened) return
    if (!recOf()?.id) lookAgain.ask()
    // Where it cannot be read, but for the server being away, nobody can look there: they decide all the same.
    if (!answer.ok) return change({ conversation: { ...opened.conversation, reading: false, failure: answer }, ...(answer.kind !== 'unreachable' && { lookedFor }) })
    openOnceMore = null
    const value = opened.conversation.value ? conversation.withNewest(opened.conversation.value, answer.value) : conversation.opened(answer.value)
    change({ conversation: { value, reading: false, failure: null }, line: left.lineOver(value, opened.line), lookedFor })
    set(({ sent }) => ({ sent: stillSent(sent, id, conversation.turnsOf(value), me(), clock.now()) }))
    left.noteSoon()
    lookFor()
  }

  const unsure = () => unsureIn(get(), [recOf()?.id, recOf()?.ownId])
  /** Nobody knows of a message whether it arrived: its author looks for it in the conversation, which has to be there as it is by now. */
  function lookFor(): void {
    const { opened } = get()
    if (!opened?.conversation.value || opened.conversation.reading || !opened.following.atNewest) return
    if (unsure().some((id) => !opened.lookedFor.includes(id))) void readNewest()
  }

  /**
   * What the session is at, who may write into it and the rest of its record. One that the server has no longer for
   * this person is closed, but for one of their own that is on a computer of theirs, and it is said why. Nothing is offered for it from then on: not the dialog about continuing
   * it, nor its row, which the list holds until it is read anew. @returns why it could not be read, which the lists say
   */
  async function readRecord(id = recOf()?.id): Promise<Failure | null> {
    const [key, during] = [get().opened?.key, visit]
    if (!id || !key) return null
    const answer = await asker.ask('session.get', { id })
    if (!answer.ok) return answer
    if (during !== visit) return null
    const rec = recOf()
    if (rec && rec.id !== id) return null // stopped being shared meanwhile, or shared anew: that is another one there
    const { value } = answer
    if (value) {
      set(({ records }) => ({ records: withRecords(records, [{ ...fromServer(value), ...(value.mine && { grants: value.grants, decision: value.decision }) }]) }))
      return null
    }
    void tellGone(id) // it looks whose it was before that is not known any more
    if (goesOn(key)) return null
    closeSession()
    left.drop(key)
    set(({ records, dialog }) => ({ records: withoutServer(records, key), dialog: dialog?.kind === 'takeOver' && dialog.key === key ? null : dialog }))
    return null
  }

  /** Somebody asked for the page before; near the top it is read by itself. */
  async function showOlder(): Promise<void> {
    const { opened } = get()
    if (opened) change({ following: follow(opened.following, { kind: 'more' }).next })
    await readOlder()
  }

  function readOlder(): Promise<void> {
    if (!get().opened?.older.reading) olderPage = readPageBefore()
    return olderPage
  }

  async function readPageBefore(): Promise<void> {
    const [id, opened, during] = [nameToRead(), get().opened, visit]
    const read = opened?.conversation.value
    const before = read ? conversation.olderFrom(read) : null
    if (!id || !read || before === null) return
    change({ older: { reading: true, failure: null }, replaced: false })
    const answer = await asker.ask('session.page', { id, before })
    const now = get().opened
    if (during !== visit || now?.readAs !== id || !now.conversation.value) return
    if (!answer.ok) return change({ older: { reading: false, failure: answer } })
    if (answer.value.isComing) return change({ older: { reading: false, failure: null, waits: true } })
    const value = conversation.withOlder(now.conversation.value, before, answer.value)
    if (value !== 'replaced') return change({ older: { reading: false, failure: null }, conversation: { ...now.conversation, value } })
    change({ older: { reading: false, failure: null }, conversation: { value: null, reading: true, failure: null }, following: START, replaced: true })
    await readNewest()
  }

  /** All of a text of which the page has the beginning, for whoever wants to read it: they stay where it begins. */
  async function readWhole(of: TextPlace): Promise<void> {
    const { opened } = get()
    if (!opened || opened.wholes[conversation.nameOf(of)]?.reading) return
    change({ following: follow(opened.following, { kind: 'more' }).next })
    await askWhole(of)
  }

  /** The same for whoever wants the words themselves. @returns null when all of them cannot be had, or are on their way already */
  async function wholeOf(of: TextPlace): Promise<string | null> {
    const [name, during] = [conversation.nameOf(of), visit]
    if (!get().opened?.wholes[name]?.value) await askWhole(of)
    const all = during === visit ? get().opened?.wholes[name] : undefined
    if (!all || all.reading) return null
    if (all.value && !all.value.cut) return all.value.text
    tellHere('warn', all.failure ? `这条很长，没读到全文：${all.failure.text}。再按一次试试。` : '这条太长，拿不到全文，没有放进输入框。')
    return null
  }

  /** Asked for once, and again when that failed. */
  async function askWhole(of: TextPlace): Promise<void> {
    const [id, opened, during, name] = [nameToRead(), get().opened, visit, conversation.nameOf(of)]
    if (!id || !opened || opened.wholes[name]?.reading) return
    const take = (now: Read<Shortened>) => change({ wholes: { ...get().opened!.wholes, [name]: now } })
    take({ value: null, reading: true, failure: null })
    const answer = await asker.ask('session.whole', { id, of })
    if (during === visit && get().opened?.readAs === id) take(answer.ok ? { value: answer.value, reading: false, failure: null } : { value: null, reading: false, failure: answer })
  }

  const lookAgain = onceQuiet(clock, HERE_AGAIN, () => {
    const [rec, opened] = [recOf(), get().opened]
    if (!rec || rec.id || !opened) return
    if (rec.state !== 'closed' && opened.following.atNewest) void readNewest()
    else lookAgain.ask()
  })
  const readPageSoon = paced(clock, READ_EVERY, changed)
  const readRecordSoon = paced(clock, READ_EVERY, () => void readRecord())

  /** Something changed at the worker: more was said in this session, or what sessions are at is not what it was. */
  function hear(heard: Change): void {
    const id = recOf()?.id
    if (!id) return
    if (heard.what === 'sessions') readRecordSoon()
    if (heard.what !== 'items' || heard.sessionId !== id) return
    if (heard.isEarlier) {
      // Nothing that is on screen is another one by that: whoever waits at the top has it read now, and else it is read as they get there.
      if (get().opened?.older.waits) change({ older: { reading: false, failure: null } })
      return
    }
    readPageSoon()
    readRecordSoon() // the step it is at, and how much was said, change with what is said
  }

  /** The reader moved in the conversation, or asked for its end. Whoever comes back to the end reads what came meanwhile, under a line. */
  function moved(how: Moved): void {
    const opened = get().opened
    if (!opened) return
    const { next, read } = follow(opened.following, how)
    if (next.atNewest !== opened.following.atNewest || next.news !== opened.following.news) change({ following: next })
    const isUnheard = !recOf()?.id && next.atNewest && !opened.following.atNewest
    if (!read && !isUnheard) return lookFor()
    if (opened.conversation.value) change({ line: left.newestOf(opened.conversation.value) })
    void readNewest()
  }

  return {
    hear, cameBack, lookFor, forget: left.dropAll,
    /** The record of the open session, and a change to what is known of it besides. */
    recOf, change,
    acts: {
      openSession, closeSession, readConversation: readAgain, showOlderPage: showOlder, readOlderPage: readOlder, readWhole, wholeOf, moved, readAt: left.readAt, lookedAway: left.lookedAway, goTo,
      folded: (name: string, isOpen: boolean) => change({ folds: { ...get().opened?.folds, [name]: isOpen } }),
      find: (words = get().opened?.find.words ?? '') => change({ find: { isOpen: true, words } }),
      /** `open`: what stays open of all that was unfolded because something in it was looked for. */
      endFinding: (open: string[]) => set(({ opened }) => (opened ? { opened: { ...opened, find: { ...opened.find, isOpen: false }, folds: { ...opened.folds, ...Object.fromEntries(open.map((name) => [name, true])) } } } : {})),
      stopFinding: () => change({ sought: [] }), everySecond: (work: (now: number) => void) => everySecond(clock, work),
      wantFiles: () => change({ wantsFiles: true }),
      async openLink(address: string): Promise<void> {
        if (!(await asker.openLink(address))) tellHere('warn', '链接没有打开，过几秒再点一次。')
      }
    }
  }
}
