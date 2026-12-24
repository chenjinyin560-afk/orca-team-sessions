/**
 * What a press, a key or a change at the worker leads to. A press only asks the worker; what is on screen changes when
 * the worker has answered. An answer that comes after a newer question was asked is dropped.
 */
import type { Answer, Change, Failure, Job, Status, Way, Work } from '../protocol'
import { isUnshared } from '../unshared'
import { createAccountActs } from './accounts/acts'
import type { SendsWith } from './logic/composer'
import type { Asker } from './ask'
import { atLatest, isInTime, LIST_EVERY, onceQuiet, paced, pacer, SEARCH_AFTER, type Clock } from './clock'
import { createComputerActs } from './computers/acts'
import { createCountdown } from './countdown'
import { createDialogActs, endsDialog, saidInDialog } from './dialogs/acts'
import { createFirstActs } from './first-steps/acts'
import { asBefore, createJoiningActs } from './joining/acts'
import { createCopyActs } from './joining/copies'
import type { Keeper } from './kept'
import { missing } from './logic/invitation'
import { wordsOf } from './logic/jobs'
import { isUndelivered } from './logic/outgoing'
import { lookedAt } from './logic/own-computers'
import { FIRST_VIEW } from './logic/own-view'
import { fromServer, keyOf, withRecords } from './logic/records'
import type { OpenMenu } from './menus/entries'
import { watchWhatIsSeen } from './news'
import { createOpening } from './opening'
import { createOwnActs } from './own-acts'
import { createPlaces } from './places'
import { createSettingsActs } from './settings-acts'
import { createQueueActs } from './queue-acts'
import { createReader } from './reader'
import { createAgentDraftActs } from './agent-drafts/acts'
import { createCircleActs } from './session-circle/acts'
import { createSending } from './sending'
import type { Around, Beside, PageId, Shown } from './shell/page'
import { halfIn, PAGES, pageIn, pagesIn } from './shell/pages'
import { createTodoActs } from './shell/todo-acts'
import type { Sight } from './sight'
import { initialState, PAGE, unread, type Dialog, type Narrowing, type Notice, type State, type Store, type Tab } from './store'
import type { UnsentKeeper } from './unsent'

/** What went well goes away by itself. */
const NOTICE_FOR = 8_000
/** For so long nothing of this computer waits for the server when the panel is opened. */
const AT_ONCE = 250
const MINUTE = 60_000
/** What is said once something from a menu was copied: all of it, only the part of it that the panel has, or nothing. */
const COPIED = { all: '已复制', part: '只复制了显示出来的部分，后面没显示的没有复制', none: '没有复制上，再试一次' }

export type Acts = ReturnType<typeof createActs>
/** What every part of the page is drawn from: what is known now, and what can be done. */
export type App = { state: State; acts: Acts }

