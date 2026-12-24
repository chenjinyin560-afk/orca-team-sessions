/** What is laid out for the agents of a run beside what was said in the sessions: the present knowledge with what came of it, and what people did not take. */
import { now } from '../clock.mjs'

/** Of what people did not take, how far back the agent is told. */
const LAST_TIMES = 30 * 86_400_000

/**
 * @param {{ store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, sources: ReturnType<typeof import('./sources.mjs').createSources>, use: ReturnType<typeof import('./use.mjs').createUse>, roots: ReturnType<typeof import('./roots.mjs').createRoots>,
 *   proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill>, trials: ReturnType<typeof import('./trials.mjs').createTrials> }} parts
 */
export function createMaterials({ store, entries, sources, use, roots, proposals, skill, trials: said }) {
  /** @param {object[]} sessions of this run */
  return function materials(sessions) {
    const nameOf = (userId) => store.findUser(userId)?.name ?? ''
    const titleOf = ({ sessionId }) => (sessionId && sources.mayRead(sessionId) ? store.getSession(sessionId)?.title : null)
    const since = now() - LAST_TIMES
    return {
      entries: entries.all().filter(({ state }) => state === 'on' || state === 'weak').map(({ id, kind, when, do: act, good, repository, sure, by, at, places, state, wrong }) => ({
        id, kind, when, do: act, good, repository, sure, takenBy: nameOf(by), takenAt: at, state, wrong: wrong?.why ?? '', use: use.ofEntry(id), trial: said.of(id),
        places: places.flatMap((place) => (titleOf(place) ? [{ title: titleOf(place), quote: place.quote }] : []))
      })),
      roots: roots.forAgent(), last: proposals.notTaken(since), skill: skill.forAgent(since),
      sessions: sessions.filter(({ id }) => sources.mayRead(id)).map(({ id: _, ownerId: __, original: ___, ...session }) => session)
    }
  }
}
