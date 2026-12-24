/**
 * Tries an MCP server once: starts it or goes to its address, says hello as an agent does, and asks which tools it has.
 * None of them is used. It is only ever done because somebody pressed a button for it, as to try one is to start it. What
 * is told of it says at which step it did not go on; no key is in that, whatever the program printed.
 */
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { cleanTextAgain } from '../clean.mjs'
import { programOf } from './package-of.mjs'

/** The first start of a package fetches it. */
const LIMIT = 90_000
const PROTOCOL = '2025-06-18'
const HELLO = { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'orca-team-sessions', version: '1' } }
const MOST_SAID = 16 * 1024 * 1024
const MOST_PAGES = 20

/**
 * `tokens`: about how much of what an agent has in mind the tools take. `missing`: there is no such program here.
 * `ended`: it was gone at once, and `said` are its last words. `key`: it was refused. `login`: one signs in with an account.
 * @typedef {{ kind: 'works', tools: { name: string, about: string }[], tokens: number, about: string } | { kind: 'missing', program: string } | { kind: 'ended', said: string }
 *   | { kind: 'key', said: string } | { kind: 'login' } | { kind: 'unreachable', said: string } | { kind: 'silent' } | { kind: 'odd', said: string }} Tried
 */

/** @param {import('./card.mjs').McpServer} server @returns {Promise<Tried>} */
export async function tryServer(server, { limit = LIMIT } = {}) {
  const secrets = Object.values('url' in server ? server.headers : server.env).flatMap((value) => [value, value.replace(/^\w+ /, '')]).filter((value) => value.length >= 4)
  const words = (text) => cleanTextAgain(secrets.reduce((all, secret) => all.replaceAll(secret, '••••'), text)).trim().slice(-1_000)
  const ended = new AbortController()
  const timer = setTimeout(() => ended.abort(), limit)
  try {
    return 'url' in server ? await tryAddress(server, ended.signal, words) : await tryCommand(server, ended.signal, words)
  } finally {
    clearTimeout(timer)
  }
}

/** Says hello, and goes through the list of its tools. @param {(method: string, params?: object, isTold?: boolean) => Promise<any>} ask */
async function toolsOf(ask) {
  const hello = await ask('initialize', HELLO)
  await ask('notifications/initialized', undefined, true)
  const tools = []
  let cursor
  for (let page = 0; page < MOST_PAGES; page++) {
    const said = await ask('tools/list', cursor === undefined ? {} : { cursor })
    tools.push(...Array.isArray(said?.tools) ? said.tools : [])
    cursor = said?.nextCursor
    if (cursor === undefined) break
  }
  // Four letters of English are about one token, and a Chinese sign is one: near enough to tell a small one from a large one.
  const text = JSON.stringify(tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })))
  const wide = text.match(/[\u3000-\u9fff\uff00-\uffef]/g)?.length ?? 0
  const about = [hello?.serverInfo?.description, hello?.serverInfo?.title].find((one) => typeof one === 'string' && one.trim() !== '') ?? ''
  return /** @type {const} */ ({ kind: 'works', tools: tools.map(({ name, description }) => ({ name: String(name).slice(0, 128), about: String(description ?? '').slice(0, 1_000) })), tokens: Math.round((text.length - wide) / 4) + wide, about: about.slice(0, 200) })
}

class Refused extends Error {}

// ----- a program -----

