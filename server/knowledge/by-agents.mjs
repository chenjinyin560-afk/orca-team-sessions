/** What an agent of somebody's asks for by `team know`, through the Orca of its person. */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'

/** An agent reads that many of those that it has found. */
const MOST_FETCHED = 8

/** That somebody asks, for what, and from where, is noted nowhere. @param {{ entries: ReturnType<typeof import('./entries.mjs').createEntries> }} parts */
export function createByAgents({ entries }) {
  const forAgent = ({ id, kind, when, do: act, good, repository, sure }) => ({ id, kind, when, do: act, good, repository, note: sure === 'middle' ? '只看到做成过一部分，照着做的时候自己再核对一遍' : '' })

  /** What an agent has found in the copy on its computer, as it is here now. What it was looking for does not come here: that is often an error, word for word, from a session that is nobody else's. @param {unknown} ids */
  function fetch({ ids }) {
    const wanted = (Array.isArray(ids) ? ids : []).slice(0, MOST_FETCHED).map(Number)
    const all = new Map(entries.all().map((entry) => [entry.id, entry]))
    return { found: wanted.flatMap((id) => all.get(id) ?? []).map(forAgent) }
  }

  function showOne(id) {
    const entry = entries.one(id)
    if (entry.state !== 'on') throw new Refusal(404, 'not_found', `没有第 ${id} 条，可能已经撤下了`)
    return { found: [forAgent(entry)] }
  }

  /** What each computer keeps a copy of, for when this server cannot be reached. `owner`: whose copy it is. */
  function handed({ user }) {
    return { at: now(), owner: user.id, entries: entries.all().map((entry) => ({ ...forAgent(entry), signs: entry.signs, said: entry.said })) }
  }

  return { fetch, showOne, handed }
}
