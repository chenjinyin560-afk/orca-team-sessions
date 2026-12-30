/**
 * What 我的 asks the worker for: this person's computers, the sessions of their own on each, and older ones as far back as
 * they go; and what they choose to see of all that.
 */
import type { Answer, Computer, Job, OwnList, Person, Shared } from '../protocol'
import type { Asker } from './ask'
import { isInTime, LIST_EVERY, onceQuiet, paced, pacer, SEARCH_AFTER, type Clock } from './clock'
import { counting, isBehind, isHere, isPassedOver, isThere, keysOn, knownSince, listedOf, nextOlder, olderBeside, olderOn, sinceOn } from './logic/own-computers'
import { BATCH, foundOwn, knownForGood, knownOwn, placesOf, toggled, withMore, withTopOpen } from './logic/own-view'
import { pointingOn, withKey } from './logic/own-keys'
import { fromOwn, isToldByOrca, keysOf, sharedKeyOf, withRecords, type Rec } from './logic/records'
import { isOpen } from './logic/states'
import type { Older, OwnState } from './own'
import { unread, type OwnKeys, type Read, type State, type Store } from './store'

/** Orca lets a panel ask 120 times in ten seconds: a search through years of sessions leaves half of that for whatever is pressed meanwhile. */
const OLDER_EVERY = 170
/** So long one computer is waited for to say what is older there. After that, the others go on without it. */
const PATIENCE = 3_000
/** For so long nothing of this computer waits for the server to say which others there are. */
const AT_ONCE = 300
/** What changes on another computer nobody tells here, and its list comes through the server: it is looked at so often at most. */
const OTHERS_EVERY = 25_000
/** So often Orca is waited for, which takes 20 seconds each time that it is not done. */
const LACKING_TRIES = 5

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

/** How many there are for good of those that this person looks for. */
const countFound = (state: State): number => foundOwn(state, knownForGood(state)).length

/** Of each computer, though it did not answer before: it is asked again. */
const askedAgain = ({ own: { older } }: State): Record<string, Older> => Object.fromEntries(Object.entries(older).map(([place, one]) => [place, { ...one, failure: null }]))

