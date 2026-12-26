/**
 * Takes what the real Claude Code writes down of how it asks its owner, in each of its permission modes: claude-modes.json beside this
 * file. A stand-in wrote `default` whatever it was started with, and nothing that was tried with it as “asks nobody” had been tried at all.
 *
 *   node test/real/take-modes.mjs [the program]        about three minutes, on Linux with bubblewrap
 *
 * As in take-claude.mjs each runs in a home that is thrown away, the real one is covered, no account is used, and the model is model.mjs.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { modelFor } from './model.mjs'

const program = process.argv[2] ?? path.join(homedir(), '.local/bin/claude')
const KEY = `sk-ant-api03-EXAMPLE${'0'.repeat(60)}`
const [ENTER, ESCAPE, NEXT_MODE] = ['\r', '\x1b', '\x1b[Z']
const parsed = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').flatMap((line) => { try { return line ? [JSON.parse(line)] : [] } catch { return [] } }) : [])

/** A place of its own for one of them, and how it is started there. */
async function place() {
  const root = mkdtempSync(path.join(homedir(), '.cache/real-claude.'))
  const [home, project, told] = [path.join(root, 'home'), path.join(root, 'shop'), path.join(root, 'told.jsonl')]
  for (const folder of [path.join(home, '.claude'), path.join(project, 'src')]) mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(root, 'claude'), '')
  writeFileSync(path.join(project, 'src/a.ts'), 'export const retry = 1\n')
  writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', bypassPermissionsModeAccepted: true, customApiKeyResponses: { approved: [KEY.slice(-20)], rejected: [] }, projects: { [project]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true } } }))
  const hook = [{ hooks: [{ type: 'command', command: `tr -d '\\n' >> ${told}; echo >> ${told}` }] }]
  writeFileSync(path.join(home, '.claude/settings.json'), JSON.stringify({ skipDangerousModePermissionPrompt: true, hooks: Object.fromEntries(['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop'].map((name) => [name, hook])) }))
  const model = await modelFor(project)
  const env = { HOME: home, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TERM: 'xterm-256color', TZ: 'Asia/Shanghai', ANTHROPIC_BASE_URL: model.url, ANTHROPIC_API_KEY: KEY, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
  const command = ['bwrap', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', homedir(), '--bind', root, root, '--ro-bind', realpathSync(program), path.join(root, 'claude'), '--unshare-pid', '--die-with-parent', '--chdir', project, path.join(root, 'claude')]
  return { root, home, project, env, command, told, end: () => { model.end(); rmSync(root, { recursive: true, force: true }) } }
}

/** One in a terminal, and hands for it. */
function terminal({ root, home, env, command }, args) {
  const screen = path.join(root, `screen-${Date.now()}`)
  const child = spawn('script', ['-qfc', [...command, ...args].map((one) => `'${one}'`).join(' '), screen], { env, stdio: ['pipe', 'ignore', 'ignore'] })
  const now = () => {
    const folder = path.join(home, '.claude/sessions')
    for (const name of existsSync(folder) ? readdirSync(folder) : []) if (/^\d+\.json$/.test(name)) { try { return JSON.parse(readFileSync(path.join(folder, name), 'utf8')) } catch { /* being written */ } }
    return {}
  }
  const is = async (status, limit = 20_000) => { for (const end = Date.now() + limit; Date.now() < end; await sleep(50)) if ([status].flat().includes(now().status)) return now().status; return null }
  const press = async (keys) => { child.stdin.write(keys); await sleep(500) }
  return {
    now, is, press, screen: () => readFileSync(screen, 'utf8'),
    say: async (words) => { await press(words); await press(ENTER) },
    end: async () => { child.kill('SIGKILL'); await sleep(300); rmSync(path.join(home, '.claude/sessions'), { recursive: true, force: true }) }
  }
}

/** Everything that somebody does in one, and at what it asked for leave. */
async function inATerminal(args, again) {
  const at = await place()
  let one = terminal(at, args)
  const asked = []
  /** Until it rests, saying yes to whatever it asks. */
  const rests = async (what) => {
    await one.is(['busy', 'waiting'], 5_000)
    for (let n = 0; n < 12; n++) {
      const status = await one.is(['idle', 'waiting'])
      if (status !== 'waiting') return
      asked.push({ during: what, waitingFor: one.now().waitingFor })
      await one.press(ENTER)
      await sleep(700)
    }
  }
  await one.is('idle', 30_000)
  await one.say('把重试次数改成 3 [[work]]'); await rests('work')
  await one.say('部署一下 [[ask]]'); await rests('ask')
  await one.say('慢一点 [[slow 6]]'); await one.is('busy', 5_000); await sleep(500)
  await one.say('还有一句 [[say]]'); await rests('typed while it works'); await sleep(1_000); await rests('typed while it works')
  await one.say('停下 [[slow 20]]'); await one.is('busy', 5_000); await sleep(800); await one.press(ESCAPE); await one.is('idle', 5_000)
  await one.press(NEXT_MODE)
  await one.say('换了一种 [[say]]'); await rests('another mode')
  const { sessionId } = one.now()
  await one.end()
  if (again) {
    one = terminal(at, ['--resume', sessionId, ...again])
    await one.is('idle', 30_000); await sleep(1_500)
    await one.say('接着来 [[say]]'); await rests('opened again')
    await one.end()
  }
  const projects = path.join(at.home, '.claude/projects')
  const file = existsSync(projects) && readdirSync(projects, { recursive: true }).map(String).find((name) => name.endsWith(`${sessionId}.jsonl`))
  const taken = { args, ...(again && { again }), asked, records: file ? parsed(path.join(projects, file)) : [], hooks: parsed(at.told), root: at.root, project: at.project }
  if (process.env.KEEP_SCREENS) writeFileSync(path.join(process.env.KEEP_SCREENS, `${args.join('_') || 'nothing'}.txt`), file ? one.screen() : one.screen())
  at.end()
  return taken
}

/** As Orca's chats run it: words come in as JSON, and it asks there as well. */
async function inAChat(args) {
  const at = await place()
  const [bwrap, ...rest] = at.command
  const child = spawn(bwrap, [...rest, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool=stdio', ...args], { env: { ...at.env, CLAUDE_CODE_ENTRYPOINT: 'orca' }, stdio: ['pipe', 'pipe', 'ignore'] })
  const [lines, asked] = [[], []]
  let [text, ended] = ['', 0]
  child.stdout.setEncoding('utf8').on('data', (piece) => {
    const all = `${text}${piece}`.split('\n')
    text = all.pop()
    for (const line of all.filter(Boolean).map((one) => JSON.parse(one))) {
      lines.push(line)
      if (line.type === 'result') ended++
      if (line.type !== 'control_request') continue
      asked.push({ tool: line.request.tool_name })
      child.stdin.write(`${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: line.request_id, response: { behavior: 'allow', updatedInput: line.request.input } } })}\n`)
    }
  })
  for (const [nth, words] of ['把重试次数改成 3 [[work]]', '部署一下 [[ask]]'].entries()) {
    child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: words }] } })}\n`)
    for (const end = Date.now() + 30_000; ended <= nth && Date.now() < end;) await sleep(50)
  }
  child.stdin.end()
  await new Promise((resolve) => child.on('close', resolve))
  const { session_id: id, permissionMode } = lines.find(({ subtype }) => subtype === 'init') ?? {}
  const projects = path.join(at.home, '.claude/projects')
  const file = readdirSync(projects, { recursive: true }).map(String).find((name) => name.endsWith(`${id}.jsonl`))
  const taken = { args, inChat: true, init: permissionMode, asked, records: parsed(path.join(projects, file)), hooks: parsed(at.told), root: at.root, project: at.project }
  at.end()
  return taken
}

const WAYS = [[], ['--permission-mode', 'default'], ['--permission-mode', 'acceptEdits'], ['--permission-mode', 'plan'], ['--dangerously-skip-permissions'], ['--permission-mode', 'auto'], ['--permission-mode', 'dontAsk']]
const OTHER = { '--dangerously-skip-permissions': ['--permission-mode', 'default'], default: ['--dangerously-skip-permissions'] }
const all = []
for (let n = 0; n < WAYS.length; n += 3) all.push(...await Promise.all(WAYS.slice(n, n + 3).map((args) => inATerminal(args, OTHER[args.at(-1)]))))
all.push(...await Promise.all([['--permission-mode', 'default'], ['--permission-mode', 'acceptEdits'], ['--permission-mode', 'plan'], ['--dangerously-skip-permissions']].map(inAChat)))

/** Of each record what says how it asks, and what one is known by; of what is long only the beginning. */
const kept = ({ records, hooks, root, project, ...one }) => {
  const madeUp = (value) => JSON.parse(JSON.stringify(value).replaceAll(root, '/home/xiaoli/sample').replaceAll(root.replace(/[^a-zA-Z0-9]/g, '-'), '-home-xiaoli-sample').replaceAll(homedir(), '/home/xiaoli').replaceAll(KEY, 'sk-ant-api03-…'))
  const short = (value) => (typeof value === 'string' ? (value.length > 200 ? `${value.slice(0, 80)}…` : value) : Array.isArray(value) ? value.map(short) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([name, each]) => [name, short(each)])) : value)
  const tells = ({ type, attachment }) => ['user', 'permission-mode', 'mode', 'queue-operation'].includes(type) || attachment?.type === 'queued_command'
  return madeUp(short({ ...one, records: records.filter(tells), hooks: hooks.map(({ hook_event_name: event, permission_mode: mode, tool_name: tool }) => ({ event, mode, ...(tool && { tool }) })) }))
}
const version = await new Promise((resolve) => { let said = ''; const child = spawn(program, ['--version'], { env: { HOME: '/nonexistent', PATH: '/usr/bin:/bin' } }); child.stdout.on('data', (piece) => { said += piece }); child.on('close', () => resolve(said.split(' ')[0])) })
writeFileSync(path.join(process.env.TO ?? path.dirname(fileURLToPath(import.meta.url)), 'claude-modes.json'), `${JSON.stringify({ from: `Claude Code ${version}`, taken: new Date().toISOString().slice(0, 10), runs: all.map(kept) }, null, 1)}\n`)
process.exit(0)
