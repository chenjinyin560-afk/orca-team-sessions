/**
 * Answers one question from a copy of a session that can only look. The agent's own command makes the copy and throws it
 * away: the session itself is not written to, and what runs in it does not notice.
 *
 * What keeps the copy from changing anything:
 * - Claude Code: it is given no tools but those that read files and look for something in them, and no MCP servers; and it
 *   runs in its restricted mode, in which files outside of the session's folder are not to be read, and hooks and other
 *   things that somebody set up are left out. Nobody is there to allow it more.
 * - Codex: its sandbox lets it write nothing and reach no network, whatever command it runs. It can read what this person
 *   can. What they set up themselves, MCP servers above all, is left out: those run outside of the sandbox.
 * - Any other agent has no such way that is known here, and is not asked.
 *
 * It uses the account that the session has, and reads the whole conversation anew for each question. (That the options go
 * together like this is as their manuals say it, versions 2.1.355 and 0.179; it was not tried yet.)
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isClaude, sourceOf } from '../agents.mjs'
import { howItEnded } from '../command-failure.mjs'

const LIMIT = 5 * 60_000
const MOST_OUTPUT = 32 * 1024 * 1024
/** A name of a session goes on a command line. */
const PLAIN_ID = /^[\w-]{8,100}$/
/** Of what somebody set up for Claude Code, only how it gets to its model: that can be what makes it work here at all. */
const ACCOUNT = ['env', 'apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh', 'model']
/** Files that are about nothing but passwords. */
const NOT_READ = ['Read(**/.env)', 'Read(**/.env.*)', 'Read(**/*.pem)', 'Read(**/id_*)']

/** `code`: `no_way`, this agent has no such way; `no_program`, its command is not on this computer; `too_old`, it does not know how. */
export class CopyError extends Error {
  constructor(code, message, detail = '') {
    super(message)
    this.code = code
    this.detail = detail
  }
}

/**
 * @param {{ id: string, cwd: string, file: string }} session @param {string} prompt
 * @param {{ folder: string, signal: AbortSignal }} how `folder`: where a file can lie while it runs
 * @returns {Promise<{ text: string, uses: { name: string, input: object }[] }>} what it says at the end, and the tools that it used on the way
 */
export function askCopy(session, prompt, how) {
  const { agent, id } = sourceOf(session.id)
  if (!PLAIN_ID.test(id)) throw new CopyError('no_way', '这个会话的名字认不出来，没法复制一份来答')
  if (isClaude(agent)) return askClaude({ ...session, id }, prompt, how)
  if (agent.kind === 'codex') return askCodex({ ...session, id }, prompt, how)
  throw new CopyError('no_way', `${agent.name} 没有只看不改的打开方式`)
}

async function askClaude({ id, cwd, file }, prompt, { folder, signal }) {
  // A session lies in the folder of the account that it was made with, and is only found with that one.
  const account = file.slice(0, file.lastIndexOf(`${path.sep}projects${path.sep}`))
  const isUsual = path.resolve(account) === path.join(homedir(), '.claude')
  const settings = await accountOnly(account, folder)
  try {
    const args = [
      '-p', '--resume', id, '--fork-session', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--permission-prompts', 'none',
      '--tools', 'Read,Grep,Glob', '--disallowedTools', ...NOT_READ, ...(settings ? ['--settings', settings] : [])
    ]
    const lines = await run('claude', args, prompt, { cwd, env: isUsual ? {} : { CLAUDE_CONFIG_DIR: account }, signal })
    const said = lines.findLast(({ type }) => type === 'result')
    if (!said || said.is_error) throw new CopyError('failed', '复制出来的那一份没有答成', `claude：${said?.subtype ?? '没有结果'}`)
    const uses = lines.filter(({ type }) => type === 'assistant').flatMap(({ message }) => message?.content ?? []).filter(({ type }) => type === 'tool_use')
    return { text: String(said.result ?? ''), uses: uses.map(({ name, input }) => ({ name, input: { file_path: input?.file_path ?? input?.path ?? input?.pattern } })) }
  } finally {
    if (settings) await rm(settings, { force: true })
  }
}

