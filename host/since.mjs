/**
 * Since when a system account is its person's: whatever was last used there before may be somebody else's, and is not
 * stored by itself. Session files do not say whose they are, but each program in the home folder notes who it ran for,
 * and since when. The newest of these notes is about whoever had the account last.
 */

/**
 * @param {{ server?: string, hostId?: string, userId?: string, since?: number, known?: Record<string, { sharedId: string }> }[]} notes
 *   of every program in this home folder, from before this one started
 * @param {{ server: string, hostId: string, userId: string }} now who it runs for now
 * @returns {{ since: number, ifOwn?: { notes: Set<string>[], since: number } }} 0 if nobody else ever had it. `ifOwn`:
 *   older programs did not note whom they ran for; if each of these notes has a session of this person's, that `since` is right
 */
export function sinceWhen(notes, { server, hostId, userId }) {
  const [own, others, unsigned] = [[], [], []]
  for (const one of notes) {
    if (one.server !== server || !one.hostId) continue
    if (one.hostId === hostId || one.userId === userId) own.push(one)
    else (one.userId ? others : unsigned).push(one)
  }
  const before = newest(notes.filter((one) => !others.includes(one)))
  if (others.length > 0 && (own.length === 0 || newest(others) > before)) return { since: Date.now() }
  // A program that notes for whom it runs has judged those from before then already.
  if (unsigned.length === 0 || own.some((one) => one.userId)) return { since: before }
  const sessions = unsigned.map(({ known = {} }) => new Set(Object.values(known).map(({ sharedId }) => sharedId)))
  return { since: Date.now(), ifOwn: { notes: sessions, since: before } }
}

const newest = (notes) => Math.max(0, ...notes.map(({ since }) => since ?? 0))
