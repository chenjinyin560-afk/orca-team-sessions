/** Lays out conversation items for reading: one turn per thing said to the agent, newest first. */
import { readablePaths } from '../host/clean.mjs'
import { firstOf, INTERRUPTED, isInterruption, tellingIn } from '../host/gist.mjs'
import { movedWords } from '../host/moved.mjs'
import { noAnswerIn } from '../host/no-answer.mjs'
import type { Call, Page, Shortened, Step, TextPlace, Turn } from './protocol'
import { NO_OUTPUT, PICTURE } from './protocol'

type Result = { t: 'result'; id: string; text: string; error?: boolean; more?: number }
type Block =
  | { t: 'text'; text: string }
  | { t: 'use'; id: string; name: string; input: Record<string, unknown> }
  | Result
  | { t: 'image' }
export type Item = { seq: number; id: string; kind: 'user' | 'assistant' | 'summary'; at: string; auto?: boolean; begunAnew?: true; moved?: { from: string; now: string }; failed?: { resetsAt?: number }; blocks: Block[] }
/**
 * Results on their way to the page of their step, by the id of the step. Where more steps were begun at once than a
 * page holds, no page can begin so that every result on it has its step: those that are alone go on to the page before.
 */
export type Alone = Map<string, Found>
/** A result, and where it stands. */
type Found = Result & { of: TextPlace }

