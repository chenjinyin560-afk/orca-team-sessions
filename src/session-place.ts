/**
 * Where in Orca a session has its place: the workspace of the very folder that it is about. Where Orca has none, that folder
 * can become a project of its own, with one workspace.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { logged } from '../host/reports/why.mjs'
import { isStartedInFolder } from './agents'
import type { askOrca } from './orca-command'
import { around, folderOf, isRoot, placeOf, wayInto } from './places'
import type { InOrca } from './protocol'
import { NotOpenedError, type COMPUTER, type Workspace } from './session-starter'
import { until } from './until'

/** Orca lists a folder that was just added a moment later. */
const ADDED_LIMIT = 10_000

/** Whether it is a whole disk or share, or the home folder or what is around that: Orca would go through all that is in there, and that is for its owner to want. */
export const isTooMuch = async (folder: string, { isMounted }: Pick<typeof COMPUTER, 'isMounted'>): Promise<boolean> => isRoot(folder) || wayInto(folder, homedir()) !== null || isMounted(folder)

export class SessionPlaces {
  readonly #orca: OrcaWorkerApi
  readonly #computer: Pick<typeof COMPUTER, 'hasFolder' | 'isMounted'> & { askOrca: typeof askOrca }

  constructor(orca: OrcaWorkerApi, computer: Pick<typeof COMPUTER, 'hasFolder' | 'isMounted'> & { askOrca: typeof askOrca }) {
    this.#orca = orca
    this.#computer = computer
  }

  /**
   * The workspace on this computer in which a session about this folder goes on. Codex works in the folder of the workspace, so
   * for that it has to be this very one; every other agent stays where it was, also further inside.
   */
  async of(folder: string, agent: string): Promise<Workspace | undefined> {
    const { workspaces } = await this.#orca.host.call('workspace.list', { includeStatus: true })
    const [nearest] = around(workspaces.filter((one) => placeOf(one) === 'local').map((one) => ({ workspace: one, folder: folderOf(one) })), folder)
    return nearest && (nearest.way === '' || agent !== 'codex') ? nearest.one.workspace : undefined
  }

  isTooMuch(folder: string): Promise<boolean> {
    return isTooMuch(folder, this.#computer)
  }

  /**
   * A session that is in none of Orca's workspaces as far as is known, with the one in which it goes on. Its owner pressed, so where
   * Orca has none for its folder, that becomes one, whichever agent it is of, and `added` is told which. Only where that cannot be,
   * an agent that is started in a terminal goes to its folder from another workspace, and it is said why.
   * @throws NotOpenedError for one that can go on nowhere: why, and what its owner can do
   */
  async forPress(session: InOrca, folder: string | null, added: (folder: string) => void): Promise<InOrca> {
    if (!folder) return session
    const { agent } = session
    const isStarted = isStartedInFolder(agent)
    const isThere = await this.#computer.hasFolder(folder)
    const place = isThere ? await this.of(folder, agent) : undefined
    if (place) return { ...session, workspaceId: place.id }
    if (isStarted && (!isThere || await this.isTooMuch(folder))) return session
    if (!isThere) throw new NotOpenedError(`它原来的文件夹 ${folder} 不在了，可能删掉、改名或者挪走了`)
    if (await this.isTooMuch(folder)) throw new NotOpenedError(`它在 ${folder} 里，那是整个主文件夹或者整个盘，不会自己加到 Orca。要在那里接着用，先到 Orca 左边栏里自己添加它`)
    const now = await this.added(folder, agent).catch((error: Error) => {
      if (!isStarted) throw error
      return null // why is in the log; it goes on all the same, and what is said then names the folder
    })
    if (now === null) return session
    if (!now) throw new NotOpenedError(`文件夹 ${folder} 已经加到 Orca，Orca 还没有把它列出来。过几秒再点一次`)
    added(folder)
    return { ...session, workspaceId: now.id }
  }

  /** The place of a session that somebody writes into, whoever that is: its owner has nothing to do for it. null where its folder cannot become one: why is in the log. */
  async forWords(folder: string, agent: string, added: (folder: string) => void): Promise<Workspace | null> {
    const place = await this.of(folder, agent)
    if (place || await this.isTooMuch(folder)) return place ?? null
    const now = await this.added(folder, agent).catch(() => null)
    if (now) added(folder)
    return now ?? null
  }

  /** Makes a folder a project of Orca's. Orca takes it for a repository unless it is told that it is none. */
  async #add(folder: string): Promise<void> {
    const kind = await this.#computer.hasFolder(path.join(folder, '.git')) ? 'git' : 'folder'
    await this.#computer.askOrca('repo', 'add', '--path', folder, '--kind', kind).catch((error: Error) => {
      logged(this.#orca.log, `没能把 ${folder} 加到 Orca：${error.message}`, { what: '没能把一个文件夹加到 Orca', error })
      throw new NotOpenedError(`Orca 没有加上文件夹 ${folder}。到 Orca 左边栏里自己添加它`)
    })
  }

  /** The workspace of a folder that is none of Orca's yet, once it is added; undefined where Orca does not list it in time. */
  async added(folder: string, agent: string): Promise<Workspace | undefined> {
    await this.#add(folder)
    let found: Workspace | undefined
    await until(ADDED_LIMIT, async () => {
      found = await this.of(folder, agent)
      return found
    })
    return found
  }
}
