/**
 * What a press, a key or a change at the worker leads to. A press only asks the worker; what is on screen changes when
 * the worker has answered. An answer that comes after a newer question was asked is dropped.
 */
import type { Change, Failure, Job, Status, Way, Work } from '../protocol'
import type { Asker } from './ask'
import { paced, pacer, type Clock } from './clock'
import { createDialogActs, endsDialog, saidInDialog } from './dialogs/acts'
import type { Keeper } from './kept'
import { wordsOf } from './logic/jobs'
import { fromOwn, fromServer, isOnlyListed, keyOf, withRecords } from './logic/records'
import type { OpenMenu } from './menus/entries'
import { createSettingsActs } from './settings-acts'
import { createReader } from './reader'
import { initialState, PAGE, unread, type Dialog, type Narrowing, type Notice, type State, type Store, type Tab } from './store'

/**
 * Changes at the worker have the list read anew this often at most, and the settings: running sessions say something
 * new every second, and what they are at changes as fast as the worker tells of it. Often enough is enough.
 */
const LIST_EVERY = 3_000
/** What went well goes away by itself. */
const NOTICE_FOR = 8_000
const MINUTE = 60_000
/** What is said once something from a menu was copied: all of it, only the part of it that the panel has, or nothing. */
const COPIED = { all: '已复制', part: '只复制了显示出来的部分，后面没显示的没有复制', none: '没有复制上，再试一次' }

export type Acts = ReturnType<typeof createActs>
/** What every part of the page is drawn from: what is known now, and what can be done. */
export type App = { state: State; acts: Acts }

