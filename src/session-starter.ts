/**
 * Starts a session, or a copy of one, in a terminal: Orca resumes it in its workspace, or its agent is started in the
 * folder that it is about, in a terminal of a workspace that is there. Which terminal is in front is not decided here.
 */
import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { HostResult } from 'orca/host'
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../host/reports/why.mjs'
import { findSession } from '../host/sessions.mjs'
import { agentOf, goesOnByName, IN_HISTORY, isTraced, sourceIdOf, type Traced } from './agents'
import { worktreeOf, type askOrca } from './orca-command'
import { folderOf, isOnWindows, placeOf, wayInto } from './places'
import { runsWith } from './processes'
import type { InOrca } from './protocol'
import { traceOf, wordsFor } from './session-files'
import { isPlainId, lineForPowerShell, lineForSh, type Going } from './session-line'

export type Workspace = HostResult<'workspace.list'>['workspaces'][number]
/** A terminal in which an agent goes on. `at`: when that was started; 0 for one that was found running. `movedTo`: the workspace in whose folder it goes on, as its own is gone. */
export type Started = { terminalId: string; at: number; movedTo?: string }
export const nameOfWorkspace = ({ project, name }: Pick<Workspace, 'project' | 'name'>) => (project ? `${project} / ${name}` : name)
export const NO_TRACE = '没找到它的记录，不知道它原来在哪个文件夹'

/** The words are for the one who pressed: why it was not opened, and what they can do. What Orca said is in the log. `terminalId`: what they have to do is in there. */
export class NotOpenedError extends Error {
  readonly terminalId?: string

  constructor(message: string, terminalId?: string) {
    super(message)
    this.terminalId = terminalId
  }
}

/** What is asked of the computer itself and not through Orca's plugin interface. */
export const COMPUTER = {
  traceOf, runsWith,
  /** Where a session of an agent was begun of which only Orca's own code reads the files; null where it is not found. */
  folderOf: async (agent: string, sessionId: string): Promise<string | null> => (await findSession(sourceIdOf(agentOf(agent), sessionId)))?.cwd || null,
  hasFolder: (folder: string) => stat(folder).then((it) => it.isDirectory(), () => false),
  /** Whether a disk, or a share of another computer, begins at this folder. */
  isMounted: async (folder: string) => {
    const [its, above] = await Promise.all([folder, path.dirname(folder)].map((one) => stat(one).then(({ dev }) => dev, () => null)))
    return its !== above
  }
}

export class SessionStarter {
  readonly #orca: OrcaWorkerApi
  readonly #computer: typeof COMPUTER & { askOrca: typeof askOrca }

  constructor(orca: OrcaWorkerApi, computer: typeof COMPUTER & { askOrca: typeof askOrca }) {
    this.#orca = orca
    this.#computer = computer
  }

