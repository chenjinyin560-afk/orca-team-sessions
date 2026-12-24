/** This person's computers as Orca sees them, and what Orca itself has to do there. */
import { hostname } from 'node:os'
import type { OrcaWorkerApi } from 'orca/worker'
import { connectCommand } from '../host/connect-command.mjs'
import { CLAUDE } from './agents'
import { collecting } from './collected'
import { HandOffs } from './hand-offs'
import { installedAgents } from './installed-agents'
import { ELSEWHERE, type OrcaSessions } from './orca-sessions'
import { joined, type FileSession, type Known } from './own-list'
import { describePlace, folderOf, isOnWindows, placeOf, wayInto } from './places'
import type { Agent, Computer, Gets, InChat, InstalledAgent, NoWayIn, OwnList, OwnSession, Session, SessionState, TakenOver, Way, WorkspaceChoice } from './protocol'
import { isPlainId, lineForSh } from './session-line'
import { NoWayInError, type SessionOpener, type Whereabouts } from './session-opener'
import { mayBeDone, type Team } from './team'
import { until } from './until'
import { composerOf } from './worker/writing'

const CONNECT_LIMIT = 40_000
/** The server waits 50 s for the whole of it. */
const OPEN_LIMIT = 35_000

/** Older servers leave out the last two. */
type HostInfo = { id: string; name: string; place: string; online: boolean; usedBy?: string | null; outdated?: boolean }
type Workspace = { id: string; name: string; project: string; branch: string; place: string; folder: string }
/** Where a session is to go on: a workspace, the computer it is on, and both in words. */
export type Target = { workspace: Workspace; hostId: string; where: string }
/** A workspace with a folder in it; `way`: from its own folder to that one. */
type Around = { id: string; way: string }
/** A session as a computer wrote it into its own files, to be continued there; and what differs in the code there. */
type Copy = { sessionId: string; warnings: string[] }

/** Orca opened the session, so no other Orca should do it again. The server knows the code. */
export class NotReadyError extends Error {
  readonly code = 'not_ready'
}

export class Computers {
  readonly #orca: OrcaWorkerApi
  readonly #team: Team
  readonly #orcaSessions: OrcaSessions
  /** Copies that Orca has not opened, by session and workspace. `updatedAt`: when something was last said in the session they are of. */
  readonly #unopened = new Map<string, Copy & { updatedAt: number }>()
  readonly #handOffs: HandOffs
  readonly #opener: SessionOpener

  constructor(orca: OrcaWorkerApi, team: Team, orcaSessions: OrcaSessions, opener: SessionOpener) {
    this.#orca = orca
    this.#team = team
    this.#orcaSessions = orcaSessions
    this.#opener = opener
    this.#handOffs = new HandOffs(orca, team)
  }

