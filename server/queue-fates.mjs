/** What became of messages that waited, for their authors: whoever has an Orca open hears it at once, the others ask once they have. */

/** What became of so many messages is kept. */
const REMEMBERED = 2_000

/** @param {{ tell: Function, onEnded?: (id: string) => void }} server `onEnded` hears of each that waits no longer */
export function createFates({ tell, onEnded = () => {} }) {
  /** Message -> whose it was, what became of it, and why. */
  const ended = new Map()
  /** The name that a message has in Orca's queue -> the one that its author has for it, as it waited on the server before. */
  const before = new Map()
  return { settle, expect, takeBack, goesOnAs, nameInOrca, isKnown, isIn, forAuthor }

  /** @param {'in' | 'withdrawn' | 'unknown'} fate @param {string} [why] for one that did not go in; '' when its author knows, having done it */
  function settle(session, id, userId, fate, why = '') {
    ended.set(id, { userId, fate, why })
    if (ended.size > REMEMBERED) ended.delete(ended.keys().next().value)
    onEnded(id)
    tell([userId], 'waited', { sessionId: session.id, id, fate, why })
    const { id: first, userId: author } = before.get(id) ?? {}
    before.delete(id)
    // Whoever changed it since says it themselves: to its author it is a message that did not go in.
    if (first) settle(session, first, author, fate, why)
  }

  /** A message that waited on the server is in Orca's queue now, where it has another name. */
  function goesOnAs(id, inOrca, userId) {
    before.set(inOrca, { id, userId })
    if (before.size > REMEMBERED) before.delete(before.keys().next().value)
  }

  function nameInOrca(id) {
    return [...before].find(([, one]) => one.id === id)?.[0] ?? id
  }

  /** It is about to be taken out for this reason: nobody else is to say meanwhile that the owner deleted it. */
  function expect(id, userId, why) {
    ended.set(id, { userId, fate: 'withdrawn', why })
  }

  /** That did not work out. */
  function takeBack(id) {
    ended.delete(id)
  }

  function isKnown(id) {
    return ended.has(id)
  }

  function isIn(id) {
    return ended.get(id)?.fate === 'in'
  }

  /** @returns {{ fate: string, why: string } | null} null for a message of somebody else, and for one that nobody knows of */
  function forAuthor(userId, id) {
    const { fate, why, userId: author } = ended.get(id) ?? {}
    return author === userId ? { fate, why } : null
  }
}
