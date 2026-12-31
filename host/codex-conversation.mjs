/**
 * Turns a Codex session file into the same items as `conversation.mjs` does for Claude Code, line by line while it
 * grows. How Codex writes its files is known to Orca's code (`vendor/orca-readers`); here is only what of it is ours:
 * what a person said, what the agent said, its steps and what they gave. Whatever else is in the file is not taken.
 *
 * A step of Codex is a short script that can run several commands. While it runs, its item holds the script. Each command
 * has a record of its own once it is done; when the step has its result, the item of the step and that of the result hold
 * the commands instead, each with what it wrote and whether it failed. They stay the same two items.
 */
import { parse, plainFolder } from './files.mjs'
import { MOVED, movedItem } from './moved.mjs'
import { failedItem } from './no-answer.mjs'
import { withPictures } from './pictures.mjs'
import { withoutCarriedOver } from './switched/carried-over.mjs'
import {
  codexResumeStateFromParseState, codexRolloutItem, codexUserRequestContent, createCodexParseState, decodeCodexTranscriptLine,
  isCodexVisibleHistoryRecord, isHiddenContextOpening
} from './vendor/orca-readers/readers.mjs'

/** Who says something, in our words. What the agent thought and what Orca's code notes itself has no place here. */
const KIND = { user: 'user', assistant: 'assistant', tool: 'user' }
/** What is noted as done and is nothing that a step did. Of anything else a step did, only its script tells. */
const NO_DEED = new Set(['userMessage', 'agentMessage', 'reasoning', 'plan', 'functionCallOutput', 'hookPrompt', 'contextCompaction', 'enteredReviewMode', 'exitedReviewMode', 'subAgentActivity'])
/** Errors that are about something else that was asked for: the turn goes on. */
const BESIDE_THE_TURN = new Set(['thread_rollback_failed', 'active_turn_not_steerable'])
/** With which words a shell is given a command. */
const RUNS = /^(?:-l?c|-command|\/c)$/i

/** Follows one session and keeps track of what it says about itself. */
export class CodexConversationReader {
  #state = createCodexParseState({ path: '', modifiedAt: '' })
  #follower = codexResumeStateFromParseState(this.#state, null, async () => null)
  #startedBy = null
  #lines = 0
  /** A picture is written twice, with one id. */
  #ids = new Set()
  #lastId = null
  /**
   * The turns so far. Orca counts them the same way (`codex-fork-history.ts`), and Codex takes back as many as it says.
   * @type {{ before: string | null, id?: string, isAsked: boolean, hasEnded: boolean }[]} `before`: the item that was the
   *   last one before it. `id`: only where Codex noted that it began. `isAsked`: whether a person said something in it
   */
  #turns = []
  /** Whether the last turn that began has not ended; null until one began or ended. */
  isAtWork = null
  /** Every folder that the session has been in, the first one first. */
  folders = new Set()
  /**
   * The steps that have no result yet, the oldest first, with the commands of each that are done. No record says of
   * which step a command is: of the one that is open, or of the oldest where several are.
   * @type {{ id: string, item: object, commands: { use: object, result: object }[], didMore: boolean }[]}
   */
  #open = []
  /** What was added since the oldest of them began. When one gets its commands, what came after it is added anew. */
  #since = []

