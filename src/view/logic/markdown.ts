/**
 * A little Markdown as data to draw: paragraphs, headings, lists, tables, code, bold and links. Whatever a text says,
 * all of it comes out as text: nothing of it can become part of the page. Also what was searched for, marked in a
 * text, and the words around the first place where it stands.
 */

/** Text that is drawn in one way. `href` only ever begins with http:// or https://. `hit`: it is what was searched for. */
export type Run = { text: string; bold?: true; code?: true; href?: string; hit?: true }
export type Block =
  | { kind: 'paragraph' | 'code'; runs: Run[] }
  | { kind: 'heading'; level: number; runs: Run[] }
  | { kind: 'list'; ordered: boolean; items: Run[][] }
  | { kind: 'table'; rows: Run[][][] }

const FENCE = /^\s*```/
const HEADING = /^(#{1,6})\s+/
/** A heading's signs in a text whose lines may have been joined already; one `#` in the middle is more likely somebody's. */
const HEADING_SIGNS = /^\s*#{1,6}\s+|(\s)#{2,6}\s+/gm
const ITEM = /^\s*(\d+\.|[-*])\s+/
/** An address of the web, in ASCII, as Chinese goes on after it without a space. */
const ADDRESS = /https?:\/\/[^\s<>"'`\u0080-\uffff]+/g
/**
 * `code`, **bold**, [words](address), or an address by itself. The stars of a path (src/**\/a.ts) or a power (2**10) make
 * nothing bold.
 */
const INLINE = new RegExp(`\`([^\`]+)\`|(?<![\\w/.])\\*\\*([^*]+)(?<!\\s)\\*\\*(?![\\w/])|\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)|${ADDRESS.source}`, 'g')
/** What ends a sentence after an address is not part of it. */
const bareAddress = (found: string): string => found.replace(/[.,;:!?)\]}]+$/, '')

export function markdown(text: string): Block[] {
  const blocks: Block[] = []
  const codeOf = (lines: string[]): Block => ({ kind: 'code', runs: [{ text: lines.join('\n') }] })
  let code: string[] | null = null
  /** The list or table that the next line may go on with. */
  let open: Block | null = null
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) {
      if (code) blocks.push(codeOf(code))
      code = code ? null : []
      open = null
    } else if (code) code.push(line)
    else if (ITEM.test(line)) {
      const item = runsOf(line.replace(ITEM, ''))
      if (open?.kind === 'list') open.items.push(item)
      else blocks.push(open = { kind: 'list', ordered: /^\s*\d/.test(line), items: [item] })
    } else if (line.startsWith('|')) {
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())
      if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue // the line under a table's head
      if (open?.kind === 'table') open.rows.push(cells.map(runsOf))
      else blocks.push(open = { kind: 'table', rows: [cells.map(runsOf)] })
    } else if (line.trim() === '') {
      if (open?.kind === 'table') open = null // a list goes on after an empty line
    } else {
      const [marks, hashes] = HEADING.exec(line) ?? []
      blocks.push(marks ? { kind: 'heading', level: hashes.length, runs: runsOf(line.slice(marks.length)) } : { kind: 'paragraph', runs: runsOf(line) })
      open = null
    }
  }
  // Code that was not closed is code to its end.
  if (code) blocks.push(codeOf(code))
  return blocks
}

function runsOf(text: string): Run[] {
  const runs: Run[] = []
  const add = (run: Run) => {
    if (run.text !== '') runs.push(run)
  }
  let at = 0
  for (const found of text.matchAll(INLINE)) {
    const [all, code, bold, words, address] = found
    add({ text: text.slice(at, found.index) })
    at = found.index + all.length
    if (code) add({ text: code, code: true })
    else if (bold) for (const run of runsOf(bold)) add({ ...run, bold: true })
    else if (words) for (const run of runsOf(words)) add({ ...run, href: address })
    else {
      const bare = bareAddress(all)
      add({ text: bare, href: bare })
      at -= all.length - bare.length
    }
  }
  add({ text: text.slice(at) })
  return runs
}

