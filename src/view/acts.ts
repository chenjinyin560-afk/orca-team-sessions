/**
 * What a press, a key or a change at the worker leads to. A press only asks the worker; what is on screen changes when
 * the worker has answered. An answer that comes after a newer question was asked is dropped.
 */
import type { Answer, Change, Delivery, Failure, Filter, Job, Status, TeamView, Work } from '../protocol'
import { isUnshared } from '../unshared'
import type { Asker } from './ask'
import { atLatest, isInTime, LIST_EVERY, onceQuiet, paced, pacer, SEARCH_AFTER, type Clock } from './clock'
import { createComputerActs } from './computers/acts'
import { createCountdown } from './countdown'
import { createDialogActs, endsDialog, saidInDialog } from './dialogs/acts'
import { createFirstActs } from './first-steps/acts'
import { createInOrcaActs } from './in-orca'
import { asBefore, createJoiningActs } from './joining/acts'
import { createCopyActs } from './joining/copies'
import type { Keeper } from './kept'
import { missing } from './logic/invitation'
import { wordsOf } from './logic/jobs'
import { isUndelivered, type Message } from './logic/outgoing'
import { FIRST_VIEW } from './logic/own-view'
import { fromServer, keyOf, withRecords, type Rec } from './logic/records'
import type { OpenMenu } from './menus/entries'
import { watchWhatIsSeen } from './news'
import { createOffServer } from './off-server'
import { createOpening } from './opening'
import { createLeftActs } from './orca-side/acts'
import { createOwnActs } from './own-acts'
import { createPlaces } from './places'
import { createSettingsActs } from './settings/acts'
import { createQueueActs } from './queue-acts'
import { createReader } from './reader'
import { createAgentDraftActs } from './agent-drafts/acts'
import { createCircleActs } from './session-circle/acts'
import { createShelfActs } from './shelves/acts'
import { createSaidHere, whereIn } from './said-here'
import { createSending } from './sending'
import type { Around, Beside, PageId, Shown } from './shell/page'
import { halfIn, PAGES, pageIn, pagesIn } from './shell/pages'
import { keepRightSides } from './shell/right-sides'
import { createTodoActs } from './shell/todo-acts'
import type { Note } from './reports'
import type { Sight } from './sight'
import { initialState, PAGE, unread, type Back, type Dialog, type Narrowing, type Notice, type State, type Store, type Tab, type TeamList } from './store'
import type { UnsentKeeper } from './unsent'
import { createWordsLeft } from './words-left'

/** What went well goes away by itself. */
const NOTICE_FOR = 8_000
/** For so long nothing of this computer waits for the server when the panel is opened. */
const AT_ONCE = 250
const MINUTE = 60_000
/** What is said once something from a menu was copied: all of it, only the part of it that the panel has, or nothing. */
const COPIED = { all: '已复制', part: '只复制了显示出来的部分，后面没显示的没有复制', none: '没有复制上，再试一次' }

