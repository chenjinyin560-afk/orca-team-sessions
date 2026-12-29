/**
 * Answers one question from a copy of a session that can only look. The agent's own command makes the copy and throws it
 * away: the session itself is not written to, and what runs in it does not notice.
 *
 * What keeps the copy from changing anything:
 * - Claude Code: it is given no tools but those that read files and look for something in them, and no MCP servers; and it
 *   runs in its restricted mode, in which files outside of the session's folder are not to be read, and hooks and other
 *   things that somebody set up are left out. Nobody is there to allow it more.
 *   Files that are only about passwords it does not read (`secret-files.mjs`); and a session in the home folder, or above it,
 *   has everything of this person in its folder: its copy reads no files at all.
 * - Codex: it gets no commands on any system and reads no file, and nothing that its owner is signed in to (`codex-reach.mjs`).
 * - Any other agent has no such way that is known here, and is not asked.
 *
 * It uses the account that the session has, and reads the whole conversation anew for each question. It is to say what is
 * known, not to work on it: so it thinks no longer than it has to, however the session itself is set. (A made-up session of
 * 34 MB and 277,000 tokens took 12 s with much thinking and 5 s with little; to read the file took less than one.) That the options go
 * together like this, that both answer, and that neither gets a file written was tried with 2.1.355 and 2.1.358 of Claude
 * Code and 0.180 of Codex, on Linux.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { orcaFolders } from '../agent-homes.mjs'
import { isClaude, sourceOf } from '../agents.mjs'
import { howItEnded } from '../command-failure.mjs'
import { childFolders } from '../files.mjs'
import { onlyAnswers, requireOnlyAnswers } from './codex-reach.mjs'
import { SECRET_FILES } from './secret-files.mjs'
import { CopyError, notAnswered, tooSlow, triesIn } from './why-not.mjs'

/** Whoever asks waits in a group: what takes longer is ended, and its owner reads what it was at. */
const LIMIT = 2 * 60_000
const MOST_OUTPUT = 32 * 1024 * 1024
/** What a copy of Codex that can only answer never does. */
const NOT_ANSWERING = ['command_execution', 'file_change', 'mcp_tool_call', 'web_search', 'collab_tool_call']
const [FOLDER_BACK, NEWER_CODEX] = ['把它的文件夹放回去，或者换一个会话来答。', '把那台电脑上的 codex 更新一次。']
/** A name of a session goes on a command line. */
const PLAIN_ID = /^[\w-]{8,100}$/
/** Of what somebody set up for Claude Code, only how it gets to its model: that can be what makes it work here at all. */
const ACCOUNT = ['env', 'apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh', 'model']
const NOT_READ = SECRET_FILES.map((name) => `Read(${name})`)

/**
 * @param {{ id: string, cwd: string, file: string }} session @param {string} prompt
 * @param {{ folder: string, signal: AbortSignal, limit?: number, onTry?: (one: import('./why-not.mjs').Try) => void }} how `folder`: where a file can lie while it runs.
 *   `onTry`: the agent got no answer from its model and tries once more, see `Try` in why-not.mjs
 * @returns {Promise<{ text: string, uses: { name: string, input: object }[] }>} what it says at the end, and the tools that it used on the way
 * @throws {CopyError} `no_way`: this agent has no such way; `no_program`: its command is not on this computer; `no_folder`; and those of why-not.mjs
 */
export async function askCopy(session, prompt, how) {
  const { agent, id } = sourceOf(session.id)
  if (!PLAIN_ID.test(id)) throw new CopyError('no_way', '这个会话的名字认不出来，没法复制一份来答')
  if (session.cwd && !existsSync(session.cwd)) throw new CopyError('no_folder', '这个会话的文件夹不在了', `没有找到 ${session.cwd}。\n${FOLDER_BACK}`, FOLDER_BACK)
  if (isClaude(agent)) return askClaude({ ...session, id }, prompt, how)
  if (agent.kind === 'codex') return askCodex({ ...session, id }, prompt, how)
  throw new CopyError('no_way', `${agent.name} 没有只看不改的打开方式`)
}

