/** What people are shown of the team's knowledge: the page as a whole, one entry, and what a session has read of it. */
import { sourceOf } from '../../host/agents.mjs'
import { OLDER } from './for-older.mjs'
import { WAITS_FOR } from './proposals.mjs'
import { TIMES } from './settings.mjs'

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, found: ReturnType<typeof import('./found.mjs').createFound>,
 *   standards: ReturnType<typeof import('./standards.mjs').createStandards>, skill: ReturnType<typeof import('./skill.mjs').createSkill>, settings: ReturnType<typeof import('./settings.mjs').createSettings>,
 *   connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>, runs: ReturnType<typeof import('./runs.mjs').createRuns>, sources: ReturnType<typeof import('./sources.mjs').createSources>, use: ReturnType<typeof import('./use.mjs').createUse> }} parts
 */
export function createShown({ tables, store, entries, proposals, found, standards, skill, settings, connection, runs, sources, use }) {
  const nameOf = (userId) => store.findUser(userId)?.name ?? ''
  const personOf = (userId) => ({ id: userId, name: nameOf(userId) })
  /** Where something was said, for somebody who may go there now; without a name or a word of it for a session that is not open to them any more. */
  const placeFor = (user) => ({ sessionId, seq, quote }) => {
    const session = store.getSession(sessionId)
    return session && store.roleOf(user.id, session) ? { sessionId, seq, quote, title: session.title, owner: session.owner, ownerId: session.ownerId, agent: sourceOf(session.sourceId).agent } : { sessionId: null, seq: 0, quote: '', title: '', owner: '', ownerId: '', agent: null }
  }
  const entryFor = (user) => {
    const [place, rank, revs] = [placeFor(user), use.rankOf(), entries.revs()]
    return ({ id, state, kind, when, do: act, good, repository, sure, places, by, at }) => ({ ...OLDER.entry, id, rev: revs.get(id), state, kind, when, do: act, good, repository, sure, by: personOf(by), at, places: places.map(place), rank: rank.get(id) ?? 0 })
  }

  function page(user) {
    const [show, place] = [entryFor(user), placeFor(user)]
    const { model, isOn: isNightly, at, sessions, monthly } = settings.get()
    const { byId, ...agent } = connection.shown() ?? {}
    const { last, ...night } = runs.latest()
    const difference = ({ id, runId, at: since = 0, isOutdated, what, entries: ids, kind, when, do: act, good, repository, sure, why, places, editedBy = null }) => ({
      ...OLDER.proposal, id, at: since, until: since + WAITS_FOR, isOutdated: isOutdated === true, runId, what, entries: ids, kind, when, do: act, good, repository, sure, why, places: places.map(place), people: new Set(places.map(({ ownerId: owner }) => owner)).size,
      editedBy: editedBy && nameOf(editedBy)
    })
    const [now, waiting, revs] = [skill.shown(), proposals.list(), entries.revs()]
    /** Where nothing else was found, only if it would make a difference. */
    const hasDraft = () => user.isAdmin && (waiting.length > 0 || skill.coming([]).version !== null)
    return {
      ...OLDER.page, entries: entries.all().map(show), proposals: waiting.map((one) => ({ ...difference(one), seal: found.sealOf(one, revs) })),
      version: entries.versions().versions[0] ?? null, ideas: standards.ideas(), kinds: standards.kinds(), repositories: repositories(user), skill: now && { ...now, draft: hasDraft() ? skill.draftSeal() : '' },
      night: {
        isOn: isNightly, at, times: TIMES, sessions, monthly, model, agent: byId ? { ...agent, by: personOf(byId) } : null, admins: store.listMembers().filter(({ isAdmin }) => isAdmin).map(({ name }) => name), ...night,
        last: last && { ...last, written: (last.written?.changes ?? []).filter(({ places }) => places.every(({ sessionId }) => sources.mayRead(sessionId))).length }
      }
    }
  }

  /** For which repositories an entry can be: those that this person sees sessions of. */
  function repositories(user) {
    return tables.all(`SELECT DISTINCT remote AS name FROM sessions WHERE remote != '' AND (owner_id = ? OR visibility = 'team') ORDER BY remote`, user.id).map(({ name }) => name)
  }

  function detail(user, id) {
    const entry = entries.one(id)
    return { ...OLDER.detail, ...entryFor(user)(entry), why: entry.why, history: entries.history(entry.id).map((change) => ({ ...OLDER.change, ...change })) }
  }

  /** What a session has asked for, as it reads now. */
  function usedIn(sessionId) {
    const all = new Map(entries.all().map((entry) => [entry.id, entry]))
    return { used: use.inSession(sessionId).flatMap((id) => (all.has(id) ? [{ ...OLDER.used, id, when: all.get(id).when, do: all.get(id).do }] : [])) }
  }

  return { page, detail, usedIn }
}