export function createOwnActs({ store: { get, set }, asker, clock, isStopped, showsMine }: Needs) {
  /** The newest question about the computers, and about the sessions on each; an answer to an older one comes too late. */
  let newest = 0
  const newestOf = new Map<string, number>()
  /** Older ones are read by one reader at a time. Counts the times that another list was wanted: what was asked before the last one is not taken. */
  let reader = 0
  /** The computers that took long when they were asked last: the next time none waits for them at all. */
  const slow = new Set<string>()
  /** The computers of which older ones were given without those that Orca alone knows of: before when they are lacking. */
  const lacking = new Map<string, number>()
  /** How many sessions there are to be among those that this person looks for: older ones are read until there are, or until there are no more. */
  let wanted = BATCH
  const olderDueIn = pacer(clock, OLDER_EVERY)
  const change = (part: Partial<OwnState>) => set(({ own }) => ({ own: { ...own, ...part } }))
  const changeOlder = (place: string, part: Partial<Older>) => change({ older: { ...get().own.older, [place]: { ...olderOn(get(), place), ...part } } })
  const changeMine = (place: string, part: Partial<Read<OwnKeys>>) => set(({ mine }) => ({ mine: { ...mine, [place]: { ...mine[place] ?? unread(), ...part } } }))

  /** Adds sessions to those that are known, all in one step, as the page is drawn for each. */
  function adding(add: (now: State) => Partial<State>): void {
    set((now) => {
      const more = add(now)
      const then = { ...now, ...more }
      return { ...more, ownView: withTopOpen(now.ownView, placesOf(foundOwn(then), then)) }
    })
  }

  /** The computers, and the sessions on each: each comes when it is there, and none waits for another. It is done once those of this computer are there: whatever is begun after it waits for nobody far away. `which`: with those of the others only if it is time for them again. `within`: how long the server may take before this computer is read without it. */
  async function readMine(which: 'all' | 'here first' = 'all', within = AT_ONCE): Promise<void> {
    const mine = ++newest
    if (which === 'all') void readFollowing()
    set(({ computers }) => ({ computers: { ...computers, reading: true } }))
    const asked = asker.ask('computers.list')
    const { value, isLast } = get().computers
    if ((value !== null && !isLast) || await isInTime(clock, asked, within)) return takeListed(await asked, mine, which)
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
    const asked = (get().computers.value ?? []).filter((one) => (isHere(one) ? !isHereRead : which === 'all' || !get().mine[one.place] || get().mine[one.place].isLast))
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
    const { value, isLast } = get().mine[here.place] ?? unread()
    await readFrom(here, value === null || isLast)
  }

  /** Of one that is not there any more, or not connected, nothing is known: its sessions are not listed. */
  function takeComputers(all: Computer[]): void {
    const there = new Set(all.filter(isThere).map(({ place }) => place))
    const only = <T>(by: Record<string, T>) => Object.fromEntries(Object.entries(by).filter(([place]) => there.has(place)))
    set(({ mine, own }) => ({ computers: { value: all, reading: false, failure: null }, mine: only(mine), own: { ...own, older: only(own.older) } }))
  }

  async function readFrom(computer: Computer, soon?: boolean): Promise<void> {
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
    takeSessions(place, answer.value, me)
    if (soon && (answer.value.isAlone || answer.value.isPart)) return void readFrom(computer)
    void readOlder()
  }

  /** `isLast`: they are from the last time, and what is known of one of them by now is newer. */
  function takeSessions(place: string, { sessions, ...about }: OwnList, me: Person, isLast = false): void {
    const rows = sessions.map((session) => fromOwn(session, me))
    adding((now) => {
      const newer = isLast ? rows.flatMap(({ key }) => now.records[key] ?? []) : []
      return {
        records: withRecords(pointingOn(withRecords(now.records, counting(now, place, rows)), rows), newer), own: { ...now.own, older: { ...now.own.older, [place]: olderBeside(now, place, rows, about.allSince) } },
        mine: { ...now.mine, [place]: { value: { ...about, keys: keysOf(rows) }, reading: isLast && (now.mine[place]?.reading ?? false), failure: null, ...(isLast && { isLast }) } }
      }
    })
  }

  /** What was there the last time that the panel was open: at once, and of each until that is read. */
  async function showLast(): Promise<void> {
    // Which computers there are, the server can have said by now. What is on them is read from many files, and is not there for a while yet.
    const computers = get().computers.value ?? await asker.last('computers.list')
    if (isStopped() || !computers || !get().status.value?.me) return
    if (get().computers.value === null) set((now) => ({ computers: { ...now.computers, value: computers, isLast: true } }))
    await Promise.all(computers.filter(isThere).map(async ({ place, hostId }) => {
      const list = await asker.last('computers.allSessions', { hostId: hostId! })
      const { status, computers: now, mine } = get()
      if (!isStopped() && list && status.value?.me && !mine[place]?.value && now.value?.some((one) => one.place === place && isThere(one))) takeSessions(place, list, status.value.me, true)
    }))
  }

  /** Those on the other computers: nobody tells of what changes there. One that is being read is left alone. */
  const readOthersSoon: () => void = paced(clock, OTHERS_EVERY, () => {
    if (!showsMine()) return
    for (const one of get().computers.value ?? []) if (!isHere(one) && !get().mine[one.place]?.reading) void readFrom(one)
  })

  /** Fewer than are wanted. While Orca still looks for the sessions itself, it is not known yet where its list will end. */
  const lacksSome = (state: State): boolean => (
    showsMine() && nextOlder(state) !== null && listedOf(state).every(({ place }) => state.mine[place].value!.orca.kind !== 'reading') && !state.own.isStopped && (isBehind(state) || countFound(state) < wanted)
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
    else {
      const { sessions, more, isPart } = answer.value
      takeOlder(place, sessions.map((session) => fromOwn(session, state.status.value!.me!)), { since: more ? sessions.at(-1)?.updatedAt ?? before - 1 : null, asked: undefined })
      if (isPart) lack(place, before)
    }
    keepEnd()
  }

  function lack(place: string, before: number): void {
    const isAsked = lacking.has(place)
    lacking.set(place, Math.max(before, lacking.get(place) ?? before))
    if (!isAsked) void readLacking(place)
  }

  /** They come in between the others as soon as Orca has said which those are, as far back as the list goes by then: the batches after that have them. */
  async function readLacking(place: string): Promise<void> {
    for (let tries = 0; tries < LACKING_TRIES; tries++) {
      const before = lacking.get(place)!
      const answer = await asker.ask('computers.olderInOrca', { place, before })
      const { status, mine, own } = get()
      if (isStopped() || !status.value?.me || !mine[place]?.value || !own.older[place]) break
      if (!answer.ok) continue // it still looks
      const since = sinceOn(get(), place)
      takeOlder(place, answer.value.filter(({ updatedAt }) => since === null || updatedAt >= since).map((session) => fromOwn(session, status.value!.me!)))
      if (lacking.get(place) === before) break
    }
    lacking.delete(place)
  }

  /** `so`: how far back they are known by that; without it, as before. */
  function takeOlder(place: string, sessions: Rec[], so: Partial<Older> = {}): void {
    // One that Orca alone had listed goes by its computer from now on: it is the same row.
    for (const { key } of sessions) if (key !== sharedKeyOf(key) && isListedAlone(get().records[sharedKeyOf(key)])) set((now) => withKey(now, sharedKeyOf(key), key))
    const state = get()
    const isKnown = new Set(keysOf(knownOwn(state)))
    const isListed = new Set(keysOn(state, place))
    // Of one that has a row by now, this may be the first word that the plugin has read it: it can be shared from now on. The row stays where it is.
    const read = sessions.map((rec) => (isKnown.has(rec.key) || isListed.has(rec.key) ? { ...rec, updatedAt: state.records[rec.key].updatedAt } : rec))
    const older = { ...olderOn(state, place), keys: [...olderOn(state, place).keys, ...keysOf(read).filter((key) => !isListed.has(key))], ...so }
    adding((now) => ({ records: withRecords(now.records, counting(state, place, read)), own: { ...now.own, older: { ...now.own.older, [place]: older } } }))
  }

  /** One of them is on the server by now. The list that is read anew for that may end before it, so its row is told of it here. */
  function shared({ work, result }: Job): void {
    if (work.kind !== 'share') return
    const { hostId, sessionId, access: { visibility, role, grants } } = work
    const { id } = result as Shared
    const named = Object.values(get().records).filter(({ own }) => own?.hostId === hostId && own.id === sessionId)
    // One that was shared before is still known by the key that it had then. The lists and an open dialog go by the one with its computer.
    const rec = named.find(({ key }) => key !== sharedKeyOf(key)) ?? named[0]
    if (!rec || !id) return
    const nameOf = (userId: string) => get().people.find((one) => one.id === userId)?.name
    set(({ records }) => ({ records: { ...records, [rec.key]: { ...rec, id, stored: undefined, visibility, role, grants: grants.map((one) => ({ ...one, name: one.name ?? nameOf(one.userId) })), canOpen: true, canEdit: true } } }))
    const key = sharedKeyOf(rec.key)
    if (key !== rec.key) set((state) => withKey(state, rec.key, key))
  }

  /** From wherever this person is, to the sessions on one computer: the place there that was used last is open. */
  async function showOn(place: string): Promise<void> {
    set({ page: 'sessions', tab: 'mine', inSettings: false })
    await readMine()
    const state = get()
    const there = placesOf(foundOwn(state), state).find(({ on }) => on === place)
    if (there && !state.ownView.open.includes(there.id)) toggleOwnPlace(there.id)
  }

  /** Read anew for what agents in this Orca are at, once in so long at most; not while they are being read, as that answer would be dropped for the next one. */
  const refresh: () => void = paced(clock, LIST_EVERY, () => {
    const here = get().computers.value?.find(isHere)
    if (!showsMine() || !here) return
    if (get().computers.reading || get().mine.local?.reading) return refresh()
    void readFrom(here)
  })

  // ----- what is to be seen of them -----

  /** So many more than there are, though it was given up before, or did not work. A batch may hold some that are listed already: half of one is enough. */
  function readOn(): void {
    wanted = countFound(get()) + BATCH / 2
    change({ isStopped: false, older: askedAgain(get()) })
    void readOlder()
  }

  /** Another list, which begins at its top; whoever let the search rest did so for the one before. */
  const narrowNow = () => {
    typing.callOff()
    const words = (get().own.typed ?? get().ownView.words).trim()
    if (words === get().ownView.words) return
    set(({ ownView }) => ({ ownView: { ...ownView, words } }))
    wanted = BATCH
    change({ isStopped: false, rows: {}, older: askedAgain(get()) })
    void readOlder()
  }

  const typing = onceQuiet(clock, SEARCH_AFTER, narrowNow)
  /** The rows follow once the typing stops; at once when the box is empty, or on Enter. */
  function typeOwn(typed: string, isComposing = false): void {
    change({ typed })
    typing.callOff()
    if (!typed) narrowNow()
    else if (!isComposing) typing.ask()
  }

  /** Its sessions come into sight, or go out of it. */
  function toggleOwnPlace(id: string): void {
    set(({ ownView }) => ({ ownView: toggled(ownView, id) }))
  }

  /** What cannot be read is not missed in a list of sessions: the signs stay as they were, and the page of Feishu says what is wrong there. */
  async function readFollowing(): Promise<void> {
    if (!get().status.value?.blocks?.includes('feishu')) {
      if (get().following.length > 0) set({ following: [] }) // its page is not there any more: nothing leads to it
      return
    }
    const answer = await asker.ask('feishu.project.following')
    if (!isStopped() && answer.ok) set({ following: answer.value })
  }

  return {
    refresh, shared, readFollowing, showLast,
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
      readMine: () => readMine(), showOn: (place: string) => void showOn(place), typeOwn, narrowNow, toggleOwnPlace,
      showMoreOf: (id: string) => change({ rows: withMore(get().own.rows, id) }),
      /** Looks further back than before. */
      readOlderOwn: readOn,
      stopLooking: () => change({ isStopped: true })
    }
  }
}
