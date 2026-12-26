/** What is laid out for the agents of a run beside what was said in the sessions: the present knowledge, the skill by which it is looked up, and what administrators did not want. */
import { now } from '../clock.mjs'

/** Of what was not wanted, how far back the agent is told. */
const LAST_TIMES = 30 * 86_400_000

/**
 * @param {{ store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, sources: ReturnType<typeof import('./sources.mjs').createSources>,
 *   proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createMaterials({ store, entries, sources, proposals, skill }) {
  /** @param {object[]} sessions of this run @returns besides what is laid out `quoted`: of which other sessions something stands in there, with the entries that are from them */
  return function materials(sessions) {
    const titleOf = ({ sessionId }) => (sessionId && sources.mayRead(sessionId) ? store.getSession(sessionId)?.title : null)
    return {
      quoted: [...new Set(entries.all().flatMap(({ places }) => places.filter(titleOf).map(({ sessionId }) => sessionId)))].map((id) => ({ id })),
      entries: entries.all().map(({ id, kind, when, do: act, good, repository, sure, at, places }) => ({
        id, kind, when, do: act, good, repository, sure, takenAt: at, places: places.flatMap((place) => (titleOf(place) ? [{ title: titleOf(place), quote: place.quote }] : []))
      })),
      last: proposals.notTaken(now() - LAST_TIMES), skill: skill.textNow(),
      sessions: sessions.filter(({ id }) => sources.mayRead(id)).map(({ id: _, ownerId: __, original: ___, ...session }) => session)
    }
  }
}