export type Acts = ReturnType<typeof createActs>
/** What every part of the page is drawn from: what is known now, and what can be done. */
/** `note`: says that something went wrong, see reports.ts; not there in a test of a part alone. */
export type App = { state: State; acts: Acts; note?: Note }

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
  const moveDraft = (from: string, to: Back) => sending.moveDraft(from, to)
  /** This person's own that are not there any more. */
  const offServer = createOffServer({ store, moveDraft })
  /** What was written into sessions that are not there any more. */
  const wordsLeft = createWordsLeft({ store, asker, tell, moveDraft, keepNow: () => sending.keepNow(), isStoppedHere: offServer.isStoppedHere })
  /** What stands in its box may have been typed this very moment: it is written down before anything else, as nobody gets to that box any more. */
  function tellGone(id: string): void {
    sending.keepNow()
    void wordsLeft.tellGone(id)
  }
  /** The session that is open: reading its conversation, and writing into it. */
  const reader = createReader({ store, asker, clock, tell, tellHere: (...said) => tellHere(...said), tellGone, goesOn: offServer.goesOn })
  const sending = createSending({ store, asker, keeper: unsent, clock, reader, tell, tellHere: (...said) => tellHere(...said), begin, takeJob, readJobs, dismissJob, left: wordsLeft })
  /** What waits to get into it. */
  const queue = createQueueActs({ store, asker, clock, tell, tellHere: (...said) => tellHere(...said), isInSight: sight.isInSight, giveBack: sending.giveBack })

  /** In the team. Who is not, sees neither list, whichever tab they were on: nothing of the team is on screen, and nothing is read anew. */
  const isIn = () => Boolean(get().status.value?.me)
  const shows = (page: Shown) => isIn() && pageIn(get()) === page && !get().inSettings
  const showsTeam = () => shows('sessions') && get().tab === 'team'
  const showsMine = () => shows('sessions') && get().tab === 'mine'
  const settings = createSettingsActs(store, asker, tell, takeStatus)
  /** The settings, if they are on screen, are read anew for a change at the worker as the list is: a first one at once, those right after it together. */
  const lookForBack = paced(clock, LIST_EVERY, wordsLeft.lookForBack)
  const refreshSettings = paced(clock, LIST_EVERY, () => {
    if (get().inSettings) void settings.readAll()
  })
  const own = createOwnActs({ store, asker, clock, isStopped: () => stopped, showsMine: () => sight.isInSight() && showsMine() })
  const { readMine } = own.acts
  const computers = createComputerActs({ store, asker, clock, isWanted: () => isIn() && sight.isInSight(), tell, invite: () => settings.invite('self'), readComputers: settings.readComputers })
  const todo = createTodoActs(store, asker, clock)
  const firsts = createFirstActs(store, asker)
  const copies = createCopyActs(store, asker)
  const opening = createOpening({ store, asker, clock, isStopped: () => stopped, takeStatus, takeJobs })
  const around: Around = {
    showPage, openBeside, closeBeside, openSession, handToSession: (handing) => circle.acts.handToSession(handing),
    openPageDialog: (page, name, about) => set({ dialog: { kind: 'page', page, name, about } }),
    closeDialog: () => set({ dialog: null })
  }
  const pages = PAGES.map((page) => page.start({ store, asker, clock, tell, tellHere: (...said) => tellHere(...said), around, isShown: (id) => shows(id) && sight.isInSight() }))
  /** Those that this server has the block for. */
  const pagesNow = () => pagesIn(pages, get())

  // ----- what stands on top -----

  function tell(tone: Notice['tone'], text: string, job?: string, prompt?: string, way?: Notice['way'], gone?: Notice['gone']): number {
    const id = ++lastNotice
    // The very same words stand there once, however often something is tried; what tells of a job or of a session that is gone, or has words to be copied, is about that one alone.
    const isSame = (one: Notice) => !job && !prompt && !gone && !one.job && !one.prompt && !one.gone && one.tone === tone && one.text === text
    set(({ notices }) => ({ notices: [...notices.filter((one) => !isSame(one)), { id, tone, text, job, prompt, way, gone }] }))
    if (tone === 'ok') standing.begin(id)
    return id
  }

  const halfNow = (): string => {
    const page = pagesNow().find(({ id }) => id === pageIn(get()))
    return page ? halfIn(page, get()) : ''
  }
  /** What is about the page on screen, and goes away with that. */
  const tellHere = createSaidHere(store, () => whereIn(get(), halfNow()), tell)

  /** What it tells is told where this person went from it; the job it tells of is kept for that. */
  const takeAway = (id: number) => set(({ notices }) => ({ notices: notices.filter((notice) => notice.id !== id) }))

  /** It was read, or it has been there long enough; the worker need not keep the job it told of any longer. A message that did not arrive stands in its session until its author has decided about it. */
  function forget(id: number): void {
    const gone = get().notices.find((notice) => notice.id === id)
    takeAway(id)
    if (gone?.job) dismissJob(gone.job)
    if (gone?.gone) sending.giveUp(gone.gone)
  }

  /** What was written into a session that is there again goes in once more; what does not even begin is told of as before. */
  async function sendBack(id: number, words: Message[]): Promise<void> {
    const gone = get().notices.find((notice) => notice.id === id)?.gone
    if (!gone?.back) return
    takeAway(id)
    openHere(gone.back.id) // the words go in from here, and stand here until they are there
    await sending.sendBack(words, gone.back)
    await wordsLeft.tellIfGone(gone.id)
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
    wordsLeft.look()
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
    set({ page: 'sessions', tab: firstTab(answer.value), inSettings: false, open: null, opened: null })
    tellHere('ok', answer.value.connects ? '这是你自己的会话。同事共享的，和你共享出去的，在“团队”里。' : '可以先看同事共享的。以后要共享自己的会话、或者接管同事的会话，再到“我的”里连接这台电脑。')
    await Promise.all([readTeam(), showsMine() && readMine()])
    void firsts.readFirsts()
  }

  /** Where 会话 begins for whoever has not been there: who connected no computer has nothing in 我的. */
  const firstTab = ({ connects }: Status): Tab => (connects ? 'mine' : 'team')

  // ----- the team's list -----

  /** Reads all the panel shows first, in one answer; `more`: how many sessions it asked for before, when it is asked for more of them. */
  async function readTeam(more?: { before: number }): Promise<void> {
    const mine = awaited = ++newest.team
    const asked = teamNow()
    set(({ team, status }) => ({ team: { ...team, reading: true }, status: { ...status, reading: status.value === null } }))
    const answer = await opening.askForTeam(filterOf(asked), () => mine === newest.team)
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
    const { value: before, isLast } = get().team
    const { recs, list } = listIn(team.value, asked)
    set(({ records }) => ({ records: withRecords(records, recs), people: team.value.people, projects: team.value.projects, older: { reading: false, failure: null }, team: { value: list, reading: false, failure: null } }))
    if (before && !isLast) wordsLeft.lookForUnlisted([...before.listed, ...before.active, ...before.shelved], recs.map(({ key }) => key))
  }

  type AskedOfTeam = Pick<State, 'narrowing' | 'search' | 'limit'>
  const teamNow = (): AskedOfTeam => {
    const { narrowing, search, limit } = get()
    return { narrowing, search, limit }
  }
  const filterOf = ({ narrowing, search, limit }: AskedOfTeam): Filter => ({ ...narrowing, ...(search && { search }), limit })
  /** What the server gave for that, as the list has it. */
  function listIn(team: TeamView, { narrowing, search, limit }: AskedOfTeam): { recs: Rec[]; list: TeamList } {
    // A server from before gives those of every agent.
    const [sessions, active, shelved] = [team.sessions, team.active, team.shelved ?? []].map((all) => all.filter(({ agent }) => !narrowing.agent || agent.kind === narrowing.agent))
    const excerpts = Object.fromEntries(sessions.flatMap((session) => (session.excerpt ? [[keyOf(session), session.excerpt]] : [])))
    return {
      recs: [...sessions, ...active, ...shelved].map(fromServer),
      list: { listed: sessions.map(keyOf), active: active.map(keyOf), isCut: team.sessions.length >= limit, searched: search, narrowed: narrowing, excerpts, shelves: team.shelves ?? null, shelved: shelved.map(keyOf) }
    }
  }

  /**
   * The lists as they were the last time that the panel was open, and the session that was open: there before the server has
   * said anything. All of it is read anew meanwhile, as if nothing was there.
   */
  async function showLast(): Promise<void> {
    const asked = teamNow()
    const [first, computers] = await Promise.all([asker.last('panel.open', { filter: filterOf(asked) }), asker.last('computers.list')])
    if (stopped || (!first && !computers)) return
    if (get().status.value === null) await opening.readWho()
    if (stopped || !isIn()) return
    const team = first?.team
    if (team?.ok && get().team.value === null && get().narrowing === asked.narrowing && get().search === asked.search) {
      const { recs, list } = listIn(team.value, asked)
      set((now) => ({
        records: withRecords(withRecords(now.records, recs), Object.values(now.records)), people: now.people.length > 0 ? now.people : team.value.people, projects: now.projects.length > 0 ? now.projects : team.value.projects,
        team: { ...now.team, value: list, isLast: true }
      }))
    }
    await own.showLast()
    openAgain()
  }
  /** The session that was open when the panel was closed. */
  function openAgain(): void {
    const { open, opened } = get()
    if (open && !opened && isIn()) reader.acts.openSession(open)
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
  const clearAll = () => show({ typed: '', search: '', narrowing: {} })

  /** Requests carry JSON, which has no undefined: a filter that is not set is left out. */
  function narrow(change: Narrowing): void {
    const narrowing = Object.fromEntries(Object.entries({ ...get().narrowing, ...change }).filter(([, value]) => value))
    show({ narrowing })
  }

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
      const end = [job.id, job.state, job.work.kind === 'say' && (job.result as Delivery | undefined)?.outcome].join(' ') // of a message of which nobody knew, it can be heard later that it arrived, or did not
      if (job.state === 'running' || job.read || told.has(end)) continue
      told.add(end)
      ended(job)
    }
    reader.lookFor()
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
  const isSaidInPlace = (job: Job) => job.state === 'failed' && job.work.kind === 'connect' && (get().inSettings || (showsMine() && Boolean(get().computers.value?.some(({ place }) => place === job.about))))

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
  const readPage = (isAsked = false): Promise<unknown> => {
    const page = shownPage()
    return page ? page.read(halfIn(page, get()), isAsked) : Promise.resolve()
  }
  /** `isAsked`: this person pressed 刷新. */
  const readShown = (isAsked = false): Promise<unknown> => (showsMine() ? readMine() : showsTeam() ? readTeam() : shows('todo') ? readTodo() : readPage(isAsked))
  /** What there is for 待办, and for the dots on the tabs. */
  const readTodo = (): Promise<unknown> => Promise.all([todo.readWaiting(), circle.read(), agentDrafts.read(), ...pagesNow().map((page) => page.readTodo())])
  /** The same, and the page that is on screen. */
  const readPages = (): Promise<unknown> => Promise.all([readTodo(), readPage()])

  /** What is on screen, read anew because this person asked for it: that is said until it is there. */
  async function refresh(): Promise<void> {
    if (get().refreshing) return
    set({ refreshing: true, notShown: {}, inChats: {} })
    agentDrafts.lookAgain()
    await (get().inSettings ? Promise.all([settings.readAll(), readSettingsOfPages()]) : readShown(true))
    set({ refreshing: false })
  }

  /** What is on screen could not be drawn: it is as for somebody who comes there for the first time, and read anew. `isAll`: not even that much could be drawn, and one is on 会话. */
  async function reopen(isAll = false): Promise<void> {
    const page = isAll ? undefined : shownPage()
    page?.forget()
    if (get().open !== null) reader.acts.closeSession()
    set(({ halves, page: shown }) => ({
      beside: [], cameFrom: null, menu: null, scrolled: {}, ...(isAll && { page: 'sessions', halves: {}, dialog: null, inSettings: false, listWidth: null }), ...(page && { halves: { ...halves, [page.id]: undefined } }),
      ...((isAll || shown === 'sessions') && { typed: '', search: '', narrowing: {}, limit: PAGE, allRunning: false, shelfField: null, ownView: FIRST_VIEW })
    }))
    await readShown(true)
  }

  /** The one that is on screen already is read anew. */
  function showTab(tab: Tab): void {
    if (tab === get().tab && shows('sessions')) return void refresh()
    set({ page: 'sessions', tab, inSettings: false, cameFrom: null, notShown: {}, inChats: {} })
    void readShown()
  }

  /** From wherever this person is, to where they were on that page or to one of its halves. The one that is on screen already is read anew. */
  function showPage(page: Shown, half?: string): void {
    if (page === 'sessions') return showTab(half === undefined ? get().tab : half as Tab)
    const one = pages.find(({ id }) => id === page)
    if (one?.settings && one.settings.half === half) return openSettings(one.id)
    if (shows(page) && (half === undefined || !one || half === halfIn(one, get()))) return void refresh()
    set((now) => ({ page, inSettings: false, cameFrom: null, ...(half !== undefined && { halves: { ...now.halves, [page]: half } }) }))
    void readShown()
  }

  /** On the page that it belongs to, whichever page asks for it; `deeper`: over what is open there, on the page that is on screen. From 待办, closing it leads back there. */
  function openBeside(beside: Beside, deeper = false): void {
    const isDeeper = deeper && get().beside.length > 0
    const page = isDeeper ? undefined : pages.find(({ id }) => id === beside.page)
    const half = page?.halfOf?.(beside.kind)
    const [isFromTodo, isThere] = [shows('todo'), isDeeper || (shows(beside.page) && (half === undefined || half === halfIn(page!, get())))]
    const cameFrom = isFromTodo ? 'todo' : isThere ? get().cameFrom : null
    // To its page first: what is open on the right now stays with the page that is left. On the way nothing is open, which leads nowhere.
    set(({ halves }) => ({ cameFrom: null, inSettings: false, ...(!isDeeper && { page: beside.page }), ...(half !== undefined && { halves: { ...halves, [beside.page]: half } }) }))
    if (get().open !== null) reader.acts.closeSession()
    set((now) => ({ beside: isDeeper ? [...now.beside, beside] : [beside], cameFrom }))
    if (!isThere) void readShown()
  }

  /** Every press on a session comes through here, whatever it stands on. */
  function openSession(key: string): void {
    inOrca.openSession(key)
  }

  /** Beside the list that is on screen, 待办 as well: what Orca cannot open from here, and what this person wrote here into a session and is nowhere else. `isToWrite`: the cursor is in its box, also when it is open already. */
  function openHere(key: string, isToWrite = false): void {
    reader.acts.openSession(key)
    if (isToWrite) reader.change({ toBox: (get().opened?.toBox ?? 0) + 1 })
  }

  // Before the next one, which goes to another page as soon as something is closed: that was closed on this one.
  keepRightSides({ store, pages, closeSession: () => reader.acts.closeSession(), openSession: (key) => reader.acts.openSession(key) })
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
    if (change.what === 'page' && change.about === 'following' && showsMine()) void own.readFollowing()
    circle.hear(change)
    agentDrafts.hear(change)
    left.hear(change)
    reader.hear(change)
    queue.hear(change)
    dialogs.followSharing(change)
    if (change.what === 'sessions') {
      lookForBack()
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

  /** Back to the page that they lay over: what changed there meanwhile is read now. */
  function closeSettings(): void {
    set({ inSettings: false })
    void readShown()
  }

  /** `wanted`: the block they are opened for; that of a page has its name. */
  function openSettings(wanted?: 'members' | 'computers' | PageId): void {
    settings.opened(wanted)
    set({ inSettings: true })
    void readSettingsOfPages()
  }
  const readSettingsOfPages = (): Promise<unknown> => Promise.all(pagesNow().map((page) => page.settings?.read()))

  /** All that is shown. The first answer says who one is, whatever is shown. What is on this computer waits for no server that is slow, or that nobody gets to, as with a VPN that is off. */
  async function readAll(): Promise<void> {
    await readRest(await readFirst())
  }

  /** Who one is and what the team has, or only the first while the server is slow. @returns whether all of it is there */
  async function readFirst(): Promise<boolean> {
    const isThere = await isInTime(clock, readTeam(), AT_ONCE)
    if (!isThere && get().status.value === null) await opening.readWho()
    return isThere
  }

  async function readRest(isThere: boolean): Promise<void> {
    if (showsMine()) await (isThere ? readMine() : own.readMineAtOnce())
    if (isIn()) {
      void readPages()
      wordsLeft.look()
    }
    copies.readCopies()
    void firsts.readFirsts()
    if (get().inSettings && isIn()) await Promise.all([settings.readAll(), readSettingsOfPages()])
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
    // A panel of before kept other things of how 我的 is looked at.
    const { words, open, folded } = { ...FIRST_VIEW, ...kept.ownView }
    set({ ...kept, ownView: { words, open: open ?? [], folded }, search: (kept.typed ?? '').trim() })
    watchWhatIsSeen(store, sight)
    holdNotices()
    store.watch(() => {
      if (get().status.value?.me) keeper.save(get())
    })
    const tick = (): void => {
      set({ now: clock.now() })
      own.lookAgain()
      clock.later(MINUTE / 2, tick)
    }
    clock.later(MINUTE / 2, tick)
    void showLast()
    const isThere = await readFirst()
    const status = get().status.value
    if (kept.tab === undefined && status?.me) set({ tab: firstTab(status) })
    await readRest(isThere)
    openAgain()
  }

  const dialogs = createDialogActs({ store, asker, clock, tell, begin, offServer, tellOfWords: wordsLeft.tellOfWords, readShown: async () => { await readShown() } })
  const agentDrafts = createAgentDraftActs({ store, asker, clock, tell, openBeside, closeBeside })
  const circle = createCircleActs({ store, asker, clock, tell, tellHere, openBeside, closeBeside, openSession })
  const left = createLeftActs({ store, asker })
  const shelves = createShelfActs({ store, asker, tell, refresh: () => refreshTeam(0) })
  const inOrca = createInOrcaActs({ store, asker, clock, tell, openHere, closeHere: () => reader.acts.closeSession() })
  const { openSession: _, ...reading } = reader.acts
  const acts = asOne({
    // Once stopped, the answers still on their way are dropped here; what was to be done later, the panel's clock calls off.
    start, hear, sightChanged, keepNow,
    stop: () => { stopped = true },
    setJoin: (change: Partial<{ server: string; name: string; code: string; connect: boolean }>) => set(({ join }) => ({ join: { ...join, ...change } })),
    join, settleLogin,
    showTab, refresh, reopen, openSettings: () => openSettings(), closeSettings,
    /** The gear opens the settings, and closes them again. */
    toggleSettings: () => (get().inSettings ? closeSettings() : openSettings()),
    /** To where a computer is connected. */
    showComputers: () => openSettings('computers'),
    /** For someone whose team has nobody else yet: straight to a code to pass on. */
    inviteColleague(): void {
      openSettings('members')
      void settings.invite('colleague')
    },
    settings, queue: queue.acts,
    pages, pagesNow, showPage, openHere, openBeside, closeBeside, closeAllBeside: () => set({ beside: [] }),
    /** All that is open on the right: where the panel is narrow, the lists are there again. */
    closeRight(): void {
      if (get().open !== null) reader.acts.closeSession()
      set({ beside: [] })
    },
    /** Of the page that is on screen, by its switch. */
    showHalf: (page: PageId, half: string) => showPage(page, half),
    openPageDialog: around.openPageDialog,
    openDialog: (dialog: Dialog) => set({ dialog }), closeDialog: around.closeDialog,
    openMenu: (menu: OpenMenu) => set({ menu }), closeMenu: () => set({ menu: null }), copied,
    type, searchNow, clearAll, narrow, showOlder, readTeam: () => readTeam(),
    setListWidth: (listWidth: number | null) => set({ listWidth }),
    toggleAllRunning: () => set(({ allRunning }) => ({ allRunning: !allRunning })),
    begin, dismissJob, forget, takeAway, sendBack,
    /** `isOver`: whether the pointer is over them. */
    pointAtNotices(isOver: boolean): void {
      isPointedAt = isOver
      holdNotices()
    }
  }, reading, sending.acts, own.acts, createPlaces(store, clock), dialogs, inOrca, circle.acts, agentDrafts.acts, left.acts, shelves, computers, firsts, copies, createJoiningActs(store, asker))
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
