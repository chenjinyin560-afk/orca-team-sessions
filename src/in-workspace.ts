/**
 * In which workspace of Orca's a session is, which is how Orca divides them: in its sidebar, and in its history. Orca says
 * it of those that it lists; of the others this finds it out from the folder that they began in, the same way for every computer.
 */
import { around, nameOfFolder } from './places'
import type { InWorkspace, Space } from './protocol'

/** One as the Orca that has it tells of it. `folder`: as programs on its computer know it. `id`: only of this very Orca's. */
export type Told = InWorkspace & { id?: string; folder: string }

type At = { folder?: string; workspaceId?: string | null }

/** The nearest one around it; one that Orca names needs no folder. */
function foundIn({ folder, workspaceId }: At, there: Told[] | undefined, all: Told[] | undefined): Told | undefined {
  const inOrca = workspaceId ? all?.find(({ id }) => id === workspaceId) : undefined
  return inOrca ?? (there && folder !== undefined ? around(there, folder)[0]?.one : undefined)
}

/**
 * @param there the workspaces on the session's computer
 * @param all those of every computer that the same Orca has: on Windows it lists the sessions in WSL with its own
 * @returns null when it is in none of them; undefined when nobody says which there are, or what its folder is
 */
export function workspaceOf(at: At, there: Told[] | undefined, all = there): InWorkspace | null | undefined {
  if (!there) return undefined
  const found = foundIn(at, there, all)
  if (!found) return at.folder === undefined && at.workspaceId !== null ? undefined : null
  const { name, project, branch } = found
  return { name, project, branch }
}

/**
 * The place that its owner knows it by, whichever agent it is of: one that was begun further in belongs to the workspace
 * around it, as in Orca's own lists; one that is in none, to the folder that it was begun in. undefined when nobody says either.
 */
export function spaceOf(at: At, there: Told[] | undefined, all = there): Space | undefined {
  const found = foundIn(at, there, all)
  if (found) return { name: found.name, folder: found.folder, ...(found.project && { project: found.project }) }
  return at.folder ? { name: nameOfFolder(at.folder), folder: at.folder } : undefined
}