/** How much of a text a page has at first; the rest is asked for when somebody wants to read it. */
const MAX_TEXT = 5_000
const MAX_DETAIL = 1_500
/** Orca lets an answer to a panel have 1 MiB, and a character takes up to three bytes. */
const MAX_WHOLE = 300_000
const MAX_ABOUT = 160
const MAX_PAGE_BYTES = 250_000
/** Of how many pages the results that are alone are kept for the page before, over all the conversations that are being read. */
const MOST_KEPT = 20
/** What Claude Code gives its agent as the result of a step that the owner did not allow, and the same when they pressed Esc, before it ran or while it did. */
const REFUSED = /^(?:The user doesn't want to (?:proceed with this tool use|take this action right now)|Permission for this tool use was denied\. The tool use was rejected)/
/** What they told it with that, up to what Claude Code itself says to its agent after it. */
const OWNERS_WORDS = /the user said:\s*([\s\S]+?)(?=\n\nNote: The user's next message may contain a correction|$)/i

/**
 * @param items oldest first; `mayHaveOlder` when the server may have some before these
 * @param alone what the pages after this one were read with while its step is on this page or before it. The steps here
 *   get theirs; after that it holds what goes on to the page before this one, the results that are alone here among them
 */
export function layOut(items: Item[], mayHaveOlder: boolean, alone: Alone = new Map()): Page {
  const last = fitting(items, alone)
  const shown = mayHaveOlder || last.length < items.length ? withoutResultsAlone(last) : last
  const turns: Turn[] = []
  const calls = new Map<string, Call>()
  for (const item of shown) {
    for (const block of item.blocks) {
      if (block.t !== 'result') continue
      const call = calls.get(block.id)
      const result = { ...block, of: placeOf(item, block) }
      if (call) answer(call, result)
      else alone.set(block.id, result)
    }
    if (item.moved) turns.push({ id: item.id, from: 'moved', at: Date.parse(item.at), text: movedWords(item.moved), steps: [] })
    else if (item.kind === 'assistant') addSteps(currentTurn(turns, item), item, calls, alone)
    else if (item.blocks.some((block) => block.t !== 'result')) addPrompt(turns, item)
  }
  const isComplete = !mayHaveOlder && shown.length === items.length
  return { turns: turns.reverse(), before: isComplete || shown.length === 0 ? null : shown[0].seq }
}

/**
 * Lays out pages as they are asked for, one after the other: a page is asked for with the `before` of the page in front
 * of it, so what that one could not place is kept under the conversation and that place until then. Whoever asks for
 * a page from anywhere else gets it without them.
 */
export function pageReader() {
  const kept = new Map<string, Alone>()
  return (conversation: string, before: number | undefined, items: Item[], mayHaveOlder: boolean): Page => {
    const alone: Alone = new Map(kept.get(`${conversation} ${before}`))
    const page = layOut(items, mayHaveOlder, alone)
    const place = `${conversation} ${page.before}`
    kept.delete(place)
    if (page.before !== null && alone.size > 0) kept.set(place, alone)
    if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!)
    return page
  }
}

/** As many of the newest items as can be drawn at once, each step with the result that comes to it from a page after this one. */
function fitting(items: Item[], alone: Alone): Item[] {
  let bytes = 0
  let first = items.length
  while (first > 0) {
    bytes += sizeOf(items[first - 1], alone)
    if (bytes > MAX_PAGE_BYTES && first < items.length) break
    first--
  }
  return items.slice(first)
}

/** From where on every result has its step: what ends a step belongs on the older page, where that is. All of it if there is no such place. */
function withoutResultsAlone(items: Item[]): Item[] {
  const alone = new Set<string>()
  let first = items.length
  for (let at = items.length - 1; at >= 0; at--) {
    for (const block of items[at].blocks) {
      if (block.t === 'result') alone.add(block.id)
      if (block.t === 'use') alone.delete(block.id)
    }
    if (alone.size === 0) first = at
  }
  return first === items.length ? items : items.slice(first)
}

function sizeOf({ blocks }: Item, alone: Alone): number {
  const parts = blocks.map((block) => {
    if (block.t === 'text') return block.text.slice(0, MAX_TEXT)
    if (block.t === 'use') return JSON.stringify(block.input).slice(0, MAX_DETAIL) + (commandIn(block.input) ?? '') + (alone.get(block.id)?.text.slice(0, MAX_DETAIL) ?? '')
    return block.t === 'result' ? block.text.slice(0, MAX_DETAIL) : ''
  })
  return Buffer.byteLength(parts.join(''))
}

function addPrompt(turns: Turn[], item: Item): void {
  const turn = promptIn(item, MAX_TEXT)
  if (isInterruption(turn.text) && turns.length > 0) turns.at(-1)!.steps.push({ kind: 'text', at: turn.at, text: INTERRUPTED })
  else turns.push(turn)
}

/** What was said to the agent in this record. */
function promptIn(item: Item, limit: number): Turn {
  const { id, kind, at, auto, begunAnew, blocks } = item
  const text = blocks.map((block) => (block.t === 'text' ? block.text : block.t === 'image' ? PICTURE : '')).filter(Boolean).join('\n')
  return { id, from: kind === 'summary' ? 'summary' : begunAnew ? 'anew' : auto ? 'program' : 'person', at: Date.parse(at), ...readable(text, limit, placeOf(item)), steps: [] }
}

const placeOf = ({ seq, id, blocks }: Item, block?: Block): TextPlace => ({ seq, item: id, block: block ? blocks.indexOf(block) : null })

/**
 * All of a text of which a page has the beginning, as a turn if it was said to the agent. null: there is no such text
 * at this place any more, as after a computer brought the conversation anew.
 */
export function wholeIn(item: Item | undefined, of: TextPlace): Turn | Shortened | null {
  const block = of.block === null ? null : item?.blocks[of.block]
  if (item?.id !== of.item || block === undefined || block?.t === 'image') return null
  if (block === null) return promptIn(item, MAX_WHOLE)
  return block.t === 'use' ? readable(detailsOf(block.input), MAX_WHOLE, of) : readable(block.text, MAX_WHOLE, of, block.t === 'result' ? block.more : 0)
}

function currentTurn(turns: Turn[], { id, at }: Item): Turn {
  if (turns.length === 0) turns.push({ id, from: 'earlier', at: Date.parse(at), text: '', steps: [] })
  return turns.at(-1)!
}

function addSteps({ steps }: Turn, item: Item, calls: Map<string, Call>, alone: Alone): void {
  const at = Date.parse(item.at)
  for (const block of item.blocks) {
    if (block.t === 'text') steps.push({ kind: 'text', at, ...readable(block.text, MAX_TEXT, placeOf(item, block)), ...(item.failed && { failed: noAnswerIn(block.text, at, item.failed) }) })
    if (block.t !== 'use') continue
    const { text: input, cut: inputCut } = readable(detailsOf(block.input), MAX_DETAIL, placeOf(item, block))
    const command = commandIn(block.input)
    const call: Call = { id: block.id, at, name: block.name, about: aboutCall(block.input), input, output: '', failed: false, ...(inputCut && { inputCut }), ...(command !== undefined && { command }) }
    calls.set(block.id, call)
    callsAtEnd(steps).push(call)
    const result = alone.get(block.id)
    if (result) answer(call, result)
    alone.delete(block.id)
  }
}

function callsAtEnd(steps: Step[]): Call[] {
  const last = steps.at(-1)
  if (last?.kind === 'calls') return last.calls
  const step = { kind: 'calls' as const, calls: [] }
  steps.push(step)
  return step.calls
}

function answer(call: Call, { text, error, more, of }: Found): void {
  const { text: output, cut: outputCut } = readable(text, MAX_DETAIL, of, more)
  const refusal = error && REFUSED.test(text) && { words: readable(OWNERS_WORDS.exec(text)?.[1].trim() ?? '', MAX_DETAIL, of).text }
  Object.assign(call, { output: output || NO_OUTPUT, failed: error ?? false, ...(outputCut && { outputCut }), ...(refusal && { refusal }) })
}

function aboutCall(input: Record<string, unknown>): string {
  const about = readablePaths(tellingIn(input)).replace(/\s+/g, ' ')
  return about.length > MAX_ABOUT ? `${firstOf(about, MAX_ABOUT)}…` : about
}

/** Arguments as text, one after the other; a single text argument needs no name. */
function detailsOf(input: Record<string, unknown>): string {
  return Object.entries(input).map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join('\n')
}

/** What this step ran, to be run again: all of it, or null. Of what else it was given nothing is in it. */
function commandIn({ command }: Record<string, unknown>): string | null | undefined {
  if (typeof command !== 'string') return undefined
  return command.length > MAX_TEXT ? null : readablePaths(command)
}

/** @param lost how much of it its computer left out already */
function readable(text: string, limit: number, of: TextPlace, lost = 0): Shortened {
  const all: string = readablePaths(text)
  const shown = firstOf(all, limit)
  const left = all.length - shown.length
  return left > 0 || lost > 0 ? { text: shown, cut: { left, lost, of } } : { text: all }
}
