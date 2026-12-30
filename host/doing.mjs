/** The step that an agent is at, out of its conversation: what it runs, or what it asks its owner. */
import { readablePaths } from './clean.mjs'
import { brief, tellingIn } from './gist.mjs'

const MAX_ABOUT = 160
/** The step with which Claude Code asks its owner something, and how much is shown of a question and of each answer to choose from. */
const ASKING = 'AskUserQuestion'
const [MAX_QUESTION, MAX_OPTION] = [300, 60]

/**
 * The first tool call without a result: Claude Code takes the calls of one message in their order, so that is the one
 * that runs, or that its owner is asked about. Only the agent's last message can have one: the agent does not go on
 * before all are answered, so an older one was cut off when Claude Code ended. So was one that a person spoke after:
 * what they say meanwhile waits until the calls are answered.
 * @param {object[]} items what the agent still has in mind, oldest first
 * @param {number} [behind] by how much the clock of the computer that they are from is behind the one here
 */
export function doingIn(items, behind = 0) {
  const at = items.findLastIndex(({ kind }) => kind === 'assistant')
  if (items.slice(at + 1).some(isSpoken)) return null
  const last = items[at]
  const answered = new Set(items.flatMap(({ blocks }) => blocks.filter(({ t }) => t === 'result').map(({ id }) => id)))
  const isOpen = ({ t, id }) => t === 'use' && !answered.has(id)
  const step = items.find((item) => (item === last || (last?.mid && item.mid === last.mid)) && item.blocks.some(isOpen))
  if (!step) return null
  const { name, input } = step.blocks.find(isOpen)
  // Its turn came when the agent began it, or once those before it in the same message had their results.
  const times = items.slice(items.indexOf(step)).filter((item) => item === step || item.blocks.some(({ t }) => t === 'result')).map((item) => Date.parse(item.at) || 0)
  const since = Math.max(...times)
  return { name, about: brief(readablePaths(tellingIn(input)), MAX_ABOUT), ...(since && { at: since + behind }), ...(name === ASKING && { asks: questionsIn(input) }) }
}

/** What the owner is asked, and the answers they can choose from. */
function questionsIn({ questions }) {
  const words = (value, limit) => brief(readablePaths(String(value ?? '')), limit)
  return listIn(questions).map((one) => ({ text: words(one?.question, MAX_QUESTION), options: listIn(one?.options).map((option) => words(option?.label, MAX_OPTION)) }))
}

const listIn = (value) => (Array.isArray(value) ? value : [])

/** Did a person say this? Results of tools come as the person's messages, too. */
function isSpoken({ kind, auto, blocks }) {
  return kind === 'user' && !auto && blocks.some(({ t }) => t !== 'result')
}
