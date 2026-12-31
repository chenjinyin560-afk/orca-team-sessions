/**
 * Turns a Claude Code session file into plain conversation items, and items back into a session
 * file that `claude --resume` opens.
 *
 * An item: { id, kind: 'user' | 'assistant' | 'summary', at, blocks, auto?, mid?, model?, failed?, moved? }
 * A block: { t: 'text', text } | { t: 'use', id, name, input } | { t: 'result', id, text, error?, more? }
 *          | { t: 'image' }
 * `more` is how many characters at the end of a result are not in `text`.
 * `auto` marks a message to the agent that no person wrote. `mid` is the API message id: Claude Code
 * writes one record per block, and records that share it are one message. `failed` marks what the agent's program said in
 * the place of an answer that it did not get, like that nobody is signed in: see no-answer.mjs.
 * Whoever does not know that mark shows the words as the agent's, which is what the agent's own window does. `moved`: see moved.mjs.
 */
import { randomUUID } from 'node:crypto'
import { withNote } from './cut.mjs'
import { MOVED, movedItem } from './moved.mjs'
import { failedItem } from './no-answer.mjs'
import { PICTURE_LEFT_OUT, withPictures } from './pictures.mjs'
import { withoutCarriedOver } from './switched/carried-over.mjs'

const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g
/** What the editor plugins say is open or selected there; it is not a person speaking. */
const EDITOR_CONTEXT = /<ide_(opened_file|selection)>[\s\S]*?<\/ide_\1>/g
const COMMAND_OUTPUT = /<local-command-(stdout|stderr|caveat)>[\s\S]*?<\/local-command-\1>/g
/** The model of a reply that Claude Code made up: to fill a gap, “No response requested.”, or to say why there is no answer. */
const NO_MODEL = '<synthetic>'
const UNFINISHED = '（交接时这一步还没有结果）'
const OTHER_LEFT_OUT = '[这部分内容没有随会话共享]'

/** Follows one session file record by record and keeps track of which branch is current. */
export class ConversationReader {
  /** record uuid -> id of the newest item at or above that record on its branch */
  #itemAbove = new Map()
  /** items of the current branch, oldest first */
  #branch = []
  #compacted = false

  /**
   * @returns {{ item: object, after: string | null, reset: boolean } | null} what to append:
   *   `after` is the item that comes before it (anything later was rewound away), `reset` says the
   *   conversation was compacted and starts again from this summary.
   */
  read(record) {
    if (!record?.uuid || record.isSidechain) return null
    if (record.type === 'system' && record.subtype === 'compact_boundary') {
      this.#compacted = true
      this.#itemAbove.set(record.uuid, null)
      return null
    }
    const parent = record.parentUuid ? this.#itemAbove.get(record.parentUuid) : null
    const item = itemFrom(record)
    if (!item) {
      this.#itemAbove.set(record.uuid, parent === undefined ? this.#lastId() : parent)
      return null
    }
    const reset = this.#compacted
    if (reset) this.#branch = []
    else if (startsTurn(item) && parent !== undefined) this.#rewindTo(parent)
    this.#compacted = false
    const after = this.#lastId()
    this.#branch.push({ id: item.id, resultsOnly: !startsTurn(item) && item.kind === 'user', mid: item.mid })
    this.#itemAbove.set(record.uuid, item.id)
    return { item, after, reset }
  }

  #lastId() {
    return this.#branch.at(-1)?.id ?? null
  }

  /** Drops items after `parent`, unless they only are sibling results or blocks of the same step. */
  #rewindTo(parent) {
    const at = parent === null ? -1 : this.#branch.findIndex((entry) => entry.id === parent)
    if (parent !== null && at === -1) return
    const mid = this.#branch[at]?.mid
    const later = this.#branch.slice(at + 1)
    if (later.every((entry) => entry.resultsOnly || (mid && entry.mid === mid))) return
    this.#branch.length = at + 1
  }
}

/** A person's own message, not a tool answering. */
function startsTurn(item) {
  return item.kind === 'user' && item.blocks.some((block) => block.t !== 'result')
}

function itemFrom(record) {
  if (record[MOVED]) return movedItem(record[MOVED])
  const { type, uuid: id, timestamp: at, message } = record
  if (type === 'assistant') {
    if (isFailure(record)) return failureFrom(record)
    const blocks = message?.model === NO_MODEL ? [] : blocksFrom(message?.content, asWritten)
    return blocks.length > 0 ? { id, kind: 'assistant', at, blocks, mid: message.id, model: message.model } : null
  }
  const prompt = promptFrom(record)
  const blocks = blocksFrom(prompt?.content, record.isCompactSummary ? asWritten : readableText)
  if (blocks.length === 0) return null
  return { id, kind: record.isCompactSummary ? 'summary' : 'user', at, blocks, ...(prompt.auto && { auto: true }) }
}

const isFailure = ({ isApiErrorMessage, error }) => isApiErrorMessage === true || (typeof error === 'string' && error !== '')

/** Why Claude Code got no answer, in its own words. */
function failureFrom({ uuid: id, timestamp: at, message, error }) {
  const said = blocksFrom(message?.content, asWritten).flatMap(({ text = '' }) => text || []).join('\n')
  return said ? failedItem({ id, at, said, error, mid: message.id }) : null
}

/** What was said to the agent, and whether a program said it. */
function promptFrom({ type, message, attachment, origin, isMeta, isCompactSummary, sourceToolUseID }) {
  if (type === 'attachment' && attachment?.type === 'queued_command') {
    // Said while the agent was working.
    return { content: attachment.prompt, auto: attachment.commandMode !== 'prompt' || isProgram(attachment.origin) }
  }
  if (type !== 'user' || !message) return null
  if (isMeta && !isCompactSummary) {
    // Of what Claude Code adds by itself, only messages from other agents and what a tool loaded count.
    return isProgram(origin) || sourceToolUseID ? { content: message.content, auto: true } : null
  }
  return { content: message.content, auto: isProgram(origin) }
}