/** Windows starts `npx.cmd` only by way of `cmd`, which reads some signs in what follows as its own: a command with one of these is not started there. */
function startOf({ command, args }) {
  if (process.platform !== 'win32' || !['npx', 'npm', 'pnpm', 'yarn', 'bunx', 'uvx', 'uv', 'pipx'].includes(programOf(command))) return { program: command, words: args }
  if ([command, ...args].some((word) => /[&|<>^%"\r\n]/.test(word))) throw new Refused('命令里有 Windows 会当成别的意思的符号，这里没法试')
  return { program: 'cmd.exe', words: ['/d', '/s', '/c', command, ...args] }
}

/** @returns {Promise<Tried>} */
async function tryCommand(server, signal, words) {
  const program = programOf(server.command)
  let start
  try {
    start = startOf(server)
  } catch (error) {
    return { kind: 'odd', said: error.message }
  }
  const child = spawn(start.program, start.words, { cwd: homedir(), env: { ...process.env, ...server.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' })
  let said = ''
  child.stderr.setEncoding('utf8').on('data', (text) => { said = (said + text).slice(-8_000) })
  child.stdin.on('error', () => {}) // it is gone: that is told below
  const over = new Promise((resolve) => {
    child.on('error', (error) => resolve(error.code === 'ENOENT' ? { kind: 'missing', program } : { kind: 'ended', said: words(error.message) }))
    child.on('exit', async () => {
      await sleep(100) // its last words may still be on the way
      const isMissing = /is not recognized as|不是内部或外部命令|command not found/i.test(said)
      resolve(isMissing ? { kind: 'missing', program } : { kind: 'ended', said: words(said) })
    })
    signal.addEventListener('abort', () => resolve({ kind: 'silent' }), { once: true })
  })
  try {
    return await Promise.race([over, toolsOf(linesOf(child)).catch((error) => ({ kind: /** @type {const} */ ('odd'), said: words(error.message) }))])
  } finally {
    endAll(child)
  }
}

/** One JSON in each line, both ways. */
function linesOf(child) {
  const waiting = new Map()
  let [rest, next] = ['', 0]
  child.stdout.setEncoding('utf8').on('data', (text) => {
    rest += text
    if (rest.length > MOST_SAID) return endAll(child)
    const lines = rest.split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) {
      const message = parsed(line)
      const wait = message && waiting.get(message.id)
      if (!wait) continue // it says something of its own, or prints what is no message
      waiting.delete(message.id)
      if (message.error) wait.reject(new Error(String(message.error.message ?? '它回了一个错误')))
      else wait.resolve(message.result)
    }
  })
  return (method, params, isTold = false) => new Promise((resolve, reject) => {
    const id = isTold ? undefined : ++next
    if (isTold) resolve(undefined)
    else waiting.set(id, { resolve, reject })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...(id !== undefined && { id }), method, ...(params && { params }) })}\n`)
  })
}

/** With everything that it has started itself. */
function endAll(child) {
  if (child.pid === undefined || child.exitCode !== null) return
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {})
    else process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill()
  }
}

const parsed = (line) => {
  try {
    return Object(JSON.parse(line))
  } catch {
    return null
  }
}

// ----- an address -----

/** @returns {Promise<Tried>} */
async function tryAddress({ url, headers }, signal, words) {
  let session = {}
  let next = 0
  const hasKey = Object.keys(headers).length > 0 || /[?&]/.test(url)
  const ask = async (method, params, isTold = false) => {
    const id = isTold ? undefined : ++next
    const response = await fetch(url, {
      method: 'POST', signal, redirect: 'manual', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers, ...session },
      body: JSON.stringify({ jsonrpc: '2.0', ...(id !== undefined && { id }), method, ...(params && { params }) })
    })
    if (response.status === 401 || response.status === 403) throw Object.assign(new Refused(), { tried: hasKey ? { kind: 'key', said: `对方返回 ${response.status}` } : { kind: 'login' } })
    if (!response.ok && !(isTold && response.status < 500)) throw Object.assign(new Refused(), { tried: { kind: 'unreachable', said: `对方返回 ${response.status}` } })
    const given = response.headers.get('mcp-session-id')
    if (method === 'initialize') session = { 'mcp-protocol-version': PROTOCOL, ...(given && { 'mcp-session-id': given }) }
    if (isTold) return void await response.body?.cancel()
    const message = await answerIn(response, id)
    if (message.error) throw new Error(String(message.error.message ?? '它回了一个错误'))
    return message.result
  }
  try {
    return await toolsOf(ask)
  } catch (error) {
    if (error.tried) return error.tried
    if (signal.aborted) return { kind: 'silent' }
    if (error instanceof TypeError) return { kind: 'unreachable', said: words(error.cause?.code ?? error.message) }
    return { kind: 'odd', said: words(error.message) }
  } finally {
    if (session['mcp-session-id']) void fetch(url, { method: 'DELETE', headers: { ...headers, ...session }, signal: AbortSignal.timeout(5_000) }).catch(() => {})
  }
}

/** The answer comes as JSON, or as one event among others in a stream that may stay open. */
async function answerIn(response, id) {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return Object(await response.json().catch(() => { throw new Error('这个地址回的不是 MCP 的话') }))
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of response.body) {
    text += decoder.decode(chunk, { stream: true })
    if (text.length > MOST_SAID) break
    const events = text.split(/\r?\n\r?\n/)
    text = events.pop() ?? ''
    for (const event of events) {
      const message = parsed(event.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n'))
      if (message?.id === id) return message
    }
  }
  throw new Error('它没有回答')
}
