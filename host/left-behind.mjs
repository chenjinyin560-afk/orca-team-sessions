/**
 * What of a conversation is not in it any more where somebody goes on with it: it never left the computer that it is from,
 * or was too long to be kept. That is said before anybody takes a session over, and in the record that an agent reads.
 */
import { CUT_SHORT, wasCutShort } from './cut.mjs'
import { PICTURE_LEFT_OUT } from './pictures.mjs'

/** One of these stands in the JSON of every item that counts here, and in that of few others: so a server need not read all of a session. */
export const MARKS = ['"t":"image"', PICTURE_LEFT_OUT, '"more":', CUT_SHORT, '"kind":"summary"']

/**
 * @param {{ kind: string, blocks: object[] }[]} items
 * @returns {{ pictures: number, cut: number, hasEarlier: boolean }} `cut`: how many texts and results have only their beginning.
 *   `hasEarlier`: it was compacted, so that its own agent has only a summary of what was before in mind
 */
export function leftBehind(items) {
  const blocks = items.flatMap((item) => item.blocks)
  const inResults = blocks.filter(({ t }) => t === 'result').map(({ text }) => text.split(PICTURE_LEFT_OUT).length - 1)
  return {
    pictures: blocks.filter(({ t, name }) => t === 'image' && !name).length + inResults.reduce((sum, count) => sum + count, 0),
    cut: blocks.filter(wasCutShort).length,
    hasEarlier: items.some(({ kind }) => kind === 'summary')
  }
}