export function createActs(store: Store, asker: Asker, keeper: Keeper, clock: Clock) {
  const { get, set } = store
  /** The newest question of each kind; an answer to an older one comes too late. */
  const newest = { team: 0, mine: 0 }
  /** The jobs whose end this person was told of here. */
  const told = new Set<string>()
  let lastNotice = 0
  let refreshing: { at: number; cancel: () => void } | null = null
  /** How long until the list is read anew for what sessions are at: a first change at once, those of the three seconds after it together. */
  const statesDueIn = pacer(clock, LIST_EVERY)
  /** The question about the team's list that is not answered yet. Its answer is waited for while it is the newest: not once no answer counts any more, as for who has left the team. */
  let awaited: number | null = null
  const isReadingTeam = () => awaited === newest.team
  let stopped = false
  /** The session that is open: reading its conversation, and writing into it. */
  const reader = createReader({ store, asker, clock, tell, begin, dismissJob })

  /** In the team. Who is not, sees neither list, whichever tab they were on: nothing of the team is on screen, and nothing is read anew. */
  const isIn = () => Boolean(get().status.value?.me)
  const showsTeam = () => isIn() && get().tab === 'team' && !get().inSettings
  const showsMine = () => isIn() && get().tab === 'mine' && !get().inSettings
  const settings = createSettingsActs(store, asker, tell, takeStatus)
  /** The settings, if they are on screen, are read anew for a change at the worker as the list is: a first one at once, those right after it together. */
  const refreshSettings = paced(clock, LIST_EVERY, () => {
    if (get().inSettings) void settings.readAll()
  })
  /** One's own sessions are read anew for what agents in this Orca are at, once in so long at most; not while they are being read, as that answer would be dropped for the next one. */
  const refreshOwn: () => void = paced(clock, LIST_EVERY, () => {
    if (!showsMine() || get().computer !== 'local') return
    if (get().mine.reading) return refreshOwn()
    void readMine()
  })

  /** Orca tells of what an agent is at, but not that it has ended: as long as a row says that its session is open there, it is looked at again now and then. */
  const saysOpen = () => get().mine.value?.keys.some((key) => {
    const rec = get().records[key]
    return rec && isOnlyListed(rec) && rec.state !== 'closed'
  })

  // ----- what stands on top -----

  function tell(tone: Notice['tone'], text: string, job?: string, prompt?: string): void {
    const id = ++lastNotice
    set(({ notices }) => ({ notices: [...notices, { id, tone, text, job, prompt }] }))
    if (tone === 'ok') clock.later(NOTICE_FOR, () => forget(id))
  }

  /** It was read, or it has been there long enough; the worker need not keep the job it told of any longer. */
  function forget(id: number): void {
    const gone = get().notices.find((notice) => notice.id === id)
    if (!gone) return
    set(({ notices }) => ({ notices: notices.filter((notice) => notice !== gone) }))
    if (gone.job) dismissJob(gone.job)
  }

  function forgetAll(): void {
    for (const { id } of get().notices) forget(id)
  }

  /** Whether something from a menu is on the clipboard now, and whether that is all of it. It takes the place of what was said of the one before. */
  function copied(isDone: boolean, isPart = false): void {
    const words = Object.values(COPIED)
    set(({ notices }) => ({ notices: notices.filter(({ text }) => !words.includes(text)) }))
    if (isDone && !isPart) tell('ok', COPIED.all)
    else tell('warn', isDone ? COPIED.part : COPIED.none)
  }

  // ----- who one is -----

  function takeStatus(status: Status): void {
    const before = get().status.value
    set({ status: { value: status, reading: false, failure: null } })
    if (!status.me) {
      // Not in the team (any more): nothing of it stays on screen, only what was typed to join.
      if (before?.me) {
        newest.team++
        newest.mine++
        set(({ join, now }) => ({ ...initialState(now), status: { value: status, reading: false, failure: null }, join }))
      }
      return
    }
    if (status.online && before?.me && !before.online) cameBack()
  }

  /** The server is back: what could not be read while it was away is read now, and no longer said to have failed. */
  function cameBack(): void {
    const { team, older, mine, computers } = get()
    const wasAway = (failure: Failure | null) => failure?.kind === 'unreachable'
    if (wasAway(older.failure)) set({ older: { reading: false, failure: null } })
    if (wasAway(team.failure) && showsTeam()) void readTeam()
    if ((wasAway(mine.failure) || wasAway(computers.failure)) && showsMine()) void readMine()
  }

  async function readStatus(): Promise<void> {
    const answer = await asker.ask('team.status')
    if (stopped) return
    if (!answer.ok) return set(({ status }) => ({ status: { ...status, reading: false, failure: answer } }))
    const wasIn = isIn()
    takeStatus(answer.value)
    if (answer.value.me && !wasIn) await readShown()
    // Back online, or an administrator from now on: the settings read what they could not, or had no right to, before.
    if (answer.value.me && get().inSettings) void settings.readAll()
  }

  async function join(): Promise<void> {
    const { server, name, code, connect, busy } = get().join
    if (busy || !server.trim() || !name.trim() || !code.trim()) return
    set(({ join }) => ({ join: { ...join, busy: true, failure: null } }))
    const answer = await asker.ask('team.join', { server, name, code, connect })
    if (stopped) return
    set(({ join }) => ({ join: { ...join, busy: false, failure: answer.ok ? null : answer, ...(answer.ok && { code: '' }) } }))
    if (!answer.ok) return
    takeStatus(answer.value)
    set({ tab: 'team', inSettings: false, open: null, opened: null })
    tell('ok', connect ? '这是同事共享给你的会话。你自己的在“我的”里，现在都没有共享。' : '可以先看同事共享的。以后要共享自己的会话、或者复制同事的会话，再到“我的”里连接这台电脑。')
    await readTeam()
  }

  // ----- the team's list -----

  /** Reads all the panel shows first, in one answer; `more`: how many sessions it asked for before, when it is asked for more of them. */
  async function readTeam(more?: { before: number }): Promise<void> {
    const mine = awaited = ++newest.team
    const { narrowing, search, limit } = get()
    set(({ team, status }) => ({ team: { ...team, reading: true }, status: { ...status, reading: status.value === null } }))
    const answer = await asker.ask('panel.open', { filter: { ...narrowing, ...(search && { search }), limit } })
    if (stopped || mine !== newest.team) return
    awaited = null
    const failed = (failure: Failure) => (more
      ? set(({ team }) => ({ limit: more.before, older: { reading: false, failure }, team: { ...team, reading: false } }))
      : set(({ team, older }) => ({ team: { ...team, reading: false, failure }, older: { ...older, reading: false } })))
    if (!answer.ok) {
      set(({ status }) => ({ status: { ...status, reading: false, failure: status.value ? null : answer } }))
      return failed(answer)
    }
    takeStatus(answer.value.status)
    takeJobs(answer.value.jobs)
    const { team } = answer.value
    if (!team) return set({ team: unread() })
    if (!team.ok) return failed(team)
    const { people, projects, sessions, active } = team.value
    const excerpts = Object.fromEntries(sessions.flatMap((session) => (session.excerpt ? [[keyOf(session), session.excerpt]] : [])))
    set(({ records }) => ({
      records: withRecords(records, [...sessions, ...active].map(fromServer)), people, projects, older: { reading: false, failure: null },
      team: { value: { listed: sessions.map(keyOf), active: active.map(keyOf), searched: search, excerpts }, reading: false, failure: null }
    }))
  }

  /** Reads the list anew within so long, however many changes are heard of meanwhile. */
  function refreshTeam(within: number): void {
    const at = clock.now() + within
    if (refreshing && refreshing.at <= at) return
    refreshing?.cancel()
    refreshing = {
      at,
      cancel: clock.later(within, () => {
        refreshing = null
        if (!showsTeam()) return
        if (isReadingTeam()) return refreshTeam(300) // one at a time; the answer on its way may be from before the change
        void readTeam()
      })
    }
  }

  function show(change: { typed?: string; search?: string; narrowing?: Narrowing }): void {
    set({ ...change, limit: PAGE, older: { reading: false, failure: null } })
    void readTeam()
  }

  /** What is typed is searched for on Enter; an emptied box means the whole list again. */
  function type(typed: string): void {
    set({ typed })
    if (!typed && get().search) show({ search: '' })
  }

  const searchNow = () => show({ search: get().typed.trim() })
  const clearSearch = () => show({ typed: '', search: '' })
  const clearAll = () => show({ typed: '', search: '', narrowing: {} })

  /** Requests carry JSON, which has no undefined: a filter that is not set is left out. */
  function narrow(change: Narrowing): void {
    const narrowing = Object.fromEntries(Object.entries({ ...get().narrowing, ...change }).filter(([, value]) => value))
    show({ narrowing })
  }

  /** For what asks for the team's list from elsewhere: nothing lies over it then. */
  const uncoverTeam = () => set({ tab: 'team', inSettings: false, dialog: null })

  function showOlder(): void {
    const { limit, older } = get()
    if (older.reading) return
    set({ limit: limit + PAGE, older: { reading: true, failure: null } })
    void readTeam({ before: limit })
  }

  // ----- one's own sessions -----

  /** The computers, and the sessions on the one that is chosen: the one from last time, else one that is connected. */
  async function readMine(): Promise<void> {
    const mine = ++newest.mine
    set(({ computers, mine: own }) => ({ computers: { ...computers, reading: true }, mine: { ...own, reading: true } }))
    const listed = await asker.ask('computers.list')
    if (stopped || mine !== newest.mine) return
    if (!listed.ok) return set(({ computers, mine: own }) => ({ computers: { ...computers, reading: false, failure: listed }, mine: { ...own, reading: false } }))
    const all = listed.value
    const chosen = all.find(({ place }) => place === get().computer) ?? all.find(({ online }) => online) ?? all[0]
    set({ computers: { value: all, reading: false, failure: null }, computer: chosen?.place ?? null })
    const me = get().status.value?.me
    if (!chosen?.online || !chosen.hostId || !me) return set({ mine: unread() })
    const own = await asker.ask('computers.allSessions', { hostId: chosen.hostId })
    if (stopped || mine !== newest.mine) return
    if (!own.ok) return set(({ mine: before }) => ({ mine: { ...before, reading: false, failure: own } }))
    const { sessions, ...about } = own.value
    const rows = sessions.map((session) => fromOwn(session, me))
    set(({ records }) => ({ records: withRecords(records, rows), mine: { value: { ...about, keys: rows.map(({ key }) => key) }, reading: false, failure: null } }))
  }

  /** The list of the computer before goes at once: what is on screen is never another computer's. The one that is chosen already is read anew. */
  function chooseComputer(place: string): void {
    if (place !== get().computer) set({ computer: place, mine: unread(), olderOwn: false, botRuns: false })
    void readMine()
  }

  // ----- what takes long -----

  function takeJobs(jobs: Job[]): void {
    set({ jobs })
    for (const job of jobs) {
      if (job.state === 'running' || job.read || told.has(job.id)) continue
      told.add(job.id)
      ended(job)
    }
  }

  /** What it changed is read anew; what became of it is told on top, unless the place where it was begun is on screen and says so. */
  function ended(job: Job): void {
    if (job.work.kind === 'say') return reader.saidEnded(job)
    if (job.work.kind === 'connect' && showsMine()) void readMine()
    if (job.work.kind === 'connect' && get().inSettings) void settings.readComputers()
    if ((job.work.kind === 'share' || job.work.kind === 'takeOver') && job.state === 'done') void readShown()
    if (saidInDialog(get(), job)) return
    if (endsDialog(get(), job)) set({ dialog: null })
    const words = wordsOf(job, get().workspaces.value ?? [])
    if (isSaidInPlace(job) || !words) return job.state === 'done' ? dismissJob(job.id) : undefined
    tell(words.tone, words.text, job.id, words.prompt)
  }

  /** A computer that did not get connected says why where its “连接” is: the settings list every computer. */
  const isSaidInPlace = (job: Job) => job.state === 'failed' && job.work.kind === 'connect' && (get().inSettings || (showsMine() && get().computer === job.work.place))

  async function readJobs(): Promise<void> {
    const answer = await asker.ask('jobs.list')
    if (!stopped && answer.ok) takeJobs(answer.value)
  }

  /** Begins it and goes on: its button says that it goes on, and what becomes of it is told when it has ended. @returns its job, or null when it was not begun */
  async function begin(work: Work): Promise<Job | null> {
    const answer = await asker.ask('jobs.start', work)
    if (stopped) return null
    if (!answer.ok) {
      tell('danger', work.title ? `「${work.title}」：${answer.text}` : answer.text)
      return null
    }
    takeJobs([...get().jobs.filter(({ id, about, work: { kind } }) => id !== answer.value.id && !(kind === work.kind && about === answer.value.about)), answer.value])
    return answer.value
  }

  function dismissJob(id: string, forget = false): void {
    set(({ jobs }) => ({ jobs: jobs.filter((job) => job.id !== id) }))
    void asker.ask('jobs.dismiss', { id, ...(forget && { forget }) })
  }

  // ----- where this person is -----

  const readShown = () => (showsMine() ? readMine() : showsTeam() ? readTeam() : Promise.resolve())

  function showTab(tab: Tab): void {
    set({ tab, inSettings: false, notShown: {}, inChats: {}, notAdded: {} })
    void readShown()
  }

  /**
   * Something changed at the worker. What is not on screen is read when it is shown. The worker tells of changes as
   * often as every 300 ms: the list and the settings are read anew for them once in three seconds at most. What this
   * person asks for themselves does not come through here, and is asked for at once.
   */
  function hear(change: Change): void {
    if (stopped) return
    if (change.what === 'status') void readStatus()
    if (!isIn()) return
    if (change.what === 'jobs') void readJobs()
    reader.hear(change)
    if (change.what === 'sessions') {
      if (showsTeam()) refreshTeam(statesDueIn())
      else if (showsMine() && change.mine) void readMine()
    }
    if (change.what === 'items' && showsTeam()) refreshTeam(LIST_EVERY)
    if (change.what === 'computers' && showsMine()) void readMine()
    if (change.what === 'agents') refreshOwn()
    if (change.what === 'computers' || change.what === 'sessions') refreshSettings()
  }

  /** `wanted`: the block they are opened for. */
  function openSettings(wanted?: 'members'): void {
    settings.opened(wanted)
    set({ inSettings: true })
  }

  /** Reads where this person was last time, then all that is shown first. */
  async function start(): Promise<void> {
    const { tab, inSettings, open, computer, typed, drafts, opensIn } = await keeper.read()
    if (stopped) return
    set({ tab: tab === 'mine' ? 'mine' : 'team', inSettings: Boolean(inSettings), open: open ?? null, computer: computer ?? null, typed: typed ?? '', drafts: drafts ?? {}, opensIn: opensIn === 'terminal' ? 'terminal' : 'chat' })
    store.watch(() => {
      const now = get()
      if (now.status.value?.me) keeper.save({ tab: now.tab, inSettings: now.inSettings, open: now.open, computer: now.computer, typed: now.typed, drafts: now.drafts, opensIn: now.opensIn })
    })
    const tick = (): void => {
      set({ now: clock.now() })
      if (saysOpen()) refreshOwn()
      clock.later(MINUTE / 2, tick)
    }
    clock.later(MINUTE / 2, tick)
    // The first answer says who one is, whatever is shown; one's own sessions are read after it.
    await readTeam()
    if (showsMine()) await readMine()
    if (get().inSettings && isIn()) await settings.readAll()
    const wasOpen = get().open
    if (wasOpen && isIn()) reader.acts.openSession(wasOpen)
  }

  return asOne({
    // Once stopped, the answers still on their way are dropped here; what was to be done later, the panel's clock calls off.
    start, hear, stop: () => { stopped = true },
    setJoin: (change: Partial<{ server: string; name: string; code: string; connect: boolean }>) => set(({ join }) => ({ join: { ...join, ...change } })),
    join,
    showTab, openSettings: () => openSettings(), closeSettings: () => showTab(get().tab),
    /** The gear opens the settings, and closes them again. */
    toggleSettings: () => (get().inSettings ? showTab(get().tab) : openSettings()),
    /** From the list of everyone: straight to the members. */
    manageMembers: () => openSettings('members'),
    /** For someone whose team has nobody else yet: straight to a code to pass on. */
    inviteColleague(): void {
      openSettings('members')
      void settings.invite('colleague')
    },
    settings,
    openDialog: (dialog: Dialog) => set({ dialog }), closeDialog: () => set({ dialog: null }),
    /** For every session that is opened from now on. */
    openIn: (opensIn: Way) => set({ opensIn }),
    openMenu: (menu: OpenMenu) => set({ menu }), closeMenu: () => set({ menu: null }), copied,
    /** The team's list, narrowed down to this as well, wherever this person is. */
    listOnly(change: Narrowing): void {
      uncoverTeam()
      narrow(change)
    },
    /** Everywhere in the team: no filter is left on. */
    searchTeam(words: string): void {
      uncoverTeam()
      show({ typed: words, search: words, narrowing: {} })
    },
    type, searchNow, clearSearch, clearAll, narrow, showOlder, readTeam: () => readTeam(),
    toggleNarrowing: () => set(({ isNarrowing }) => ({ isNarrowing: !isNarrowing })),
    showAllRunning: () => set({ allRunning: true }),
    /** What came of it is said where it was pressed: the row knows. */
    readMine, chooseComputer, toggleOlderOwn: () => set(({ olderOwn }) => ({ olderOwn: !olderOwn })), toggleBotRuns: () => set(({ botRuns }) => ({ botRuns: !botRuns })),
    begin, dismissJob, forgetAll
  }, reader.acts, createDialogActs({ store, asker, tell, begin, readShown: () => readShown() }))
}

/**
 * What the parts of the panel do, as one thing for the page to call. Spread into one object, a name that two parts
 * use would be the later one's without a word: here it is an error, which every test that opens the panel runs into.
 */
export function asOne<A extends object, B extends object, C extends object>(a: A, b: B, c: C): A & B & C {
  const names = [a, b, c].flatMap((part) => Object.keys(part))
  const twice = names.filter((name, at) => names.indexOf(name) !== at)
  if (twice.length > 0) throw new Error(`Two parts of what the panel does have the same name: ${twice.join(', ')}`)
  return { ...a, ...b, ...c }
}
