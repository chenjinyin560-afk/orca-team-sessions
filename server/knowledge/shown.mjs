/** What people are shown of the team's knowledge: the page as a whole, one entry, and what a session has read of it. */
import { sourceOf } from '../../host/agents.mjs'
import { matchFor } from '../words.mjs'
import { OLDER } from './for-older.mjs'
import { lacksIn } from './lacking.mjs'
import { WAITS_FOR } from './proposals.mjs'

const MOST_USING = 20

/**
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, found: ReturnType<typeof import('./found.mjs').createFound>,
 *   skill: ReturnType<typeof import('./skill.mjs').createSkill>, settings: ReturnType<typeof import('./settings.mjs').createSettings>,
 *   connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>, runs: ReturnType<typeof import('./runs.mjs').createRuns> }} parts
 */
export function createShown({ tables, store, entries, proposals, found, skill, settings, connection, runs }) {
  const nameOf = (userId) => store.findUser(userId)?.name ?? ''
  const personOf = (userId) => ({ id: userId, name: nameOf(userId) })
  /** Where something was said, for somebody who may go there now; without a word of it for a session that is not open to them any more. Whose it is stands on the session itself: the knowledge is of what was done, and not of who did it. */
  const placeFor = (user) => ({ sessionId, seq, quote }) => {
    const session = store.getSession(sessionId)
    return session && store.roleOf(user.id, session) ? { ...OLDER.place, sessionId, seq, quote, title: session.title, agent: sourceOf(session.sourceId).agent } : { ...OLDER.place, sessionId: null, seq: 0, quote: '', title: '', agent: null }
  }
  const entryFor = (user) => {
    const [place, revs] = [placeFor(user), entries.revs()]
    return ({ id, state, kind, when, do: act, good, repository, sure, places, by, at }) => ({ ...OLDER.entry, id, rev: revs.get(id), state, kind, when, do: act, good, repository, sure, by: personOf(by), at, places: places.map(place) })
  }

  function page(user) {
    const [show, place] = [entryFor(user), placeFor(user)]
    const { isOn: isNightly, at, monthly } = settings.get()
    const { byId, ...agent } = connection.shown() ?? {}
    const difference = ({ id, runId, at: since = 0, isOutdated, what, entries: ids, kind, when, do: act, good, repository, sure, why, places, editedBy = null }) => ({
      ...OLDER.proposal, id, at: since, until: since + WAITS_FOR, isOutdated: isOutdated === true, runId, what, entries: ids, kind, when, do: act, good, repository, sure, why, lacks: lacksIn({ when, do: act, good }), places: places.map(place),
      editedBy: editedBy && nameOf(editedBy)
    })
    const [waiting, revs] = [proposals.list(), entries.revs()]
    /** Where nothing else was found, only if it would make a difference. */
    const hasDraft = () => user.isAdmin && (waiting.length > 0 || skill.coming([]).version !== null)
    return {
      ...OLDER.page, entries: entries.all().map(show), groups: skill.groups(), proposals: waiting.map((one) => ({ ...difference(one), seal: found.sealOf(one, revs) })),
      version: entries.versions().versions[0] ?? null, repositories: repositories(user), skill: skill.isThere() ? { version: skill.version(), draft: hasDraft() ? skill.draftSeal() : '' } : null,
      night: {
        ...OLDER.night, isOn: isNightly, at, monthly, agent: byId ? { ...agent, by: personOf(byId) } : null, admins: store.listMembers().filter(({ isAdmin }) => isAdmin).map(({ name }) => name), ...runs.latest()
      }
    }
  }

  /** Those that this person sees sessions of: each can have something of its own in the standard. */
  function repositories(user) {
    return tables.all(`SELECT DISTINCT remote AS name FROM sessions WHERE remote != '' AND (owner_id = ? OR visibility = 'team') ORDER BY remote`, user.id).map(({ name }) => name)
  }

  function detail(user, id) {
    const entry = entries.one(id)
    const usedBy = sayingSo(entry.id).map((sessionId) => placeFor(user)({ sessionId, seq: 0, quote: '' })).filter(({ sessionId }) => sessionId !== null)
    return { ...OLDER.detail, ...entryFor(user)(entry), usedBy: usedBy.map(({ sessionId, title, agent }) => ({ sessionId, title, agent })), history: entries.history(entry.id).map((change) => ({ ...OLDER.change, ...change })) }
  }

  /** The sessions in which an agent says that it went by this entry, as the skill asks it to, the last one first: by what was said in those that somebody shared, and by nothing else. */
  function sayingSo(id) {
    const line = new RegExp(`用了团队知识\\s*#${id}(?!\\d)`)
    const said = tables.all('SELECT i.session_id AS sessionId, i.json FROM words w JOIN items i ON i.seq = w.rowid WHERE words MATCH ? ORDER BY i.seq DESC LIMIT 300', matchFor(`用了团队知识 #${id}`))
    return [...new Set(said.flatMap(({ sessionId, json }) => (line.test(json) ? [sessionId] : [])))].slice(0, MOST_USING)
  }

  return { page, detail }
}