/** Without a line of it on a command line, where others on this computer could read it. @returns {Promise<string | null>} */
async function accountOnly(account, folder) {
  const all = await readFile(path.join(account, 'settings.json'), 'utf8').then(JSON.parse).catch(() => ({}))
  const kept = Object.fromEntries(ACCOUNT.filter((name) => all[name] !== undefined).map((name) => [name, all[name]]))
  if (Object.keys(kept).length === 0) return null
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const file = path.join(folder, `feishu-${randomUUID()}.json`)
  await writeFile(file, JSON.stringify(kept), { mode: 0o600 })
  return file
}

async function askCodex({ id, cwd, file }, prompt, { signal }) {
  const account = file.slice(0, file.lastIndexOf(`${path.sep}sessions${path.sep}`))
  const args = ['exec', '--sandbox', 'read-only', '--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--cd', cwd, 'fork', id, '-']
  const lines = await run('codex', args, prompt, { cwd, env: account && path.resolve(account) !== path.join(homedir(), '.codex') ? { CODEX_HOME: account } : {}, signal })
  const items = lines.filter(({ type }) => type === 'item.completed').map(({ item }) => item ?? {})
  const text = items.findLast(({ type }) => type === 'agent_message' || type === 'assistant_message')?.text ?? ''
  if (!text) throw new CopyError('failed', '复制出来的那一份没有答成', `codex：停在 ${lines.at(-1)?.type ?? '开头'}`)
  return { text, uses: items.filter(({ type }) => type === 'command_execution').map(({ command }) => ({ name: 'Bash', input: { command: String(command ?? '') } })) }
}

/**
 * Runs an agent's command and gives the lines of JSON that it writes. The question goes in by its input, and no shell reads
 * any of it. Nothing that this program was started with tells the agent that it is inside of another one.
 */
async function run(name, args, prompt, { cwd, env, signal }) {
  const program = find(name)
  if (!program) throw new CopyError('no_program', `那台电脑上没有找到 ${name} 这个命令`)
  const plain = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:ORCA_|CLAUDECODE$|CLAUDE_CODE_|ELECTRON_RUN_AS_NODE$)/.test(key)))
  // On Windows, npm makes a batch file of it, which only its command processor runs. All that stands on the line is written above, but for a session's plain name and a folder.
  const isBatch = /\.(?:cmd|bat)$/i.test(program)
  const [command, line] = isBatch ? [process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${[program, ...args].map((one) => `"${one.replaceAll('"', '""')}"`).join(' ')}"`]] : [program, args]
  const child = spawn(command, line, { cwd, env: { ...plain, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: isBatch, signal: AbortSignal.any([signal, AbortSignal.timeout(LIMIT)]) })
  const out = []
  let [size, trouble] = [0, '']
  child.stdout.on('data', (piece) => {
    size += piece.length
    if (size <= MOST_OUTPUT) out.push(piece)
  })
  child.stderr.on('data', (piece) => {
    trouble = `${trouble}${piece}`.slice(-2_000)
  })
  child.stdin.on('error', () => {}) // it can have ended before it has read all
  child.stdin.end(prompt)
  const code = await new Promise((resolve, reject) => {
    child.on('error', (error) => reject(error.name === 'AbortError' ? new CopyError('failed', '太久没有答完，停下了') : new CopyError('failed', `没能运行 ${name}`, howItEnded(name, [], error))))
    child.on('close', resolve)
  })
  if (/unknown (?:option|argument)|unexpected argument|unrecognized/i.test(trouble) && code !== 0) throw new CopyError('too_old', `那台电脑上的 ${name} 太旧，不会只看不改地答。更新它就行`, howItEnded(name, [], { code }))
  const lines = Buffer.concat(out).toString('utf8').split('\n').flatMap(parsed)
  if (lines.length === 0) throw new CopyError('failed', '复制出来的那一份没有答成', howItEnded(name, [], { code }))
  return lines
}

function parsed(line) {
  if (!line.startsWith('{')) return []
  try {
    return [JSON.parse(line)]
  } catch {
    return []
  }
}

/** Where a command is. A program that was started from a desktop knows fewer folders than a terminal does. */
function find(name) {
  const home = homedir()
  const names = process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name]
  const folders = [
    ...(process.env.PATH ?? '').split(path.delimiter), path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'), path.join(home, '.npm-global', 'bin'), path.join(home, '.volta', 'bin'), path.join(home, '.bun', 'bin'),
    ...(process.platform === 'win32' ? [path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'npm')] : ['/opt/homebrew/bin', '/usr/local/bin'])
  ]
  return folders.filter(Boolean).flatMap((folder) => names.map((one) => path.join(folder, one))).find((file) => existsSync(file)) ?? null
}
