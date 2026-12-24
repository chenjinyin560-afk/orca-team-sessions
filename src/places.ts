/** Which computer a workspace is on, where its folder is there, and what is inside that. */
import { posix, win32 } from 'node:path'

const WSL_FOLDER = /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)/i

/** Orca's name for the computer: `local`, `ssh:…`; and `wsl:…` for a distribution, a computer of its own here. */
export function placeOf({ path, hostId }: { path: string; hostId: string | null }): string {
  const distribution = WSL_FOLDER.exec(path)?.[1]
  return distribution ? `wsl:${distribution}` : (hostId ?? 'local')
}

/** The folder as programs on that computer know it. */
export function folderOf({ path }: { path: string }): string {
  return WSL_FOLDER.test(path) ? path.replace(WSL_FOLDER, '').replaceAll('\\', '/') || '/' : path
}

/** A folder on Windows itself: how it is written says so, as this computer may run something else. */
export const isOnWindows = (folder: string) => /^(?:[a-z]:|\\\\)/i.test(folder)

/** The way from one folder to another on the same computer: empty if they are one and the same, null if the other is not inside. */
export function wayInto(outer: string, folder: string): string | null {
  const { relative, isAbsolute, sep } = isOnWindows(outer) ? win32 : posix
  const way = relative(outer, folder)
  return isAbsolute(way) || `${way}${sep}`.startsWith(`..${sep}`) ? null : way
}

/** What to call a computer that has not told its own name yet. */
export function describePlace(place: string, projects: string[]): string {
  const [kind, name] = [place.slice(0, place.indexOf(':')), place.slice(place.indexOf(':') + 1)]
  if (kind === 'wsl') return `WSL ${name}`
  const examples = [...new Set(projects)].slice(0, 2).join('、')
  return `${kind === 'ssh' ? 'SSH 电脑' : '远程电脑'}${examples && `（项目 ${examples}）`}`
}
