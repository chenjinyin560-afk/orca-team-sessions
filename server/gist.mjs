/** What the list of sessions shows about each, so that nobody has to open one to see what it is at. */
import { readablePaths } from '../host/clean.mjs'
import { brief, lastModel, lastSaid, previewOf } from '../host/gist.mjs'

const MAX_ABOUT = 160
/** The argument that says most about a tool call; on one line, a command says more than its description. */
const TELLING = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'skill']

/**
 * @param {object[]} items the conversation as people can read it, or the newest part of it; oldest first
 * @param {{ currentFrom: number, messages?: number, before?: object | null }} rest `currentFrom` is where what the
 *   agent still has in mind starts. For a part: how many items there are in all, and the gist until now, as an agent
 *   can work for longer than `items` reach back without saying a word
 */
export function gistOf(items, { currentFrom, messages = items.length, before = null }) {
  const older = messages > items.length ? before : null
  return {
    preview: previewOf(lastSaid(items), readablePaths) ?? older?.preview ?? null,
    model: lastModel(items) || (older?.model ?? ''),
    messages,
    doing: openCall(items.slice(currentFrom))
  }
}

/**
 * The last tool call without a result. Only the agent's last message can have one: the agent does
 * not go on before all are answered, so an older one was cut off when Claude Code ended. So was
 * one that a person spoke after: what they say meanwhile waits until the calls are answered.
 */
function openCall(items) {
  const at = items.findLastIndex(({ kind }) => kind === 'assistant')
  if (items.slice(at + 1).some(isSpoken)) return null
  const last = items[at]
  const answered = new Set(items.flatMap(({ blocks }) => blocks.filter(({ t }) => t === 'result').map(({ id }) => id)))
  const call = items.filter((item) => item === last || (last?.mid && item.mid === last.mid))
    .flatMap(({ blocks }) => blocks)
    .findLast(({ t, id }) => t === 'use' && !answered.has(id))
  return call ? { name: call.name, about: aboutCall(call.input) } : null
}

/** Did a person say this? Results of tools come as the person's messages, too. */
function isSpoken({ kind, auto, blocks }) {
  return kind === 'user' && !auto && blocks.some(({ t }) => t !== 'result')
}

function aboutCall(input) {
  const key = TELLING.find((one) => typeof input[one] === 'string')
  return key ? brief(readablePaths(input[key]), MAX_ABOUT) : ''
}