const isProgram = (origin) => Boolean(origin?.kind) && origin.kind !== 'human'

/** @param {(text: string) => string} readText what of a text belongs to the conversation */
function blocksFrom(content, readText) {
  if (typeof content === 'string') return blockFrom({ type: 'text', text: content }, readText)
  return Array.isArray(content) ? content.flatMap((block) => blockFrom(block, readText)) : []
}

function blockFrom(block, readText) {
  switch (block?.type) {
    case 'text': {
      const text = readText(block.text ?? '')
      return text ? [{ t: 'text', text }] : []
    }
    case 'tool_use':
      return [{ t: 'use', id: block.id, name: block.name, input: block.input ?? {} }]
    case 'tool_result':
      return [withPictures({ t: 'result', id: block.tool_use_id, text: resultText(block.content), ...(block.is_error && { error: true }) }, picturesOf(block.content))]
    case 'image':
    case 'document':
      return [withPictures({ t: 'image' }, [block.source ?? {}])]
    default:
      return [] // thinking and server-side blocks belong to the account that made them
  }
}

/** What the agent wrote is its own, every word of it: its answers, and its summary of what was said before. */
const asWritten = (text) => text.trim()

/** Leaves out what Claude Code adds around a person's words. */
export function readableText(all) {
  const text = withoutCarriedOver(all)
  const command = /<command-name>([^<]*)<\/command-name>/.exec(text)
  if (command) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1] ?? ''
    return `${command[1]} ${args}`.trim()
  }
  return text.replace(REMINDER, '').replace(EDITOR_CONTEXT, '').replace(COMMAND_OUTPUT, '').trim()
}

function resultText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(partText).join('\n')
}

/** One part of what a tool answered, in words. */
function partText(part) {
  if (part?.type === 'text') return part.text
  if (part?.type === 'tool_reference') return `找到工具 ${part.tool_name}` // what a search for tools answers
  return isPicture(part) ? PICTURE_LEFT_OUT : OTHER_LEFT_OUT
}

const isPicture = (part) => part?.type === 'image' || part?.type === 'document'
const picturesOf = (content) => (Array.isArray(content) ? content.filter(isPicture).map(({ source }) => source ?? {}) : [])

/**
 * Builds the records of a new session file.
 * @param {object[]} items the conversation, oldest first
 * @param {{ sessionId: string, cwd: string, version: string, branch?: string, title: string, note: string }} target
 */
export function buildSession(items, target) {
  const base = {
    isSidechain: false,
    userType: 'external',
    cwd: target.cwd,
    sessionId: target.sessionId,
    version: target.version,
    gitBranch: target.branch ?? ''
  }
  const messages = [...toMessages(items), { role: 'user', content: [{ type: 'text', text: target.note }], at: new Date().toISOString() }]
  let parentUuid = null
  const records = messages.map(({ role, content, at, mid, model, failed }) => {
    const uuid = randomUUID()
    const message = role === 'user' ? { role, content } : assistantMessage(content, mid, failed ? NO_MODEL : model)
    // Claude Code shows it again as what it was, and does not tell the model that it had said that.
    const record = { parentUuid, ...base, type: role, message, uuid, timestamp: at, ...(failed && { ...(failed.error && { error: failed.error }), isApiErrorMessage: true }) }
    parentUuid = uuid
    return record
  })
  return [...records, { type: 'custom-title', customTitle: target.title, sessionId: target.sessionId }]
}

function assistantMessage(content, mid, model) {
  return {
    id: mid,
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: content.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0 }
  }
}

/** API messages in order: blocks of one assistant message together, and every tool call answered. */
export function toMessages(items) {
  const steps = []
  for (const item of items) {
    const open = steps.at(-1)
    if (item.kind === 'assistant') {
      const calls = item.blocks.map(contentFrom)
      if (open && item.mid && open.mid === item.mid) open.said.push(...calls)
      else steps.push({ mid: item.mid, model: item.model, failed: item.failed, at: item.at, said: calls, answers: new Map(), then: [] })
      continue
    }
    const results = item.blocks.filter((block) => block.t === 'result')
    for (const result of results) open?.answers.set(result.id, contentFrom(result))
    const words = item.blocks.filter((block) => block.t !== 'result').map(contentFrom)
    if (words.length > 0) {
      if (open) open.then.push({ content: words, at: item.at })
      else steps.push({ said: [], answers: new Map(), then: [{ content: words, at: item.at }] })
    }
  }
  return steps.flatMap(stepMessages)
}

function stepMessages({ mid, model, failed, at, said, answers, then }) {
  const out = said.length > 0 ? [{ role: 'assistant', content: said, at, mid, model, failed }] : []
  const calls = said.filter((block) => block.type === 'tool_use')
  if (calls.length > 0) {
    const content = calls.map(({ id }) => answers.get(id) ?? { type: 'tool_result', tool_use_id: id, content: UNFINISHED, is_error: true })
    out.push({ role: 'user', content, at })
  }
  return [...out, ...then.map((message) => ({ role: 'user', ...message }))]
}

function contentFrom(block) {
  if (block.t === 'text') return { type: 'text', text: block.text }
  if (block.t === 'use') return { type: 'tool_use', id: block.id, name: block.name, input: block.input }
  if (block.t === 'result') {
    return { type: 'tool_result', tool_use_id: block.id, content: withNote(block) || '（没有输出）', ...(block.error && { is_error: true }) }
  }
  return { type: 'text', text: PICTURE_LEFT_OUT }
}
