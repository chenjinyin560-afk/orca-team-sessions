/**
 * What the server knows by itself of messages that wait in the queues of Orca's chats: who wrote what was brought there, and
 * where one went that had waited on the server before. Orca keeps no author, and what stands in front of a message like a
 * name, the session's owner can have typed: so one that is not in here is the owner's. It is written down, as a message can
 * wait longer than the server runs; its words are not.
 */
import { now } from './clock.mjs'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS queue_authors (card TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users, at INTEGER NOT NULL, is_agreed INTEGER NOT NULL DEFAULT 0, is_rewritten INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS queue_ways (way TEXT PRIMARY KEY, card TEXT, state TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS queue_way_authors (way TEXT PRIMARY KEY, user_id TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS queue_left (card TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users, host_id TEXT NOT NULL, source_id TEXT NOT NULL, at INTEGER NOT NULL, session_id TEXT, user_id TEXT);`
/** What a table of a server from between two versions does not have yet. */
const ADDED = ['session_id', 'user_id']
/** Without a name it was noted by a server that did so of others alone. */
const OF_OTHERS = '(user_id IS NULL OR user_id != owner_id)'
/** Of a message that nobody heard the end of, as the owner's Orca was never there again. */
const KEPT = 30 * 86_400_000
/** Of so many it is known besides, while the server runs, what they say and what their author's program calls them. */
const REMEMBERED = 2_000

/** @param {import('./store.mjs').Store} store */
export function createAuthors(store) {
  const table = store.tables(SCHEMA)
  const has = table.all('PRAGMA table_info(queue_left)').map(({ name }) => name)
  for (const name of ADDED) if (!has.includes(name)) store.tables(`ALTER TABLE queue_left ADD COLUMN ${name} TEXT`)
  const clean = (name) => table.run(`DELETE FROM ${name} WHERE at < ?`, now() - KEPT)
  for (const name of ['queue_authors', 'queue_ways', 'queue_way_authors', 'queue_left']) clean(name)
  /** Message -> `words`, cleaned as far as the server can, and `messageId`. */
  const said = new Map()
  return { note, of, saidIn, rewritten, forget, waitingWith, leavesBehind, leftBehind, ownLeft, leftWith, isOut, begins, wentTo, whereIs, mayBeOf }

  /**
   * The first to say so counts: when the answer got lost, its author's program brings the message once more, and its computer names
   * the one that waits there already, whatever that says by now.
   * @param {string} card the name that a message has in Orca's queue, as its computer said when it had brought it there
   * @param {{ words: string, messageId: string }} about
   */
  function note(card, sessionId, userId, about) {
    table.run('INSERT INTO queue_authors (card, session_id, user_id, at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', card, sessionId, userId, now())
    if (of(card, sessionId)?.id !== userId) return
    said.set(card, about)
    if (said.size > REMEMBERED) said.delete(said.keys().next().value)
  }

  /** @returns {{ id: string, name: string } | undefined} */
  function of(card, sessionId) {
    return table.get('SELECT u.id, u.name FROM queue_authors a JOIN users u ON u.id = a.user_id WHERE a.card = ? AND a.session_id = ? AND NOT a.is_rewritten', card, sessionId)
  }

  /** @returns {{ words: string, messageId: string } | undefined} */
  function saidIn(card) {
    return said.get(card)
  }

  /** The session's owner had it say something else, and says that from now on. That is written down as well, as whoever wrote it may bring it once more. */
  function rewritten(card, sessionId, ownerId) {
    said.delete(card)
    table.run('INSERT INTO queue_authors (card, session_id, user_id, at, is_rewritten) VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET is_rewritten = 1', card, sessionId, ownerId, now())
  }

  /** It does not wait any more. */
  function forget(card) {
    said.delete(card)
    table.run('DELETE FROM queue_authors WHERE card = ?', card)
  }

  /** Whose messages may wait in the sessions of this person, as far as anybody knows. @returns {{ sessionId: string, userId: string }[]} */
  function waitingWith(ownerId) {
    return table.all('SELECT DISTINCT a.session_id AS sessionId, a.user_id AS userId FROM queue_authors a JOIN sessions s ON s.id = a.session_id WHERE s.owner_id = ? AND a.user_id != ? AND NOT a.is_rewritten', ownerId, ownerId)
  }

  // ----- what others have waiting in a session that goes from here -----

  /**
   * A session is about to be deleted from here, however that comes, and with it who wrote what waits there. None of that is to go in, but their Orca may not
   * be open now, or away: so it is noted until that has taken it out. What its owner has waiting there stays, and goes in as ever; it is noted as well, as
   * their plugin asks what became of it. No more than names is kept of any, and where that Orca never comes again, for `KEPT`.
   * @param {{ id: string }} session
   */
  function leavesBehind({ id }) {
    clean('queue_left')
    table.run(`INSERT OR REPLACE INTO queue_left (card, owner_id, host_id, source_id, at, session_id, user_id) SELECT a.card, s.owner_id, s.host_id, s.source_id, ?, s.id, a.user_id
      FROM queue_authors a JOIN sessions s ON s.id = a.session_id WHERE s.id = ? AND NOT a.is_rewritten`, now(), id)
  }

  /** What is to be taken out. @param {{ ownerId?: string, sessionId?: string }} of whom, or of which session @returns {{ id: string, ownerId: string, hostId: string, sourceId: string, sessionId: string | null, userId: string | null }[]} `userId`: who wrote it, where that was noted */
  function leftBehind({ ownerId = null, sessionId = null }) {
    return table.all(`SELECT card AS id, owner_id AS ownerId, host_id AS hostId, source_id AS sourceId, session_id AS sessionId, user_id AS userId FROM queue_left
      WHERE (owner_id = ? OR session_id = ?) AND ${OF_OTHERS} ORDER BY at, card`, ownerId, sessionId)
  }

  /** Where these messages of its owner's own wait still, or did, though the session is gone from here. @returns {{ id: string, hostId: string, sourceId: string, sessionId: string }[]} */
  function ownLeft(ownerId, cards) {
    return table.all(`SELECT card AS id, host_id AS hostId, source_id AS sourceId, session_id AS sessionId FROM queue_left
      WHERE owner_id = ? AND user_id = owner_id AND card IN (SELECT value FROM json_each(?))`, ownerId, JSON.stringify(cards))
  }

  /** The same for their Orca, once they were removed from the team. @returns {{ id: string, hostId: string, sessionId: string }[]} `sessionId`: its name in the files on that computer */
  function leftWith(ownerId) {
    return table.all('SELECT card AS id, host_id AS hostId, source_id AS sessionId FROM queue_left WHERE owner_id = ? AND ' + OF_OTHERS + ' ORDER BY at, card', ownerId)
  }

  function isOut(card) {
    table.run('DELETE FROM queue_left WHERE card = ?', card)
  }

  // ----- what waited on the server, which forgets it when it starts anew -----

  /** One of those is being brought into its session now. If nothing more is heard of it, nobody knows whether it is there. */
  function begins(way, userId) {
    table.run(`INSERT OR REPLACE INTO queue_ways VALUES (?, NULL, 'going', ?)`, way, now())
    // In a table of its own: a server from before, should it run again, writes into the other as it is.
    table.run('INSERT OR REPLACE INTO queue_way_authors VALUES (?, ?, ?)', way, userId, now())
  }

  /** False where it is known that somebody else wrote it: what became of it is nothing to this person then. */
  function mayBeOf(way, userId) {
    return (table.get('SELECT user_id AS userId FROM queue_way_authors WHERE way = ?', way)?.userId ?? userId) === userId
  }

  /** @param {'waits' | 'in' | 'not'} state `waits`: in Orca's queue, as `card`; `not`: it did not get there after all */
  function wentTo(way, state, card = null) {
    table.run('UPDATE queue_ways SET state = ?, card = ? WHERE way = ?', state, card, way)
  }

  /** @returns {{ state: 'going' | 'waits' | 'in' | 'not', card: string | null } | undefined} undefined for one that never left the server */
  function whereIs(way) {
    return table.get('SELECT state, card FROM queue_ways WHERE way = ?', way)
  }
}
