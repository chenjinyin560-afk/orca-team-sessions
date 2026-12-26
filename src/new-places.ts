/**
 * Folders on this computer that hold a project and are none of Orca's yet: a session can go on in one all the same, as the
 * folder is added when that is begun. Nobody has to open it in Orca first. They are known by one's own sessions, which
 * were in them; a clone in which no agent ever was cannot be found.
 */
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { git } from '../host/files.mjs'
import { ORCA } from './orca-chats'
import type { FromProgram } from './own-list'
import { NEW } from './place-ids'
import { wayInto } from './places'
import { SessionPlaces } from './session-place'
import { COMPUTER, type Workspace } from './session-starter'

/** So many at most: somebody can have been in many copies of a project. */
const MOST = 3

/** `id`: see `isNewPlace`. */
export type NewPlace = { id: string; folder: string; branch: string }

/** What is asked of the computer. Tests have their own. */
const OUTSIDE = { ...COMPUTER, ...ORCA, git }

export class NewPlaces {
  readonly #places: SessionPlaces
  readonly #computer: typeof OUTSIDE

  constructor(orca: OrcaWorkerApi, computer = OUTSIDE) {
    this.#computer = computer
    this.#places = new SessionPlaces(orca, computer)
  }

  /**
   * Those of a project, the one that was used last first. `sessions`: this person's on this computer, the newest first; `known`:
   * the folders of Orca's workspaces here. A session can have been further inside: the folder is all of the repository.
   */
  async of(project: string, sessions: FromProgram['sessions'], known: string[]): Promise<NewPlace[]> {
    const folders = [...new Set(sessions.flatMap((one) => (one.project === project && one.folder ? [one.folder] : [])))]
    const found = new Map<string, NewPlace>()
    for (const inside of folders) {
      if (found.size === MOST) break
      if (known.some((one) => wayInto(one, inside) !== null) || !await this.#computer.hasFolder(inside)) continue
      const top = await this.#computer.git(inside, 'rev-parse', '--show-toplevel') as string
      const folder = top ? path.resolve(top) : inside
      if (found.has(folder) || known.some((one) => wayInto(one, folder) !== null) || await this.#places.isTooMuch(folder)) continue
      found.set(folder, { id: `${NEW}${folder}`, folder, branch: await this.#computer.git(folder, 'branch', '--show-current') as string })
    }
    return [...found.values()]
  }

  /** The workspace of such a place, once its folder is added; for whoever pressed. */
  async added(id: string): Promise<{ workspace: Workspace; folder: string }> {
    const folder = id.slice(NEW.length)
    if (!await this.#computer.hasFolder(folder)) throw new Error(`文件夹 ${folder} 不在了，可能删掉、改名或者挪走了`)
    // Of any agent, it has to be this very folder, as of Codex.
    const workspace = await this.#places.of(folder, 'codex') ?? await this.#places.added(folder, 'codex')
    if (!workspace) throw new Error(`文件夹 ${folder} 已经加到 Orca，Orca 还没有把它列出来。过几秒再点一次`)
    return { workspace, folder }
  }
}
