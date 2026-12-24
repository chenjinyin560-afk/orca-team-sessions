/**
 * What becomes of the entries: how often sessions have looked them up, by which version of the team's skill, and what
 * people and their agents say of them. It is noted here and nothing is decided by it: the agent that goes through the sessions
 * reads it, and so do people.
 *
 * What a session was looking for is only kept of one that the whole team may see. Of any other there is the number of the
 * entry and nothing else.
 */
import { now } from '../clock.mjs'

const DAY = 86_400_000
const RECENT = 30 * DAY
const [MOST_WORDS, MOST_MISSED] = [120, 40]
/** What stands beside an entry of a session that has done what it says. */
export const DID_IT = '照着做了一遍'

/** @param {{ tables: import('./tables.mjs').Tables }} server */
export function createUse({ tables }) {

  /** @param {'useful' | 'wrong'} how */
  function vote({ entryId, userId, sessionId = null, how, why = '' }) {
    return Number(tables.run('INSERT INTO knowledge_votes (entry_id, user_id, session_id, how, why, at) VALUES (?, ?, ?, ?, ?, ?)', entryId, userId, sessionId, how, why, now()).lastInsertRowid)
  }

  /** What somebody said without a reason, now that they have given one. */
  const forgetEmpty = (entryId, userId) => void tables.run(`DELETE FROM knowledge_votes WHERE entry_id = ? AND user_id = ? AND how = 'wrong' AND why IN ('', ?) AND at > ?`, entryId, userId, DID_IT, now() - DAY)
  const unvote = (id) => void tables.run('DELETE FROM knowledge_votes WHERE id = ?', id)

  /** @param {{ userId: string, sessionId: string | null, what: 'find' | 'show', words?: string, entries: number[], version: number }} looked `sessionId`: only of a session that the whole team may see */
  function noteLookup({ userId, sessionId, what, words = '', entries, version }) {
    tables.run('INSERT INTO knowledge_lookups (at, user_id, session_id, what, words, entries, version) VALUES (?, ?, ?, ?, ?, ?, ?)', now(), userId, sessionId, what, sessionId ? words.slice(0, MOST_WORDS) : '', JSON.stringify(entries), version)
  }

  /** What came of one entry in the last 30 days. `looked`: in how many sessions, or by whom where that is not known. */
  function ofEntry(id) {
    const since = now() - RECENT
    const { looked } = tables.get('SELECT count(DISTINCT coalesce(l.session_id, l.user_id || date(l.at / 1000, \'unixepoch\'))) AS looked FROM knowledge_lookups l, json_each(l.entries) e WHERE e.value = ? AND l.at > ?', id, since)
    const said = tables.all('SELECT v.how, u.name AS by, v.why, v.at FROM knowledge_votes v JOIN users u ON u.id = v.user_id WHERE v.entry_id = ? AND v.at > ? ORDER BY v.id DESC LIMIT 20', id, since)
    const count = (how) => tables.get('SELECT count(*) AS count FROM knowledge_votes WHERE entry_id = ? AND how = ? AND at > ?', id, how, since).count
    return { looked, useful: count('useful'), wrong: count('wrong'), said }
  }

  /** The same in numbers for all entries at once. @returns {Map<number, { looked: number, useful: number, wrong: number }>} */
  function counts() {
    const since = now() - RECENT
    const all = new Map()
    const of = (id) => all.get(id) ?? all.set(id, { looked: 0, useful: 0, wrong: 0 }).get(id)
    for (const { id, looked } of tables.all('SELECT e.value AS id, count(DISTINCT coalesce(l.session_id, l.user_id || date(l.at / 1000, \'unixepoch\'))) AS looked FROM knowledge_lookups l, json_each(l.entries) e WHERE l.at > ? GROUP BY e.value', since)) of(Number(id)).looked = looked
    for (const { id, how, count } of tables.all('SELECT entry_id AS id, how, count(*) AS count FROM knowledge_votes WHERE at > ? GROUP BY entry_id, how', since)) of(id)[how] = count
    return all
  }

  /** The last time that somebody said that an entry is wrong, since an administrator looked at it. @param {number} since */
  function doubtOf(id, since) {
    return tables.get(`SELECT v.user_id AS id, u.name, v.why, v.at FROM knowledge_votes v JOIN users u ON u.id = v.user_id WHERE v.entry_id = ? AND v.how = 'wrong' AND v.at > ? ORDER BY v.id DESC LIMIT 1`, id, since) ?? null
  }

  /** How useful each entry has shown itself to be: those that did more come first. @returns {Map<number, number>} */
  function rankOf() {
    const since = now() - 90 * DAY
    const rows = tables.all(`SELECT id, sum(points) AS points FROM (
        SELECT e.value AS id, 1 AS points FROM knowledge_lookups l, json_each(l.entries) e WHERE l.at > ?
        UNION ALL SELECT entry_id, CASE how WHEN 'useful' THEN 3 ELSE -3 END FROM knowledge_votes WHERE at > ?) GROUP BY id`, since, since)
    return new Map(rows.map(({ id, points }) => [Number(id), points]))
  }

  /** The entries that a session has looked up, for whoever reads it; and what this person has said of each there. */
  function inSession(sessionId, userId) {
    return tables.all(`SELECT DISTINCT e.value AS id,
        (SELECT v.how FROM knowledge_votes v WHERE v.entry_id = e.value AND v.session_id = l.session_id AND v.user_id = ? ORDER BY v.id DESC LIMIT 1) AS mine
      FROM knowledge_lookups l, json_each(l.entries) e WHERE l.session_id = ? AND l.what = 'show' ORDER BY l.id`, userId, sessionId).map((row) => ({ ...row, id: Number(row.id) }))
  }

  /** What came of one version of the skill. */
  function figuresOf(version) {
    const { looked, found } = tables.get(`SELECT count(*) AS looked, coalesce(sum(entries != '[]'), 0) AS found FROM knowledge_lookups WHERE what = 'find' AND version = ?`, version)
    const { useful, wrong } = tables.get(`SELECT coalesce(sum(how = 'useful'), 0) AS useful, coalesce(sum(how = 'wrong'), 0) AS wrong FROM knowledge_votes WHERE at >= coalesce((SELECT min(at) FROM knowledge_lookups WHERE version = ?), 9e15)
      AND at < coalesce((SELECT min(at) FROM knowledge_lookups WHERE version > ?), 9e15)`, version, version)
    return { looked, found, useful, wrong }
  }

  /** What sessions were looking for and did not find, the most frequent first. */
  function missed(since) {
    return tables.all(`SELECT words, count(*) AS times, max(at) AS at FROM knowledge_lookups WHERE what = 'find' AND entries = '[]' AND words != '' AND at > ? GROUP BY lower(words) ORDER BY times DESC, at DESC LIMIT ?`, since, MOST_MISSED)
  }

  return { vote, unvote, forgetEmpty, noteLookup, ofEntry, counts, doubtOf, rankOf, inSession, figuresOf, missed }
}
