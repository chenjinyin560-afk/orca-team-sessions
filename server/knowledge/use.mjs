/** What the sessions looked up: which entries were given to which of them, and what came of each version of the skill by which they look. */
import { now } from '../clock.mjs'

const DAY = 86_400_000

/** @param {{ tables: import('./tables.mjs').Tables }} server */
export function createUse({ tables }) {
  /** @param {{ userId: string, sessionId: string | null, what: 'find' | 'show', entries: number[], version: number }} looked `sessionId`: only of a session that the whole team may see. What it was looking for is written down nowhere */
  function noteLookup({ userId, sessionId, what, entries, version }) {
    tables.run('INSERT INTO knowledge_lookups (at, user_id, session_id, what, words, entries, version) VALUES (?, ?, ?, ?, ?, ?, ?)', now(), userId, sessionId, what, '', JSON.stringify(entries), version)
  }

  /** In how many sessions an entry was looked up in the last 30 days, or by whom where that is not known. */
  const lookedUp = (id) => tables.get('SELECT count(DISTINCT coalesce(l.session_id, l.user_id || date(l.at / 1000, \'unixepoch\'))) AS looked FROM knowledge_lookups l, json_each(l.entries) e WHERE e.value = ? AND l.at > ?', id, now() - 30 * DAY).looked

  /** How often each entry was wanted: those come first. @returns {Map<number, number>} */
  function rankOf() {
    return new Map(tables.all('SELECT e.value AS id, count(*) AS times FROM knowledge_lookups l, json_each(l.entries) e WHERE l.at > ? GROUP BY e.value', now() - 90 * DAY).map(({ id, times }) => [Number(id), times]))
  }

  /** The entries that a session has asked for, for whoever reads it. @returns {number[]} */
  function inSession(sessionId) {
    return tables.all(`SELECT e.value AS id FROM knowledge_lookups l, json_each(l.entries) e WHERE l.session_id = ? AND l.what = 'show' GROUP BY e.value ORDER BY min(l.id)`, sessionId).map(({ id }) => Number(id))
  }

  /** What came of one version of the skill. */
  const figuresOf = (version) => tables.get(`SELECT count(*) AS looked, coalesce(sum(entries != '[]'), 0) AS found FROM knowledge_lookups WHERE what = 'find' AND version = ?`, version)

  return { noteLookup, lookedUp, rankOf, inSession, figuresOf }
}
