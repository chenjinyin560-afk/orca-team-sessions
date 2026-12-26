/**
 * Programs from before took passwords out of a session before they brought it, and left a marker in the place of each. What is
 * here like that stays so for as long as the session is shared: its owner was told that it is not there. Once they stop sharing it
 * and share it anew, all of it is there as it was said.
 */
import { MAX_TITLE } from '../host/cut.mjs'

/** What each of these markers begins with. */
export const MARK = '[REDACTED:'
const MARKERS = /(?:\[REDACTED:[^\]\s]*\])+/
/** So much of the words behind a password tells a title from another one. */
const ALIKE = 8

const marksIn = (value) => JSON.stringify(value).split(MARK).length - 1

/** What is brought in the place of an item that is here: each part of it that something was left out of stays as it is. @param {object | undefined} held */
export const asItWas = (held, item) => (held ? { ...item, blocks: item.blocks.map((block, at) => (held.blocks[at]?.t === block.t && marksIn(held.blocks[at]) > marksIn(block) ? held.blocks[at] : block)) } : item)

/**
 * Whether a title is the one that was `known`, with something else in the place of a password. Titles are cut, so the words
 * behind it can be missing at the end. A name that begins alike and is another one looks the same.
 */
export function isFilledIn(title, known) {
  if (marksIn(title) >= marksIn(known)) return false
  const [first, ...rest] = known.split(MARKERS)
  if (!title.startsWith(first)) return false
  let at = first.length
  for (const words of rest) {
    at = title.indexOf(words.slice(0, ALIKE), at + 1)
    if (at === -1) return title.length >= MAX_TITLE
  }
  return true
}
