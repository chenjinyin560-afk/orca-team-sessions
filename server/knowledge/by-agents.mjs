/** What an agent of somebody's asks for by `team know`, through the Orca of its person. */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'

/** An agent reads that many of those that it has found. */
const MOST_FETCHED = 8

/**
 * @param {{ tables: import('./tables.mjs').Tables, visible: (sessionId: unknown) => string | null, entries: ReturnType<typeof import('./entries.mjs').createEntries>, skill: ReturnType<typeof import('./skill.mjs').createSkill>,
 *   use: ReturnType<typeof import('./use.mjs').createUse> }} parts `visible`: a session as far as the whole team may see it
 */
export function createByAgents({ tables, visible, entries, skill, use }) {
  /** The session that an agent asks from, by the name that it has on its computer; null for one that is not open to the whole team: that is not noted down anywhere. */
  const sessionFor = (user, source) => (typeof source === 'string' ? visible(tables.get('SELECT id FROM sessions WHERE owner_id = ? AND source_id = ?', user.id, source)?.id) : null)

  const forAgent = ({ id, kind, when, do: act, good, repository, sure }) => ({ id, kind, when, do: act, good, repository, note: sure === 'middle' ? '只看到做成过一部分，照着做的时候自己再核对一遍' : '' })

  /** What an agent has found in the copy on its computer, as it is here now. What it was looking for does not come here: that is often an error, word for word, from a session that is nobody else's. @param {unknown} ids */
  function fetch(user, { ids, session }) {
    const wanted = (Array.isArray(ids) ? ids : []).slice(0, MOST_FETCHED).map(Number)
    const all = new Map(entries.all().map((entry) => [entry.id, entry]))
    const found = wanted.flatMap((id) => all.get(id) ?? [])
    use.noteLookup({ userId: user.id, sessionId: sessionFor(user, session), what: 'find', entries: found.map(({ id }) => id), version: skill.version() })
    return { found: found.map(forAgent) }
  }

  function showOne(user, id, session) {
    const entry = entries.one(id)
    if (entry.state !== 'on') throw new Refusal(404, 'not_found', `没有第 ${id} 条，可能已经撤下了`)
    use.noteLookup({ userId: user.id, sessionId: sessionFor(user, session), what: 'show', entries: [entry.id], version: skill.version() })
    return { found: [forAgent(entry)] }
  }

  /** What each computer keeps a copy of, for when this server cannot be reached. `owner`: whose copy it is. */
  function handed({ user }) {
    const rank = use.rankOf()
    return { at: now(), owner: user.id, entries: entries.all().map((entry) => ({ ...forAgent(entry), signs: entry.signs, said: entry.said, rank: rank.get(entry.id) ?? 0 })) }
  }

  return { fetch, showOne, handed }
}
