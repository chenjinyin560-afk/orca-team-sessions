/**
 * Long texts keep their beginning when they leave this computer, and say how much more there was. No text is longer
 * than `MAX_TEXT`; of a tool result from before a compaction, only the first `OLD_RESULT` characters are kept.
 * A result says in `more` how much it lost, whichever cut it was and however often. Any other text has no place for
 * that but its own end. Neither cut goes through a marker.
 */

const MAX_TEXT = 200_000
/** Of tool results from before a compaction, enough to read; a takeover does not use them. */
export const OLD_RESULT = 2_000
/** A title is cut without a word. */
export const MAX_TITLE = 60
/** What stands at the end of a text that was too long. Before results said it in `more`, they had it there as well. */
const NOTE = /\n…（太长，后面 (\d+) 个字没有共享）$/
const noteOf = (more) => `\n…（太长，后面 ${more} 个字没有共享）`

/** What stands for something that was left out. There are no blanks in it. */
export const MARKER = /^\[REDACTED:[^\]\s]*\]/

/**
 * The first `length` characters of a text, and with them all of a marker that they would end in the middle of. A text
 * is cut after it was cleaned, and half a marker does not say any more that something was left out there.
 */
function beginning(text, length) {
  const from = text.lastIndexOf('[', length - 1)
  const marker = from === -1 ? null : MARKER.exec(text.slice(from))
  return text.slice(0, Math.max(length, marker ? from + marker[0].length : 0))
}

/** A text that is too long keeps its beginning, and says at its end how much more there was. */
export function shorten(text) {
  if (text.length <= MAX_TEXT) return text
  const kept = beginning(text, MAX_TEXT)
  return kept.length < text.length ? `${kept}${noteOf(text.length - kept.length)}` : text
}

/**
 * A result that is longer than `limit` keeps its beginning, and says in `more` how much more there was: that is with
 * what it lost before, to this program or to an older one, which wrote that at its end.
 */
export function shortenResult(block, limit = MAX_TEXT) {
  if (block.text.length <= limit) return block
  const noted = NOTE.exec(block.text)
  const whole = noted ? block.text.slice(0, noted.index) : block.text
  const text = beginning(whole, limit)
  const more = (block.more ?? 0) + Number(noted?.[1] ?? 0) + whole.length - text.length
  return more > 0 ? { ...block, text, more } : block
}

/** A result in words alone, for an agent that goes on from it: what `more` says stands at its end. */
export const withNote = ({ text, more = 0 }) => (more > 0 ? `${text}${noteOf(more)}` : text)

/**
 * Whether a text lost its end to one of the two cuts, as far as it tells: by the note at its end, or, for a result
 * that an older program cut without a word, by its length.
 * @param {number} [more] what the block of a result says of it
 */
export const wasCut = (text, more = 0) => more > 0 || NOTE.test(text) || text.length === OLD_RESULT

/** A text without what `shorten` wrote at its end. */
export const withoutNote = (text) => text.replace(NOTE, '')
