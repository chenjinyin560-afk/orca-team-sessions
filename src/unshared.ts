/**
 * What the panel and the worker call a session of one's own that the team server does not have, where every other one goes
 * by the name that the server gave it: by the computer that it is on, and the name that it has there. So it can be read,
 * written into and gone on with like those. Only this file writes such a name or takes one apart.
 */
const [HERE, ELSEWHERE] = ['here', 'at']

/** `hostId`: null for this very computer. `sourceId`: what it would be called on the server, see `host/agents.mjs`. */
export type Unshared = { hostId: string | null; sourceId: string }

export const unsharedId = ({ hostId, sourceId }: Unshared): string => (hostId === null ? `${HERE} ${sourceId}` : `${ELSEWHERE} ${hostId} ${sourceId}`)

/** @returns the same taken apart; null for a session that is on the server */
export function unsharedIn(id: string): Unshared | null {
  const [where, ...rest] = id.split(' ')
  if (where === HERE && rest.length > 0) return { hostId: null, sourceId: rest.join(' ') }
  return where === ELSEWHERE && rest.length > 1 ? { hostId: rest[0], sourceId: rest.slice(1).join(' ') } : null
}
export const isUnshared = (id: string): boolean => unsharedIn(id) !== null
