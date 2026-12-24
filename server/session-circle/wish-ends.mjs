/**
 * What becomes of words that somebody wished to say in a session (`wishes.mjs`), and that they hear it. That it is sure is
 * written down before anybody is told: from then on nothing puts them in, and only telling it is tried again.
 */
import { unasked } from '../unasked.mjs'
import { BLOCK } from './speaking.mjs'

export const wishKey = ({ id }, userId) => `${BLOCK} wish ${id} ${userId}`
const wishedKey = ({ id }) => `${BLOCK} wished ${id}`

/**
 * @param {{ store: import('../store.mjs').Store, inbox: ReturnType<typeof import('../inbox.mjs').createInbox>, table: ReturnType<import('../store.mjs').Store['tables']>,
 *   onEnd: (id: string) => void, log: (line: string) => void }} server `table` has `circle_wishes`; `onEnd` hears of each that is not to go in any more
 */
export function createWishEnds({ store, inbox, table, onEnd, log }) {
  /** What became of some is known here and could not be written down, as on a full disk: that is tried again, and the words are not. */
  const unwritten = new Map()
  return { drop, settle, end, tell, tellEnd, giveBack, isKept, tryAgain }

  /** Nobody has to hear anything more of it. */
  function drop({ id }) {
    table.run('DELETE FROM circle_wishes WHERE id = ?', id)
    onEnd(id)
  }

  /** It is sure what became of these words, or somebody decided it. Throws where that cannot be written down, and nothing is different then. */
  function settle(wish, kind, text, more = {}) {
    const ended = JSON.stringify({ kind, text, more })
    table.run(`UPDATE circle_wishes SET state = 'over', ended = ? WHERE id = ?`, ended, wish.id)
    onEnd(wish.id)
    unwritten.delete(wish.id)
    unasked(log, () => tellEnd({ ...wish, ended }))
  }

  /** The same for what nobody can undo: whether they are in there does not depend on what can be written down here. */
  function end(wish, ...ended) {
    unwritten.set(wish.id, () => settle(wish, ...ended))
    unasked(log, unwritten.get(wish.id))
  }

  function tellEnd({ ended, ...wish }) {
    const { kind, text, more } = JSON.parse(ended)
    store.inOneStep(() => {
      tell(wish, kind, text, more)
      drop(wish)
    })
  }

  function tryAgain() {
    for (const again of [...unwritten.values()]) unasked(log, again)
  }

  /** It is not known yet what became of it. */
  function isKept(id) {
    return !unwritten.has(id) && Boolean(table.get(`SELECT 1 FROM circle_wishes WHERE id = ? AND state != 'over'`, id))
  }

  /** @param {'granted' | 'unsent' | 'refused' | 'returned'} kind `returned`: they are not in there, and the session is not theirs to open any more, or will not be in a moment */
  function tell({ sessionId, userId, text: words }, kind, text, more = {}) {
    const session = store.getSession(sessionId)
    const note = { key: wishedKey({ id: sessionId }), block: BLOCK, by: session?.ownerId }
    if (kind !== 'returned' && session && store.roleOf(userId, session)) return inbox.put(userId, { ...note, kind, sessionId, text, ...more })
    // About no session, or it would go with that. What they wrote comes back with it.
    if (kind === 'returned') inbox.put(userId, { ...note, ...more, kind: 'unsent', text, quote: words })
    if (kind === 'unsent') inbox.put(userId, { ...note, by: null, kind, text: '同意你说的那句话没有送进去，那个会话你现在打不开了', quote: words })
  }

  /** The session is not theirs to open any more, or is gone in a moment. */
  function giveBack(wish, { id, title, ownerId }, byOwner) {
    tell(wish, 'returned', byOwner ? `停止了共享「${title}」，你的这句没有送进去` : `「${title}」从服务器上删掉了，你的这句没有送进去`, { by: byOwner ? ownerId : null })
    drop(wish)
    inbox.done(wishKey({ id }, wish.userId), ownerId)
  }
}
