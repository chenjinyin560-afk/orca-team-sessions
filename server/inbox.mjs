/**
 * What waits for one person until they have seen it or done something about it, also while their Orca is closed: every
 * block of the server puts it in here, the panel makes a row of 要做的 from it, and Orca says it once.
 *
 * What a row looks like and what its buttons do, the panel knows by `block` and `kind`; here are only words and ids. No
 * password and no login goes in: it is stored as it is, and given to that person's Orca.
 */
import { cleanTextAgain } from '../host/clean.mjs'
import { every, now } from './clock.mjs'
import { listFrom } from './shares.mjs'
import { Refusal } from './http.mjs'
import { unasked } from './unasked.mjs'

const [HOUR, DAY] = [3_600_000, 86_400_000]
/** What is only told goes after a month, everything else after half a year. */
const KEPT = { news: 30 * DAY, others: 180 * DAY }
/** The longest of each that is kept. What was written to an agent goes along in full. */
const MOST = { text: 300, quote: 20_000 }
/** What reads all of it for the panel is a part of this one. */
const OWN_BLOCK = 'session-circle'
/** So many notifications one after the other are read; more are not. */
const AT_ONCE = 3
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users, key TEXT NOT NULL, block TEXT NOT NULL, kind TEXT NOT NULL,
    by_id TEXT REFERENCES users, session_id TEXT REFERENCES sessions ON DELETE CASCADE, at INTEGER NOT NULL,
    text TEXT NOT NULL, quote TEXT NOT NULL, about TEXT NOT NULL, is_news INTEGER NOT NULL, told INTEGER NOT NULL,
    UNIQUE (user_id, key));
  CREATE INDEX IF NOT EXISTS inbox_by_key ON inbox (key);`

/**
 * @typedef {object} Note
 * @property {string} key the same matter has the same key each time: put in again, it takes the place of what is there. It begins with the name of its block
 * @property {string} block whose it is: the name in `FEATURES`
 * @property {string} kind the block's own word for it, by which the panel knows its row
 * @property {string} text one sentence; where `by` is said it goes on after their name: 把「修登录」共享给你
 * @property {string} [quote] what was said, or what else there is to know
 * @property {string} [by] the id of who did it. Nobody is told what they did themselves
 * @property {string} [sessionId] it is about this session: whoever may not open that is told nothing, as its title alone says something, and does not see it any more once they may not
 * @property {object} [about] what the panel needs for the buttons: ids and names
 * @property {boolean} [isNews] nothing is to be done about it
 * @property {boolean} [isQuiet] Orca says nothing, it only stands in the panel
 */

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, isOn?: (block: string) => boolean, log?: (line: string) => void }} server `isOn`: whether a block is turned on; of one that is not, nothing is put in here and nobody hears */
export function createInbox({ store, live, isOn = () => true, log = () => {} }) {
  const table = store.tables(SCHEMA)
  const stop = every(HOUR, () => unasked(log, tidy))
  return { put, done, forget, has, came, routes: routes(), stop }

  /**
   * @param {string | string[]} to whom, by id
   * @param {Note} note
   * @returns {string[]} who has it now
   */
  function put(to, { key, block, kind, text, quote = '', by = null, sessionId = null, about = {}, isNews = false, isQuiet = false }) {
    if (!isOn(block)) return []
    const members = new Map(store.listUsers().map(({ id, name }) => [id, name]))
    const words = by ? `${members.get(by) ?? ''} ${text}` : text
    const told = [...new Set([to].flat())].filter((userId) => userId !== by && members.has(userId) && (!sessionId || store.roleOf(userId, { id: sessionId })))
    for (const userId of told) {
      const isTold = isQuiet || live.isOpen(`user:${userId}`)
      table.run(`INSERT INTO inbox (user_id, key, block, kind, by_id, session_id, at, text, quote, about, is_news, told) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, key) DO UPDATE SET block = excluded.block, kind = excluded.kind, by_id = excluded.by_id, session_id = excluded.session_id, at = excluded.at,
          text = excluded.text, quote = excluded.quote, about = excluded.about, is_news = excluded.is_news, told = excluded.told`,
      userId, key, block, kind, by, sessionId, now(), text.slice(0, MOST.text), cleanTextAgain(quote).slice(0, MOST.quote), JSON.stringify(about), isNews ? 1 : 0, isTold ? 1 : 0)
      // An older plugin knows only `notice`, and shows it like this one does. What the same step was done with, nobody hears of.
      if (!isQuiet) store.afterwards(() => has(key, userId) && live.send(`user:${userId}`, 'notice', { text: words }))
      changed(userId)
    }
    return told
  }

  /** It was done, or is not to be done any more: by this person, or for everyone who has it. */
  function done(key, userId = null) {
    const gone = table.all('DELETE FROM inbox WHERE key = ? AND (? IS NULL OR user_id = ?) RETURNING user_id AS userId', key, userId, userId)
    for (const one of gone) changed(one.userId)
  }

  /** Of a kind that a block does not put in any more: nobody is to read it by now. */
  function forget(block, kind) {
    for (const { key } of table.all('SELECT DISTINCT key FROM inbox WHERE block = ? AND kind = ?', block, kind)) done(key)
  }

  function has(key, userId) {
    return Boolean(table.get('SELECT 1 FROM inbox WHERE key = ? AND user_id = ?', key, userId))
  }

  /** An Orca of theirs is open again: what came while there was none is said once. More than a few of them are one sentence. */
  function came(userId) {
    // They are connected by now, and stay so also where nothing can be written down.
    if (isOn(OWN_BLOCK)) unasked(log, () => tellWhatCame(userId))
  }

  function tellWhatCame(userId) {
    const untold = listOf({ id: userId }).filter(({ isTold }) => !isTold)
    if (untold.length === 0) return
    store.inOneStep(() => untold.forEach(({ id }) => table.run('UPDATE inbox SET told = 1 WHERE id = ?', id)))
    const words = untold.map(({ by, text }) => (by ? `${by.name} ${text}` : text))
    const said = words.length > AT_ONCE ? [`你不在的时候有 ${words.length} 件事，最近的一件：${words[0]}`] : words
    for (const text of said) live.send(`user:${userId}`, 'notice', { text })
  }

  function changed(userId) {
    store.afterwards(() => live.send(`user:${userId}`, 'session-circle.inbox', {}))
  }

  /** They are a part of the block `session-circle`; what the other blocks put in is read by them, too. */
  function routes() {
    const options = { kind: 'app' }
    return [
      ['GET', '/api/session-circle/inbox', options, ({ user }) => listOf(user)],
      ['POST', '/api/session-circle/inbox/away', options, ({ user, body }) => {
        for (const id of listFrom(body.ids)) {
          if (!Number.isSafeInteger(id)) throw new Refusal(400, 'bad_input', 'ids 不对')
          table.run('DELETE FROM inbox WHERE id = ? AND user_id = ?', id, user.id)
        }
        changed(user.id)
      }]
    ]
  }

  /** The newest first. What is about a session that they may not open any more is not theirs to read. */
  function listOf(user) {
    const rows = table.all(`SELECT i.id, i.key, i.block, i.kind, i.by_id AS byId, u.name AS byName, i.session_id AS sessionId, i.at, i.text, i.quote, i.about, i.is_news AS isNews, i.told AS isTold
      FROM inbox i LEFT JOIN users u ON u.id = i.by_id WHERE i.user_id = ? ORDER BY i.at DESC, i.id DESC`, user.id)
    return rows.filter(({ sessionId }) => !sessionId || store.roleOf(user.id, { id: sessionId })).map(({ byId, byName, about, isNews, isTold, ...rest }) => (
      { ...rest, by: byId && { id: byId, name: byName }, about: JSON.parse(about), isNews: isNews === 1, isTold: isTold === 1 }
    ))
  }

  function tidy() {
    table.run('DELETE FROM inbox WHERE at < CASE is_news WHEN 1 THEN ? ELSE ? END', now() - KEPT.news, now() - KEPT.others)
    table.run('DELETE FROM inbox WHERE user_id IN (SELECT id FROM users WHERE left_at IS NOT NULL)')
  }
}
