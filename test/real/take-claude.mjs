/**
 * Takes what the real Claude Code says and writes, with the options that this plugin gives it: claude.json and claude-session.jsonl
 * beside this file. To be run anew for each version that is supported; what the stand-ins say is held against it (like.mjs).
 *
 *   node test/real/take-claude.mjs [the program]        about five minutes, on Linux with bubblewrap
 *
 * It runs in a home that is thrown away: the real one is covered, so that nothing of it can be read or written. No account is used, and
 * nothing leaves this computer: the model is model.mjs, and where a way out is asked for, there is no network at all.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { KINDS } from '../../server/knowledge/agent/kinds.mjs'
import { modelFor } from './model.mjs'

const program = process.argv[2] ?? path.join(homedir(), '.local/bin/claude')
const root = mkdtempSync(path.join(homedir(), '.cache/real-claude.'))
const [home, project] = [path.join(root, 'home'), path.join(root, 'shop')]
for (const folder of [home, path.join(project, 'src'), path.join(project, 'result')]) mkdirSync(folder, { recursive: true })
writeFileSync(path.join(root, 'claude'), '')
writeFileSync(path.join(project, 'src/a.ts'), 'export const retry = 1\n')
execFileSync('git', ['-C', project, 'init', '-q', '-b', 'main'])
const model = await modelFor(project)

// Neither is one of anybody's.
const KEY = `sk-ant-api03-EXAMPLE${'0'.repeat(60)}`
const TOKEN = `sk-ant-oat01-EXAMPLE${'0'.repeat(60)}`
const ENV = { HOME: home, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TERM: 'xterm-256color', TZ: 'Asia/Shanghai', ANTHROPIC_BASE_URL: model.url, ANTHROPIC_API_KEY: KEY, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
const inside = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', homedir(), '--bind', root, root, '--ro-bind', realpathSync(program), path.join(root, 'claude'), '--unshare-pid', '--die-with-parent', '--chdir', project]
const since = (at) => Math.round(performance.now() - at)

/** @returns what it wrote, line by line with the moment, and how it ended */
const run = (name, args, words, { env = {}, limit = 260_000, isOffline = false } = {}) => new Promise((resolve) => {
  const at = performance.now()
  const child = spawn('bwrap', [...(isOffline ? ['--unshare-net'] : []), ...inside, path.join(root, 'claude'), ...args], { env: { ...ENV, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
  const lines = []
  let [rest, beside] = ['', '']
  child.stdout.setEncoding('utf8').on('data', (piece) => {
    const all = `${rest}${piece}`.split('\n')
    rest = all.pop()
    for (const line of all) lines.push({ ms: since(at), line })
  })
  child.stderr.setEncoding('utf8').on('data', (piece) => { beside += piece })
  const timer = setTimeout(() => child.kill('SIGKILL'), limit)
  child.on('close', (code, signal) => {
    clearTimeout(timer)
    if (rest) lines.push({ ms: since(at), line: rest })
    console.log(`${name}: ${code ?? signal}, ${lines.length} lines, ${since(at)} ms`)
    resolve({ name, code: code ?? signal, ms: since(at), beside, lines })
  })
  child.stdin.end(words)
})

/** In a terminal: the file in which it says what it is at (~/.claude/sessions/<pid>.json), each time that it says something else; `besides`: what else lies in that folder. */
async function inTerminal() {
  writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', customApiKeyResponses: { approved: [KEY.slice(-20)], rejected: [] }, projects: { [project]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } }))
  const child = spawn('script', ['-qfc', ['bwrap', ...inside, path.join(root, 'claude')].map((one) => `'${one}'`).join(' '), '/dev/null'], { env: ENV, stdio: ['pipe', 'ignore', 'ignore'] })
  const [states, folder, at] = [[], path.join(home, '.claude/sessions'), performance.now()]
  const besides = new Set()
  const look = () => {
    try {
      for (const name of readdirSync(folder)) {
        if (!/^\d+\.json$/.test(name)) besides.add(name.replace(/^\d+\.[0-9a-f]+/, '<pid>.<hash>'))
        else {
          const said = readFileSync(path.join(folder, name), 'utf8')
          if (said && states.at(-1)?.said !== said) states.push({ ms: since(at), said })
        }
      }
    } catch { /* not there yet, or being written */ }
  }
  const timer = setInterval(look, 20)
  const until = async (status) => { for (let n = 0; n < 300 && !states.at(-1)?.said.includes(`"status":"${status}"`); n++) await sleep(100) }
  await until('idle')
  for (const [words, status] of [['在吗 [[slow 2]]', 'busy'], [null, 'idle'], ['部署一下 [[ask]]', 'waiting']]) {
    if (words) {
      child.stdin.write(words)
      await sleep(400)
      child.stdin.write('\r')
    }
    await until(status)
    await sleep(1_000)
  }
  clearInterval(timer)
  child.kill('SIGKILL')
  console.log(`in a terminal: ${states.length} states`)
  return { besides: [...besides], states: states.map(({ ms, said }) => ({ ms, said: JSON.parse(said) })) }
}

const version = (await run('version', ['--version'], '')).lines[0].line.split(' ')[0]
// A session of its own, with everything that a conversation has.
const works = await run('works', ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Edit,Write,Bash'], '把重试次数改成 3 [[work]]')
const id = JSON.parse(works.lines[0].line).session_id
const projects = path.join(home, '.claude/projects')
const file = path.join(projects, readdirSync(projects, { recursive: true }).map(String).find((one) => one.endsWith(`${id}.jsonl`)))
const goesOn = await run('goes on', ['-p', '--resume', id, '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none'], '再部署一下 [[ask]]')
await run('is refused', ['-p', '--resume', id, '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none'], '在吗 [[fail 529]]')
const session = readFileSync(file, 'utf8')
/** As host/feishu/read-only.mjs starts it. */
const COPY = ['-p', '--resume', id, '--fork-session', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--permission-prompts', 'none', '--effort', 'low', '--disable-slash-commands', '--tools', 'Read,Grep,Glob', '--disallowedTools', 'Read(.env)']
const night = (limit) => KINDS.find(({ kind }) => kind === 'claude').args({ model: null, limit })
const signedIn = { env: { ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: TOKEN } }
const runs = await Promise.all([
  run('copy answers', COPY, '现在重试几次 [[work]]'),
  run('copy, slow', COPY, '现在重试几次 [[slow 8]]'),
  run('copy, no such session', COPY.map((one) => (one === id ? '11111111-2222-4333-8444-555555555555' : one)), '在吗 [[say]]'),
  run('copy, an option it does not know', [...COPY, '--no-such-option'], '在吗 [[say]]'),
  run('copy, not signed in', COPY, '在吗 [[say]]', { env: { ANTHROPIC_API_KEY: '' } }),
  run('copy, the sign-in is over', COPY, '在吗 [[fail 401]]', signedIn),
  run('copy, all is used up', COPY, '在吗 [[limit]]', signedIn),
  run('copy, its gateway is not on', COPY, '在吗 [[say]]', { env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:7899' }, isOffline: true }),
  // Nothing comes back, not even a no: so it is with a port where nobody listens in WSL, where the network is that of Windows. Take it there.
  run('copy, its gateway does not answer', COPY, '在吗 [[say]]', { env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:7899' } }),
  // Its own server, from a place without a way there: in a network of its own, in which there is nothing.
  run('copy, the proxy is not on', COPY, '在吗 [[say]]', { env: { ANTHROPIC_BASE_URL: '', HTTPS_PROXY: 'http://127.0.0.1:7890' }, isOffline: true }),
  run('copy, no network', COPY, '在吗 [[say]]', { env: { ANTHROPIC_BASE_URL: '' }, isOffline: true }),
  run('copy, the connection breaks', COPY, '在吗 [[reset]]'),
  ...[400, 401, 403, 404, 429, 500, 529].map((code) => run(`copy, refused with ${code}`, COPY, `在吗 [[fail ${code}]]`)),
  run('night, works', night(1), '读一遍再写 [[work]]'),
  run('night, its budget is gone', night(0.01), '读一遍再写 [[work]]'),
  run('night, refused with 529', night(1), '读一遍 [[fail 529]]')
])
const terminal = await inTerminal()
model.end()

// ----- what is kept of it -----

/** What is long is nobody's concern here: instructions of the program, lists of all its tools and skills. */
const MOST = 400
const short = (value) => {
  if (typeof value === 'string') return value.length > MOST ? `${value.slice(0, 80)}…` : value
  if (Array.isArray(value)) return (value.length > 6 && value.every((one) => typeof one !== 'object') ? value.slice(0, 6) : value).map(short)
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, short(one)])) : value
}
const madeUp = (text) => text.replaceAll(root, '/home/xiaoli/sample').replaceAll(root.replace(/[^a-zA-Z0-9]/g, '-'), '-home-xiaoli-sample').replaceAll(homedir(), '/home/xiaoli').replaceAll(KEY, 'sk-ant-api03-…').replaceAll(TOKEN, 'sk-ant-oat01-…')
const parsed = (line) => {
  try { return JSON.parse(line) } catch { return line }
}
const kept = [works, goesOn, ...runs].map(({ lines, ...one }) => ({ ...one, lines: lines.map(({ ms, line }) => ({ ms, said: short(parsed(line)) })) }))
const here = path.dirname(fileURLToPath(import.meta.url))
writeFileSync(path.join(here, 'claude.json'), `${madeUp(JSON.stringify({ from: `Claude Code ${version}`, taken: new Date().toISOString().slice(0, 10), runs: kept, terminal }, null, 1))}\n`)
// What it was sent, and its instructions, stand in the file as well: of these it is only kept that there are such records.
const OF_THE_PROGRAM = ['api-request', 'api-request-blob', 'api-request-shape']
const shown = (record) => {
  const { type, uuid, sessionId, timestamp } = record
  if (OF_THE_PROGRAM.includes(type)) return { type, sessionId, timestamp }
  return type === 'attachment' ? { ...short(record), rendered: undefined, attachment: { type: record.attachment.type }, uuid } : record
}
writeFileSync(path.join(here, 'claude-session.jsonl'), `${madeUp(session.trim().split('\n').map((line) => JSON.stringify(shown(JSON.parse(line)))).join('\n'))}\n`)
rmSync(root, { recursive: true, force: true })
process.exit(0)