  /** Whether the agent is there that has this in its command line. Where that cannot be told, it is taken to be, as two would write into one session. */
  runs(sought: string): Promise<boolean> {
    return this.#computer.runsWith(sought).catch((error: Error) => {
      wentWrong(this.#orca.log, `没能看出命令行里有“${sought}”的程序还在不在`, error)
      return true
    })
  }

  /** Has Orca resume it in its workspace, or starts its agent where it was; never one that runs a second time. */
  async begin({ workspaceId, agent, sessionId }: InOrca): Promise<Started> {
    const { workspaces } = await this.#orca.host.call('workspace.list', { includeStatus: true })
    const own = workspaces.find(({ id }) => id === workspaceId)
    const going = await this.#goingOf({ agent, sessionId })
    if (going && !await this.#computer.hasFolder(going.folder)) return this.#startIn(own, workspaces, going)
    // Orca resumes it in the folder of the workspace. Where it cannot be known whether the session was further in, that is the nearest there is.
    if (workspaceId && goesOnByName(agent) && (!going || (own && wayInto(folderOf(own), going.folder) === ''))) {
      const { terminalId, started } = await this.#orca.host.call('agent.resume', { workspaceId, agent: agent as 'codex', sessionId })
      if (started || await this.runs(sessionId)) return { terminalId, at: started ? Date.now() : 0 }
      // Orca gives the terminal that it resumed the session in before for as long as that is open, though the agent in it has ended.
      if (!going) throw new NotOpenedError(`它上次用的终端还开着，但里面的 ${agentOf(agent).name} 已经退出了。先关掉那个终端，再点一次`, terminalId)
    }
    if (!going) throw new NotOpenedError(`${NO_TRACE}。先在 Orca 里打开那个文件夹，再点一次；或者${IN_HISTORY}`)
    return this.#startIn(own, workspaces, going)
  }

  /** What goes on with it in a terminal that goes to its folder; null for one that Orca alone can resume, or where nothing says which folder that is. */
  async #goingOf({ agent, sessionId }: Pick<InOrca, 'agent' | 'sessionId'>): Promise<Going | null> {
    if (isTraced(agent)) return isPlainId(sessionId) ? this.trace(agent, sessionId) : null
    const words = goesOnByName(agent) ? null : wordsFor(agent, sessionId)
    const folder = words && await this.folderOf({ agent, sessionId })
    return words && folder ? { folder, words } : null
  }

  /**
   * `own`: the workspace that the session belongs to, if there is one. Where its folder is gone, it goes on in that of the
   * workspace, as Orca has a terminal do it (startup-cwd-fallback.ts in its source): Claude finds a session from any folder
   * since 2.1.223, and says that there is none before.
   */
  async #startIn(own: Workspace | undefined, workspaces: Workspace[], going: Going): Promise<Started> {
    const isGone = !await this.#computer.hasFolder(going.folder)
    const isOwnThere = own !== undefined && (!isGone || await this.#computer.hasFolder(folderOf(own)))
    const workspace = isOwnThere ? own : await this.#anyHere(isGone ? await this.#withFolder(workspaces) : workspaces)
    if (!workspace) throw new NotOpenedError('Orca 里没有打开这台电脑上的工作区，没有地方开终端。先在 Orca 里打开随便一个文件夹，再点一次')
    const terminalId = await this.#start(workspace.id, isGone ? { ...going, folder: folderOf(workspace) } : going)
    return { terminalId, at: Date.now(), ...(isGone && { movedTo: nameOfWorkspace(workspace) }) }
  }

  /** Whether the folder is gone that a session was about. Where nothing says which one that was, it is not known to be. */
  async isFolderGone(session: Pick<InOrca, 'agent' | 'sessionId'>): Promise<boolean> {
    const folder = await this.folderOf(session)
    return folder !== null && !await this.#computer.hasFolder(folder)
  }

  /** Which folder a session is about: where its agent wrote that down last, or where it was begun; null where nothing says so. */
  async folderOf({ agent, sessionId }: Pick<InOrca, 'agent' | 'sessionId'>): Promise<string | null> {
    if (!isPlainId(sessionId)) return null
    if (isTraced(agent)) return (await this.trace(agent, sessionId))?.folder ?? null
    return this.#computer.folderOf(agent, sessionId).catch((error: Error) => {
      wentWrong(this.#orca.log, `没能读 ${agent} 会话 ${sessionId} 的记录`, error)
      return null
    })
  }

  /** What its agent wrote down of a session: where it is, and what goes on with it there. */
  trace(agent: Traced, sessionId: string): Promise<Going | null> {
    return this.#computer.traceOf(agent, sessionId).catch((error: Error) => {
      wentWrong(this.#orca.log, `没能读 ${agent} 会话 ${sessionId} 的记录`, error)
      return null
    })
  }

  /** Orca can have a workspace on this computer whose folder is gone, too: a terminal in there goes nowhere, and no agent starts in it. */
  async #withFolder(workspaces: Workspace[]): Promise<Workspace[]> {
    const isThere = await Promise.all(workspaces.map((one) => placeOf(one) === 'local' && this.#computer.hasFolder(folderOf(one))))
    return workspaces.filter((_, at) => isThere[at])
  }

  /** The workspace in front, if it is on this computer; else one here in which something is open, else any here. */
  async #anyHere(workspaces: Workspace[]): Promise<Workspace | undefined> {
    const inFront = await this.#orca.host.call('workspace.readContext')
    const here = workspaces.filter((one) => placeOf(one) === 'local')
    return here.find(({ id }) => id === inFront?.workspaceId) ?? here.find(({ status }) => status && status.state !== 'inactive') ?? here[0]
  }

  /**
   * Starts the agent in a terminal that goes to the folder first. On Windows somebody chose the shell of Orca's terminals,
   * and each has quotes of its own: so it is named, which only Orca's command can do. Elsewhere Orca has no such choice.
   */
  async #start(workspaceId: string, going: Going): Promise<string> {
    const isWindows = isOnWindows(going.folder)
    const command = isWindows ? lineForPowerShell(going) : lineForSh(going)
    if (!command) throw new NotOpenedError(`它原来的文件夹名字里有特殊字符，开终端不安全。${IN_HISTORY}`)
    if (!isWindows) return (await this.#orca.host.call('terminal.create', { workspaceId, command })).terminalId
    const { terminal } = await this.#computer.askOrca<{ terminal: { handle: string } }>('terminal', 'create', '--worktree', worktreeOf(workspaceId), '--shell', 'powershell.exe', '--command', command)
    return terminal.handle
  }

  /** The workspace of a session, or if Orca has none for it, the one in front. */
  async placeFor({ workspaceId }: Pick<InOrca, 'workspaceId'>): Promise<Workspace | undefined> {
    const { workspaces } = await this.#orca.host.call('workspace.list', { includeStatus: true })
    return workspaces.find(({ id }) => id === workspaceId) ?? this.#anyHere(workspaces)
  }
}