  /**
   * This one, those that Orca reaches or that were connected once, and others while this person's Orca is open there. Those
   * that were connected are listed without a workspace, too: they keep their system account until they are disconnected.
   */
  async list(): Promise<Computer[]> {
    const [hosts, workspaces] = await Promise.all([this.#hosts(), this.#workspaces()])
    const others = hosts.filter(({ id }) => id !== this.#team.hostId)
    const places = new Set([...workspaces, ...others].map(({ place }) => place).filter((place) => place !== 'local'))
    const reached = [...places].map((place) => {
      const host = hostAt(place, others)
      const projects = workspaces.filter((one) => one.place === place).map(({ project }) => project)
      return { place, hostId: host?.id ?? null, name: host?.name ?? describePlace(place, projects), online: host?.online ?? false, usedBy: host?.usedBy ?? null, outdated: Boolean(host?.online && host.outdated) }
    })
    const elsewhere = others.filter(({ id, online }) => online && !reached.some(({ hostId }) => hostId === id))
      .map(({ id, name, online }) => ({ place: `other:${id}`, hostId: id, name, online }))
    return [{ place: 'local', hostId: this.#team.hostId, name: `${hostname()}（这台）`, online: this.#team.isHostOnline }, ...reached, ...elsewhere]
  }

  /** Starts the host program on a computer that Orca reaches over SSH or WSL, in a terminal there; in the place of an older one, if that runs. */
  async connect(place: string): Promise<void> {
    if (place === 'local') return this.#connectHere()
    const workspace = (await this.#workspaces()).find((one) => one.place === place)
    if (!workspace) throw new Error('在你的 Orca 里，要连接的那台电脑没有打开的工作区。先打开它的一个工作区，再试一次')
    const { code } = await this.#team.link.call('POST', '/api/host-codes')
    const command = connectCommand(this.#team.status.server, code, place)
    const { terminalId } = await this.#orca.host.call('terminal.create', { workspaceId: workspace.id, title: '连接团队会话', command })
    const connected = await until(CONNECT_LIMIT, async () => {
      const host = hostAt(place, await this.#hosts())
      return host?.online && !host.outdated
    })
    if (!connected) {
      await this.#orca.host.call('terminal.focus', { terminalId })
      const isOldOneThere = hostAt(place, await this.#hosts())?.online
      throw new Error(isOldOneThere ? '没有更新成功，原因在刚打开的终端里。原来的程序还在运行，不影响使用' : '没有连上，原因在刚打开的终端里')
    }
    await this.#orca.host.call('terminal.close', { terminalId })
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

  async sessions(hostId: string): Promise<OwnSession[]> {
    const { files, withSharing } = await this.#sessionsOn(hostId)
    return files.map(withSharing)
  }

  /** Those of every agent, as far as Orca lists them: it does so for the computer it runs on. */
  async allSessions(hostId: string): Promise<OwnList> {
    const [known, { orca, sessions }, reached] = await Promise.all([this.#sessionsOn(hostId), hostId === this.#team.hostId ? this.#orcaSessions.list() : ELSEWHERE, this.reached()])
    const rows = joined(known, sessions).map((one) => ({ ...one, here: one.hostId !== null && reached.has(one.hostId) }))
    return { sessions: rows, read: known.files.length, orca }
  }

  async #sessionsOn(hostId: string): Promise<Known> {
    const [files, shared, isCollected] = await Promise.all([
      this.#team.ask(hostId, 'sessions.list') as Promise<FileSession[]>,
      this.#team.link.call('GET', `/api/sessions?limit=1000&ownerId=${this.#team.status.me?.id}`) as Promise<Session[]>,
      collecting(this.#team)
    ])
    const known = new Map(shared.map((session) => [session.id, session]))
    const withSharing = (session: FileSession): OwnSession => {
      const onServer = known.get(session.sharedId ?? '')
      const { visibility = 'private' as const, role, envMissing } = onServer ?? {}
      return { ...session, visibility, role, envMissing, ...(onServer && { collected: isCollected(onServer) }), composer: composerOf({ ...session, mine: true, canEdit: true }) }
    }
    return { hostId, files, shared, withSharing }
  }

  /**
   * Whether the program on a computer asks its owner first before it shares a session that passwords may be left in.
   * The released one (2e34475) does not know the word for that, and shares at once. No server says which program a
   * computer runs, and all that Orca may ask of a computer besides sharing is which sessions it has. That is how a
   * program shows which it is: of the two, only the one that asks first says which project each session belongs to.
   * A computer that lists no session at all has not shown it.
   */
  async asksFirst(hostId: string): Promise<boolean> {
    if (hostId === this.#team.hostId) return true // the program that came with this plugin
    const sessions = await this.#team.ask(hostId, 'sessions.list') as Pick<OwnSession, 'project'>[]
    return sessions.some(({ project }) => project !== undefined)
  }

  /** Where a session about `project` could be continued, the likeliest places first. */
  async workspaces(project: string): Promise<WorkspaceChoice[]> {
    const [computers, workspaces] = await Promise.all([this.list(), this.#workspaces()])
    const byPlace = new Map(computers.map((computer) => [computer.place, computer]))
    return workspaces
      .map((one) => ({
        id: one.id, name: one.name, project: one.project, branch: one.branch,
        computer: byPlace.get(one.place)?.name ?? '', ready: byPlace.get(one.place)?.online ?? false, outdated: byPlace.get(one.place)?.outdated || undefined
      }))
      .sort((a, b) => Number(b.ready) - Number(a.ready) || Number(b.project === project) - Number(a.project === project) || a.project.localeCompare(b.project))
  }

  /** The agents that a session can go on with in a workspace. */
  agents(workspaceId: string): Promise<InstalledAgent[]> {
    return installedAgents(workspaceId, (line) => this.#orca.log(line))
  }

  /** Goes on with a session in a workspace. This takes a while; it is begun as a job, so not twice at once. */
  async takeOver(sharedId: string, workspaceId: string, agent: Agent = CLAUDE, gets: Gets = 'exact'): Promise<TakenOver> {
    const target = await this.#target(workspaceId)
    const session = await this.#team.link.call('GET', `/api/sessions/${sharedId}`) as Session
    return gets === 'exact' ? this.#copyExactly(session, target) : this.#handOffs.begin(session, target, agent, gets)
  }

  /**
   * The workspace's computer writes the session into its files, then Orca opens it there with Claude. When Orca cannot, the
   * copy is there all the same, and the session's owner has heard of it: the next try opens that one, unless something was
   * said in the session since.
   */
  async #copyExactly({ id: sharedId, updatedAt }: Session, { workspace, hostId, where }: Target): Promise<TakenOver> {
    const key = `${sharedId} ${workspace.id}`
    const unopened = this.#unopened.get(key)
    const copy = unopened?.updatedAt === updatedAt ? unopened : { updatedAt, ...await this.#copy(hostId, sharedId, workspace.folder, where) }
    this.#unopened.set(key, copy)
    await this.#show(workspace.id, copy.sessionId).catch((error: Error) => {
      throw new Error(`对话已经复制到${where}，但 Orca 没能打开它：${error.message}。再点一次会接着打开这一份；也可以在那个工作区的终端里运行 claude --resume ${copy.sessionId}`, { cause: error })
    })
    this.#unopened.delete(key)
    return { warnings: copy.warnings }
  }

  /** The workspace that this person chose, on a computer that can be asked for something. */
  async #target(workspaceId: string): Promise<Target> {
    const workspace = (await this.#workspaces()).find(({ id }) => id === workspaceId)
    if (!workspace) throw new Error('没有找到这个工作区')
    const hostId = workspace.place === 'local' ? this.#team.hostId : hostAt(workspace.place, await this.#hosts())?.id
    if (!hostId) throw new Error('这个工作区所在的电脑还没有连接，先到“设置和成员 → 我的电脑”里点“连接”')
    return { workspace, hostId, where: `「${workspace.project} / ${workspace.name}」` }
  }

  /** Has a computer write a session into its files. Whoever does not hear how that went is told that the copy may be there all the same, and how to find it. */
  async #copy(hostId: string, sharedId: string, folder: string, where: string): Promise<Copy> {
    return this.#team.ask(hostId, 'takeover', { sharedId, cwd: folder }).catch((error: Error) => {
      if (!mayBeDone(error)) throw error
      throw new Error(`${error.message}。可能已经复制好了，或者过一会儿才好：在${where}的终端里运行 claude --resume，有“接自”开头的会话就是它；没有的话再点一次`, { cause: error })
    })
  }

  /** Opens a session in a terminal of the workspace, and brings that to the front. */
  async #show(workspaceId: string, sessionId: string): Promise<void> {
    const { terminalId } = await this.#orca.host.call('agent.resume', { workspaceId, agent: 'claude', sessionId })
    await this.#orca.host.call('terminal.focus', { terminalId })
  }

  /**
   * Opens a closed session, so that a message can be put into it: in what a press on 打开 opens it in, and together with
   * that, so that it is never opened twice. Whoever wrote the message reads why that did not work: 主人 is put into words
   * for them where they read it (`inWordsFor`).
   */
  async open(hostId: string, sessionId: string): Promise<void> {
    const own = await this.#own(hostId, sessionId)
    if (!own) throw new Error('这个会话没开着，它在主人的另一台电脑上。先在那台电脑的 Orca 里打开它，再发')
    if (hostId !== this.#team.hostId && !own.workspace) throw new Error('这个会话没开着，它的文件夹也不在主人 Orca 的工作区里，所以没法自动打开。请主人自己打开它以后，再发')
    const isInChat = await this.#opener.openBehind(sessionId, () => this.#find(hostId, sessionId)).catch((error: Error) => {
      if (error instanceof NoWayInError) throw error
      // Why Orca did not can name the folder, which is for the session's owner alone.
      this.#orca.log(`没能为一条消息打开会话 ${sessionId}：${error.message}`)
      throw new Error('这个会话没开着，主人的 Orca 也没能自动打开它。请主人自己打开它以后，再发', { cause: error })
    })
    if (isInChat) return // Orca has a chat take a message at once, and gives it to the agent once that is there
    // Whether it can take a message right now is for that computer to say; it only takes none while it starts.
    const isOpen = async () => !['closed', 'starting'].includes((await this.#team.ask(hostId, 'session.state', { sessionId })).state)
    const ready = await until(OPEN_LIMIT, isOpen).catch(() => false)
    if (!ready) throw new NotReadyError('这个会话刚打开，还没有准备好，稍后再发一次')
  }

  /** Why no message can get into one of this person's sessions, which is closed; null when there is a way, or that is not known. */
  async noWayInto(hostId: string, sessionId: string): Promise<NoWayIn | null> {
    if (hostId !== this.#team.hostId) return null
    const no = await this.#opener.whyNoWayIn(sessionId, () => this.#find(hostId, sessionId)).catch((error: Error) => {
      this.#orca.log(`没能看出会话 ${sessionId} 收不收得了消息：${error.message}`)
      return null
    })
    return no && { ...(no.folder && { folder: no.folder }) }
  }

  /**
   * Brings one of this person's sessions to the front in Orca; one that is closed is opened first, and one that is open
   * somewhere else than in a terminal of Orca's is not opened once more. On this computer that goes the way of the
   * sessions that Orca lists, which are all on it.
   */
  show(hostId: string, sessionId: string, way?: Way): Promise<InChat | null> {
    return this.#opener.openClaudes(sessionId, () => this.#find(hostId, sessionId), way)
  }

  async #find(hostId: string, sessionId: string): Promise<Whereabouts> {
    const own = await this.#own(hostId, sessionId)
    if (!own) throw new Error('这个会话在你的另一台电脑上，到那边打开')
    const isOpen = own.state !== 'closed'
    if (hostId === this.#team.hostId) return { workspaceId: own.workspace?.id ?? null, isOpen }
    if (!isOpen && !own.workspace) throw new Error(`它所在的文件夹 ${own.cwd} 不在 Orca 的工作区里。先在 Orca 里打开这个文件夹，再点一次`)
    const terminalId = isOpen ? await this.#terminalOf(own.there, sessionId) : null
    if (terminalId) return { terminalId }
    const start = async () => {
      const started = await this.#resume(own.workspace!, own.cwd, sessionId)
      if (!started) throw new Error('它所在的文件夹名字里有特殊字符，开终端不安全，所以没有打开。到那台电脑上自己打开它')
      return started
    }
    return { isOpen, start }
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
    const hosts = await this.#hosts().catch(() => [])
    return new Set(hosts.filter(({ id, place }) => id === this.#team.hostId || place !== 'local').map(({ id }) => id))
  }

  /**
   * A session of this person's: what it is at, the folder where it began, and the workspace of this Orca that is nearest
   * around that, if any; `way` leads there from its folder. `there`: all workspaces on its computer. null: it is on a
   * computer where another Orca of theirs runs.
   */
  async #own(hostId: string, sessionId: string): Promise<{ state: SessionState; cwd: string; workspace?: Around; there: string[] } | null> {
    const place = hostId === this.#team.hostId ? 'local' : (await this.#hosts()).find(({ id }) => id === hostId)?.place
    if (place === 'local' && hostId !== this.#team.hostId) return null
    const { state, cwd } = await this.#team.ask(hostId, 'session.state', { sessionId })
    const there = (await this.#workspaces()).filter((one) => one.place === place)
    const around = there.flatMap(({ id, folder }) => {
      const way = wayInto(folder, cwd)
      return way === null ? [] : [{ id, way }]
    })
    return { state, cwd, workspace: around.sort((one, other) => one.way.length - other.way.length)[0], there: there.map(({ id }) => id) }
  }

  /**
   * Orca resumes a session in the folder of a workspace, and cannot be told another. One that began further in goes on
   * where it began: a terminal goes there first, as Orca's own list of past sessions does it. Claude Code before 2.1.223
   * does not even find it from anywhere else. On Windows it depends on the shell that somebody chose how such a line is
   * written; there it is resumed from the workspace's folder, which only a newer Claude Code can do.
   * @returns its terminal; null when the folder cannot be typed into one. It and the id came through the team server, which may be in other hands
   */
  async #resume({ id, way }: Around, folder: string, sessionId: string): Promise<string | null> {
    if (way === '' || isOnWindows(folder)) return (await this.#orca.host.call('agent.resume', { workspaceId: id, agent: 'claude', sessionId })).terminalId
    const command = isPlainId(sessionId) ? lineForSh({ folder, words: ['claude', '--resume', sessionId] }) : null
    return command && (await this.#orca.host.call('terminal.create', { workspaceId: id, command })).terminalId
  }

  #hosts(): Promise<HostInfo[]> {
    return this.#team.link.call('GET', '/api/hosts')
  }

  async #workspaces(): Promise<Workspace[]> {
    const { workspaces } = await this.#orca.host.call('workspace.list')
    return workspaces.map((one) => (
      { id: one.id, name: one.name, project: one.project ?? one.name, branch: one.branch ?? '', place: placeOf(one), folder: folderOf(one) }
    ))
  }
}

/** A computer that was connected more than once is the one that is online. */
function hostAt(place: string, hosts: HostInfo[]): HostInfo | undefined {
  const here = hosts.filter((host) => host.place === place)
  return here.find(({ online }) => online) ?? here[0]
}