export function createActs(store: Store, asker: Asker, keeper: Keeper, unsent: UnsentKeeper, clock: Clock, sight: Sight) {
  const { get, set } = store
  /** The newest question of each kind; an answer to an older one comes too late. */
  const newest = { team: 0 }
  /** The jobs whose end this person was told of here. */
  const told = new Set<string>()
  let lastNotice = 0
  /** How long until the list is read anew for what sessions are at: a first change at once, those of the three seconds after it together. */
  const statesDueIn = pacer(clock, LIST_EVERY)
  /** The question about the team's list that is not answered yet. Its answer is waited for while it is the newest: not once no answer counts any more, as for who has left the team. */
  let awaited: number | null = null
  const isReadingTeam = () => awaited === newest.team
  let stopped = false
  /** The session that is open: reading its conversation, and writing into it. */
  const reader = createReader({ store, asker, clock, tell, giveUp: (id) => sending.giveUp(id) })
  const sending = createSending({ store, asker, keeper: unsent, clock, reader, tell, begin, takeJob, readJobs, dismissJob })
  /** What waits to get into it. */
  const queue = createQueueActs({ store, asker, clock, tell, isInSight: sight.isInSight, giveBack: sending.giveBack })

  /** In the team. Who is not, sees neither list, whichever tab they were on: nothing of the team is on screen, and nothing is read anew. */
  const isIn = () => Boolean(get().status.value?.me)
  const shows = (page: Shown) => isIn() && pageIn(get()) === page && !get().inSettings
  const showsTeam = () => shows('sessions') && get().tab === 'team'
  const showsMine = () => shows('sessions') && get().tab === 'mine'
  const settings = createSettingsActs(store, asker, tell, takeStatus)
  /** The settings, if they are on screen, are read anew for a change at the worker as the list is: a first one at once, those right after it together. */
  const refreshSettings = paced(clock, LIST_EVERY, () => {
    if (get().inSettings) void settings.readAll()
  })
  const own = createOwnActs({ store, asker, clock, isStopped: () => stopped, showsMine: () => sight.isInSight() && showsMine() })
  const { readMine } = own.acts
  const computers = createComputerActs({ store, asker, clock, isWanted: () => isIn() && sight.isInSight(), tell, invite: () => settings.invite('self'), readComputers: settings.readComputers })
  const accounts = createAccountActs({ store, asker, clock, isWanted: () => isIn() && sight.isInSight(), tell: (tone, text, way) => tell(tone, text, undefined, undefined, way) })
  const todo = createTodoActs(store, asker, clock)
  const firsts = createFirstActs(store, asker)
  const copies = createCopyActs(store, asker)
  const opening = createOpening({ store, asker, clock, isStopped: () => stopped, takeStatus, takeJobs })
  const around: Around = {
    showPage, openBeside, closeBeside, openSession, handToSession: (handing) => circle.acts.handToSession(handing),
    openPageDialog: (page, name, about) => set({ dialog: { kind: 'page', page, name, about } }),
    closeDialog: () => set({ dialog: null })
  }
  const pages = PAGES.map((page) => page.start({ store, asker, clock, tell, around, isShown: (id) => shows(id) && sight.isInSight() }))
  /** Those that this server has the block for. */
  const pagesNow = () => pagesIn(pages, get())

  // ----- what stands on top -----

  function tell(tone: Notice['tone'], text: string, job?: string, prompt?: string, way?: Notice['way']): void {
    const id = ++lastNotice
    set(({ notices }) => ({ notices: [...notices, { id, tone, text, job, prompt, way }] }))
    if (tone === 'ok') standing.begin(id)
  }

  /** What it tells is told where this person went from it; the job it tells of is kept for that. */
  const takeAway = (id: number) => set(({ notices }) => ({ notices: notices.filter((notice) => notice.id !== id) }))

  /** It was read, or it has been there long enough; the worker need not keep the job it told of any longer. A message that did not arrive stands in its session until its author has decided about it. */
  function forget(id: number): void {
    const gone = get().notices.find((notice) => notice.id === id)
    takeAway(id)
    if (gone?.job) dismissJob(gone.job)
  }

  const standing = createCountdown(clock, NOTICE_FOR, forget)
  let isPointedAt = false
  /** Their time runs only while they can be read, and not while the pointer is over them. */
  const holdNotices = () => standing.hold(isPointedAt || !sight.isInSight())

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
        own.forget()
        reader.forget()
        sending.forget()
        set(({ join, copies: there, now }) => ({ ...initialState(now), status: { value: status, reading: false, failure: null }, join, copies: there }))
      }
      return set(({ join }) => ({ join: asBefore(join, status.before) }))
    }
    if (status.online && before?.me && !before.online) cameBack()
    // The server can do something else than before, as after it was updated: that may be the page that is chosen.
    // Of the first one that is known, whoever opens the panel reads them.
    if (before && String(status.blocks) !== String(before.blocks)) void readPages()
  }

  /** The server is back: what could not be read while it was away is read now, and no longer said to have failed. */
  function cameBack(): void {
    const { team, older, mine, computers } = get()
    const wasAway = (failure: Failure | null) => failure?.kind === 'unreachable'
    void reader.cameBack()
    if (wasAway(older.failure)) set({ older: { reading: false, failure: null } })
    if (wasAway(team.failure) && showsTeam()) void readTeam()
    const isAlone = Object.values(mine).some(({ value }) => value?.isAlone)
    if ((isAlone || [computers, ...Object.values(mine)].some(({ failure }) => wasAway(failure))) && showsMine()) void readMine()
    void readPages()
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
    const { server, name, whose, code, connect } = get().join
    if (missing(get().join).length === 0) await enter(() => asker.ask('team.join', { server, name: whose?.name ?? name, code, ...(whose && { as: whose.id }), connect }))
  }

  /** Whether the login is theirs that a code gives which is somebody's with another name than they gave: see `Status.unsure`. */
  const settleLogin = (isMine: boolean) => enter(() => asker.ask('team.settle', { isMine }))

  async function enter(ask: () => Promise<Answer<Status>>): Promise<void> {
    if (get().join.busy) return
    set(({ join }) => ({ join: { ...join, busy: true, failure: null } }))
    const answer = await ask()
    if (stopped) return
    set(({ join }) => ({ join: { ...join, busy: false, failure: answer.ok ? null : answer, ...(answer.ok && { code: '', pasted: '', whose: null }) } }))
    if (!answer.ok) return
    takeStatus(answer.value)
    if (!answer.value.me) return
    set({ page: 'sessions', tab: 'team', inSettings: false, open: null, opened: null })
    tell('ok', answer.value.connects ? '这是同事共享给你的会话。你自己的在“我的”里，哪些已经共享，那里写着。' : '可以先看同事共享的。以后要共享自己的会话、或者复制同事的会话，再到“我的”里连接这台电脑。')
    await readTeam()
    void firsts.readFirsts()
  }

  // ----- the team's list -----

  /** Reads all the panel shows first, in one answer; `more`: how many sessions it asked for before, when it is asked for more of them. */
  async function readTeam(more?: { before: number }): Promise<void> {
    const mine = awaited = ++newest.team
    const { narrowing, search, limit } = get()
    set(({ team, status }) => ({ team: { ...team, reading: true }, status: { ...status, reading: status.value === null } }))
    const answer = await opening.askForTeam({ ...narrowing, ...(search && { search }), limit }, () => mine === newest.team)
    if (stopped || mine !== newest.team) return
    awaited = null
    set({ isServerSlow: false })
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
    const { people, projects } = team.value
    // A server from before gives those of every agent.
    const [sessions, active] = [team.value.sessions, team.value.active].map((all) => all.filter(({ agent }) => !narrowing.agent || agent.kind === narrowing.agent))
    const excerpts = Object.fromEntries(sessions.flatMap((session) => (session.excerpt ? [[keyOf(session), session.excerpt]] : [])))
    set(({ records }) => ({
      records: withRecords(records, [...sessions, ...active].map(fromServer)), people, projects, older: { reading: false, failure: null },
      team: { value: { listed: sessions.map(keyOf), active: active.map(keyOf), isCut: team.value.sessions.length >= limit, searched: search, narrowed: narrowing, excerpts }, reading: false, failure: null }
    }))
  }

  /** Reads the list anew within so long, however many changes are heard of meanwhile. */
  const refreshTeam: (within: number) => void = atLatest(clock, () => {
    if (!showsTeam()) return
    if (isReadingTeam()) return refreshTeam(300) // one at a time; the answer on its way may be from before the change
    void readTeam()
  })

  function show(change: { typed?: string; search?: string; narrowing?: Narrowing }): void {
    set({ ...change, limit: PAGE, older: { reading: false, failure: null } })
    void readTeam()
  }

  const searchSoon = onceQuiet(clock, SEARCH_AFTER, () => {
    if (get().typed.trim() !== get().search) searchNow()
  })
  /**
   * What is typed is searched for by itself, once the typing stops; Enter does not wait for that, and an emptied box
   * means the whole list again at once. `isComposing`: a word is being put together, as from pinyin, and is none yet.
   */
  function type(typed: string, isComposing = false): void {
    set({ typed })
    searchSoon.callOff()
    if (!typed && get().search) show({ search: '' })
    else if (!isComposing) searchSoon.ask()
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
  const uncoverTeam = () => set({ page: 'sessions', tab: 'team', inSettings: false, dialog: null })

  function showOlder(): void {
    const { limit, older } = get()
    if (older.reading) return
    set({ limit: limit + PAGE, older: { reading: true, failure: null } })
    void readTeam({ before: limit })
  }

  // ----- what takes long -----

  function takeJobs(jobs: Job[]): void {
    sending.heard(jobs)
    set({ jobs })
    for (const job of jobs) {
      if (job.state === 'running' || job.read || told.has(job.id)) continue
      told.add(job.id)
      ended(job)
    }
  }

  /** What it changed is read anew; what became of it is told on top, unless the place where it was begun is on screen and says so. */
  function ended(job: Job): void {
    if (job.work.kind === 'say') {
      // It can have been shared meanwhile: whoever tries again is to see with whom.
      if (job.state === 'failed' && isUnshared(job.work.id)) void readMine()
      return sending.saidEnded(job)
    }
    if (job.work.kind === 'connect' && showsMine()) void readMine()
    if (job.work.kind === 'connect' && get().inSettings) void settings.readComputers()
    if (job.state === 'done') own.shared(job)
    if ((job.work.kind === 'share' || job.work.kind === 'takeOver') && job.state === 'done') void readShown()
    if (saidInDialog(get(), job)) return
    if (endsDialog(get(), job)) set({ dialog: null })
    const words = wordsOf(job, get().workspaces.value ?? [])
    if (isSaidInPlace(job) || !words) return job.state === 'done' ? dismissJob(job.id) : undefined
    tell(words.tone, words.text, job.id, words.prompt)
  }

  /** A computer that did not get connected says why where its “连接” is: the settings list every computer. */
  const isSaidInPlace = (job: Job) => job.state === 'failed' && job.work.kind === 'connect' && (get().inSettings || (showsMine() && lookedAt(get()).some(({ place }) => place === job.about)))

  async function readJobs(): Promise<void> {
    const answer = await asker.ask('jobs.list')
    if (!stopped && answer.ok) takeJobs(answer.value)
  }

  /** Begins it and goes on: its button says that it goes on, and what becomes of it is told when it has ended. @returns whether it was begun; if not, it is told why */
  async function begin(work: Work): Promise<boolean> {
    const answer = await asker.ask('jobs.start', work)
    if (stopped) return false
    if (!answer.ok) {
      tell('danger', work.title ? `「${work.title}」：${answer.text}` : answer.text)
      return false
    }
    takeJob(answer.value)
    return true
  }

  /** What the worker began just now, in the place of an earlier try. */
  function takeJob(job: Job): void {
    takeJobs([...get().jobs.filter(({ id, about, work: { kind } }) => id !== job.id && !(kind === job.work.kind && about === job.about)), job])
  }

  /**
   * This person has read what became of it: it goes, here as at the worker. A message that did not surely arrive stays in
   * its session all the same, as read, until its author has decided about it (`takeBack` in sending.ts).
   */
  function dismissJob(id: string): void {
    set(({ jobs }) => ({ jobs: jobs.flatMap((job) => (job.id !== id ? [job] : isUndelivered(job) ? [{ ...job, read: true }] : [])) }))
    void asker.ask('jobs.dismiss', { id })
  }

  // ----- where this person is -----

  /** The page that is on screen, unless that is 待办 or 会话. */
  const shownPage = () => pagesNow().find(({ id }) => shows(id))
  const readPage = (): Promise<unknown> => {
    const page = shownPage()
    return page ? page.read(halfIn(page, get())) : Promise.resolve()
  }
  const readShown = (): Promise<unknown> => (showsMine() ? readMine() : showsTeam() ? readTeam() : shows('todo') ? readTodo() : readPage())
  /** What there is for 待办, and for the dots on the tabs. */
  const readTodo = (): Promise<unknown> => Promise.all([todo.readWaiting(), circle.read(), agentDrafts.read(), ...pagesNow().map((page) => page.readTodo())])
  /** The same, and the page that is on screen. */
  const readPages = (): Promise<unknown> => Promise.all([readTodo(), readPage()])

  /** What is on screen, read anew because this person asked for it: that is said until it is there. */
  async function refresh(): Promise<void> {
    if (get().refreshing) return
    set({ refreshing: true, notShown: {}, inChats: {}, notAdded: {} })
    agentDrafts.lookAgain()
    await (get().inSettings ? settings.readAll() : readShown())
    set({ refreshing: false })
  }

  /** The one that is on screen already is read anew. */
  function showTab(tab: Tab): void {
    if (tab === get().tab && shows('sessions')) return void refresh()
    set({ page: 'sessions', tab, inSettings: false, beside: [], cameFrom: null, notShown: {}, inChats: {}, notAdded: {} })
    void readShown()
  }

  /** From wherever this person is, to where they were on that page or to one of its halves. The one that is on screen already is read anew. */
  function showPage(page: Shown, half?: string): void {
    if (page === 'sessions') return showTab(half === undefined ? get().tab : half as Tab)
    const one = pages.find(({ id }) => id === page)
    if (shows(page) && (half === undefined || !one || half === halfIn(one, get()))) return void refresh()
    set((now) => ({ page, inSettings: false, beside: shows(page) ? now.beside : [], cameFrom: null, ...(half !== undefined && { halves: { ...now.halves, [page]: half } }) }))
    void readShown()
  }

  /** On the page that it belongs to, whichever page asks for it; `deeper`: over what is open there, on the page that is on screen. From 待办, closing it leads back there. */
  function openBeside(beside: Beside, deeper = false): void {
    if (get().open !== null) reader.acts.closeSession()
    const [isFromTodo, isThere] = [shows('todo'), shows(beside.page) || (deeper && get().beside.length > 0)]
    set((now) => ({ beside: deeper ? [...now.beside, beside] : [beside], page: deeper && now.beside.length > 0 ? now.page : beside.page, inSettings: false, ...(isFromTodo && { cameFrom: 'todo' }) }))
    if (!isThere) void readShown()
  }

  /** Beside the lists that are on screen; from 待办 beside those of 会话, and closing it leads back there. */
  function openSession(key: string): void {
    const isFromTodo = shows('todo')
    reader.acts.openSession(key)
    if (!isFromTodo) return
    set(({ records }) => ({ page: 'sessions', tab: records[key]?.mine ? 'mine' : 'team', cameFrom: 'todo' }))
    void readShown()
  }

  store.watch(() => {
    const { cameFrom, open, beside } = get()
    if (cameFrom && open === null && beside.length === 0) set({ page: cameFrom, cameFrom: null })
  })

  /** Back to what it was opened from. */
  function closeBeside(): void {
    set(({ beside }) => ({ beside: beside.slice(0, -1) }))
  }

  /**
   * Something changed at the worker. What is not on screen is read when it is shown. The worker tells of changes as
   * often as every 300 ms: the list and the settings are read anew for them once in three seconds at most. What this
   * person asks for themselves does not come through here, and is asked for at once. With the panel out of sight nothing
   * is read at all: the item in the status bar is the worker's own, and the rest is read once the panel is seen again.
   */
  function hear(change: Change): void {
    if (stopped || !sight.isInSight()) return
    if (change.what === 'status') void readStatus()
    if (!isIn()) return
    if (change.what === 'jobs') void readJobs()
    if (change.what === 'page') pagesNow().find(({ id }) => id === change.page)?.hear(change)
    circle.hear(change)
    agentDrafts.hear(change)
    reader.hear(change)
    queue.hear(change)
    dialogs.followSharing(change)
    if (change.what === 'sessions') {
      if (showsTeam()) refreshTeam(statesDueIn())
      else if (showsMine() && change.mine) own.readChanged()
      if (change.mine && !showsMine()) todo.readWaitingSoon()
    }
    if (change.what === 'items' && showsTeam()) refreshTeam(LIST_EVERY)
    if (change.what === 'computers' && showsMine()) void readMine()
    if (change.what === 'agents') {
      own.refresh()
      todo.readWaitingHereSoon()
    }
    if (change.what === 'computers' || change.what === 'sessions') refreshSettings()
  }

  /** Back to the page that they lay over. */
  const closeSettings = () => showPage(pageIn(get()))

  /** `wanted`: the block they are opened for. */
  function openSettings(wanted?: 'members' | 'computers'): void {
    settings.opened(wanted)
    set({ inSettings: true })
  }

  /** All that is shown. The first answer says who one is, whatever is shown. What is on this computer waits for no server that is slow, or that nobody gets to, as with a VPN that is off. */
  async function readAll(): Promise<void> {
    const isThere = await isInTime(clock, readTeam(), AT_ONCE)
    if (!isThere && get().status.value === null) await opening.readWho()
    if (showsMine()) await (isThere ? readMine() : own.readMineAtOnce())
    if (isIn()) void readPages()
    accounts.lookAgain()
    copies.readCopies()
    void firsts.readFirsts()
    if (get().inSettings && isIn()) await settings.readAll()
  }

  /** What was typed last, and is written down only once nobody types on for a moment. */
  function keepNow(): void {
    sending.keepNow()
    agentDrafts.keepNow()
  }

  /** The panel is out of sight, or in sight again: then all of it is read, as nothing was meanwhile. */
  function sightChanged(): void {
    holdNotices()
    queue.sightChanged()
    if (!sight.isInSight()) {
      keepNow()
      return reader.acts.lookedAway(true)
    }
    set({ now: clock.now() })
    void readAll()
    // What came meanwhile is read first: a line stands over that then.
    void reader.cameBack().then(() => reader.acts.lookedAway(!sight.isInSight()))
    dialogs.refreshSharing()
  }

  /** Reads where this person was last time, then all that is shown first. */
  async function start(): Promise<void> {
    await sending.read()
    const kept = await keeper.read()
    if (stopped) return
    // What a panel of before kept of how 我的 is looked at says less.
    set({ ...kept, ownView: { ...FIRST_VIEW, ...kept.ownView }, search: (kept.typed ?? '').trim() })
    watchWhatIsSeen(store, sight)
    holdNotices()
    store.watch(() => {
      if (get().status.value?.me) keeper.save(get())
    })
    const tick = (): void => {
      set({ now: clock.now() })
      own.lookAgain()
      accounts.lookAgain()
      clock.later(MINUTE / 2, tick)
    }
    clock.later(MINUTE / 2, tick)
    await readAll()
    const wasOpen = get().open
    if (wasOpen && isIn()) reader.acts.openSession(wasOpen)
  }

  const dialogs = createDialogActs({ store, asker, clock, tell, begin, readShown: async () => { await readShown() } })
  const agentDrafts = createAgentDraftActs({ store, asker, clock, tell, openBeside, closeBeside })
  const circle = createCircleActs({
    store, asker, clock, tell: (tone, text, way) => tell(tone, text, undefined, undefined, way), begin, isInSight: sight.isInSight, openBeside, closeBeside, openSession, readWorkspaces: dialogs.readWorkspaces, readAgents: dialogs.readAgents, writeDraft: sending.writeDraft, giveBack: sending.giveBack
  })
  const { openSession: _, ...reading } = reader.acts
  const acts = asOne({
    // Once stopped, the answers still on their way are dropped here; what was to be done later, the panel's clock calls off.
    start, hear, sightChanged, keepNow,
    stop(): void {
      keepNow()
      stopped = true
    },
    setJoin: (change: Partial<{ server: string; name: string; code: string; connect: boolean }>) => set(({ join }) => ({ join: { ...join, ...change } })),
    join, settleLogin,
    showTab, refresh, openSettings: () => openSettings(), closeSettings,
    /** The gear opens the settings, and closes them again. */
    toggleSettings: () => (get().inSettings ? closeSettings() : openSettings()),
    /** From the list of everyone: straight to the members. */
    manageMembers: () => openSettings('members'),
    /** To where a computer is connected. */
    showComputers: () => openSettings('computers'),
    /** For someone whose team has nobody else yet: straight to a code to pass on. */
    inviteColleague(): void {
      openSettings('members')
      void settings.invite('colleague')
    },
    settings, queue: queue.acts,
    pages, pagesNow, showPage, openSession, openBeside, closeBeside, closeAllBeside: () => set({ beside: [] }),
    /** Of the page that is on screen, by its switch. */
    showHalf: (page: PageId, half: string) => showPage(page, half),
    openPageDialog: around.openPageDialog,
    openDialog: (dialog: Dialog) => set({ dialog }), closeDialog: around.closeDialog,
    /** For every session that is opened from now on. */
    openIn: (opensIn: Way) => set({ opensIn }),
    sendWith: (sendsWith: SendsWith) => set({ sendsWith }),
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
    setListWidth: (listWidth: number | null) => set({ listWidth }),
    toggleAllRunning: () => set(({ allRunning }) => ({ allRunning: !allRunning })),
    /** `name`: that of the group, with the list it is in, as two lists may have groups of one name. */
    toggleGroup: (name: string) => set(({ folded }) => ({ folded: folded.includes(name) ? folded.filter((one) => one !== name) : [...folded, name] })),
    begin, dismissJob, forget, takeAway,
    /** `isOver`: whether the pointer is over them. */
    pointAtNotices(isOver: boolean): void {
      isPointedAt = isOver
      holdNotices()
    }
  }, reading, sending.acts, own.acts, createPlaces(store, clock), dialogs, circle.acts, agentDrafts.acts, accounts.acts, computers, firsts, copies, createJoiningActs(store, asker))
  return acts
}

/**
 * What the parts of the panel do, as one thing for the page to call. Spread into one object, a name that two parts
 * use would be the later one's without a word: here it is an error, which every test that opens the panel runs into, and
 * before that whoever compiles it, as what comes out has none of the names then.
 */
export function asOne<Parts extends object[]>(...parts: Parts): AllOf<Parts> {
  const names = parts.flatMap((part) => Object.keys(part))
  const twice = names.filter((name, at) => names.indexOf(name) !== at)
  if (twice.length > 0) throw new Error(`Two parts of what the panel does have the same name: ${twice.join(', ')}`)
  return Object.assign({}, ...parts)
}
type AllOf<Parts, Before = never> = Parts extends [infer First, ...infer Rest]
  ? [keyof First & Before] extends [never] ? First & AllOf<Rest, Before | keyof First> : { twoPartsHaveTheName: keyof First & Before }
  : unknown
