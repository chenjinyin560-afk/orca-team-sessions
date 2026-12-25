/** This person's computers as Orca sees them, and what Orca itself has to do there. */
import { hostname } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { connectCommand, connectScript } from '../host/connect-command.mjs'
import { whyNotPrivately } from '../host/seen-by.mjs'
import { AgentModels } from './agent-models'
import { CLAUDE, goesOnAsItIs, goesOnByName, goesOnInChat, isClaude, sourceOf } from './agents'
import { orcaName } from './cli/orca-name'
import { Copies } from './copies'
import { toldHere } from './feishu/project/subs'
import { HandOffs } from './hand-offs'
import { installedAgents } from './installed-agents'
import { ORCA, OrcaChats } from './orca-chats'
import { ELSEWHERE, type OrcaSession, type OrcaSessions } from './orca-sessions'
import { type Told, spaceOf, workspaceOf } from './in-workspace'
import { isForNobody, joined, type FileSession, type FromBefore, type FromProgram, type Known } from './own-list'
import { canMove } from '../host/moved-copy.mjs'
import { logged, wentWrong } from '../host/reports/why.mjs'
import { MovesOn } from './moves-on'
import { NewPlaces } from './new-places'
import { withNoWay } from './no-way'
import { isNewPlace } from './place-ids'
import { around, describePlace, folderOf, isOnWindows, nameOfFolder, placeOf, projectOf } from './places'
import type { Asking, Computer, Counted, InChat, InOrca, InstalledAgent, ListedSession, Model, OwnList, OwnSession, Session, SessionState, TakenOver, Work, WorkspaceChoice } from './protocol'
import { wordsFor } from './session-files'
import { isPlainId, lineForSh } from './session-line'
import { aboutComputers } from './own-computers/about'
import { intoWsl, throughTerminal } from './own-computers/connecting'
import type { ConnectStep } from './own-computers/protocol'
import { asSeenHere, distributionOf, isWsl, placeToTell } from './own-computers/wsl'
import { Rewound, type Split } from './rewound'
import { CANNOT_ADD_THERE, NoWayInError, type SessionOpener, type Whereabouts } from './session-opener'
import { nameOfWorkspace } from './session-starter'
import type { Team } from './team'
import { unsharedId, unsharedIn } from './unshared'
import { until } from './until'
import { addedWords, asTheyAreHere, composerOf, unreachableOf, withAgent } from './worker/writing'

const CONNECT_LIMIT = 40_000
/** For so long the server is waited for where this computer can do without it. */
const PATIENCE = 6_000
/** And for so long where something is to be on screen at once, and is read again after that. */
const SOON = 200
/** What is asked for within so long, is asked for together. */
const AT_ONCE = 20
/** The server waits 50 s for the whole of it. */
const OPEN_LIMIT = 35_000

/** Older servers leave out the last two. */
type HostInfo = { id: string; name: string; place: string; online: boolean; usedBy?: string | null; outdated?: boolean; joinedAt?: number | null }
type Workspace = { id: string; name: string; project: string; branch: string; place: string; folder: string }
/** What is to be gone on with. Of one that only this computer has, less is known than the server says of the others. */
/** Before anything is opened: `place` is the copy, and null where an agent begins anew, whose session has no name yet. What it throws is why nothing is opened. */
export type Begins = (place: { session: InOrca; hostId: string } | null) => Promise<void>
export type Copied = Pick<Session, 'id' | 'agent' | 'updatedAt' | 'project' | 'mine' | 'hostId' | 'sourceId'>
/** Where a session is to go on: a workspace, the computer it is on, and both in words. */
export type Target = { workspace: Workspace; hostId: string; where: string }
/** A workspace with a folder in it; `way`: from its own folder to that one; null for one that has it not in it, where a terminal goes there first. */
type Around = { id: string; way: string | null }
/** See `#own`. */
type Own = { state: SessionState; cwd: string; isOnWindows: boolean; isGone: boolean; workspace?: Around; there: string[]; usable: string[] }

/** Orca opened the session, so no other Orca should do it again. The server knows the code. */
export class NotReadyError extends Error {
  readonly code = 'not_ready'
}

export class Computers {
  readonly #orca: OrcaWorkerApi
  readonly #team: Team
  readonly #orcaSessions: OrcaSessions
  readonly #handOffs: HandOffs
  readonly #copies: Copies
  readonly #newPlaces: NewPlaces
  readonly #opener: SessionOpener
  readonly #movesOn: MovesOn
  readonly #chats: OrcaChats
  readonly #models: AgentModels
  /** What of this computer's sessions is in 我的. */
  readonly rewound: Rewound
  /** What a server had of this person's when it said that last, and by which login: whoever is in another team by now is shown nothing of it. */
  #onServer: { link: Team['link']; sessions: Session[] } | null = null
  #asking: Promise<Session[]> | null = null

