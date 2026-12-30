/** How a long session goes to the team server: what was said last at once, and what was said before that a piece at a time, while its owner does something else. */

/** So many bytes go in one piece: less than what the server counts as large, of which it takes only two at once. */
const PIECE = 700_000
/** So many of the last items are brought once more to a server that has them: they can have changed since, as when an agent went on with what it said. */
const ONCE_MORE = 10

/** Where the last piece of these items begins: as many as go at once, and one at least. @param {object[]} items */
export function lastPiece(items) {
  let [first, bytes] = [items.length, 0]
  while (first > 0) {
    bytes += Buffer.byteLength(JSON.stringify(items[first - 1]))
    if (bytes > PIECE && first < items.length) break
    first--
  }
  return first
}

/** How many of these changes go at once: one at least. @param {object[]} changes */
export function firstPiece(changes) {
  let [count, bytes] = [0, 0]
  while (count < changes.length) {
    bytes += Buffer.byteLength(JSON.stringify(changes[count]))
    if (bytes > PIECE && count > 0) break
    count++
  }
  return count
}

/**
 * What the server lacks of a conversation that it has a part of.
 * @param {{ id: string }[]} whole all of it, as its file has it @param {number} currentFrom where the part since the last compaction starts
 * @param {{ ids: string[], currentFrom: number }} held what the server has, and where that part starts in it
 * @returns {{ first: number, changes: { item: object, after: string, reset: boolean }[] } | null} `first`: how many were said before the first one there. `changes`: what was said
 *   after what both have, the last items of that among it. null: what is there does not go on into this, and has to be replaced
 */
export function whatIsLacking(whole, currentFrom, held) {
  const first = whole.findIndex(({ id }) => id === held.ids[0])
  if (first === -1) return null
  let same = 1
  while (same < held.ids.length && whole[first + same]?.id === held.ids[same]) same++
  const last = first + same - 1
  // Something can only go after an item that the agent has in mind, there and here: up to the last compaction nothing is taken back.
  const earliest = Math.max(first + held.currentFrom, currentFrom <= last ? currentFrom : 0) + 1
  if (earliest > last + 1) return null
  const from = Math.max(last + 1 - ONCE_MORE, earliest)
  if (from >= whole.length && same < held.ids.length) return null // only what was taken back is different, and nothing comes after it
  return { first, changes: whole.slice(from).map((item, nth) => ({ item, after: whole[from + nth - 1].id, reset: from + nth === currentFrom })) }
}
