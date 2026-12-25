/** What is laid out for the agents of a run beside what was said in the sessions: the present knowledge with what came of it, and what administrators did not want. */
import { now } from '../clock.mjs'

/** Of what was not wanted, how far back the agent is told. */
const LAST_TIMES = 30 * 86_400_000

/**
 * @param {{ store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, sources: ReturnType<typeof import('./sources.mjs').createSources>, use: ReturnType<typeof import('./use.mjs').createUse>,
 *   proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createMaterials({ store, entries, sources, use, proposals, skill }) {
  /** @param {object[]} sessions of this run */
  return function materials(sessions) {
    const nameOf = (userId) => store.findUser(userId)?.name ?? ''
    const titleOf = ({ sessionId }) => (sessionId && sources.mayRead(sessionId) ? store.getSession(sessionId)?.title : null)
    return {
      entries: entries.all().map(({ id, kind, when, do: act, good, repository, sure, by, at, places }) => ({
        id, kind, when, do: act, good, repository, sure, takenBy: nameOf(by), takenAt: at, looked: use.lookedUp(id), places: places.flatMap((place) => (titleOf(place) ? [{ title: titleOf(place), quote: place.quote }] : []))
      })),
      last: proposals.notTaken(now() - LAST_TIMES), skill: skill.forAgent(),
      sessions: sessions.filter(({ id }) => sources.mayRead(id)).map(({ id: _, ownerId: __, original: ___, ...session }) => session)
    }
  }
}
