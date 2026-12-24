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
  CREATE TABLE IF NOT EXISTS queue_ways (way TEXT PRIMARY KEY, card TEXT, state TEXT NOT NULL, at INTEGER NOT NULL);`
/** Of a message that nobody heard the end of, as the owner's Orca was never there again. */
const KEPT = 30 * 86_400_000
/** Of so many it is known besides, while the server runs, what they say and what their author's program calls them. */
const REMEMBERED = 2_000

/** @param {import('./store.mjs').Store} store */
export function createAuthors(store) {
  const table = store.tables(SCHEMA)
  for (const name of ['queue_authors', 'queue_ways']) table.run(`DELETE FROM ${name} WHERE at < ?`, now() - KEPT)
  /** Message -> `words`, cleaned as far as the server can, and `messageId`. */
  const said = new Map()
  return { note, of, saidIn, rewritten, forget, waitingWith, begins, wentTo, whereIs }

  /**
   * The first to say so counts: when the answer got lost, its author's program brings the message once more, and its computer names
   * the one that waits there already, whatever that says by now.
   * @param {string} card the name that a message has in Orca's queue, as its computer said when it had brought it there
   * @param {{ words: string, messageId: string, isAgreed?: boolean }} about `isAgreed`: the session's owner agreed to it, word by word
   */
  function note(card, sessionId, userId, about) {
    table.run('INSERT INTO queue_authors (card, session_id, user_id, at, is_agreed) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', card, sessionId, userId, now(), about.isAgreed ? 1 : 0)
    if (of(card, sessionId)?.id !== userId) return
    said.set(card, about)
    if (said.size > REMEMBERED) said.delete(said.keys().next().value)
  }

  /** @returns {{ id: string, name: string, isAgreed: 0 | 1 } | undefined} */
  function of(card, sessionId) {
    return table.get('SELECT u.id, u.name, a.is_agreed AS isAgreed FROM queue_authors a JOIN users u ON u.id = a.user_id WHERE a.card = ? AND a.session_id = ? AND NOT a.is_rewritten', card, sessionId)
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

  // ----- what waited on the server, which forgets it when it starts anew -----

  /** One of those is being brought into its session now. If nothing more is heard of it, nobody knows whether it is there. */
  function begins(way) {
    table.run(`INSERT OR REPLACE INTO queue_ways VALUES (?, NULL, 'going', ?)`, way, now())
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
