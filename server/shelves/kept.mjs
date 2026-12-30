/**
 * The groups into which the team puts its shared sessions, which are the same for everybody, and what each member calls a session
 * for themselves, of which nobody else learns, its owner no more than an administrator.
 *
 * A session has another id once its owner stopped sharing it and shares it anew, and the same `thread`. What was noted of
 * it stays, and is about the new one from then on.
 */
import { randomUUID } from 'node:crypto'
import { threadOf } from '../thread.mjs'

/** `shelved.shelf_id`: until 0.2.0-beta.47 each member had groups of their own, and it said in which of them a session was. */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS shelves (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, place INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS shelved (
    user_id TEXT NOT NULL, session_id TEXT NOT NULL, thread TEXT NOT NULL, shelf_id TEXT REFERENCES shelves ON DELETE SET NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, session_id));
`
const FILED = 'CREATE TABLE IF NOT EXISTS filed (session_id TEXT PRIMARY KEY, thread TEXT NOT NULL, shelf_id TEXT NOT NULL REFERENCES shelves ON DELETE CASCADE);'
const IS_THERE = 'EXISTS (SELECT 1 FROM sessions WHERE id = session_id) AS isThere'

/** @param {{ store: import('../store.mjs').Store, isOn: () => boolean }} server */
export function createShelves({ store, isOn }) {
  const { all, get, run, together } = store.tables(SCHEMA)
  if (!get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'filed'`)) {
    together(() => {
      store.tables(FILED)
      // What somebody had put into a group of theirs is in it for all; where two had the same session, the first one counts.
      run('INSERT OR IGNORE INTO filed SELECT session_id, thread, shelf_id FROM shelved WHERE shelf_id IS NOT NULL ORDER BY rowid')
    })
  }

  /** Each with whether its session is there under that id still. */
  const filed = () => (isOn() ? all(`SELECT session_id AS id, thread, shelf_id AS shelf, ${IS_THERE} FROM filed`) : [])
  const notesOf = (userId) => (isOn() ? all(`SELECT session_id AS id, thread, note, ${IS_THERE} FROM shelved WHERE user_id = ? AND note != ''`, userId) : [])

  /** @returns {(session: { id: string, ownerId: string, sourceId: string }) => object | undefined} what of these is about a session, all of them read at once */
  function finderIn(rows) {
    const [byId, byThread] = [new Map(rows.map((row) => [row.id, row])), new Map(rows.filter(({ isThere }) => !isThere).map((row) => [row.thread, row]))]
    return (session) => byId.get(session.id) ?? (byThread.size > 0 ? byThread.get(threadOf(session)) : undefined)
  }

  /**
   * What there is to say of sessions to this person.
   * @returns {(session: { id: string, ownerId: string, sourceId: string }) => { shelf: string | null, note: string }}
   */
  function of(userId) {
    const [inShelf, noted] = [finderIn(filed()), finderIn(notesOf(userId))]
    return (session) => ({ shelf: inShelf(session)?.shelf ?? null, note: noted(session)?.note ?? '' })
  }

  /** The ids that these sessions have now, of those that this person may see. */
  function idsOf(userId, rows) {
    const lost = new Set(rows.filter(({ isThere }) => !isThere).map(({ thread }) => thread))
    const anew = lost.size > 0 ? store.namesFor(userId).filter((session) => lost.has(threadOf(session))) : []
    return [...rows.filter(({ isThere }) => isThere), ...anew].map(({ id }) => id)
  }
  /** The sessions that are in any group. */
  const among = (userId) => idsOf(userId, filed())
  /** Those that they call something with these words in it. */
  const called = (userId, words) => idsOf(userId, notesOf(userId).filter(({ note }) => note.toLowerCase().includes(words.toLowerCase())))

  const COLUMNS = 'id, name, user_id AS "by"'
  const list = () => all(`SELECT ${COLUMNS} FROM shelves ORDER BY place, rowid`)
  const find = (id) => get(`SELECT ${COLUMNS} FROM shelves WHERE id = ?`, id)

  /** A new one stands over the others: it is about to be used. */
  function make(userId, name) {
    const id = randomUUID()
    run('INSERT INTO shelves VALUES (?, ?, ?, (SELECT coalesce(min(place), 0) - 1 FROM shelves))', id, userId, name)
    return find(id)
  }
  function name(id, words) {
    run('UPDATE shelves SET name = ? WHERE id = ?', words, id)
  }
  /** Those that are not named, as of somebody who has just made one, stay behind these. */
  function order(ids) {
    together(() => {
      const rest = list().map(({ id }) => id).filter((id) => !ids.includes(id))
      for (const [place, id] of [...ids, ...rest].entries()) run('UPDATE shelves SET place = ? WHERE id = ?', place, id)
    })
  }
  /** The sessions in it are in none then. */
  function remove(id) {
    run('DELETE FROM shelves WHERE id = ?', id)
  }

  const GONE = '(thread = ? AND NOT EXISTS (SELECT 1 FROM sessions WHERE id = session_id))'
  /** @param {string | null} shelf */
  function put(session, shelf) {
    const thread = threadOf(session)
    together(() => {
      run(`DELETE FROM filed WHERE session_id = ? OR ${GONE}`, session.id, thread)
      if (shelf !== null) run('INSERT INTO filed VALUES (?, ?, ?)', session.id, thread, shelf)
    })
  }
  function note(userId, session, words) {
    const thread = threadOf(session)
    together(() => {
      run(`DELETE FROM shelved WHERE user_id = ? AND (session_id = ? OR ${GONE})`, userId, session.id, thread)
      if (words !== '') run('INSERT INTO shelved VALUES (?, ?, ?, NULL, ?)', userId, session.id, thread, words)
    })
  }

  /** It is not here any more. Its agent may have given it another name since it was put away, and it comes again under that one. */
  function lost(session) {
    for (const table of ['filed', 'shelved']) run(`UPDATE ${table} SET thread = ? WHERE session_id = ?`, threadOf(session), session.id)
  }

  /** They are no longer in the team: the groups that they made are the team's, and stay. */
  function forget(userId) {
    run('DELETE FROM shelved WHERE user_id = ?', userId)
  }

  return { of, among, called, list, find, make, name, order, remove, put, note, lost, forget }
}
