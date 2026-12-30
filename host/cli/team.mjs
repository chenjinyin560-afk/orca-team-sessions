/**
 * The program behind the command `team`. It knows nothing and is signed in nowhere: it says where it was called and with
 * what words, by the door that Orca's plugin has on this computer (`door.mjs`), and writes down the answer. It waits for no
 * key, and reads what is piped in only where one of the words is `-`, before any `--`.
 */
import { lstatSync } from 'node:fs'
import { createConnection } from 'node:net'
import { openDoors } from './place.mjs'
import { isJsonCall, wantsInput } from './words.mjs'

/** Longer than the longest thing that a command waits for, and shorter than most agents wait for a command. */
const LIMIT = 115_000
const MOST_INPUT = 1024 * 1024
/** How the agents say in which of their sessions a command runs. Of an agent that runs in another one, both are there: the inner one is not known then, and the first that Orca knows counts. */
const SESSIONS = { CLAUDE_CODE_SESSION_ID: 'claude', CODEX_THREAD_ID: 'codex', GEMINI_SESSION_ID: 'gemini', AMP_THREAD_ID: 'amp', GROK_SESSION_ID: 'grok', COPILOT_SESSION_ID: 'copilot', HERMES_SESSION_ID: 'hermes', ANTIGRAVITY_CONVERSATION_ID: 'antigravity' }
const NO_ANSWER = '没有等到回答，不确定做了没有。先看一眼再决定要不要重来。'

class NotThere extends Error {}

function whereFrom({ env } = process) {
  const sessions = Object.entries(SESSIONS).flatMap(([name, agent]) => (env[name] ? [{ agent, id: env[name] }] : []))
  return { sessions, ...(env.ORCA_AGENT_SESSION_ID && { chat: env.ORCA_AGENT_SESSION_ID }), ...(env.ORCA_TERMINAL_HANDLE && { terminal: env.ORCA_TERMINAL_HANDLE }), ...(env.ORCA_WORKTREE_ID && { workspaceId: env.ORCA_WORKTREE_ID }) }
}

/** What was piped in: UTF-8, or what Windows PowerShell writes by itself. */
async function readInput() {
  if (process.stdin.isTTY) return ''
  const chunks = []
  let size = 0
  for await (const chunk of process.stdin) {
    size += chunk.length
    if (size > MOST_INPUT) break
    chunks.push(chunk)
  }
  const data = Buffer.concat(chunks)
  return data[0] === 0xff && data[1] === 0xfe ? data.subarray(2).toString('utf16le') : data.toString('utf8')
}

/** Of a long folder name the socket is under /tmp, where anybody can put one: the key is for this person's own only. */
const isOwn = ({ endpoint }) => process.platform === 'win32' || lstatSync(endpoint, { throwIfNoEntry: false })?.uid === process.getuid()

/** @returns {Promise<{ text: string, code: number }>} @throws NotThere when nobody heard of it */
function askAt({ endpoint, key }, call) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint)
    let isSent = false
    let text = ''
    const lost = () => {
      clearTimeout(timer)
      socket.destroy()
      reject(isSent ? new Error(NO_ANSWER) : new NotThere())
    }
    const timer = setTimeout(lost, LIMIT)
    socket.setEncoding('utf8')
    socket.on('error', lost)
    socket.on('close', lost)
    socket.on('connect', () => {
      isSent = true
      socket.write(`${JSON.stringify({ key, call })}\n`)
    })
    socket.on('data', (piece) => {
      text += piece
      if (!text.includes('\n')) return
      try {
        resolve(JSON.parse(text))
      } catch {
        return lost()
      }
      clearTimeout(timer)
      socket.destroy()
    })
  })
}

async function answerTo(call) {
  for (const door of openDoors().filter(isOwn)) {
    try {
      return await askAt(door, call)
    } catch (error) {
      if (!(error instanceof NotThere)) return said('unsure', error.message, 5)
    }
  }
  // How it is used, and what is on this computer anyway, can be read without anybody: then the same is done here.
  const { runTeam } = await import('./index.mjs')
  return runTeam(call, { send: async () => ({ ok: false, kind: 'closed', text: '' }), place: 'local', log: () => {} })
}

const said = (kind, message, code) => ({ text: isJsonCall(process.argv.slice(2)) ? JSON.stringify({ ok: false, error: { kind, message, next: [] } }) : message, code })

const words = process.argv.slice(2)
const input = wantsInput(words) ? await readInput() : undefined
const { text, code } = await answerTo({ words, cwd: process.cwd(), from: whereFrom(), ...(input !== undefined && { input }) })
process.exitCode = code
// What went wrong goes the same way as an answer: some agents show the other one in red, or not at all.
process.stdout.write(`${text}\n`)
