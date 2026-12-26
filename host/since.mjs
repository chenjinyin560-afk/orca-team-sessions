/**
 * Since when a system account is its person's: whatever was last used there before may be somebody else's, and does
 * not go to another computer. Session files do not say whose they are, but each program in the home folder notes who it ran for,
 * and since when. The newest of these notes is about whoever had the account last. A note about another team server is
 * about somebody of whom nobody here can tell whether they are this person: it counts as somebody else's, unless it has
 * the very id that this person has there, as when the same server has another address by now.
 */

/**
 * @param {{ server?: string, hostId?: string, userId?: string, since?: number, known?: Record<string, { sharedId: string }> }[]} notes
 *   of every program in this home folder, from before this one started
 * @param {{ server: string, hostId: string, userId: string }} now who it runs for now
 * @returns {{ since: number, ifOwn?: { notes: Set<string>[], since: number } }} 0 if nobody else ever had it, as far as that is known. `ifOwn`:
 *   older programs did not note whom they ran for; if each of these notes has a session of this person's, that `since` is right
 */
export function sinceWhen(notes, { server, hostId, userId }) {
  const [own, others, unsigned] = [[], [], []]
  for (const one of notes) {
    if (!one.hostId) continue
    if (one.server !== server && one.userId !== userId) others.push(one)
    else if (one.hostId === hostId || one.userId === userId) own.push(one)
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
