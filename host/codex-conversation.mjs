/**
 * Turns a Codex session file into the same items as `conversation.mjs` does for Claude Code, line by line while it
 * grows. How Codex writes its files is known to Orca's code (`vendor/orca-readers`); here is only what of it is ours:
 * what a person said, what the agent said, its steps and what they gave. Whatever else is in the file is not taken.
 */
import { parse } from './files.mjs'
import {
  codexResumeStateFromParseState, codexUserRequestContent, createCodexParseState, decodeCodexTranscriptLine,
  isCodexVisibleHistoryRecord, isHiddenContextOpening
} from './vendor/orca-readers/readers.mjs'

/** Who says something, in our words. What the agent thought and what Orca's code notes itself has no place here. */
const KIND = { user: 'user', assistant: 'assistant', tool: 'user' }

/** Follows one session file and keeps track of what it says about itself. */
export class CodexConversationReader {
  #state = createCodexParseState({ path: '', modifiedAt: '' })
  #follower = codexResumeStateFromParseState(this.#state, null, async () => null)
  #startedBy = null
  #lines = 0
  /** A picture is written twice, with one id. */
  #ids = new Set()
  #lastId = null
  /** For each turn, the item that was the last one before it. */
  #turns = []

  /**
   * @param {string} line
   * @returns {{ item: object, after: string | null, reset: false } | null} what to append, as `ConversationReader.read`
   *   says it. A chat that is rewound goes on in a new file (`history_base` says from where): only where Codex still
   *   writes its older files does it go on in the same one.
   */
  read(line) {
    this.#lines++
    const record = parse(line)
    if (!record?.payload) return null
    this.#follower.consumeLine(line)
    // A fork has the beginning of the session that it comes from in it, too.
    if (record.type === 'session_meta') this.#startedBy ??= { source: record.payload.source, version: record.payload.cli_version }
    const { historyMode, nonUserOrigin, accumulator } = this.#state
    if (nonUserOrigin) return null
    if (record.type === 'event_msg') this.#followTurns(record.payload)
    const item = itemFrom(line, record, { isPaginated: historyMode === 'paginated', id: `${accumulator.sessionId}:${this.#lines}`, model: accumulator.model })
    if (!item || this.#ids.has(item.id)) return null
    const after = this.#lastId
    this.#ids.add(item.id)
    this.#lastId = item.id
    return { item, after, reset: false }
  }

  #followTurns({ type, num_turns: count }) {
    if (type === 'task_started') this.#turns.push(this.#lastId)
    if (type === 'thread_rolled_back' && count > 0 && this.#turns.length > 0) {
      const [before] = this.#turns.splice(-count)
      this.#lastId = before
    }
  }

  /**
   * What is known so far. `title` is only one that the session was given: Orca's code makes one of the first words
   * otherwise, and cuts it before it was cleaned. `byProgram`: `codex exec` ran it. `byAgent`: another agent did.
   */
  get about() {
    const { titleSource, nonUserOrigin, accumulator } = this.#state
    const { sessionId: id, cwd, branch, model, updatedAt } = accumulator
    return {
      id, cwd, branch: branch ?? '', model: model ?? '', updatedAt,
      version: this.#startedBy?.version ?? '',
      title: titleSource === 'meta' ? accumulator.title : '',
      byProgram: this.#startedBy?.source === 'exec',
      byAgent: nonUserOrigin !== null
    }
  }
}

/** @param {{ isPaginated: boolean, id: string, model: string | null }} known `id` is for records without one of their own */
function itemFrom(line, record, { isPaginated, id, model }) {
  // What was said is there twice: as an event, and as what the model was given, where Codex adds instructions and more
  // in the name of the person. Only the event counts.
  if (record.payload.type === 'message' || !isCodexVisibleHistoryRecord(record, isPaginated)) return null
  const message = decodeCodexTranscriptLine(line, id)
  const kind = KIND[message?.role]
  const blocks = kind ? message.blocks.flatMap((block) => blockFrom(block, message.role)) : []
  if (blocks.length === 0) return null
  return { id: message.id, kind, at: record.timestamp, blocks, ...(kind === 'assistant' && model && { model }) }
}

function blockFrom(block, role) {
  if (block.presentation) return [] // words of Orca, like “Generated image”
  switch (block.type) {
    case 'text': {
      const text = role === 'user' ? personsWords(block.text) : block.text.trim()
      return text ? [{ t: 'text', text }] : []
    }
    case 'tool-call':
      return [{ t: 'use', id: block.callId, name: block.name, input: argumentsFrom(block.input) }]
    case 'tool-result':
      return [{ t: 'result', id: block.callId, text: block.output, ...(block.isError && { error: true }) }]
    case 'image-ref':
      return [{ t: 'image' }]
    default:
      return []
  }
}

/** Leaves out what Codex and the editors put around a person's words, and what is none of theirs. */
function personsWords(text) {
  return isHiddenContextOpening(text, text.search(/\S/)) ? '' : codexUserRequestContent(text).trim()
}

/** What a step was given, by name. Codex writes JSON into a text, or one text alone for tools that take no names. */
function argumentsFrom(input) {
  const given = typeof input === 'string' ? parse(input) ?? input : input ?? {}
  return typeof given === 'object' && !Array.isArray(given) ? given : { input: given }
}
