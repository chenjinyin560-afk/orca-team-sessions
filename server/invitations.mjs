/**
 * What lets new colleagues in. One invitation is for all who are to come: it goes on until its time is over or an
 * administrator calls it off, and it is known who came in by it. The codes that work once are in `store.mjs`: for one's own
 * other computer, for whoever signs in again, and the invitations of a server from before, until each is used or over. Of a
 * code no more is kept than what it can be known by, as there.
 */
import { randomUUID } from 'node:crypto'
import { hashOf, newCode } from './store.mjs'

export const LIFETIME = 7 * 86_400_000

/** `code_makers`: who made a code by which somebody else signs in; an older server does not say it. */
const TABLES = `
  CREATE TABLE IF NOT EXISTS invitations (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, made_by TEXT NOT NULL REFERENCES users, made_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS invited (invitation_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users, at INTEGER NOT NULL, PRIMARY KEY (invitation_id, user_id));
  CREATE TABLE IF NOT EXISTS code_makers (hash TEXT PRIMARY KEY, made_by TEXT NOT NULL REFERENCES users);
`

/** @param {import('./store.mjs').Store} store */
export function createInvitations(store) {
  const { get, all, run } = store.tables(TABLES)
  return { make, find, cameIn, list, callOff, callOffAllOf, noteMaker, endCodesMadeBy }

  function make(userId) {
    const [id, code] = [randomUUID(), newCode()]
    run('INSERT INTO invitations VALUES (?, ?, ?, ?, ?)', id, hashOf(code), userId, Date.now(), Date.now() + LIFETIME)
    return { id, code }
  }

  /** @returns {{ id: string } | undefined} the one that this lets in by, if it still does */
  function find(code) {
    return get('SELECT id FROM invitations WHERE hash = ? AND expires_at >= ?', hashOf(code), Date.now())
  }

  function cameIn(id, userId) {
    run('INSERT INTO invited VALUES (?, ?, ?)', id, userId, Date.now())
  }

  /** Those that still let somebody in, the newest first: who made each, until when it is good, and who came in by it. */
  function list() {
    const joined = all('SELECT v.invitation_id AS invitation, u.id, u.name FROM invited v JOIN users u ON u.id = v.user_id ORDER BY v.at')
    return all('SELECT i.id, i.made_at AS at, i.expires_at AS until, u.id AS byId, u.name AS byName FROM invitations i JOIN users u ON u.id = i.made_by WHERE i.expires_at >= ? ORDER BY i.made_at DESC, i.rowid DESC', Date.now())
      .map(({ byId, byName, ...one }) => ({ ...one, by: { id: byId, name: byName }, joined: joined.filter(({ invitation }) => invitation === one.id).map(({ id, name }) => ({ id, name })) }))
  }

  /** Nobody comes in by it from now on; who did, stays. @returns whether it was there */
  function callOff(id) {
    return run('DELETE FROM invitations WHERE id = ?', id).changes > 0
  }

  /** Those that this person made. One of a server from before does not say whose it is: with an administrator it counts as theirs. */
  function callOffAllOf(userId, isAdmin) {
    run('DELETE FROM invitations WHERE made_by = ?', userId)
    if (isAdmin) run(`DELETE FROM codes WHERE kind = 'invite' AND user_id IS NULL`)
  }

  function noteMaker(code, userId) {
    run('DELETE FROM code_makers WHERE hash NOT IN (SELECT hash FROM codes)')
    run('INSERT INTO code_makers VALUES (?, ?)', hashOf(code), userId)
  }

  /** Whoever is no administrator any more could sign in as somebody else by a code that they made for them. One of which nobody knows who made it counts as theirs. */
  function endCodesMadeBy(userId) {
    run(`DELETE FROM codes WHERE kind = 'relogin' AND hash NOT IN (SELECT hash FROM code_makers WHERE made_by <> ?)`, userId)
  }
}
