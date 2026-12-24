/**
 * What 我的 asks the worker for: this person's computers, the sessions of their own on each that is looked at, and older
 * ones as far back as they go; and what they choose to see of all that.
 */
import type { Answer, Computer, Job, Shared } from '../protocol'
import type { Asker } from './ask'
import { isInTime, LIST_EVERY, onceQuiet, paced, pacer, SEARCH_AFTER, type Clock } from './clock'
import { computerOf, counting, isBehind, isHere, isPassedOver, isThere, keysOn, knownSince, listedOf, lookedAt, nextOlder, olderBeside, olderOn, sinceOn } from './logic/own-computers'
import { BATCH, drawn, EVERY_ONE, foundOwn, groupsOf, hadThemselves, knownForGood, knownOwn, type OwnView } from './logic/own-view'
import { withKey } from './logic/own-keys'
import { fromOwn, isToldByOrca, keysOf, sessionIdOf, sharedKeyOf, withRecords, type Rec } from './logic/records'
import { isOpen } from './logic/states'
import { NOTHING_KNOWN, type Older, type OwnState } from './own'
import { unread, type OwnKeys, type Read, type State, type Store } from './store'

/** Orca lets a panel ask 120 times in ten seconds: a search through years of sessions leaves half of that for whatever is pressed meanwhile. */
const OLDER_EVERY = 170
/** So long one computer is waited for to say what is older there. After that, the others go on without it. */
const PATIENCE = 3_000
/** For so long nothing of this computer waits for the server to say which others there are. */
const AT_ONCE = 300
/** What changes on another computer nobody tells here, and its list comes through the server: it is looked at so often at most. */
const OTHERS_EVERY = 25_000

type Needs = {
  store: Store
  asker: Asker
  clock: Clock
  /** The page is gone: answers still on their way are dropped. */
  isStopped(): boolean
  /** 我的 is on screen, of somebody who is in the team. */
  showsMine(): boolean
}

/** Nothing of ours had read it so far. */
const isListedAlone = (rec: Rec | undefined): boolean => rec !== undefined && !rec.id && !rec.own && !rec.ownId

/** How many there are for good of those that this person looks for, besides what ran by itself. */
const countFound = (state: State): number => hadThemselves(foundOwn(state, knownForGood(state))).length

/** How many rows come after those that are drawn, of the sessions that are known. */
const rowsLeft = (state: State): number => drawn(groupsOf(foundOwn(state), state), state).left

/** Of each computer, though it did not answer before: it is asked again. `anew`: whatever is still on its way is not taken. */
const askedAgain = ({ own: { older } }: State, anew = false): Record<string, Older> => Object.fromEntries(Object.entries(older).map(([place, one]) => [place, { ...one, failure: null, ...(anew && { asked: undefined }) }]))