  /**
   * @param {string} line
   * @returns {import('./claude-transcript.mjs').Part[]} A chat that is rewound goes on in a new file (`history_base` says
   *   from where): only where Codex still writes its older files does it go on in the same one.
   */
  read(line) {
    this.#lines++
    const record = parse(line)
    if (!record?.payload) return []
    const { type, payload } = record
    this.#follower.consumeLine(line)
    // A fork has the beginning of the session that it comes from in it, too.
    if (type === 'session_meta') this.#startedBy ??= { source: payload.source, version: payload.cli_version, title: payload.title ?? payload.thread_name ?? '' }
    if (this.#state.nonUserOrigin) return []
    if (type === 'event_msg') this.#followTurns(payload)
    const done = type === 'event_msg' && payload.type === 'item_completed' ? codexRolloutItem(payload.item) : null
    const commands = done ? commandsIn(done, payload.item) : []
    if (done && commands.length === 0 && !NO_DEED.has(done.type)) for (const step of this.#open) step.didMore = true
    const failed = type === 'event_msg' ? this.#failureIn(record) : null
    const changes = failed ? [this.#add(failed)] : commands.length > 0 ? this.#addCommands(commands, done.id, record) : this.#addItem(line, record)
    const moved = record[MOVED] ? [this.#add(movedItem(record[MOVED]))] : []
    return [
      ...[this.#state.accumulator.cwd, commands.length > 0 && done.cwd].flatMap((folder) => this.#visit(folder)),
      ...[...changes, ...moved].map((change) => ({ ids: [change.item.id], change }))
    ]
  }

  /** The chat goes on in another file, which says itself how it is to be read, and in which folder it is. A step that was open where the one before was taken back gets no result any more. */
  beginPart() {
    this.#state.sawSessionMeta = false
    this.#forgetSteps()
  }

  #visit(folder) {
    const cwd = plainFolder(folder || '')
    if (!cwd || this.folders.has(cwd)) return []
    this.folders.add(cwd)
    return [{ ids: [], cwd, change: null }]
  }

  #followTurns({ type, turn_id: id, num_turns: count }) {
    if (type === 'task_started') {
      this.#turns.push({ before: this.#lastId, id, isAsked: false, hasEnded: false })
      this.isAtWork = true
      this.#forgetSteps() // whatever was not answered then never will be
    }
    if (type === 'task_complete' || type === 'turn_aborted') {
      this.isAtWork = false
      const turn = this.#turns.at(-1)
      if (turn && (!id || turn.id === id)) turn.hasEnded = true
    }
    if (type === 'thread_rolled_back' && count > 0 && this.#turns.length > 0) {
      const [{ before }] = this.#turns.splice(-count)
      this.#lastId = before
      this.#forgetSteps()
    }
  }

  /** Why a turn came to no answer. Some versions write that when it happens, others with the end of the turn, and some do both. */
  #failureIn({ timestamp: at, payload: { type, turn_id, error: atEnd, message, codex_error_info } }) {
    const { said, error } = type === 'task_complete' ? { said: atEnd?.message, error: atEnd?.codex_error_info } : type === 'error' ? { said: message, error: codex_error_info } : {}
    if (typeof said !== 'string' || !said.trim() || BESIDE_THE_TURN.has(typeof error === 'object' && error ? Object.keys(error)[0] : error)) return null
    const id = `${this.#turns.at(-1)?.id ?? turn_id ?? `${this.#state.accumulator.sessionId}:${this.#lines}`}:failed`
    return this.#ids.has(id) ? null : failedItem({ id, at, said, error })
  }

  /** What a person says begins a turn where no record says that one began. While a turn goes on, it belongs to that. */
  #hearPerson() {
    const turn = this.#turns.at(-1)
    if (!turn || (turn.isAsked && (!turn.id || turn.hasEnded))) this.#turns.push({ before: this.#lastId, isAsked: true, hasEnded: false })
    else turn.isAsked = true
  }

  #forgetSteps() {
    this.#open = []
    this.#since = []
  }

  #addItem(line, record) {
    const { historyMode, accumulator: { sessionId, model } } = this.#state
    const item = itemFrom(line, record, { isPaginated: historyMode === 'paginated', id: `${sessionId}:${this.#lines}`, model })
    if (!item || this.#ids.has(item.id)) return []
    const [{ t, id }] = item.blocks
    if (t === 'use') this.#open.push({ id, item, commands: [], didMore: false })
    const step = t === 'result' && this.#open.find((one) => one.id === id)
    return step ? this.#finish(step, item) : [this.#add(item)]
  }

  #add(item) {
    if (item.kind === 'user' && !item.auto && item.blocks[0].t !== 'result') this.#hearPerson()
    const change = { item, after: this.#lastId, reset: false }
    this.#ids.add(item.id)
    this.#lastId = item.id
    if (this.#open.length > 0) this.#since.push(change)
    return change
  }

  /** A command can go on after its step has ended: where no step is open, it is one of its own from when it is done. */
  #addCommands(commands, id, { timestamp: at }) {
    const step = this.#open.find((one) => one.id === id) ?? this.#open[0]
    if (step) {
      step.commands.push(...commands)
      return []
    }
    const { model } = this.#state.accumulator
    return [
      { id, kind: 'assistant', at, blocks: commands.map(({ use }) => use), ...(model && { model }) },
      { id: `${id}:result`, kind: 'user', at, blocks: commands.map(({ result }) => result) }
    ].map((item) => this.#add(item))
  }

  #finish(step, result) {
    const { commands, didMore, item } = step
    this.#open = this.#open.filter((one) => one !== step)
    if (commands.length === 0) return [this.#added(result)]
    const place = this.#since.findIndex((change) => change.item === item)
    this.#since[place] = { ...this.#since[place], item: { ...item, blocks: [...(didMore ? item.blocks : []), ...commands.map(({ use }) => use)] } }
    const anew = this.#since.slice(place)
    return [...anew, this.#added({ ...result, blocks: [...(didMore ? result.blocks : []), ...commands.map((one) => one.result)] })]
  }

  #added(result) {
    const change = this.#add(result)
    if (this.#open.length === 0) this.#since = []
    return change
  }

  /**
   * What is known so far. `cwd`: the folder that the session is in now. `title` is only one that the session was given:
   * Orca's code makes one of the first words otherwise, and cuts either before it was cleaned. `byProgram`: `codex exec`
   * ran it. `byAgent`: another agent did.
   */
  get about() {
    const { nonUserOrigin, accumulator: { cwd, branch, model, updatedAt } } = this.#state
    const { source, version = '', title = '' } = this.#startedBy ?? {}
    return { cwd: plainFolder(cwd ?? ''), branch: branch ?? '', model: model ?? '', updatedAt, version, title, byProgram: source === 'exec', byAgent: nonUserOrigin !== null }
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
      return [withPictures({ t: 'image' }, [{ url: block.url, path: block.path }])]
    default:
      return []
  }
}

/** Leaves out what Codex and the editors put around a person's words, and what is none of theirs. */
function personsWords(all) {
  const text = withoutCarriedOver(all)
  return isHiddenContextOpening(text, text.search(/\S/)) ? '' : codexUserRequestContent(text).trim()
}

/** What a step was given, by name. Codex writes JSON into a text, or one text alone for tools that take no names. */
function argumentsFrom(input) {
  const given = typeof input === 'string' ? parse(input) ?? input : input ?? {}
  return typeof given === 'object' && !Array.isArray(given) ? given : { input: given }
}

/**
 * A command that was run, or each file that was changed, as a step with its result; none for anything else.
 * @param {object} done as Orca's code reads it, with one way to write each thing
 * @param {object} written as Codex wrote it: Orca's code puts a command into one line for people to read, quoted anew
 */
function commandsIn({ type, id, status, aggregatedOutput, changes }, { command }) {
  const step = (one, name, input, text) => ({ use: { t: 'use', id: one, name, input }, result: { t: 'result', id: one, text, ...(status !== 'completed' && { error: true }) } })
  if (type === 'commandExecution' && Array.isArray(command)) return [step(id, 'shell', { command: commandFrom(command) }, aggregatedOutput ?? '')]
  if (type === 'fileChange') return changes.map(({ path, diff }, nth) => step(`${id}:${nth}`, 'apply_patch', { path }, String(diff ?? '')))
  return []
}

/** What was run, without the shell that ran it: `cat a.js` of `/bin/zsh -lc 'cat a.js'`. */
function commandFrom(words) {
  return words.length > 2 && RUNS.test(words.at(-2)) ? words.at(-1) : words.join(' ')
}
