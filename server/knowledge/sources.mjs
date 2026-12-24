/**
 * Which sessions may be gone through for the team's knowledge: those that the whole team may see, unless their owner took
 * one out. What is for some people only, or for its owner alone, is never given to the agent that reads them. This is asked
 * anew at each step, as somebody can stop sharing a session at any moment.
 */
import { now } from '../clock.mjs'

const [MINUTE, DAY] = [60_000, 86_400_000]
/** While something is still said in a session, its end is not known. */
const QUIET = 30 * MINUTE
/** What is older than that was mostly settled, or is not so any more. */
const NOT_OLDER = 45 * DAY
/** How many of the things said before what is new are given along, to understand it by. */
const BEFORE = 6
/** One piece of a session, and as much of one as is read in a run: what is left of a very long one is due the next time. */
const [ITEMS_AT_ONCE, BYTES_AT_ONCE, MOST_OF_ONE] = [400, 2 * 1024 * 1024, 12 * 1024 * 1024]

const READABLE = `s.visibility = 'team' AND NOT EXISTS (SELECT 1 FROM knowledge_not_read n WHERE n.session_id = s.id)`

/** @param {{ tables: import('./tables.mjs').Tables }} server */
export function createSources({ tables }) {

  /**
   * The sessions in which something was said since they were read last: first those of which something was left the time before, and then the newest.
   * @param {number} most @returns {{ sessions: { id: string, title: string, owner: string, ownerId: string, repository: string, updatedAt: number, from: number, to: number }[], left: number }} `from`: up to where it was read; `left`: how many more there are
   */
  function due(most) {
    const found = tables.all(`
      SELECT s.id, s.title, u.name AS owner, s.owner_id AS ownerId, s.remote AS repository, s.updated_at AS updatedAt, coalesce(r.up_to, 0) AS "from", (SELECT max(seq) FROM items WHERE session_id = s.id) AS "to"
      FROM sessions s JOIN users u ON u.id = s.owner_id LEFT JOIN knowledge_read r ON r.session_id = s.id
      WHERE ${READABLE} AND s.updated_at BETWEEN ? AND ? AND (s.lost OR s.state NOT IN ('working', 'waiting'))
        AND (SELECT max(seq) FROM items WHERE session_id = s.id) > coalesce(r.up_to, 0)
      ORDER BY coalesce((SELECT json_extract(i.json, '$.at') FROM items i WHERE i.session_id = s.id AND i.seq > r.up_to ORDER BY i.seq LIMIT 1) < strftime('%Y-%m-%dT%H:%M:%fZ', r.at / 1000.0, 'unixepoch'), 0) DESC, s.updated_at DESC`, now() - NOT_OLDER, now() - QUIET)
    return { sessions: found.slice(0, most), left: Math.max(0, found.length - most) }
  }

  /** All of one session, whatever of it was read before. */
  function whole(id) {
    return { ...tables.get(`SELECT s.id, s.title, u.name AS owner, s.owner_id AS ownerId, s.remote AS repository, s.updated_at AS updatedAt, (SELECT max(seq) FROM items WHERE session_id = s.id) AS "to"
      FROM sessions s JOIN users u ON u.id = s.owner_id WHERE s.id = ?`, id), from: 0 }
  }

  /** Those of these sessions that begin with the very words of an older one among them. @returns {Map<string, string>} copy -> what it is a copy of */
  function copiesAmong(ids) {
    const list = JSON.stringify(ids)
    const found = tables.all(`SELECT i.session_id AS id, (SELECT o.session_id FROM items o JOIN sessions older ON older.id = o.session_id JOIN sessions own ON own.id = i.session_id
        WHERE o.id = i.id AND older.id != own.id AND older.created_at < own.created_at AND older.id IN (SELECT value FROM json_each(?)) ORDER BY older.created_at LIMIT 1) AS original
      FROM items i WHERE i.seq IN (SELECT min(seq) FROM items WHERE session_id IN (SELECT value FROM json_each(?)) GROUP BY session_id)`, list, list)
    return new Map(found.flatMap(({ id, original }) => (original ? [[id, original]] : [])))
  }

  const mayRead = (sessionId) => tables.get(`SELECT 1 FROM sessions s WHERE s.id = ? AND ${READABLE}`, sessionId) !== undefined
  /** Whether what agents made of these may be seen now, or anything done with it: only while all of them are open to the whole team, and nobody has taken one out. It is asked at each step of a run, and each time that somebody looks at what came of one. @param {{ id: string }[]} sessions */
  const areOpen = (sessions) => sessions.every(({ id }) => mayRead(id))

  /**
   * What was said in a session since it was read last, a piece at a time. `to` of it is then up to where that went, and `isCut` says that there is more.
   * Of a copy, what it has in common with its original is left out: that is read there.
   * @param {{ id: string, from: number, to: number, original: string | null, isCut?: boolean }} session
   */
  function* piecesOf(session) {
    const { id, from, to, original } = session
    let after = from > 0 ? tables.get('SELECT min(seq) AS seq FROM (SELECT seq FROM items WHERE session_id = ? AND seq <= ? ORDER BY seq DESC LIMIT ?)', id, from, BEFORE)?.seq - 1 || 0 : 0
    let all = 0
    while (after < to && all < MOST_OF_ONE && mayRead(id)) {
      const items = []
      let bytes = 0
      for (const { seq, json } of tables.all('SELECT seq, json FROM items i WHERE session_id = ? AND seq > ? AND seq <= ? AND NOT EXISTS (SELECT 1 FROM items o WHERE o.id = i.id AND o.session_id = ?) ORDER BY seq LIMIT ?', id, after, to, original ?? '', ITEMS_AT_ONCE)) {
        if (items.length > 0 && bytes + json.length > BYTES_AT_ONCE) break
        bytes += json.length
        items.push({ seq, ...JSON.parse(json) })
      }
      if (items.length === 0) return
      after = items.at(-1).seq
      all += bytes
      if (all >= MOST_OF_ONE && after < to) Object.assign(session, { to: after, isCut: true })
      yield items
    }
  }

  /** One thing that was said there; null where there is none any more. */
  function itemAt(sessionId, seq) {
    const row = tables.get('SELECT json FROM items WHERE session_id = ? AND seq = ?', sessionId, seq)
    return row ? JSON.parse(row.json) : null
  }

  /** @param {{ id: string, to: number }[]} sessions */
  function noteRead(sessions) {
    for (const { id, to } of sessions) {
      if (!tables.get('SELECT 1 FROM sessions WHERE id = ?', id)) continue
      tables.run('INSERT INTO knowledge_read (session_id, up_to, at) VALUES (?, ?, ?) ON CONFLICT (session_id) DO UPDATE SET up_to = excluded.up_to, at = excluded.at', id, to, now())
    }
  }

  /** Of these, those that the whole team may see. @param {string[]} ids */
  function visible(ids) {
    return tables.all(`SELECT s.id FROM sessions s WHERE s.visibility = 'team' AND s.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids)).map(({ id }) => id)
  }

  /** This person's own sessions that could be read, the newest first. */
  function own(userId) {
    return tables.all(`SELECT s.id, s.title, s.source_id AS sourceId, NOT EXISTS (SELECT 1 FROM knowledge_not_read n WHERE n.session_id = s.id) AS isRead FROM sessions s
      WHERE s.owner_id = ? AND s.visibility = 'team' AND EXISTS (SELECT 1 FROM items WHERE session_id = s.id) ORDER BY s.updated_at DESC LIMIT 50`, userId).map((one) => ({ ...one, isRead: one.isRead === 1 }))
  }

  /** Whether its owner lets it be read, which is asked before the whole team may see it, too. */
  const isRead = (sessionId) => tables.get('SELECT 1 FROM knowledge_not_read WHERE session_id = ?', sessionId) === undefined

  function setReading(sessionId, isRead) {
    if (isRead) tables.run('DELETE FROM knowledge_not_read WHERE session_id = ?', sessionId)
    else tables.run('INSERT INTO knowledge_not_read (session_id) VALUES (?) ON CONFLICT DO NOTHING', sessionId)
  }

  return { due, whole, copiesAmong, piecesOf, itemAt, mayRead, areOpen, visible, isRead, setReading, own, noteRead }
}
