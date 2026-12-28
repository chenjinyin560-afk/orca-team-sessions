/**
 * Finding words in a conversation as it stands on the page, the way Orca's own chat does it: what is found are places in
 * the page's texts, so that nothing in it has to be drawn anew to mark them.
 */
import { finder } from './markdown'

/** What was said and done, without what the panel itself writes around it: names, times, buttons. In each, words stand together however they are marked. */
const BLOCKS = '.words, .md p, .md li, .md td, .md th, .md .h, pre'
/** `NodeFilter.SHOW_TEXT` */
const TEXTS = 4

export function findIn(root: HTMLElement, wanted: string): Range[] {
  const find = wanted.trim() ? finder([wanted]) : null
  return find ? [...root.querySelectorAll<HTMLElement>(BLOCKS)].flatMap((block) => rangesIn(block, find)) : []
}

function rangesIn(block: HTMLElement, find: RegExp): Range[] {
  const { ownerDocument: page } = block
  const walker = page.createTreeWalker(block, TEXTS)
  const texts: { node: Text; from: number }[] = []
  let all = ''
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    texts.push({ node, from: all.length })
    all += node.data
  }
  return [...all.matchAll(find)].map(({ index, 0: found }) => {
    const range = page.createRange()
    const [first, last] = [texts.findLast(({ from }) => from <= index)!, texts.findLast(({ from }) => from < index + found.length)!]
    range.setStart(first.node, index - first.from)
    range.setEnd(last.node, index + found.length - last.from)
    return range
  })
}

/** Where a place in the page's texts is, after what is around it was drawn anew. */
export type Spot = { node: Node; offset: number }
export const spotOf = ({ startContainer, startOffset }: Range): Spot => ({ node: startContainer, offset: startOffset })

/** The one that was looked at last, or the first one after it; -1 where there is none any more. */
export function sameOrNext(found: Range[], { node, offset }: Spot): number {
  const same = found.findIndex(({ startContainer, startOffset }) => startContainer === node && startOffset === offset)
  if (same !== -1 || !node.isConnected) return same
  /** `Node.DOCUMENT_POSITION_FOLLOWING` */
  const isAfter = ({ startContainer, startOffset }: Range) => (startContainer === node ? startOffset > offset : Boolean(node.compareDocumentPosition(startContainer) & 4))
  return found.findIndex(isAfter)
}

/** The next one from where one is, or the one before; from the last one on it begins again. */
export const stepFrom = (at: number, count: number, by: 1 | -1): number => (at === -1 ? (by === 1 ? 0 : count - 1) : (at + by + count) % count)