async function askClaude({ id, cwd, file }, prompt, { folder, signal, limit, onTry }) {
  // A session lies in the folder of the account that it was made with, and is only found with that one.
  const account = file.slice(0, file.lastIndexOf(`${path.sep}projects${path.sep}`))
  const isUsual = path.resolve(account) === path.join(homedir(), '.claude')
  const settings = await accountOnly(account, folder)
  try {
    const args = [
      '-p', '--resume', id, '--fork-session', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--restricted', '--strict-mcp-config', '--permission-prompts', 'none', '--effort', 'low', '--disable-slash-commands',
      '--tools', isTooWide(cwd) ? '' : 'Read,Grep,Glob', '--disallowedTools', ...NOT_READ, ...(settings ? ['--settings', settings] : [])
    ]
    // This program may have been started with the folder of another account around it, and there is no such session there.
    const { lines, beside, end } = await run('claude', args, prompt, { cwd, env: { CLAUDE_CONFIG_DIR: isUsual ? undefined : account }, signal, limit, onTry })
    const said = lines.findLast(({ type }) => type === 'result')
    if (!said || said.is_error) throw notAnswered('claude', [said?.result, ...(said?.errors ?? [])].filter(Boolean).join(' ') || beside, end)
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

async function askCodex({ id, cwd, file }, prompt, { folder, signal, limit, onTry }) {
  const account = file.slice(0, file.lastIndexOf(`${path.sep}sessions${path.sep}`))
  const args = ['exec', '--json', '--skip-git-repo-check', ...await onlyAnswers(programFor('codex'), folder, lineFor), '-c', 'model_reasoning_effort=low', '--cd', cwd, 'fork', id, '-']
  requireOnlyAnswers(args)
  const isUsual = path.resolve(account) === path.join(homedir(), '.codex')
  const { lines, beside, end } = await run('codex', args, prompt, { cwd, env: { CODEX_HOME: isUsual ? undefined : account }, signal, limit, onTry })
  const items = lines.filter(({ type }) => type === 'item.completed').map(({ item }) => item ?? {})
  // It can ask Codex itself which MCP servers have something: there are none.
  const did = lines.map(({ item }) => item).find((item) => NOT_ANSWERING.includes(item?.type) && item.server !== 'codex')?.type
  if (did) throw new CopyError('unsafe', '为了安全没有答：主人电脑上的 codex 关不掉工具', `它本来只该回答，却用了 ${did}，所以这一句作废了。\n${NEWER_CODEX}`, NEWER_CODEX)
  const text = items.findLast(({ type }) => type === 'agent_message' || type === 'assistant_message')?.text ?? ''
  if (!text) throw notAnswered('codex', lines.map(({ type, message, error }) => (type === 'error' ? message : error?.message)).findLast((words) => typeof words === 'string') ?? beside, end)
  return { text, uses: [] }
}

/** Whether the home folder is in it, or it is that itself. */
function isTooWide(folder) {
  const [there, home] = [folder || homedir(), homedir()].map((one) => (existsSync(one) ? realpathSync(one) : one))
  const way = path.relative(there, home)
  return !path.isAbsolute(way) && way.split(path.sep)[0] !== '..'
}

/** Whether a copy of this session can look something up in its folder, or only says what was said in it. */
export const readsFiles = ({ id, cwd }) => isClaude(sourceOf(id).agent) && !isTooWide(cwd)

function programFor(name) {
  const program = find(name)
  const next = `在那台电脑上装好 ${name}，在终端里能运行就行。`
  if (!program) throw new CopyError('no_program', `主人电脑上没有找到 ${name} 这个命令`, next, next)
  return program
}

/** How a command is run, without a shell reading any of it. @param {Record<string, string | undefined>} env what is undefined there is left out, also where this program has it */
function lineFor(program, args, env) {
  const plain = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:ORCA_|CLAUDECODE$|CLAUDE_CODE_|ELECTRON_RUN_AS_NODE$)/.test(key)))
  // On Windows, npm makes a batch file of it, which only its command processor runs. All that stands on the line is written in these files, but for a session's plain name and folders.
  const isBatch = /\.(?:cmd|bat)$/i.test(program)
  const [command, line] = isBatch ? [process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${[program, ...args].map((one) => `"${one.replaceAll('"', '""')}"`).join(' ')}"`]] : [program, args]
  // A command that npm made begins with `node`, which is beside it and may be in no folder that this program knows.
  const beside = process.platform === 'win32' ? {} : { PATH: [path.dirname(program), plain.PATH].filter(Boolean).join(path.delimiter) }
  return [command, line, { env: { ...plain, ...beside, ...env }, windowsVerbatimArguments: isBatch }]
}

/**
 * Runs an agent's command and gives the lines of JSON that it writes, what it says beside them, and how it ended. The question goes in by its input, and no shell reads
 * any of it. Nothing that this program was started with tells the agent that it is inside of another one.
 */
