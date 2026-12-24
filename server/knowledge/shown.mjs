/** What people are shown of the team's knowledge: the page as a whole, one entry, and what a session has read of it. */
import { sourceOf } from '../../host/agents.mjs'
import { TIMES } from './settings.mjs'

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, found: ReturnType<typeof import('./found.mjs').createFound>,
 *   roots: ReturnType<typeof import('./roots.mjs').createRoots>, standards: ReturnType<typeof import('./standards.mjs').createStandards>, skill: ReturnType<typeof import('./skill.mjs').createSkill>, settings: ReturnType<typeof import('./settings.mjs').createSettings>,
 *   connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>, runs: ReturnType<typeof import('./runs.mjs').createRuns>, sources: ReturnType<typeof import('./sources.mjs').createSources>, use: ReturnType<typeof import('./use.mjs').createUse>, trials: ReturnType<typeof import('./trials.mjs').createTrials> }} parts
 */
export function createShown({ tables, store, entries, proposals, found, roots, standards, skill, settings, connection, runs, sources, use, trials }) {
  const nameOf = (userId) => store.findUser(userId)?.name ?? ''
  const personOf = (userId) => userId && { id: userId, name: nameOf(userId) }
  /** Where something was said, for somebody who may go there now; without a name or a word of it for a session that is not open to them any more. */
  const placeFor = (user) => ({ sessionId, seq, quote }) => {
    const session = sessionId ? store.getSession(sessionId) : null
    return session && store.roleOf(user.id, session) ? { sessionId, seq, quote, title: session.title, owner: session.owner, ownerId: session.ownerId, agent: sourceOf(session.sourceId).agent } : { sessionId: null, seq: 0, quote: sessionId ? '' : quote, title: '', owner: '', ownerId: '', agent: null }
  }
  const entryFor = (user) => {
    const [place, rank, revs, counts, curing] = [placeFor(user), use.rankOf(), entries.revs(), use.counts(), new Set(roots.list().filter(({ state }) => state === 'doing' || state === 'done').map(({ entryId }) => entryId))]
    return ({ id, state, kind, when, do: act, good, repository, sure, places, origin, by, at, wrong, cured, heldAt = 0 }) => ({
      id, rev: revs.get(id), state, isCuring: curing.has(id), kind, when, do: act, good, repository, sure, origin, by: personOf(by), at, places: places.map(place), rank: rank.get(id) ?? 0, counts: counts.get(id) ?? { looked: 0, useful: 0, wrong: 0 },
      wrong: wrong && { ...wrong, by: personOf(wrong.by) }, cured: cured && { at: cured.at, by: nameOf(cured.by) }, trial: trials.of(id), doubt: state === 'on' ? use.doubtOf(id, Math.max(at, heldAt)) : null
    })
  }

  function page(user) {
    const [show, place] = [entryFor(user), placeFor(user)]
    const { model, isOn: isNightly, at, sessions, monthly } = settings.get()
    const { byId, ...agent } = connection.shown() ?? {}
    const { last, ...night } = runs.latest()
    const difference = ({ id, runId, ownerId = null, state, at: since = 0, isOutdated, what, entries: ids, kind, when, do: act, good, repository, sure, why, places, doubts = [], editedBy = null }) => ({
      id, isOwn: state === 'own', by: personOf(ownerId), at: since, isOutdated: isOutdated === true, runId, what, entries: ids, kind, when, do: act, good, repository, sure, why, places: places.map(place), people: new Set(places.map(({ ownerId: owner }) => owner)).size,
      // Written for the administrators.
      doubts: doubts.filter(({ by }) => user.isAdmin || by === user.id).map(({ by, why: said }) => ({ by: nameOf(by), isMine: by === user.id, why: said })), editedBy: editedBy && nameOf(editedBy)
    })
    const [now, waiting, revs] = [skill.shown(), proposals.list(user), entries.revs()]
    /** Where nothing else was found, only if it would make a difference. */
    const hasDraft = () => user.isAdmin && (waiting.some(({ runId }) => runId !== null) || skill.coming([]).version !== null)
    return {
      entries: entries.all().map(show), proposals: waiting.map((one) => ({ ...difference(one), seal: found.sealOf(one, revs) })), roots: roots.list().map((one) => ({ ...one, places: one.places.map(place) })),
      version: entries.versions()[0] ?? null, ideas: standards.ideas(), kinds: standards.kinds(), repositories: repositories(user), skill: now && { ...now, draft: hasDraft() ? skill.draftSeal() : '' },
      night: {
        isOn: isNightly, at, times: TIMES, sessions, monthly, model, agent: byId ? { ...agent, by: personOf(byId) } : null, admins: store.listMembers().filter(({ isAdmin }) => isAdmin).map(({ name }) => name), ...night,
        last: last && { ...last, written: last.written && last.written.changes.filter(({ what, places }) => what === 'out' || places.some(({ sessionId }) => sources.mayRead(sessionId))).map((one, nth) => difference({ ...one, id: nth, runId: last.id })) }
      }
    }
  }

  /** For which repositories somebody can write something down: those that they see sessions of. */
  function repositories(user) {
    return tables.all(`SELECT DISTINCT remote AS name FROM sessions WHERE remote != '' AND (owner_id = ? OR visibility = 'team') ORDER BY remote`, user.id).map(({ name }) => name)
  }

  function detail(user, id) {
    const entry = entries.one(id)
    const place = placeFor(user)
    const seen = tables.all('SELECT how, session_id AS sessionId, max(at) AS at FROM knowledge_checked WHERE entry_id = ? AND session_id IS NOT NULL GROUP BY session_id ORDER BY at DESC LIMIT 8', entry.id)
    const changes = entries.history(entry.id).map(({ black, ...one }) => ({ ...one, black: black && { by: nameOf(black.by), at: black.at } }))
    return { ...entryFor(user)(entry), why: entry.why, said: use.ofEntry(entry.id).said, history: changes, seen: seen.map(({ how, sessionId }) => ({ how, ...place({ sessionId, seq: 0, quote: '' }) })) }
  }

  /** The sessions over which a changed standard can be tried: the newest that the whole team may see. */
  function tryable(user) {
    return store.listSessions({ me: user.id, limit: 60 }).filter(({ id }) => sources.mayRead(id)).slice(0, 30).map(({ id, title, owner, updatedAt, sourceId }) => ({ id, title, owner, updatedAt, agent: sourceOf(sourceId).agent }))
  }

  function usedIn(user, sessionId) {
    return { used: use.inSession(sessionId, user.id).flatMap((fact) => {
      const entry = tables.get(`SELECT state, json_extract(json, '$.when') AS "when", json_extract(json, '$.do') AS "do" FROM knowledge_entries WHERE id = ?`, fact.id)
      return entry && entry.state !== 'no' ? [{ ...fact, ...entry }] : []
    }) }
  }

  return { page, detail, usedIn, tryable }
}
