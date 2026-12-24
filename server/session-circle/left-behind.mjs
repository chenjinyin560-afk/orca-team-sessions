/**
 * What somebody who left the team was at: whoever got their sessions says of each whether they go on with it, or that
 * nothing is to be done. Those that were not finished come first, as far as that can be told.
 */
import { lastSaid } from '../../host/gist.mjs'
import { sourceOf } from '../../host/agents.mjs'
import { now } from '../clock.mjs'
import { oneOf, Refusal } from '../http.mjs'

/** Someone who left longer ago left nothing that is still waited for: it would only be a long list. */
const RECENT = 30 * 86_400_000
/** The end of what was said last tells whether something was to follow. */
const [READ, END] = [40, 160]
const ASKS = /[?？][\s"”'’)）*_`]*$/
const PROMISES = /接下来|下一步|还差|还没|没做完|稍后|待办|我会|我来|等你|需要你|next step|to ?do\b|I'll|remaining/i
const ORDER = ['waiting', 'running', 'asked', 'unanswered', 'promised', null]
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS circle_left (session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users, what TEXT NOT NULL, at INTEGER NOT NULL);`

/** @param {{ store: import('../store.mjs').Store }} server */
export function createLeftBehind({ store }) {
  const table = store.tables(SCHEMA)
  return { listFor, decide }

  /** Only what they may read: what was never shared, nobody opens. */
  function listFor(user) {
    const rows = table.all(`SELECT s.id, s.state FROM sessions s JOIN users o ON o.id = s.owner_id
      WHERE s.keeper_id = ? AND s.visibility != 'private' AND o.left_at > ? AND EXISTS (SELECT 1 FROM items WHERE session_id = s.id) AND NOT EXISTS (SELECT 1 FROM circle_left WHERE session_id = s.id)`, user.id, now() - RECENT)
    return rows.map(({ id, state }) => {
      const { title, sourceId, ownerId, owner, project, branch, updatedAt, messages, preview } = store.getSession(id)
      const why = whyOpen(id, state)
      return { id, title, agent: sourceOf(sourceId).agent, owner: { id: ownerId, name: owner }, project, branch, updatedAt, messages, preview, why }
    }).toSorted((one, other) => ORDER.indexOf(one.why) - ORDER.indexOf(other.why) || other.updatedAt - one.updatedAt)
  }

  /** @returns {'waiting' | 'running' | 'asked' | 'unanswered' | 'promised' | null} what its agent was at when its owner left, or how its last words end; null: nothing says that anything was left to do */
  function whyOpen(id, state) {
    if (state === 'waiting') return 'waiting'
    if (state === 'working') return 'running'
    const said = lastSaid(store.readItems(id, { limit: READ }))
    if (!said) return null
    if (said.from === 'person') return 'unanswered'
    const end = said.text.trim().slice(-END)
    return ASKS.test(end) ? 'asked' : PROMISES.test(end) ? 'promised' : null
  }

  /** `back`: it was pressed by mistake. */
  function decide(user, session, what) {
    if (session.keeperId !== user.id) throw new Refusal(403, 'forbidden', '这个会话现在不归你接手')
    if (oneOf(what, ['taken', 'done', 'back'], 'what') === 'back') table.run('DELETE FROM circle_left WHERE session_id = ?', session.id)
    else table.run('INSERT INTO circle_left VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET user_id = excluded.user_id, what = excluded.what, at = excluded.at', session.id, user.id, what, now())
  }
}