  constructor(orca: OrcaWorkerApi, team: Team, orcaSessions: OrcaSessions, opener: SessionOpener) {
    this.#orca = orca
    this.#team = team
    this.#orcaSessions = orcaSessions
    this.#opener = opener
    this.#movesOn = new MovesOn({ orca, team, opener })
    this.#handOffs = new HandOffs(orca, team)
    this.#copies = new Copies(team, opener, this.#handOffs)
    this.#newPlaces = new NewPlaces(orca)
    this.#chats = new OrcaChats(ORCA, orca.log)
    this.#models = new AgentModels(orca.log)
    this.rewound = new Rewound({ chats: this.#chats, held: () => this.#held(), tell: () => team.tell({ what: 'agents' }) })
  }

  /** Of this person's sessions that no server has, those that somebody in Feishu is answered by, and that an iteration is told to. */
  async #held(): Promise<string[]> {
    const both: string[][] = await Promise.all([this.#team.link.call('GET', '/api/feishu/bot/here'), toldHere(this.#orca)])
    return both.flat()
  }

  /**
   * This one, those that Orca reaches or that were connected once, and others that have an Orca of this person's of their
   * own, open or not. Those that were connected are listed without a workspace, too: they keep their system account until
   * they are disconnected.
   */
  async list(): Promise<Computer[]> {
    const [hosts, workspaces, about] = await Promise.all([this.#hosts(), this.#workspaces(), aboutComputers(this.#team)])
    const others = hosts.filter(({ id }) => id !== this.#team.hostId)
    /** What its owner calls it, and its own name beside that; and when it was there last. */
    const known = (id: string | null, name: string): Pick<Computer, 'name' | 'ownName' | 'seenAt'> => {
      const { givenName = null, seenAt = null } = about.get(id ?? '') ?? {}
      return { name: givenName ?? name, ...(givenName && { ownName: name }), ...(seenAt && { seenAt }) }
    }
    const places = new Set([...workspaces, ...others].map(({ place }) => place).filter((place) => place !== 'local'))
    const reached = [...places].map((place) => {
      const host = hostAt(place, others)
      const projects = workspaces.filter((one) => one.place === place).map(({ project }) => project)
      const needsFolder = projects.length === 0 && !isWsl(place)
      return {
        place, hostId: host?.id ?? null, ...known(host?.id ?? null, host?.name ?? describePlace(place, projects)), online: host?.online ?? false, usedBy: host?.usedBy ?? null,
        outdated: Boolean(host?.online && host.outdated), ...(needsFolder && { needsFolder })
      }
    })
    // A place that was connected twice is in the list already: of what is left of it, only one that is connected counts.
    const elsewhere = others.filter(({ id, place, online }) => (online || place === 'local') && !reached.some(({ hostId }) => hostId === id))
      .map(({ id, name, online, usedBy = null, joinedAt }) => ({ place: `other:${id}`, hostId: id, ...known(id, name), online, usedBy, ...(joinedAt && { joinedAt }) }))
    return [this.thisOne(known(this.#team.hostId, hostname())), ...reached, ...elsewhere]
  }

  /** `known`: what its owner calls it, where the server was asked for that. */
  thisOne(known: Pick<Computer, 'name' | 'ownName' | 'seenAt'> = { name: hostname() }): Computer {
    const { hostId, isHostOnline: online, readsHere } = this.#team
    return { place: 'local', hostId, ...known, name: `${known.name}（这台）`, online, ...(!online && readsHere && hostId && { reads: true as const }) }
  }

  /** For what this computer can do by itself: it neither fails with the server nor waits long for it. */
  #ifThere<T>(asked: Promise<T>, otherwise: () => T, patience = PATIENCE): Promise<T> {
    return Promise.race([asked.catch(otherwise), sleep(patience, undefined, { ref: false }).then(otherwise)])
  }

  /** Starts the host program on a computer that Orca reaches over SSH or WSL; in the place of an older one, if that runs. `at`: called with each step that is reached. */
  async connect(place: string, at: (step: ConnectStep) => void = () => {}): Promise<void> {
    if (place === 'local') return this.#connectHere()
    const workspace = (await this.#workspaces()).find((one) => one.place === place)
    if (!workspace && !isWsl(place)) throw new Error('在你的 Orca 里，要连接的那台电脑没有打开的工作区。先打开它的一个工作区，再试一次')
    const [{ code }, orca] = await Promise.all([this.#team.link.call('POST', '/api/host-codes'), orcaName(this.#orca)])
    const isThere = async () => {
      const host = hostAt(place, await this.#hosts())
      return host?.online && !host.outdated
    }
    const [{ server }, told] = [this.#team.status, placeToTell(place)]
    const why = await (workspace
      ? throughTerminal(this.#orca, workspace.id, { command: connectCommand(server, code, told, undefined, orca), isThere, at })
      : intoWsl(distributionOf(place), { script: connectScript(server, code, told, undefined, orca), isThere, at }))
    if (why === null) return
    const isOldOneThere = hostAt(place, await this.#hosts())?.online
    if (isOldOneThere) throw new Error(`没有更新成功，${why || '原因在刚打开的终端里'}。原来的程序还在运行，不影响使用`)
    throw new Error(why || '没有连上，原因在刚打开的终端里')
  }

  /** This computer, for someone who joined without connecting it: its sessions are read from now on. */
  async #connectHere(): Promise<void> {
    await this.#team.connectHere()
    const connected = await until(CONNECT_LIMIT, async () => this.#team.isHostOnline || this.#team.status.problem !== '')
    const { problem } = this.#team.status
    if (problem) throw new Error(problem)
    if (!connected) throw new Error('这台电脑还没有连上团队服务器。连上以后会自己出现在“我的电脑”里；一直没有的话，重新打开 Orca')
  }

  /** Ends the program there and its login; what it already uploaded stays. */
  async disconnect(hostId: string): Promise<void> {
    await this.#team.link.call('DELETE', `/api/hosts/${hostId}`)
  }

  /** Those of every agent: what the program there has read, and as far as Orca lists them, which it does for the computer it runs on. `soon`: of this computer, without waiting for a server that takes its time, which `isAlone` says then. */
  async allSessions(hostId: string, { soon = false } = {}): Promise<OwnList> {
    const isHere = hostId === this.#team.hostId
    const about: { isAlone?: true } = {}
    const without = () => { about.isAlone = true }
    const [{ sessions: files, agents, others, workspaces, alsoHere, isOld, allSince }, rowsOf, { orca, sessions }] = await Promise.all([
      this.#listed(hostId), this.rows(hostId, { mayBeAway: isHere, patience: soon ? SOON : PATIENCE, without }), isHere ? this.#orcaSessions.list() : ELSEWHERE
    ])
    const ends = [allSince, orca.kind === 'listed' && orca.more ? endOf(sessions) : undefined].filter((end) => end !== undefined)
    const rows = rowsOf({ files, untold: [], workspaces, alsoHere }, sessions)
    return { sessions: isHere ? await withNoWay(await this.rewound.without(rows, soon ? SOON : undefined)) : rows, agents, others, orca, ...(isOld && { isOld }), ...about, ...(ends.length > 0 && { allSince: Math.max(...ends) }) }
  }

  /**
   * Makes the rows for a computer's sessions, of what the program there lists and what Orca does, as they are shared now.
   * `workspaces`: what the program there says of those of its own Orca, which this one knows nothing of. The program of any
   * other computer gives its owner the sessions that are not shared if it says their folders, and the server passes them on.
   * `mayBeAway`: without the server, for which it is waited so long (`patience`), they are as it said last; `without` hears of that.
   */
  async rows(hostId: string, { mayBeAway = false, patience = PATIENCE, without = () => {} } = {}): Promise<(from: Pick<Known, 'files' | 'untold'> & Pick<FromProgram, 'workspaces' | 'alsoHere'>, inOrca: OrcaSession[]) => (ListedSession & Split)[]> {
    const isHere = hostId === this.#team.hostId
    const [known, hosts, ours] = await Promise.all([this.#shared(mayBeAway, patience, without), mayBeAway ? this.#ifThere(this.#hosts(), () => [], patience) : this.#hosts().catch(() => []), this.#workspaces().catch(() => undefined)])
    const place = isHere ? 'local' : hosts.find(({ id }) => id === hostId)?.place
    const isReached = isHere || (place !== undefined && place !== 'local')
    const passesOn = Boolean(this.#team.status.blocks?.includes('own'))
    const reached = this.#reachedOf(hosts)
    return ({ workspaces: told, alsoHere, ...from }, inOrca) => {
      const there: Told[] | undefined = isReached ? ours?.filter((one) => one.place === place) : told
      const withSharing = (session: FileSession) => known.withSharing(session, isReached && !isHere)
      return joined({ hostId, ...from, ...known, withSharing }, inOrca).map(({ folder, ...one }) => {
        const at = [{ folder, workspaceId: one.workspaceId }, there, isReached ? ours : told] as const
        const [workspace, space] = [workspaceOf(...at), spaceOf(...at)]
        // What a program ran by itself goes by no computer, as nobody shares it; it was read there all the same.
        const isRead = one.hostId === hostId || (one.hostId === null && one.byProgram === true)
        const isGiven = isRead && (isHere || (passesOn && folder !== undefined))
        // The server has one of this name from another computer: this is a copy that went on by itself, and not what colleagues see.
        const from = one.sharedId === null ? undefined : known.shared.find(({ id }) => id === one.sharedId)?.hostId
        const isCopy = isRead && Boolean(from && alsoHere) && ![hostId, ...alsoHere!].includes(from!)
        return {
          ...one, ...(isCopy && NOT_SHARED), here: one.hostId !== null && reached.has(one.hostId), ...(workspace !== undefined && { workspace }), ...(space && { space }),
          ...(isRead && (one.sharedId === null || isCopy) && { onlyOn: hostId }),
          ...(isGiven && { ownId: unsharedId({ hostId: isHere ? null : hostId, sourceId: one.id }) })
        }
      })
    }
  }

  /** What the program on a computer has read. One from before there were other agents than Claude lists its sessions without a word more; one from after that says how it went with Codex's alone. */
  async #listed(hostId: string): Promise<FromProgram> {
    const answer = await this.#team.ask(hostId, 'sessions.list', { everyAgent: true }) as FromProgram | FromBefore | FileSession[]
    if (Array.isArray(answer)) return { sessions: answer, agents: [CLAUDE.kind], others: {}, isOld: true, allSince: endOf(answer) }
    return 'others' in answer ? answer : { ...answer, others: { codex: answer.codex }, isOld: true }
  }

  /** What the server calls this person's computers, by the place where this Orca has them. */
  async hostIds(): Promise<Map<string, string>> {
    const hosts = await this.#ifThere(this.#hosts(), () => [])
    const ids = new Map([...new Set(hosts.map(({ place }) => place))].filter((place) => place !== 'local').map((place) => [place, hostAt(place, hosts)!]))
    // One that is not connected now cannot be asked for the way to a session there.
    const found = [...ids].filter(([, { online }]) => online).map(([place, { id }]) => [place, id] as [string, string])
    return new Map(this.#team.hostId ? [...found, ['local', this.#team.hostId]] : found)
  }

  /** What the server calls the computer at a place. */
  async hostIdAt(place: string): Promise<string> {
    const hostId = place === 'local' ? this.#team.hostId : (await this.list()).find((one) => one.place === place)?.hostId
    if (!hostId) throw new Error('这台电脑还没有连接，先到“设置和成员 → 我的电脑”里点“连接”')
    return hostId
  }

  /** This person's sessions on the server, and how to add to one from their files how it is shared. `isFar`: see `composerOf`. */
  async #shared(mayBeAway = false, patience = PATIENCE, without = () => {}): Promise<{ shared: Session[]; withSharing(session: FileSession, isFar?: boolean): OwnSession }> {
    const asked = this.#askForShared()
    const told = await (mayBeAway ? this.#ifThere(asked, () => { without(); return this.#saidLast() }, patience) : asked)
    const shared = await asTheyAreHere(this.#team, told)
    const known = new Map(shared.map((session) => [session.id, session]))
    // Computers do not hear of these any more, and nothing brings them up to date: the session itself is what is on its computer.
    const stored = new Map(shared.filter(isForNobody).map(({ sourceId, id }) => [sourceId, id]))
    const unreachable = await unreachableOf(this.#team, shared)
    const withSharing = (session: FileSession, isFar = false): OwnSession => {
      const onServer = known.get(session.sharedId ?? '')
      const left = session.sharedId === null ? stored.get(session.id) : undefined
      const { role, grants, envMissing, doing } = onServer ?? {} // a computer says that a session waits, and not what for
      const visibility = onServer && !isForNobody(onServer) ? onServer.visibility : 'private'
      const { agent } = sourceOf(session.id)
      return {
        ...session, visibility, role, grants, envMissing, doing, ...(onServer && { branch: onServer.branch }), ...(left && { stored: left }),
        composer: composerOf({ ...session, agent, mine: true, canEdit: true, isBefore: this.#team.isBeforeOwnWords, isFar, inChat: onServer?.inChat || session.inChat, unreachable: unreachable.get(session.id) })
      }
    }
    return { shared, withSharing }
  }

  /** What the server calls a session on this very computer of theirs; undefined for one that is not shared, and for a copy of one that it has from another computer. */
  async sharedIdOf(sourceId: string, hostId: string): Promise<string | undefined> {
    // A server from before it passed words on to one that is not shared took them for one that it had stored by itself.
    const isLeft = (session: Session) => this.#team.status.blocks?.includes('own') && isForNobody(session)
    const one = (await this.#askForShared()).find((session) => session.sourceId === sourceId && !isLeft(session))
    // The same computer has another name there for each Orca that has a program on it.
    const isThere = one && (one.hostId === hostId || (await this.#listed(hostId)).alsoHere?.includes(one.hostId ?? ''))
    return isThere ? one.id : undefined
  }

  /** Of one on this computer that was its owner's alone when they wrote: why that is not to go in any more, as it is shared by now. '' while it can. Without the server, what it said last counts. */
  async whyNotPrivately(sourceId: string): Promise<string> {
    const shared = await this.#ifThere(this.#askForShared(), () => this.#saidLast())
    const session = shared.find((one) => one.sourceId === sourceId)
    return session ? whyNotPrivately(session, { isThisOne: [this.#team.hostId, ...this.#team.alsoHere].includes(session.hostId ?? null) }) : ''
  }

  /**
   * Several computers are read at once, and for all of them it is the same question. It is waited for before it is asked, and
   * nobody is given the answer to one that was asked before theirs: what was changed in between would not be in it.
   */
  #askForShared(): Promise<Session[]> {
    return this.#asking ??= sleep(AT_ONCE).then(() => {
      this.#asking = null
      return this.#askServer()
    })
  }

  async #askServer(): Promise<Session[]> {
    const { link, status } = this.#team
    const sessions: Session[] = await link.call('GET', `/api/sessions?limit=1000&ownerId=${status.me?.id}`)
    this.#onServer = { link, sessions }
    return sessions
  }

  #saidLast(): Session[] {
    return this.#onServer?.link === this.#team.link ? this.#onServer.sessions : []
  }

  /**
   * Whether the program on a computer asks its owner first before it shares a session that passwords may be left in.
   * The released one (2e34475) does not know the word for that, and shares at once. No server says which program a
   * computer runs, and all that Orca may ask of a computer besides sharing is which sessions it has. That is how a
   * program shows which it is: of the two, only the one that asks first says which project each session belongs to. One
   * that lists no session at all has not shown it, unless it is new enough to say more than that.
   */
  async asksFirst(hostId: string): Promise<boolean> {
    if (hostId === this.#team.hostId) return true // the program that came with this plugin
    const { sessions, others, isOld } = await this.#listed(hostId)
    return !isOld || 'codex' in others || sessions.some(({ project }) => project !== undefined)
  }

  /** A program from before says no mode, and not in what the session runs. */
  async asking(hostId: string, sessionId: string): Promise<Asking> {
    const { state, mode = '', inChat = false } = await this.#team.ask(hostId, 'session.state', { sessionId, withMode: true })
    return { isOpen: !['closed', 'unknown'].includes(state), mode, ...(inChat && { inChat }) }
  }

  /** What of the code in its folder nobody else has yet; null from a program from before, which does not say it. */
  async codeOf(hostId: string, sessionId: string): Promise<Counted | null> {
    const { code = null } = await this.#team.ask(hostId, 'session.state', { sessionId, withCode: true })
    return code
  }

  /** Where a session about `project` could be continued, the likeliest places first. While the server is away, that is this computer, for what is only here. */
  async workspaces(project: string): Promise<WorkspaceChoice[]> {
    const [computers, workspaces] = await Promise.all([this.#ifThere(this.list(), () => [this.thisOne()]), this.#workspaces()])
    const byPlace = new Map(computers.map((computer) => [computer.place, computer]))
    return workspaces
      .map((one) => ({
        id: one.id, name: one.name, project: one.project, branch: one.branch, ...(one.place === 'local' && { here: true as const }),
        computer: byPlace.get(one.place)?.name ?? describePlace(one.place, [one.project]), hostId: byPlace.get(one.place)?.hostId ?? null, ready: byPlace.get(one.place)?.online ?? false, outdated: byPlace.get(one.place)?.outdated || undefined,
        ...(one.place === 'local' && !this.#team.isHostOnline && this.#team.readsHere && { reads: true as const })
      }))
      .sort((a, b) => Number(b.ready) - Number(a.ready) || Number(b.project === project) - Number(a.project === project) || a.project.localeCompare(b.project))
  }

  /** The same, and after them the folders of that project on this computer that are none of Orca's yet. */
  async placesFor(project: string): Promise<WorkspaceChoice[]> {
    const choices = await this.workspaces(project)
    const { hostId, isHostOnline, readsHere } = this.#team
    if (!project || !hostId || choices.some((one) => one.here && one.project === project)) return choices
    const [{ sessions }, workspaces] = await Promise.all([this.#listed(hostId), this.#workspaces()])
    const found = await this.#newPlaces.of(project, sessions, workspaces.filter(({ place }) => place === 'local').map(({ folder }) => folder))
    const here = { computer: this.thisOne().name, hostId, ready: isHostOnline, here: true as const, isNew: true as const, ...(!isHostOnline && readsHere && { reads: true as const }) }
    return [...choices, ...found.map(({ id, folder, branch }) => ({ id, name: nameOfFolder(folder), project, branch, ...here }))]
  }

  /** The agents that a session can go on with in a workspace. There are chats only for what runs on this computer. */
  async agents(workspaceId: string): Promise<InstalledAgent[]> {
    if (isNewPlace(workspaceId)) return installedAgents(workspaceId, { has: async (kind) => goesOnInChat({ kind }) }, this.#orca.log)
    const place = (await this.#workspaces()).find(({ id }) => id === workspaceId)?.place
    return installedAgents(workspaceId, place === 'local' ? this.#chats : null, this.#orca.log)
  }

  /** What can be chosen for one of them. */
  models(workspaceId: string, agent: string): Promise<Model[]> {
    return this.#models.of(workspaceId, agent)
  }

  /**
   * Goes on with a session in a workspace, with all that was said in it: as it is where its agent can read that, and else a new
   * session reads the record of it first. This takes a while; it is begun as a job, so not twice at once.
   */
  async takeOver(id: string, workspaceId: string, { agent = CLAUDE, way = 'terminal', setup: chosen = {} }: Pick<Extract<Work, { kind: 'takeOver' }>, 'agent' | 'way' | 'setup'>, begins: Begins = async () => {}): Promise<TakenOver> {
    const { setup, said } = await this.#models.fitting(workspaceId, agent.kind, chosen)
    const session = await this.#copied(id)
    const added = isNewPlace(workspaceId) ? await this.#newPlaces.added(workspaceId) : null
    const target = await this.#target(added?.workspace.id ?? workspaceId, unsharedIn(id)?.hostId === null)
    const how = { way, setup }
    const isToStay = goesOnAsItIs(session.agent, agent)
    const asItIs = isToStay ? await this.#copies.begin(session, target, how, begins) : null
    const taken = asItIs ?? await this.#handOffs.begin(session, target, agent, how, () => begins(null))
    const anew = isToStay && !asItIs ? `对话没能原样接上，所以 ${agent.name} 新开了一个会话，先读一遍对话记录再接着做` : ''
    const told = [added ? addedWords(nameOfFolder(added.folder)) : '', anew, taken.said || said].filter(Boolean).join('。')
    return told ? { ...taken, said: told } : taken
  }

  /** `id`: what the server calls it, or what one goes by that it does not have (unshared.ts). */
  async #copied(id: string): Promise<Copied> {
    const own = unsharedIn(id)
    if (!own) return withAgent(await this.#team.link.call('GET', `/api/sessions/${id}`) as Session)
    const { hostId, sourceId } = own
    const { project, usedAt } = await this.#team.askOwn(own, 'own.about')
    return { id, agent: sourceOf(sourceId).agent, updatedAt: usedAt, project, mine: true, hostId: hostId ?? this.#team.hostId ?? '', sourceId }
  }

  /** The workspace that this person chose, on a computer that can be asked for something. `isOnlyHere`: of what goes on here with a session of here, no server need have heard. */
  async #target(workspaceId: string, isOnlyHere: boolean): Promise<Target> {
    const workspace = (await this.#workspaces()).find(({ id }) => id === workspaceId)
    if (!workspace) throw new Error('没有找到这个工作区')
    const hostId = workspace.place === 'local' ? this.#team.hostId ?? (isOnlyHere && this.#team.readsHere ? '' : null) : hostAt(workspace.place, await this.#hosts())?.id
    if (hostId === null || hostId === undefined) throw new Error('这个工作区所在的电脑还没有连接，先到“设置和成员 → 我的电脑”里点“连接”')
    return { workspace, hostId, where: `「${workspace.project} / ${workspace.name}」` }
  }

  /**
   * Opens a closed session, so that a message can be put into it: in what a press on 打开 opens it in, and together with
   * that, so that it is never opened twice. Whoever wrote the message reads why that did not work: 主人 is put into words
   * for them where they read it (`inWordsFor`). Where its folder is none of Orca's projects it becomes one. `isOwners`: its owner
   * wrote the message. @returns the name of a folder that was added for it, which is told to them alone; `goesOnIn`: what the
   * session is called from now on, as its folder was gone and it goes on in another workspace, see `MovesOn`
   */
  async open(hostId: string, sourceId: string, { isOwners = false } = {}): Promise<{ addedFolder?: string; goesOnIn?: string }> {
    const own = await this.#own(hostId, sourceId)
    if (!own) throw new Error('这个会话没开着，它在主人的另一台电脑上。先在那台电脑的 Orca 里打开它，再发')
    if (hostId !== this.#team.hostId && !this.#wayThere(own, sourceId)) throw new Error('这个会话没开着。它在主人经 SSH 或 WSL 连着的电脑上，文件夹没有加到主人的 Orca，插件在那里也加不了，所以没法自动打开。请主人自己打开它以后，再发')
    const { agent, id } = sourceOf(sourceId)
    const told: { addedFolder?: string; goesOnIn?: string } = {}
    const added = (folder: string) => {
      logged(this.#orca.log, `为一条消息把 ${folder} 加到了 Orca`, { what: '为一条消息把一个文件夹加到了 Orca', level: 'info' })
      if (isOwners) told.addedFolder = nameOfFolder(folder)
    }
    const isStranded = hostId === this.#team.hostId && await this.#movesOn.isStranded(sourceId)
    const opening = isStranded ? this.#movesOn.forWords(sourceId) : this.#opener.openBehind(agent.kind, id, () => this.#find(hostId, sourceId), added).then((isInChat) => ({ isInChat, goesOnIn: undefined }))
    const { isInChat, goesOnIn } = await opening.catch((error: Error) => {
      // It is among their projects now, whatever else went wrong.
      if (told.addedFolder) error.message += `。${addedWords(told.addedFolder)}`
      if (error instanceof NoWayInError) throw error
      // Why Orca did not can name the folder, which is for the session's owner alone.
      wentWrong(this.#orca.log, `没能为一条消息打开会话 ${sourceId}`, error)
      throw new Error('这个会话没开着，主人的 Orca 也没能自动打开它。请主人自己打开它以后，再发', { cause: error })
    })
    if (goesOnIn) told.goesOnIn = goesOnIn
    if (isInChat) return told // Orca has a chat take a message at once, and gives it to the agent once that is there
    // Whether it can take a message right now is for that computer to say; it only takes none while it starts.
    const isOpen = async () => !['closed', 'starting'].includes((await this.#team.ask(hostId, 'session.state', { sessionId: goesOnIn ?? sourceId })).state)
    const ready = await until(OPEN_LIMIT, isOpen).catch(() => false)
    if (!ready) throw new NotReadyError('这个会话刚打开，还没有准备好，稍后再发一次')
    return told
  }

  /** Whether one of this person's sessions, which is closed, has to be opened by them before a message gets into it: see `MovesOn.needsOwner`. */
  async needsPlace(hostId: string, sourceId: string): Promise<boolean> {
    if (hostId !== this.#team.hostId) return false
    return this.#movesOn.needsOwner(sourceId).catch((error: Error) => {
      wentWrong(this.#orca.log, `没能看出会话 ${sourceId} 原来的文件夹还在不在`, error)
      return false
    })
  }

  /**
   * Brings one of this person's sessions to the front in Orca; one that is closed is opened first, and one that is open
   * somewhere else than in a terminal of Orca's is not opened once more. On this computer that goes the way of the
   * sessions that Orca lists, which are all on it. Whether one of another agent than Claude is open, the program there
   * cannot tell: only Orca knows, of those that run in it.
   */
  show(hostId: string, sourceId: string): Promise<InChat | null> {
    const isHere = hostId === this.#team.hostId
    const now = isHere ? this.#team.nowCalled(sourceId) : sourceId
    const { agent, id } = sourceOf(now)
    return this.#opener.openOwn(agent.kind, id, () => this.#find(hostId, now), isHere && canMove(agent) ? () => this.#movesOn.forPress(now) : undefined)
  }

  async #find(hostId: string, sourceId: string): Promise<Whereabouts> {
    const own = await this.#own(hostId, sourceId)
    if (!own) throw new Error('这个会话在你的另一台电脑上，到那边打开')
    const { agent, id: sessionId } = sourceOf(sourceId)
    const isOpen = isClaude(agent) && own.state !== 'closed'
    if (hostId === this.#team.hostId) return { workspaceId: own.workspace?.id ?? null, isOpen }
    const terminalId = isOpen || !isClaude(agent) ? await this.#terminalOf(own.there, sessionId) : null
    if (terminalId) return { terminalId }
    const way = this.#wayThere(own, sourceId)
    if (!isOpen && !way) throw new Error(own.usable.length > 0 ? `它只能从自己的文件夹接着聊，${own.cwd} 没有加到 Orca，插件也加不了：${CANNOT_ADD_THERE}。在 Orca 左边栏里加上它，再点一次`
      : `它所在的那台电脑，在 Orca 里一个工作区都没有，插件也加不了：${CANNOT_ADD_THERE}。先在 Orca 左边栏里加上那台电脑上的一个文件夹，再点一次`)
    const start = async () => {
      const started = await this.#resume(way!, own.cwd, sourceId)
      if (!started) throw new Error('它所在的文件夹名字里有特殊字符，开终端不安全，所以没有打开。到那台电脑上自己打开它')
      return started
    }
    const isElsewhere = way !== null && (own.isGone || way.way === null)
    const lender = isElsewhere ? (await this.#workspaces()).find(({ id }) => id === way.id) : undefined
    return { isOpen: isClaude(agent) ? isOpen : null, start, ...(lender && { [own.isGone ? 'movedTo' : 'from']: nameOfWorkspace(lender) }) }
  }

  /**
   * Where a session on another computer can go on: in the workspace that its folder is in, or else in any one there, whose
   * terminal goes to the folder first, as Orca's own history does it. Its folder is gone: in that of a workspace. What goes
   * on with it there, only Orca knows of most agents, and starts it in the folder of the workspace: that has to be its own.
   */
  #wayThere({ workspace, usable, isOnWindows: isWindows, isGone }: Own, sourceId: string): Around | null {
    const [{ agent, id: sessionId }, id] = [sourceOf(sourceId), workspace?.id ?? usable[0]]
    if (isGone) return id ? { id, way: '' } : null
    const isKnown = wordsFor(agent.kind, sessionId) !== null
    if (workspace && (isKnown || workspace.way === '')) return workspace
    // How a line is written that goes to another folder depends on the shell there, which on Windows somebody chose.
    return !workspace && id && !isWindows && isKnown ? { id, way: null } : null
  }

  /**
   * Where a session that is open runs in Orca, if it does: that can be a terminal of any of these workspaces, wherever its
   * folder is. That it is in none is known only once Orca has told of each.
   */
  async #terminalOf(workspaceIds: string[], sessionId: string): Promise<string | null | undefined> {
    const told = await Promise.allSettled(workspaceIds.map((workspaceId) => this.#orca.host.call('agents.list', { workspaceId })))
    const found = told.flatMap((one) => (one.status === 'fulfilled' ? one.value.agents : [])).find((one) => one.sessionId === sessionId)
    const untold = told.find((one) => one.status === 'rejected')
    if (!found && untold) throw untold.reason
    return found?.terminalId
  }

  /** The computers whose sessions Orca can open here: this one, and those it reaches over SSH or WSL. */
  async reached(): Promise<Set<string>> {
    return this.#reachedOf(await this.#hosts().catch(() => []))
  }

  #reachedOf(hosts: HostInfo[]): Set<string> {
    return new Set(hosts.filter(({ id, place }) => id === this.#team.hostId || place !== 'local').map(({ id }) => id))
  }

  /**
   * A session of this person's: what it is at, the folder where it began, and the workspace of this Orca that is nearest
   * around that, if any; `way` leads there from its folder. `there`: all workspaces on its computer; `usable`: those whose
   * folder is there, too. `isGone`: the folder is not there any more. A program from before says neither. null: it is on a computer where another Orca of theirs runs.
   */
  async #own(hostId: string, sessionId: string): Promise<Own | null> {
    const place = hostId === this.#team.hostId ? 'local' : (await this.#hosts()).find(({ id }) => id === hostId)?.place
    if (place === 'local' && hostId !== this.#team.hostId) return null
    const there = (await this.#workspaces()).filter((one) => one.place === place)
    const { state, cwd, hasFolder = true, there: isThere } = await this.#team.ask(hostId, 'session.state', { sessionId, folders: there.map(({ folder }) => folder) }) as { state: SessionState; cwd: string; hasFolder?: boolean; there?: boolean[] }
    const usable = there.filter((_, at) => isThere?.[at] ?? true)
    const [nearest] = around(usable, cwd)
    return { state, cwd, isOnWindows: isOnWindows(cwd), isGone: !hasFolder, workspace: nearest && { id: nearest.one.id, way: nearest.way }, there: there.map(({ id }) => id), usable: usable.map(({ id }) => id) }
  }

  /**
   * Orca resumes a session in the folder of a workspace, and cannot be told another. One that began further in goes on
   * where it began: a terminal goes there first, as Orca's own list of past sessions does it. Claude Code before 2.1.223
   * does not even find it from anywhere else. On Windows it depends on the shell that somebody chose how such a line is
   * written; there it is resumed from the workspace's folder, which only a newer Claude Code can do. One of an agent of which
   * only Orca knows how it goes on comes here only where that is its own folder, or its own is gone: see `#wayThere`.
   * @returns its terminal; null when the folder cannot be typed into one. It and the id came through the team server, which may be in other hands
   */
  async #resume({ id, way }: Around, folder: string, sourceId: string): Promise<string | null> {
    const { agent: { kind }, id: sessionId } = sourceOf(sourceId)
    const words = wordsFor(kind, sessionId)
    if (!words || isOnWindows(folder) || (way === '' && goesOnByName(kind))) return (await this.#orca.host.call('agent.resume', { workspaceId: id, agent: kind as 'claude', sessionId })).terminalId
    const command = isPlainId(sessionId) ? lineForSh({ folder, words }) : null
    return command && (await this.#orca.host.call('terminal.create', { workspaceId: id, command })).terminalId
  }

  async #hosts(): Promise<HostInfo[]> {
    return asSeenHere(await this.#team.link.call('GET', '/api/hosts') as HostInfo[])
  }

  async #workspaces(): Promise<Workspace[]> {
    const { workspaces } = await this.#orca.host.call('workspace.list')
    return workspaces.map((one) => (
      { id: one.id, name: one.name, project: projectOf(one), branch: one.branch ?? '', place: placeOf(one), folder: folderOf(one) }
    ))
  }
}

/** What a list says of a copy of a session that is shared from another computer: see `ListedSession`. */
const NOT_SHARED = { sharedId: null, visibility: 'private', role: undefined, grants: undefined, doing: undefined, hasTwin: true } as const

/** For a computer whose program does not know yet what it is asked for. `cannot`: what that is. */
export const oldProgram = (cannot: string) => new Error(`这台电脑上的程序是旧版，${cannot}。到右上角的“设置和成员 → 我的电脑”里点“更新”，再回来看`)

/** From where on a list has all there are, when it was cut off: the older ones begin with those of the same moment. Nothing for an empty one. */
const endOf = (listed: { updatedAt: number }[]) => (listed.length > 0 ? Math.min(...listed.map(({ updatedAt }) => Math.floor(updatedAt))) + 1 : undefined)

/** A computer that was connected more than once is the one that is online. */
function hostAt(place: string, hosts: HostInfo[]): HostInfo | undefined {
  const here = hosts.filter((host) => host.place === place)
  return here.find(({ online }) => online) ?? here[0]
}
