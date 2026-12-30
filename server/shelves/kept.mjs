/**
 * What somebody has put in order of the team's sessions for themselves: groups of their own that they put them into, and
 * what they call one. Nobody else learns of either, its owner no more than an administrator.
 *
 * A session has another id once its owner stopped sharing it and shares it anew, and the same `thread`. What was noted of
 * it stays, and is about the new one from then on.
 */
import { randomUUID } from 'node:crypto'
import { threadOf } from '../thread.mjs'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS shelves (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, place INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS shelved (
    user_id TEXT NOT NULL, session_id TEXT NOT NULL, thread TEXT NOT NULL, shelf_id TEXT REFERENCES shelves ON DELETE SET NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, session_id));
`
const NOTHING = { shelf: null, note: '' }

/** @param {{ store: import('../store.mjs').Store, isOn: () => boolean }} server */
export function createShelves({ store, isOn }) {
  const { all, get, run, together } = store.tables(SCHEMA)
  /** Each with whether its session is there under that id still. */
  const rowsOf = (userId) => all('SELECT session_id AS id, thread, shelf_id AS shelf, note, EXISTS (SELECT 1 FROM sessions WHERE id = session_id) AS isThere FROM shelved WHERE user_id = ?', userId)

  /**
   * What this person has noted of sessions, all of them read at once.
   * @returns {(session: { id: string, ownerId: string, sourceId: string }) => { shelf: string | null, note: string }}
   */
  function of(userId) {
    const rows = isOn() ? rowsOf(userId) : []
    if (rows.length === 0) return () => NOTHING
    const [byId, byThread] = [new Map(rows.map((row) => [row.id, row])), new Map(rows.filter(({ isThere }) => !isThere).map((row) => [row.thread, row]))]
    return (session) => byId.get(session.id) ?? (byThread.size > 0 ? byThread.get(threadOf(session)) : undefined) ?? NOTHING
  }

  /** The ids of those of which `is` holds, as they are now. */
  function idsOf(userId, is) {
    const rows = isOn() ? rowsOf(userId).filter(is) : []
    const lost = new Set(rows.filter(({ isThere }) => !isThere).map(({ thread }) => thread))
    const anew = lost.size > 0 ? store.namesFor(userId).filter((session) => lost.has(threadOf(session))) : []
    return [...rows.filter(({ isThere }) => isThere), ...anew].map(({ id }) => id)
  }
  /** The sessions that are in any of their groups. */
  const among = (userId) => idsOf(userId, ({ shelf }) => shelf !== null)
  /** Those that they call something with these words in it. */
  const called = (userId, words) => idsOf(userId, ({ note }) => note.toLowerCase().includes(words.toLowerCase()))

  const list = (userId) => all('SELECT id, name FROM shelves WHERE user_id = ? ORDER BY place, rowid', userId)
  const find = (userId, id) => get('SELECT id, name FROM shelves WHERE user_id = ? AND id = ?', userId, id)

  /** A new one stands over the others: it is about to be used. */
  function make(userId, name) {
    const id = randomUUID()
    run('INSERT INTO shelves VALUES (?, ?, ?, (SELECT coalesce(min(place), 0) - 1 FROM shelves WHERE user_id = ?))', id, userId, name, userId)
    return { id, name }
  }
  function name(userId, id, words) {
    run('UPDATE shelves SET name = ? WHERE user_id = ? AND id = ?', words, userId, id)
  }
  /** Those that are not named, as of another panel's that has just made one, stay behind these. */
  function order(userId, ids) {
    together(() => {
      const rest = list(userId).map(({ id }) => id).filter((id) => !ids.includes(id))
      for (const [place, id] of [...ids, ...rest].entries()) run('UPDATE shelves SET place = ? WHERE user_id = ? AND id = ?', place, userId, id)
    })
  }
  /** The sessions in it are in none then. */
  function remove(userId, id) {
    run('DELETE FROM shelves WHERE user_id = ? AND id = ?', userId, id)
    run(`DELETE FROM shelved WHERE user_id = ? AND shelf_id IS NULL AND note = ''`, userId)
  }

  /** @param {{ shelf?: string | null, note?: string }} change */
  function write(userId, session, change) {
    together(() => {
      const thread = threadOf(session)
      const now = { ...NOTHING, ...rowsOf(userId).find((row) => row.id === session.id || (!row.isThere && row.thread === thread)), ...change }
      run('DELETE FROM shelved WHERE user_id = ? AND (session_id = ? OR (thread = ? AND NOT EXISTS (SELECT 1 FROM sessions WHERE id = session_id)))', userId, session.id, thread)
      if (now.shelf !== null || now.note !== '') run('INSERT INTO shelved VALUES (?, ?, ?, ?, ?)', userId, session.id, thread, now.shelf, now.note)
    })
  }
  function put(userId, session, shelf) {
    write(userId, session, { shelf })
  }
  function note(userId, session, words) {
    write(userId, session, { note: words })
  }

  /** It is not here any more. Its agent may have given it another name since it was put away, and it comes again under that one. */
  function lost(session) {
    run('UPDATE shelved SET thread = ? WHERE session_id = ?', threadOf(session), session.id)
  }

  /** They are no longer in the team. */
  function forget(userId) {
    run('DELETE FROM shelved WHERE user_id = ?', userId)
    run('DELETE FROM shelves WHERE user_id = ?', userId)
  }

  return { of, among, called, list, find, make, name, order, remove, put, note, lost, forget }
}
