/**
 * In which workspace a session begins that a question from Feishu opens. Its owner chooses it in the panel, once; in Feishu
 * nobody is asked. As long as they have chosen none, it is the one that they used last; and where there is none either, the
 * folder that Orca has for a Bot, which belongs to no project.
 */
import type { WorkspaceChoice } from '../../protocol'
import type { Parts } from '../../worker/parts'
import type { BeginIn } from './protocol'

const KEPT = 'feishu begins in'

export class BeginWhere {
  readonly #parts: Pick<Parts, 'orca' | 'computers' | 'hands'>

  constructor(parts: Pick<Parts, 'orca' | 'computers' | 'hands'>) {
    this.#parts = parts
  }

  /** Those that a session can begin in now, and the one that it would begin in. */
  async all(): Promise<BeginIn> {
    const { orca, computers, hands } = this.#parts
    const [listed, kept, usual] = await Promise.all([computers.workspaces(''), orca.storage.get(KEPT).catch(() => null), hands.usual().catch(() => null)])
    const workspaces = listed.filter(({ ready }) => ready)
    const at = (id: unknown) => workspaces.find((one) => one.id === id)
    return { workspaces, workspaceId: (at(kept) ?? at(usual?.workspace?.id) ?? homeIn(workspaces) ?? workspaces[0])?.id ?? null }
  }

  async keep(workspaceId: string): Promise<void> {
    if (!(await this.all()).workspaces.some(({ id }) => id === workspaceId)) throw new Error('这个工作区不在了，或者那台电脑没有连上。换一个')
    await this.#parts.orca.storage.set(KEPT, workspaceId)
  }
}

/** Orca says of no workspace that it is the home of a Bot: it is a folder on this computer without a project, which is then called like itself (`projectOf` in places.ts). */
function homeIn(workspaces: WorkspaceChoice[]): WorkspaceChoice | undefined {
  const without = workspaces.filter(({ here, branch, name, project }) => here && !branch && project === name)
  return without.find(({ name }) => /^home$/i.test(name)) ?? without[0]
}
