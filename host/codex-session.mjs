/**
 * Makes a session file of Codex's of a conversation, which Codex and Orca's chats go on with as with one that Codex
 * wrote. It is written in the older of the two ways that Codex has for them, which the one of today reads as well. All
 * that was said is in it twice, once for the model and once to be shown, as Codex has it.
 *
 * Tried with Codex 0.180 (2026-12-24): it lists such a session, shows what was said, and sends all of it to the model.
 */
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { codexHomes, codexHomeToWrite } from './agent-homes.mjs'
import { toMessages } from './conversation.mjs'
import { writeWhole } from './files.mjs'
import { parse as parseToml } from './vendor/smol-toml/parse.js'

/** What the model's server takes as the name of a tool. */
const NOT_IN_A_NAME = /[^\w-]/g
const LONGEST_NAME = 64
/** A session of which nobody knows by which version it was written. */
const NO_VERSION = '0.0.0'
/** Through whom Codex reaches a model where its owner has not set anybody else. */
const USUAL_PROVIDER = 'openai'

/**
 * @param {string} home where Codex keeps what is its own
 * @param {object[]} items the conversation, with the folders of this computer in it
 * @param {import('./written-copy.mjs').Copy} copy
 */
export async function writeCodexSession(home, items, copy) {
  const now = new Date()
  await writeLines(home, codexRecords(items, copy, { provider: await providerIn(home), now }).map((record) => JSON.stringify(record)), copy, now)
}

/** The same of one whose lines are there already: into the home where Orca finds it, see `codexHomeToWrite`. @param {string[]} lines @param {{ sessionId: string, title: string }} copy */
export async function writeCodexLines(lines, copy) {
  const home = codexHomeToWrite()
  if (!home) throw new Error('这台电脑上没有找到 Codex')
  await writeLines(home, lines, copy, new Date())
}

async function writeLines(home, lines, { sessionId, title }, now) {
  const file = fileOf(home, sessionId, now)
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  await writeWhole(file, lines.map((line) => `${line}\n`).join(''))
  // Codex notes the names that sessions got in one file, a line for each. Without its name it can be gone on with all the same.
  await appendFile(path.join(home, 'session_index.jsonl'), `${JSON.stringify({ id: sessionId, thread_name: title, updated_at: now.toISOString() })}\n`, { mode: 0o600 }).catch(() => {})
}

/** Through whom Codex reaches its model here. A session says that itself, and Codex does not go on with one that says nothing. Where this home is new, one that Codex has here says it. */
async function providerIn(home) {
  const file = [home, ...codexHomes()].map((one) => path.join(one, 'config.toml')).find((one) => existsSync(one))
  const config = file ? await readFile(file, 'utf8').then(parseToml).catch(() => ({})) : {}
  return config.profiles?.[config.profile]?.model_provider || config.model_provider || USUAL_PROVIDER
}

/** `sessions/2026/12/24/rollout-2026-12-24T18-05-09-<id>.jsonl`, in the time of this computer. */
function fileOf(home, sessionId, now) {
  const two = (count) => String(count).padStart(2, '0')
  const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())]
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(two)
  return path.join(home, 'sessions', ...day.map(String), `rollout-${day.join('-')}T${time.join('-')}-${sessionId}.jsonl`)
}

/**
 * @param {{ provider: string, now: Date }} here through whom the model is reached, and when this is written
 * @returns {{ timestamp: string, type: string, payload: object }[]}
 */
export function codexRecords(items, { sessionId, cwd, branch, version, note }, { provider, now }) {
  const here = now.toISOString()
  const said = [...toMessages(items), { role: 'user', content: [{ type: 'text', text: note }], at: here }]
  const records = []
  const [turns, steps] = [turnsOf(sessionId), stepsOf()]
  add('session_meta', { id: sessionId, timestamp: here, cwd, originator: 'codex_cli_rs', cli_version: version || NO_VERSION, source: 'cli', model_provider: provider, ...(branch && { git: { branch } }) })
  for (const { role, content, at, failed } of said) {
    if (failed) continue // no answer came: that is not something that Codex said
    const words = content.filter(({ type }) => type === 'text').map(({ text }) => text).join('\n\n')
    if (role === 'user' ? words : !turns.hasBegun()) for (const event of turns.next()) add('event_msg', event, at)
    if (words) {
      add('response_item', { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text: words }] }, at)
      add('event_msg', { type: role === 'user' ? 'user_message' : 'agent_message', message: words }, at)
    }
    for (const step of steps.of(content)) add('response_item', step, at)
  }
  for (const event of turns.end()) add('event_msg', event)
  return records

  function add(type, payload, at = here) {
    records.push({ timestamp: at, type, payload })
  }
}

/** A turn begins with what a person says, and ends where the next one begins. */
function turnsOf(sessionId) {
  let count = 0
  return { hasBegun: () => count > 0, next, end }

  function next() {
    return [...end(), { type: 'task_started', turn_id: `${sessionId}-${++count}` }]
  }
  function end() {
    return count === 0 ? [] : [{ type: 'task_complete', turn_id: `${sessionId}-${count}`, last_agent_message: null }]
  }
}

/** What the agent did, and what came of it. The names that the steps had are kept as far as the model's server takes them; that of a call is new, for the same reason. */
function stepsOf() {
  const calls = new Map()
  return { of: (content) => content.flatMap(stepFrom) }

  function stepFrom(block) {
    if (block.type === 'tool_use') {
      calls.set(block.id, `call_${calls.size + 1}`)
      return [{ type: 'function_call', name: block.name.replace(NOT_IN_A_NAME, '_').slice(0, LONGEST_NAME) || 'step', arguments: JSON.stringify(block.input), call_id: calls.get(block.id) }]
    }
    return block.type === 'tool_result' && calls.has(block.tool_use_id) ? [{ type: 'function_call_output', call_id: calls.get(block.tool_use_id), output: block.content }] : []
  }
}
