/** What became of messages that waited, for their authors: whoever has an Orca open hears it at once, the others ask once they have. */

/** What became of so many messages is kept. */
const REMEMBERED = 2_000

/** @param {{ tell: Function, onEnded?: (id: string) => void }} server `onEnded` hears of each that waits no longer */
export function createFates({ tell, onEnded = () => {} }) {
  /** Message -> whose it was, what became of it, and why. */
  const ended = new Map()
  /** The name that a message has in Orca's queue -> the one that its author has for it, as it waited on the server before. */
  const before = new Map()
  /** Message -> why it is being taken out right now. Until Orca has said that it is out, the agent can still be faster. */
  const expected = new Map()
  return { settle, expect, expectNoMore, whyExpected, goesOnAs, nameInOrca, isKnown, isIn, forAuthor }

  /**
   * @param {'in' | 'withdrawn' | 'unknown'} fate @param {string} [why] for one that did not go in; '' when its author knows, having done it
   * @param {boolean} [isLost] with `unknown`, that is said to programs from before: it surely did not go in, though its computer typed it. Sent once more it keeps its name, by which that computer looks first whether it is there after all
   */
  function settle(session, id, userId, fate, why = '', isLost = false) {
    expected.delete(id)
    const said = { fate, why, ...(isLost && { isLost }) }
    ended.set(id, { userId, said })
    if (ended.size > REMEMBERED) ended.delete(ended.keys().next().value)
    onEnded(id)
    tell([userId], 'waited', { sessionId: session.id, id, ...said })
    const { id: first, userId: author } = before.get(id) ?? {}
    before.delete(id)
    // Whoever changed it since says it themselves: to its author it is a message that did not go in.
    if (first) settle(session, first, author, fate, why, isLost)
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
  function expect(id, why) {
    expected.set(id, why)
  }

  /** That did not work out. */
  function expectNoMore(id) {
    expected.delete(id)
  }

  function whyExpected(id) {
    return expected.get(id)
  }

  function isKnown(id) {
    return ended.has(id)
  }

  function isIn(id) {
    return ended.get(id)?.said.fate === 'in'
  }

  /** @returns {{ fate: string, why: string, isLost?: true } | null} null for a message of somebody else, and for one that nobody knows of */
  function forAuthor(userId, id) {
    const { said, userId: author } = ended.get(id) ?? {}
    return author === userId ? said : null
  }
}
