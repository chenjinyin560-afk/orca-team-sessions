/** What everybody is to see of what somebody did with a queue: who had a message go before others, and who changes one now. */
import { now } from './clock.mjs'

/** Somebody who types in a message says so again long before this; else Orca lets it go in, and those behind it, which wait meanwhile. */
const HELD = 120_000

/** @param {{ announce: (sessionId: string) => void, saidFor: number }} how `saidFor`: how long it is said that somebody had a message go first, once that is gone */
export function createMarks({ announce, saidFor }) {
  /** Message -> who had it go before others while it waits, and how. */
  const passed = new Map()
  /** Session id -> the messages that somebody had go first a moment ago. */
  const wentFirst = new Map()
  /** Message -> who changes it now. */
  const held = new Map()
  return { on, wentFirstIn, sayPassed, sayWentFirst, hold, letGo, forget }

  /** @returns {{ passed?: object, editedBy?: string }} as this person sees it: that they change one themselves is no news to them */
  function on(id, user) {
    const holder = held.get(id)
    if (holder && holder.until < now()) held.delete(id)
    return { ...(passed.has(id) && { passed: passed.get(id) }), ...(held.has(id) && holder.userId !== user.id && { editedBy: holder.name }) }
  }

  function wentFirstIn(sessionId) {
    return (wentFirst.get(sessionId) ?? []).map(({ id, by, of }) => ({ id, by, of }))
  }

  /** @param {'now' | 'front'} how it stands first until the agent takes something, or only further ahead */
  function sayPassed(user, session, card, how) {
    passed.set(card.id, { by: user.name, how })
    announce(session.id)
  }

  /** It is in the session, and nobody would know why the others still wait. */
  function sayWentFirst(user, session, card) {
    const one = { id: card.id, by: user.name, of: card.by?.id === user.id ? null : card.by?.name ?? null }
    wentFirst.set(session.id, [...wentFirst.get(session.id) ?? [], one])
    announce(session.id)
    setTimeout(() => {
      const rest = (wentFirst.get(session.id) ?? []).filter((other) => other !== one)
      if (rest.length > 0) wentFirst.set(session.id, rest)
      else wentFirst.delete(session.id)
      announce(session.id)
    }, saidFor).unref()
  }

  function hold(user, id) {
    held.set(id, { userId: user.id, name: user.name, until: now() + HELD })
  }

  function letGo(id) {
    held.delete(id)
  }

  /** It waits no longer. */
  function forget(id) {
    for (const about of [passed, held]) about.delete(id)
  }
}