export function createOwnActs({ store: { get, set }, asker, clock, isStopped, showsMine }: Needs) {
  /** The newest question about the computers, and about the sessions on each; an answer to an older one comes too late. */
  let newest = 0
  const newestOf = new Map<string, number>()
  /** Older ones are read by one reader at a time. Counts the times that another list was wanted: what was asked before the last one is not taken. */
  let reader = 0
  /** The computers that took long when they were asked last: the next time none waits for them at all. */
  const slow = new Set<string>()
  /** How many sessions there are to be among those that this person looks for, besides what ran by itself: older ones are read until there are, or until there are no more. */
  let wanted = BATCH
  const olderDueIn = pacer(clock, OLDER_EVERY)
  const change = (part: Partial<OwnState>) => set(({ own }) => ({ own: { ...own, ...part } }))
  const changeOlder = (place: string, part: Partial<Older>) => change({ older: { ...get().own.older, [place]: { ...olderOn(get(), place), ...part } } })
  const changeMine = (place: string, part: Partial<Read<OwnKeys>>) => set(({ mine }) => ({ mine: { ...mine, [place]: { ...mine[place] ?? unread(), ...part } } }))

  /** Adds sessions to those that are known, all in one step, as the page is drawn for each. Rows that come in above others are not to push the last of these out: where all were drawn, a batch more is. */
  function adding(add: (now: State) => Partial<State>): void {
    set((now) => {
      const more = add(now)
      const wereAllDrawn = listedOf(now).length > 0 && rowsLeft(now) === 0
      return { ...more, ...(wereAllDrawn && { ownShown: now.ownShown + Math.min(rowsLeft({ ...now, ...more }), BATCH) }) }
    })
  }

  /** The computers, and the sessions on each that is looked at: each comes when it is there, and none waits for another. It is done once those of this computer are there: whatever is begun after it waits for nobody far away. `which`: with those of the others only if it is time for them again. `within`: how long the server may take before this computer is read without it. */
  async function readMine(which: 'all' | 'here first' = 'all', within = AT_ONCE): Promise<void> {
    const mine = ++newest
    set(({ computers }) => ({ computers: { ...computers, reading: true } }))
    const asked = asker.ask('computers.list')
    if (get().computers.value !== null || await isInTime(clock, asked, within)) return takeListed(await asked, mine, which)
    if (isStopped() || mine !== newest) return
    void asked.then((listed) => takeListed(listed, mine, which, true))
    await readHere()
  }

  /** What the server said of the computers there are. `isHereRead`: this one did not wait for that. */
  async function takeListed(listed: Answer<Computer[]>, mine: number, which: 'all' | 'here first', isHereRead = false): Promise<void> {
    if (isStopped() || mine !== newest) return
    if (!listed.ok) {
      set(({ computers }) => ({ computers: { ...computers, reading: false, failure: listed } }))
      return isHereRead ? undefined : readHere()
    }
    takeComputers(listed.value)
    const asked = lookedAt(get()).filter((one) => (isHere(one) ? !isHereRead : which === 'all' || !get().mine[one.place]))
    if (which !== 'all') readOthersSoon()
    const [here, others] = [asked.filter(isHere), asked.filter((one) => !isHere(one))]
    const isRead = Promise.all(here.map((one) => readFrom(one)))
    for (const one of others) void readFrom(one)
    await isRead
  }

  /** What is on this computer needs no server: while that is away, its sessions are read all the same, and of the others stays what was known. */
  async function readHere(): Promise<void> {
    const answer = await asker.ask('computers.here')
    if (isStopped() || !answer.ok || !get().status.value?.me) return
    const here = answer.value
    set(({ computers }) => ({ computers: { ...computers, value: [here, ...(computers.value ?? []).filter((one) => !isHere(one))] } }))
    // It is on screen at once, and read again where the server had not said by then which are shared.
    if (lookedAt(get()).some(isHere)) await readFrom(here, !get().mine[here.place]?.value)
  }

  /** Of one that is not there any more, or not connected, nothing is known: its sessions are not listed. */
  function takeComputers(all: Computer[]): void {
    const there = new Set(all.filter(isThere).map(({ place }) => place))
    const only = <T>(by: Record<string, T>) => Object.fromEntries(Object.entries(by).filter(([place]) => there.has(place)))
    set(({ mine, own }) => ({ computers: { value: all, reading: false, failure: null }, mine: only(mine), own: { ...own, older: only(own.older) } }))
  }

  async function readFrom(computer: Computer, soon = false): Promise<void> {
    const { place, hostId } = computer
    if (!isThere(computer) || !hostId) return
    const mine = (newestOf.get(place) ?? 0) + 1
    newestOf.set(place, mine)
    changeMine(place, { reading: true })
    const answer = await asker.ask('computers.allSessions', { hostId, ...(soon && { soon }) })
    const me = get().status.value?.me
    // It went away meanwhile, or nobody is in the team any more.
    if (isStopped() || newestOf.get(place) !== mine || !get().mine[place] || !me) return
    if (!answer.ok) return changeMine(place, { reading: false, failure: answer })
    const { sessions, ...about } = answer.value
    const rows = sessions.map((session) => fromOwn(session, me))
    adding((now) => ({
      records: withRecords(now.records, counting(now, place, rows)), own: { ...now.own, older: { ...now.own.older, [place]: olderBeside(now, place, rows, about.allSince) } },
      mine: { ...now.mine, [place]: { value: { ...about, keys: keysOf(rows) }, reading: false, failure: null } }
    }))
    void readOlder()
    if (soon && about.isAlone) void readFrom(computer)
  }

  /** Those on the other computers, as far as they are looked at: nobody tells of what changes there. One that is being read is left alone. */
  const readOthersSoon: () => void = paced(clock, OTHERS_EVERY, () => {
    if (!showsMine()) return
    for (const one of lookedAt(get())) if (!isHere(one) && !get().mine[one.place]?.reading) void readFrom(one)
  })

  /** Fewer than are wanted, or have a place on the page. While Orca still looks for the sessions itself, it is not known yet where its list will end. */
  const lacksSome = (state: State): boolean => (
    showsMine() && nextOlder(state) !== null && listedOf(state).every(({ place }) => state.mine[place].value!.orca.kind !== 'reading') && !state.own.isStopped && (isBehind(state) || countFound(state) < Math.max(wanted, state.ownShown))
  )

  /** As long as one computer is passed over, or not known as far back as the list went meanwhile, the list keeps its end. */
  function keepEnd(): void {
    const state = get()
    const isPassing = listedOf(state).some((one) => isPassedOver(state, one))
    if (isPassing || state.own.end !== undefined) change({ end: isPassing || isBehind(state) ? knownSince(state) : undefined })
  }

  /**
   * Reads older sessions, a batch after the other, for as long as there are fewer than are wanted, each time of the computer
   * of which the least is known. What is wanted may change meanwhile: it is looked at after every batch. It is one reading
   * from the first to the last of them: what is said of it on screen, and the button that stops it, stay as they are from one
   * batch to the next. A computer that is slow to say it is only waited for so long: what it says comes in when it is there.
   */
  async function readOlder(): Promise<void> {
    if (get().own.reading) return
    const mine = reader
    while (lacksSome(get())) {
      const { place, before } = nextOlder(get())!
      if (!get().own.reading) change({ reading: true })
      const wait = olderDueIn()
      if (wait > 0) await clock.wait(wait)
      if (isStopped() || mine !== reader) return
      changeOlder(place, { asked: 'now' })
      const answered = askOlder(place, before)
      const isInTime = await Promise.race([answered.then(() => true), clock.wait(slow.has(place) ? 0 : PATIENCE).then(() => false)])
      if (isStopped() || mine !== reader) return
      if (isInTime || olderOn(get(), place).asked !== 'now') continue
      slow.add(place)
      changeOlder(place, { asked: 'late' })
      keepEnd()
      void answered.then(() => (mine === reader ? readOlder() : undefined))
    }
    if (get().own.reading) change({ reading: false })
  }

  /** One batch of one computer: it is in the list, or why not is known, once this is done. */
  async function askOlder(place: string, before: number): Promise<void> {
    const [mine, since] = [reader, clock.now()]
    const answer = await asker.ask('computers.olderSessions', { place, before, limit: BATCH })
    if (clock.now() - since < PATIENCE) slow.delete(place)
    const state = get()
    if (isStopped() || mine !== reader || !state.own.older[place]?.asked) return
    if (!state.mine[place]?.value || sinceOn(state, place) !== before) changeOlder(place, { asked: undefined }) // its list is another one by now
    else if (!answer.ok) changeOlder(place, { failure: answer, asked: undefined })
    else takeOlder(place, before, answer.value.sessions.map((session) => fromOwn(session, state.status.value!.me!)), answer.value.more)
    keepEnd()
  }

  function takeOlder(place: string, before: number, sessions: Rec[], more: boolean): void {
    // One that Orca alone had listed goes by its computer from now on: it is the same row.
    for (const { key } of sessions) if (key !== sharedKeyOf(key) && isListedAlone(get().records[sharedKeyOf(key)])) set((now) => withKey(now, sharedKeyOf(key), key))
    const state = get()
    const isKnown = new Set(keysOf(knownOwn(state)))
    const isListed = new Set(keysOn(state, place))
    // Of one that has a row by now, this may be the first word that the plugin has read it: it can be shared from now on. The row stays where it is.
    const read = sessions.map((rec) => (isKnown.has(rec.key) || isListed.has(rec.key) ? { ...rec, updatedAt: state.records[rec.key].updatedAt } : rec))
    const older = { ...olderOn(state, place), keys: [...olderOn(state, place).keys, ...keysOf(read).filter((key) => !isListed.has(key))], since: more ? sessions.at(-1)?.updatedAt ?? before - 1 : null, asked: undefined }
    adding((now) => ({ records: withRecords(now.records, counting(state, place, read)), own: { ...now.own, older: { ...now.own.older, [place]: older } } }))
  }

  /** One of them is on the server by now. The list that is read anew for that may end before it, so its row is told of it here. */
  function shared({ work, result }: Job): void {
    if (work.kind !== 'share') return
    const { hostId, sessionId, access: { visibility, role, grants } } = work
    const { id } = result as Shared
    const rec = Object.values(get().records).find(({ own }) => own?.hostId === hostId && own.id === sessionId)
    if (!rec || !id) return
    const named = (userId: string) => get().people.find((one) => one.id === userId)?.name
    set(({ records }) => ({ records: { ...records, [rec.key]: { ...rec, id, visibility, role, grants: grants.map((one) => ({ ...one, name: one.name ?? named(one.userId) })), canOpen: true, canEdit: true } } }))
    const key = sharedKeyOf(rec.key)
    if (key !== rec.key) set((state) => withKey(state, rec.key, key))
  }

  /** From wherever this person is, to the sessions on one computer, or on all: ''. They are read anew. */
  function chooseComputer(place: string): void {
    set({ page: 'sessions', tab: 'mine', inSettings: false })
    if (place !== get().ownView.place) viewOwn({ place })
    void readMine()
  }

  /** Read anew for what agents in this Orca are at, once in so long at most; not while they are being read, as that answer would be dropped for the next one. */
  const refresh: () => void = paced(clock, LIST_EVERY, () => {
    const here = lookedAt(get()).find(isHere)
    if (!showsMine() || !here) return
    if (get().computers.reading || get().mine.local?.reading) return refresh()
    void readFrom(here)
  })

  // ----- what is to be seen of them -----

  /** So many more than there are; `isAsked`: though it was given up before, or did not work. A batch may hold some that are listed already: half of one is enough. */
  function readOn(isAsked = true): void {
    wanted = countFound(get()) + BATCH / 2
    if (isAsked) change({ isStopped: false, older: askedAgain(get()) })
    void readOlder()
  }

  /** Another list, which begins at its top; whoever let the search rest did so for the one before. */
  function viewOwn(part: Partial<OwnView>): void {
    const isElsewhere = part.place !== undefined && part.place !== get().ownView.place
    if (isElsewhere) {
      reader++ // what is still on its way is for the list before
      change({ reading: false, end: undefined })
    }
    set(({ ownView }) => ({ ownView: { ...ownView, ...part }, ownShown: BATCH }))
    wanted = BATCH
    change({ isStopped: false, older: askedAgain(get(), isElsewhere) })
    void readOlder()
  }

  const narrowNow = () => {
    typing.callOff()
    const words = (get().own.typed ?? get().ownView.words).trim()
    if (words !== get().ownView.words) viewOwn({ words })
  }
  /** Nothing keeps a row away any more; which computers are looked at and how they are put stays. */
  function showAllOwn(): void {
    change({ typed: '' })
    viewOwn(EVERY_ONE)
  }

  const typing = onceQuiet(clock, SEARCH_AFTER, narrowNow)
  /** The rows follow once the typing stops; at once when the box is empty, or on Enter. */
  function typeOwn(typed: string, isComposing = false): void {
    change({ typed })
    typing.callOff()
    if (!typed) narrowNow()
    else if (!isComposing) typing.ask()
  }

  /** The next rows: those that are known already, or else older ones, which are read first. `isAsked`: somebody pressed for it. Coming near the end does not try again what failed, nor go on with what was stopped. */
  function showMoreOwn(isAsked: boolean): void {
    const state = get()
    if (listedOf(state).length === 0) return
    if (rowsLeft(state) > 0) {
      set({ ownShown: state.ownShown + BATCH })
      return void readOlder()
    }
    // The one that did not answer is asked again, though all is known of the others.
    if (isAsked && listedOf(state).some(({ place }) => olderOn(state, place).failure)) return readOn()
    if (state.own.reading || knownSince(state) === null || (!isAsked && (nextOlder(state) === null || state.own.isStopped))) return
    readOn(isAsked)
  }

  // ----- what a row shows when it is unfolded -----

  function toggleAbout(key: string): void {
    const { unfolded } = get().own
    change({ unfolded: unfolded.includes(key) ? unfolded.filter((one) => one !== key) : [...unfolded, key] })
  }

  /** What was read before stays on screen meanwhile. */
  async function readAbout(key: string): Promise<void> {
    const { own, records: { [key]: rec } } = get()
    const reading = { ...own.about[key] ?? unread(), reading: true }
    const put = (read: OwnState['about'][string]) => change({ about: { ...get().own.about, [key]: read } })
    put(reading)
    const answer = await asker.ask('computers.aboutSession', { place: computerOf(get(), rec)?.place ?? 'local', agent: rec.agent.kind, sessionId: sessionIdOf(rec) })
    if (isStopped() || get().own.about[key] !== reading) return
    put(answer.ok ? { value: answer.value ?? NOTHING_KNOWN, reading: false, failure: null } : { ...reading, reading: false, failure: answer })
  }

  return {
    refresh, shared,
    /** Without waiting for the server, which is known to be slow. */
    readMineAtOnce: () => readMine('all', 0),
    /** Something changed with a session of theirs that is on the server. */
    readChanged: () => void readMine('here first'),
    /** Orca tells of what an agent is at, but not that it has ended: as long as a row says that its session is open there, it is looked at again now and then. So are the other computers. */
    lookAgain(): void {
      if (knownOwn(get()).some((rec) => isToldByOrca(rec) && isOpen(rec.state))) refresh()
      readOthersSoon()
    },
    /** Nobody is in the team any more: what was asked for them is not taken. */
    forget(): void {
      newest++
      reader++
    },
    acts: {
      readMine: () => readMine(), chooseComputer, typeOwn, narrowNow, viewOwn, showAllOwn, showMoreOwn, toggleAbout, readAbout,
      /** Looks further back than before. */
      lookOn: () => readOn(),
      stopLooking: () => change({ isStopped: true })
    }
  }
}