/** Where something begins to be bold or code, and not where it ends. */
const HALF_A_PAIR = /(^|[^\w/.*`])(?:\*\*|`)(?=[^\s/.*`])/g

/**
 * A text in one line, as a row shows it: the words that would be drawn, without the signs that say how. Every other star
 * and accent stands for itself.
 * @param mayBeCut whoever gave the text may have left out its end, and with that the other half of such a sign
 */
export function plainLine(text: string, mayBeCut = false): string {
  const words = runsOf(text.replace(HEADING_SIGNS, '$1')).map((run) => (mayBeCut && !run.code ? run.text.replace(HALF_A_PAIR, '$1') : run.text))
  return words.join('').replace(/\s+/g, ' ').trim()
}

/** Finds any of the words, whatever their case; of two that begin at the same place, the longer one. */
export function finder(words: string[]): RegExp | null {
  const sought = words.filter(Boolean).sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return sought.length > 0 ? new RegExp(sought.join('|'), 'gi') : null
}

function withHits(run: Run, find: RegExp): Run[] {
  const runs: Run[] = []
  let at = 0
  for (const found of run.text.matchAll(find)) {
    if (found.index > at) runs.push({ ...run, text: run.text.slice(at, found.index) })
    runs.push({ ...run, text: found[0], hit: true })
    at = found.index + found[0].length
  }
  if (at < run.text.length || runs.length === 0) runs.push({ ...run, text: run.text.slice(at) })
  return runs
}

/** A text as it stands, with the addresses in it to be followed, and what was searched for marked. */
export function plainRuns(text: string, words: string[]): Run[] {
  const runs: Run[] = []
  let at = 0
  for (const { 0: found, index } of text.matchAll(ADDRESS)) {
    const address = bareAddress(found)
    if (index > at) runs.push({ text: text.slice(at, index) })
    runs.push({ text: address, href: address })
    at = index + address.length
  }
  if (at < text.length || runs.length === 0) runs.push({ text: text.slice(at) })
  const find = finder(words)
  return find ? runs.flatMap((run) => withHits(run, find)) : runs
}

/** A text with what was searched for marked in it. */
export function markedText(text: string, words: string[]): Run[] {
  const find = finder(words)
  return find ? withHits({ text }, find) : [{ text }]
}

/** The same blocks, with what was searched for marked wherever it stands. */
export function marked(blocks: Block[], words: string[]): Block[] {
  const find = finder(words)
  if (!find) return blocks
  const mark = (runs: Run[]) => runs.flatMap((run) => withHits(run, find))
  return blocks.map((block) => {
    if (block.kind === 'list') return { ...block, items: block.items.map(mark) }
    if (block.kind === 'table') return { ...block, rows: block.rows.map((row) => row.map(mark)) }
    return { ...block, runs: mark(block.runs) }
  })
}

/** The words that a search is made of. */
export const wordsIn = (search: string): string[] => search.split(/\s+/).filter(Boolean)

/** How much of a text stands before what was found, as in Orca's Session History, and how much is shown in all. */
const BEFORE = 12
const SHOWN = 84

/** The words around the first place where one of `words` stands, as plain text in one line; the beginning where none does. */
export function excerpt(text: string, words: string[]): string {
  const plain = plainLine(text)
  const found = finder(words)?.exec(plain)?.index ?? 0
  const from = whole(plain, Math.max(0, found - BEFORE))
  const to = whole(plain, Math.min(plain.length, from + SHOWN))
  return `${from > 0 ? '…' : ''}${plain.slice(from, to)}${to < plain.length ? '…' : ''}`
}

/** Not between the two halves of a character that takes two places, as most emoji do. */
function whole(text: string, index: number): number {
  const code = text.charCodeAt(index)
  return index > 0 && code >= 0xdc00 && code <= 0xdfff ? index - 1 : index
}
