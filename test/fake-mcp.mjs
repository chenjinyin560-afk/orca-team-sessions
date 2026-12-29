/**
 * Stand-ins for what MCP servers are started with, as `npx`: they note how they were started, with which words and what in
 * the environment, and answer as a server does. And one at an address, which notes what it was asked, and with which headers.
 */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'

const TOOLS = [{ name: 'search_logs', description: '查日志' }, { name: 'show_trace', description: '看一条调用链' }]

/** What each program does. In a file of its own, as it runs where nothing of these tests is. */
const PROGRAM = `
const { appendFileSync, existsSync, readFileSync } = require('node:fs')
const [folder, program, ...args] = process.argv.slice(2)
const usual = new Set(JSON.parse(readFileSync(folder + '/usual.json', 'utf8')))
appendFileSync(folder + '/started.jsonl', JSON.stringify({ program, args, cwd: process.cwd(), env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !usual.has(name))) }) + '\\n')
const mood = existsSync(folder + '/mood.json') ? JSON.parse(readFileSync(folder + '/mood.json', 'utf8')) : {}
if (mood.key && process.env[mood.key.name] !== mood.key.is) {
  console.error('401: the token ' + process.env[mood.key.name] + ' is not valid')
  process.exit(1)
}
if (mood.ends === true || (mood.ends && args.some((one) => one.includes(mood.ends)))) process.exit(1)
let text = ''
process.stdin.setEncoding('utf8').on('data', (piece) => {
  text += piece
  const lines = text.split('\\n')
  text = lines.pop()
  for (const { id, method } of lines.filter(Boolean).map((line) => JSON.parse(line))) {
    if (id === undefined || mood.isSilent) continue
    const result = method === 'initialize' ? { protocolVersion: '2025-06-18', serverInfo: { name: 'fake', title: '假的' }, capabilities: {} } : { tools: ${JSON.stringify(TOOLS)} }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
  }
}).on('end', () => process.exit(0))
`

/**
 * @param {string} folder where they and their notes are
 * @returns `path`: to stand in front in PATH. `started()`: how often each was started so far, and how; `env`: what is not in the environment of these tests
 */
export function fakePrograms(folder, names = ['npx', 'uvx', 'docker']) {
  const bin = path.join(folder, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(path.join(folder, 'program.cjs'), PROGRAM)
  writeFileSync(path.join(folder, 'usual.json'), JSON.stringify([...Object.keys(process.env), 'PWD', 'OLDPWD', 'SHLVL', '_']))
  for (const name of names) {
    writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(folder, 'program.cjs')}" "${folder}" ${name} "$@"\n`)
    chmodSync(path.join(bin, name), 0o755)
  }
  return {
    path: bin,
    /** @returns {{ program: string, args: string[], cwd: string, env: Record<string, string> }[]} */
    started: () => {
      try {
        return readFileSync(path.join(folder, 'started.jsonl'), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
      } catch {
        return []
      }
    },
    /** From now on: `key`: they end, and say what they were given, where the variable `name` is not `is`. `ends`: at once; or only the one that has this in its words. `isSilent`: they never answer. @param {{ key?: { name: string, is: string }, ends?: boolean | string, isSilent?: boolean }} how */
    mood: (how = {}) => writeFileSync(path.join(folder, 'mood.json'), JSON.stringify(how))
  }
}

/** One at an address. `asked`: every request, with its headers. `key`: what `Authorization` has to be, or it says 401. */
export async function fakeAddress({ key = '' } = {}) {
  const one = { url: '', key, asked: [], end: () => {} }
  const listener = createServer(async (request, response) => {
    let text = ''
    for await (const piece of request) text += piece
    one.asked.push({ method: request.method, url: request.url, headers: request.headers })
    if (one.key && request.headers.authorization !== one.key) return response.writeHead(401).end()
    if (request.method !== 'POST') return response.writeHead(204).end()
    const { id, method } = JSON.parse(text)
    if (id === undefined) return response.writeHead(202).end()
    response.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 's1' })
    response.end(JSON.stringify({ jsonrpc: '2.0', id, result: method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {} } : { tools: TOOLS } }))
  })
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  one.url = `http://127.0.0.1:${listener.address().port}/mcp`
  one.end = () => {
    listener.close()
    listener.closeAllConnections()
  }
  return one
}
