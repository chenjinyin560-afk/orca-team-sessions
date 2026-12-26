/**
 * The same session can be on several computers of its owner: in a home folder that was copied, or in
 * one that the computers share. Only one of them counts, its holder: what it says about the session is
 * what everyone sees, and messages go there. This is the only place that decides who that is.
 */
import { Refusal, text } from './http.mjs'
import { isOpen } from './store.mjs'

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live }} server */
export function createHolders({ store, live }) {
  /** Login -> the computers it listens for. Programs from before there were holders do not say which one they are. */
  const listening = new Map()
  /** Session -> the computers that have it open, too, and would count for it if it were not open on the one that does. */
  const waiting = new Map()
  return { ownIdOf, listens, loginsOf, computerOf, mayHold, requireHolder, wasClosed }

  /**
   * What a computer that connects was called here before; null for a new one. Computers that share a home
   * folder find each other's id there: one that another computer is using right now is not their own.
   */
  function ownIdOf({ id = null, name }) {
    return id && live.isOpen(`host:${id}`) && store.nameOfHost(id) !== text(name, 'name') ? null : id
  }

  /** @returns {() => void} to call when it no longer does */
  function listens(token, hostId) {
    const hostIds = listening.get(token) ?? []
    listening.set(token, [...hostIds, hostId])
    return () => {
      const left = listening.get(token)
      left.splice(left.indexOf(hostId), 1)
      if (left.length === 0) listening.delete(token)
    }
  }

  /** The logins of the programs that listen for a computer now: while a new one takes the place of another, both. */
  function loginsOf(hostId) {
    return [...listening].filter(([, hostIds]) => hostIds.includes(hostId)).map(([token]) => token)
  }

  /** The computer that a request comes from; undefined if there is no telling. */
  function computerOf(user, { hostId }) {
    if (hostId ?? user.hostId) return hostId ?? user.hostId
    const hostIds = new Set(listening.get(user.token))
    return hostIds.size === 1 ? [...hostIds][0] : undefined
  }

  /**
   * May this computer say all of what the session is? Its holder may; another one becomes the holder
   * with it. That one must have what was said last, or, if what it has is just as new, be there for a
   * session whose holder is not: connected, or with the session open.
   * @param {{ lastAt: number, settledAt?: number, state?: string }} claim when the last thing was said in what this
   *   computer has, and the last one that the holder had enough time to bring: computers that share a home
   *   folder all see it at once
   */
  function mayHold(session, hostId, { lastAt, settledAt = lastAt, state = 'closed' }) {
    if (!hostId || hostId === session.hostId) return true
    const known = store.lastSaidAt(session.id)
    if (settledAt > known) return true
    if (lastAt < known) return false
    if (!live.isOpen(`host:${session.hostId}`)) return true
    if (!isOpen(state)) return false
    if (!isOpen(session.state)) return true
    waiting.set(session.id, (waiting.get(session.id) ?? new Set()).add(hostId))
    return false
  }

  /**
   * The session was closed on the computer that counts for it. Those that were refused because it was open there
   * hear what the server has once more, and then ask again.
   */
  function wasClosed({ id, ownerId }) {
    for (const hostId of waiting.get(id) ?? []) live.send(`host:${hostId}`, 'sessions', { sessions: store.sourcesOf(ownerId) })
    waiting.delete(id)
  }

  /** For whatever only goes on from what is here. */
  function requireHolder(session, hostId) {
    if (hostId && hostId !== session.hostId) throw heldElsewhere()
  }
}

/** Not `out_of_sync`: whoever hears this has to ask before sending everything. */
export function heldElsewhere() {
  return new Refusal(409, 'held_elsewhere', '这个会话在你的另一台电脑上有更新的内容，以那台电脑为准。要共享的话，请在那台电脑上操作')
}
