/**
 * In which workspace of Orca's a session is, which is how Orca divides them: in its sidebar, and in its history. Orca says
 * it of those that it lists; of the others this finds it out from the folder that they began in, the same way for every computer.
 */
import { around } from './places'
import type { InWorkspace } from './protocol'

/** One as the Orca that has it tells of it. `folder`: as programs on its computer know it. `id`: only of this very Orca's. */
export type Told = InWorkspace & { id?: string; folder: string }

/**
 * @param there the workspaces on the session's computer
 * @param all those of every computer that the same Orca has: on Windows it lists the sessions in WSL with its own
 * @returns null when it is in none of them; undefined when nobody says which there are, or what its folder is
 */
export function workspaceOf({ folder, workspaceId }: { folder?: string; workspaceId?: string | null }, there: Told[] | undefined, all = there): InWorkspace | null | undefined {
  if (!there) return undefined
  const inOrca = workspaceId ? all?.find(({ id }) => id === workspaceId) : undefined
  const found = inOrca ?? (folder === undefined ? undefined : around(there, folder)[0]?.one)
  if (!found) return folder === undefined && workspaceId !== null ? undefined : null
  const { name, project, branch } = found
  return { name, project, branch }
}
