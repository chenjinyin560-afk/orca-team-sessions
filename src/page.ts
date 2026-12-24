/** Lays out conversation items for reading: one turn per thing said to the agent, newest first. */
import { readablePaths } from '../host/clean.mjs'
import { INTERRUPTED, isInterruption } from '../host/gist.mjs'
import type { Call, Page, Shortened, Step, Turn } from './protocol'
import { NO_OUTPUT, PICTURE } from './protocol'

type Result = { t: 'result'; id: string; text: string; error?: boolean; more?: number }
type Block =
  | { t: 'text'; text: string }
  | { t: 'use'; id: string; name: string; input: Record<string, unknown> }
  | Result
  | { t: 'image' }
export type Item = { seq: number; id: string; kind: 'user' | 'assistant' | 'summary'; at: string; auto?: boolean; blocks: Block[] }
/**
 * Results on their way to the page of their step, by the id of the step. Where more steps were begun at once than a
 * page holds, no page can begin so that every result on it has its step: those that are alone go on to the page before.
 */
export type Alone = Map<string, Result>

/** Orca draws at most 16 KiB per text and 512 KiB per panel. */
const MAX_TEXT = 5_000
const MAX_DETAIL = 1_500
const MAX_ABOUT = 160
const MAX_PAGE_BYTES = 250_000
/** Of how many pages the results that are alone are kept for the page before, over all the conversations that are being read. */
const MOST_KEPT = 20
/** The argument that says most about a tool call. */
const TELLING = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'skill']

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
      if (call) answer(call, block)
      else alone.set(block.id, block)
    }
    if (item.kind === 'assistant') addSteps(currentTurn(turns, item), item.blocks, calls, alone)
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

function addPrompt(turns: Turn[], { id, kind, at, auto, blocks }: Item): void {
  const said = readable(blocks.map((block) => (block.t === 'text' ? block.text : block.t === 'image' ? PICTURE : '')).filter(Boolean).join('\n'), MAX_TEXT)
  if (isInterruption(said.text) && turns.length > 0) {
    turns.at(-1)!.steps.push({ kind: 'text', text: INTERRUPTED })
    return
  }
  turns.push({ id, from: kind === 'summary' ? 'summary' : auto ? 'program' : 'person', at: Date.parse(at), ...said, steps: [] })
}

function currentTurn(turns: Turn[], { id, at }: Item): Turn {
  if (turns.length === 0) turns.push({ id, from: 'earlier', at: Date.parse(at), text: '', steps: [] })
  return turns.at(-1)!
}

function addSteps({ steps }: Turn, blocks: Block[], calls: Map<string, Call>, alone: Alone): void {
  for (const block of blocks) {
    if (block.t === 'text') steps.push({ kind: 'text', ...readable(block.text, MAX_TEXT) })
    if (block.t !== 'use') continue
    const command = commandIn(block.input)
    const call: Call = { name: block.name, about: aboutCall(block.input), input: detailsOf(block.input), output: '', failed: false, ...(command !== undefined && { command }) }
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

function answer(call: Call, { text, error, more }: Result): void {
  const { text: output, cut: outputCut } = readable(text, MAX_DETAIL, more)
  Object.assign(call, { output: output || NO_OUTPUT, failed: error ?? false, ...(outputCut && { outputCut }) })
}

function aboutCall(input: Record<string, unknown>): string {
  const key = TELLING.find((one) => typeof input[one] === 'string')
  return key ? readable(String(input[key]), MAX_ABOUT).text.replace(/\s+/g, ' ') : ''
}

/** Arguments as text, one after the other; a single text argument needs no name. */
function detailsOf(input: Record<string, unknown>): string {
  const lines = Object.entries(input).map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
  return readable(lines.join('\n'), MAX_DETAIL).text
}

/** What this step ran, to be run again: all of it, or null. Of what else it was given nothing is in it. */
function commandIn({ command }: Record<string, unknown>): string | null | undefined {
  if (typeof command !== 'string') return undefined
  return command.length > MAX_TEXT ? null : readablePaths(command)
}

/** @param more how much of it its computer left out already */
function readable(text: string, limit: number, more = 0): Shortened {
  const left = Math.max(text.length - limit, 0) + more
  return left > 0 ? { text: readablePaths(`${text.slice(0, limit)}\n…（后面还有 ${left} 个字）`), cut: { left } } : { text: readablePaths(text) }
}
