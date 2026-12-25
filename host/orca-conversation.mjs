/**
 * Turns what Orca's code reads of a session into the same items as `conversation.mjs` does for Claude Code, whichever
 * agent it is of: who said something, the agent's steps, and what they gave. What the agent thought is left out, and so
 * is whatever is neither a person's nor the agent's.
 *
 * Orca has two ways to write down a message: that of its search, which knows all agents, and that of its chats, which knows
 * more of some. Both are read here, and nowhere else.
 */
import { readableText } from './conversation.mjs'
import { withPictures } from './pictures.mjs'
import { deepRewrite } from './vendor/claude-handoff/paths.js'
import { isHiddenContextOpening } from './vendor/orca-readers/readers.mjs'

/** Who says something. All others are Orca's own words, those of the system, or what the agent thought. */
const ROLES = new Set(['user', 'assistant', 'tool'])
/** Under these names a step says in which folder it runs. */
const FOLDERS = ['cwd', 'Cwd', 'workdir', 'working_directory', 'workingDirectory', 'dir_path']

/** Stands for what a step gave, of an agent that does not write that down. */
export const NOT_KEPT = '（这个 AI 工具不记录每一步的结果）'

/** What a picture or another file is as letters. No words are that long. */
const AS_LETTERS = /(?:\bdata:[\w.+-]+\/[\w.+-]+;base64,)?(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{1000,}={0,2}/g
/** A tool can give one with all that is in it, and Orca's code writes that down as text. Pictures stay on this computer. */
const withoutFiles = (text) => text.replace(AS_LETTERS, '（图片或文件的内容，不共享）')

export class OrcaConversation {
  #sessionId
  #keepsResults
  #keepsPictures
  /**
   * The steps without a result yet, the oldest first. Not every agent says of which step a result is: then it is of the
   * oldest. Once a person says something, there are none: what was broken off gets no result any more.
   */
  #open = []
  #lastId = null
  /** Every folder that a step says it runs in; some say the way to it from that of the session. */
  folders = new Set()

  /**
   * @param {string} sessionId what the session is called on the server: no two sessions have items of one name
   * @param {{ keepsNoResults?: boolean, keepsPictures?: boolean }} [agent] see `Entry` in orca-agents.mjs. `keepsPictures`: the
   *   items have their pictures with them, see pictures.mjs; whoever follows a session holds on to them for long
   */
  constructor(sessionId, { keepsNoResults = false, keepsPictures = false } = {}) {
    this.#sessionId = sessionId
    this.#keepsResults = !keepsNoResults
    this.#keepsPictures = keepsPictures
  }

  /**
   * @param {import('./orca-agents.mjs').Message} message
   * @param {string | number} place where it stands in its session: the same whenever that is read
   * @param {string} [model] the one that the session is with now, for an agent that does not say it with each answer
   * @returns {{ item: object, after: string | null, reset: boolean }[]} as `ConversationReader.read` gives it
   */
  add({ role, blocks = [], text, timestamp, model: said }, place, model = '') {
    if (!ROLES.has(role)) return []
    const at = timeOf(timestamp)
    const id = `${this.#sessionId}:${place}${at && `@${Date.parse(at)}`}`
    const over = [...this.#open]
    const all = (text === undefined ? blocks : [{ kind: 'text', text }]).flatMap((block, nth) => this.#blockFrom(block, role, `${id}/${nth}`))
    const [results, others] = [all.filter(({ t }) => t === 'result'), all.filter(({ t }) => t !== 'result')]
    const isAgents = role === 'assistant' || others.some(({ t }) => t === 'use')
    // What a step gave can stand in one message with the step, or with what is said next.
    const items = [
      ...(isAgents && others.length > 0 ? [{ id, kind: 'assistant', at, blocks: others, ...((said || model) && { model: said || model }) }] : []),
      ...(results.length > 0 ? [{ id: `${id}:result`, kind: 'user', at, blocks: results }] : []),
      ...(!isAgents && others.length > 0 ? [{ id, kind: 'user', at, blocks: others }] : [])
    ]
    if (items.length === 0) return []
    const ended = this.#ended(over, at)
    if (!isAgents && others.length > 0) this.#open = []
    return [...ended, ...items.map((item) => this.#added(item))]
  }

  /** Once something comes after them, these steps are over: where nothing tells what they gave, that is said. */
  #ended(steps, at) {
    if (this.#keepsResults || steps.length === 0) return []
    this.#open = this.#open.filter((id) => !steps.includes(id))
    return [this.#added({ id: `${this.#lastId}:result`, kind: 'user', at, blocks: steps.map((id) => ({ t: 'result', id, text: NOT_KEPT })) })]
  }

  /** The chat was rewound: it goes on after this item, or from the beginning. */
  rewindTo(id) {
    this.#lastId = id
    this.#open = []
  }

  get lastId() {
    return this.#lastId
  }

  #added(item) {
    const change = { item, after: this.#lastId, reset: false }
    this.#lastId = item.id
    return change
  }

  #blockFrom(block, role, id) {
    if (block.presentation) return [] // words of Orca, like “Generated image”
    switch (block.kind ?? block.type) {
      case 'text': {
        if (role === 'tool') return [] // a step as one text, which Orca makes for its search
        const words = role === 'user' ? personsWords(block.text) : block.text.trim()
        return words ? [{ t: 'text', text: words }] : []
      }
      case 'tool_call':
      case 'tool-call': {
        const step = { t: 'use', id: block.callId ?? block.id ?? id, name: block.name || '工具', input: deepRewrite(argumentsFrom(block), withoutFiles) }
        this.#open.push(step.id)
        for (const name of FOLDERS) if (typeof step.input[name] === 'string') this.folders.add(step.input[name])
        return [step]
      }
      case 'tool_result':
      case 'tool-result': {
        const step = block.callId ?? block.id ?? this.#open[0] ?? id
        this.#open = this.#open.filter((one) => one !== step)
        return [{ t: 'result', id: step, text: withoutFiles(block.output ?? [...block.textParts ?? []].join('\n')), ...(block.isError && { error: true }) }]
      }
      case 'image-ref':
        return [withPictures({ t: 'image' }, this.#keepsPictures ? [{ url: block.url, path: block.path }] : [])]
      default:
        return []
    }
  }
}

/** Some agents write when something was said as a date, others count milliseconds; '' where one says neither. */
function timeOf(timestamp) {
  const time = new Date(timestamp ?? NaN)
  return Number.isNaN(time.getTime()) ? '' : time.toISOString()
}

/** Leaves out what an agent or an editor puts around a person's words, and what is none of theirs. A reminder that stands before them goes alone: one that never ends has nothing of theirs behind it. */
function personsWords(text) {
  const words = readableText(text)
  return isHiddenContextOpening(words, 0) ? '' : words
}

/** What a step was given, by name. Some agents write that as JSON in a text, and a tool can take one text alone. */
function argumentsFrom({ input, argument }) {
  const given = typeof input === 'string' ? parsed(input) ?? input : input ?? argument ?? {}
  return typeof given === 'object' && !Array.isArray(given) ? given : { input: given }
}

function parsed(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