async function run(name, args, prompt, { cwd, env, signal, limit = LIMIT, onTry }) {
  const [command, line, options] = lineFor(programFor(name), args, env)
  const child = spawn(command, line, { ...options, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const out = []
  let [size, beside] = [0, '']
  child.stdout.on('data', (piece) => {
    size += piece.length
    if (size <= MOST_OUTPUT) out.push(piece)
  })
  if (onTry) child.stdout.on('data', eachTry(onTry))
  child.stderr.on('data', (piece) => {
    beside = `${beside}${piece}`.slice(-2_000)
  })
  child.stdin.on('error', () => {}) // it can have ended before it has read all
  child.stdin.end(prompt)
  const linesNow = () => Buffer.concat(out).toString('utf8').split('\n').flatMap(parsed)
  const ends = AbortSignal.any([signal, AbortSignal.timeout(limit)])
  const code = await new Promise((resolve, reject) => {
    child.on('error', (error) => reject(new CopyError('failed', `没能运行主人电脑上的 ${name}`, howItEnded(name, [], error))))
    child.on('close', resolve)
    ends.addEventListener('abort', () => {
      end(child)
      reject(tooSlow(name, limit, linesNow(), beside))
    }, { once: true })
  })
  return { lines: linesNow(), beside, end: howItEnded(name, [], { code }) }
}

/** Reads the lines as they come. */
function eachTry(onTry) {
  const tried = triesIn()
  let rest = ''
  return (piece) => {
    const lines = `${rest}${piece}`.split('\n')
    rest = lines.pop()
    for (const one of lines.flatMap(parsed).map((line) => tried(line))) if (one) onTry(one)
  }
}

/** With all that it has started: of what a batch file runs on Windows, only that file would be ended else. */
function end(child) {
  if (process.platform !== 'win32') return void child.kill()
  spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill())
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
  return folders.filter(Boolean).flatMap((folder) => names.map((one) => path.join(folder, one))).find((file) => existsSync(file)) ?? inTheirShell(name) ?? orcasCopy(name) ?? inTheApp(name)
}

/** Whoever has none of their own uses the one that Orca brings along (managed-agent-cli-registry.ts in its source): each version in a folder that is called after it. The newest that is there whole. */
function orcasCopy(name) {
  const file = path.join(name === 'codex' ? 'bin' : '', process.platform === 'win32' ? `${name}.exe` : name)
  const roots = orcaFolders().map((folder) => path.join(folder, 'agent-runtimes', name))
  const versions = roots.flatMap((root) => childFolders(root).flatMap((one) => [one, ...childFolders(one)])).filter((folder) => /^v?\d+\.\d+\.\d+/.test(path.basename(folder)))
  const byVersion = (one, other) => path.basename(other).localeCompare(path.basename(one), 'en', { numeric: true })
  return versions.sort(byVersion).map((folder) => path.join(folder, file)).find((one) => existsSync(one)) ?? null
}

/** On a Mac, the app of ChatGPT or Codex has one inside: the last that Orca looks for, too (codex-app-launcher.ts there). */
function inTheApp(name) {
  if (name !== 'codex' || process.platform !== 'darwin') return null
  const roots = [path.join(homedir(), 'Applications'), '/Applications']
  return ['Contents/Resources/codex-cli/bin', 'Contents/Resources'].flatMap((inside) => roots.flatMap((root) => ['ChatGPT.app', 'Codex.app'].map((app) => path.join(root, app, inside, 'codex')))).find((one) => existsSync(one)) ?? null
}

/** What the shell of this person said of a command, and when. @type {Map<string, { file: string | null, at: number }>} */
const said = new Map()
const ASKED_AGAIN = 10 * 60_000

/** nvm, fnm, mise and others put a command into folders that only a shell knows once it has read what this person has it read: that one is asked, for a few seconds at most. */
function inTheirShell(name) {
  if (process.platform === 'win32') return null
  const before = said.get(name)
  if (before && (before.file ? existsSync(before.file) : Date.now() - before.at < ASKED_AGAIN)) return before.file
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh')
  const { stdout } = spawnSync(shell, ['-l', '-i', '-c', `command -v ${name}`], { encoding: 'utf8', timeout: 6_000, stdio: ['ignore', 'pipe', 'ignore'] })
  const file = String(stdout ?? '').split('\n').map((line) => line.trim()).findLast((line) => path.isAbsolute(line) && existsSync(line)) ?? null
  said.set(name, { file, at: Date.now() })
  return file
}
