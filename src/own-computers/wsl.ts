/**
 * Whose WSL it is. Two computers of one person can each have an `Ubuntu`, and `wsl:Ubuntu` is all that Orca calls either:
 * so the team server is told on which computer one is as well, and here only those of this computer keep that name.
 */
import { hostname } from 'node:os'

const WSL = 'wsl:'
export const isWsl = (place: string): boolean => place.startsWith(WSL)
/** As Windows calls it. */
export const distributionOf = (place: string): string => place.slice(WSL.length)

/** What the server is told of where a computer is that gets connected from here. No distribution has an `@` in its name. */
export const placeToTell = (place: string, here = hostname()): string => (isWsl(place) ? `${place}@${here}` : place)

const PARTS = /^(wsl:[^@]*)(?:@(.*))?$/

/**
 * This person's computers with the places that they have as seen from here. One in a WSL of another computer is one that
 * another Orca of theirs looks after, like that computer itself. A plugin from before did not say on which one it is: that
 * is taken to be here, until one is that says so.
 */
export function asSeenHere<T extends { place: string; name: string }>(hosts: T[], here = hostname()): T[] {
  const known = new Set(hosts.map(({ place }) => PARTS.exec(place)).flatMap((parts) => (parts?.[2] === here ? parts[1] : [])))
  return hosts.map((host) => {
    const [, place, of] = PARTS.exec(host.place) ?? []
    if (place === undefined) return host
    if (of === here || (of === undefined && !known.has(place))) return { ...host, place }
    return { ...host, place: 'local', name: `${of ?? host.name} 上的 WSL ${distributionOf(place)}` }
  })
}
