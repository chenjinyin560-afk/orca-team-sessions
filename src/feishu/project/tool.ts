/**
 * `meegle`, the official command-line tool of Feishu Project, as it is on this computer and signed in to by whoever works
 * here. This is the only file that runs it; what its answers look like, `read.ts` and `write.ts` know, as version 1.0.26
 * has them. It is always run on the computer that Orca runs on, and with this person's own login.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { flat } from '../../../host/record.mjs'
import type { Detail, Trouble } from '../../protocol'
import { isHelp, lackIn, shapeOf, versionOf, whatIsRead, whereItStuck } from './diagnosis'

export type ToolCode = Extract<Trouble, 'no_tool' | 'tool_signed_out' | 'no_feishu' | 'odd_answer' | 'not_open' | 'no_defect' | 'refused' | 'unsure' | 'password'>

/** What went wrong, in words for the person who asked. No error of Node's own is passed on: it has the whole command in it, and with that what somebody wrote. */
const SAYS: Record<ToolCode, string> = {
  no_tool: '这台电脑上没有飞书项目的命令行工具',
  tool_signed_out: '飞书项目没有登录，或者登录到期了',
  no_feishu: '连不上飞书项目',
  odd_answer: '看不懂飞书项目的回答',
  not_open: '你的飞书账号没有开放这个功能',
  // Feishu says the same of what is not there and of what somebody may not see, and misleadingly at that.
  no_defect: '没读到这张单：可能没有，也可能你看不到',
  refused: '飞书没有答应',
  password: '里面像是有密码，没有写上去。单子上谁都看得到',
  unsure: '没等到飞书的回答，不知道写上去没有'
}

/** `refused`: Feishu itself said no, and `message` is its reason. `password`: nothing was written, as there seems to be one in it; whoever wrote it can say that it is none (`asIs`). `unsure`: something was to be written, and may have been. */
export class ToolError extends Error {
  readonly code: ToolCode
  /** What more is known of it, where it came of running the tool. */
  readonly detail: Detail | undefined

  constructor(code: ToolCode, message = SAYS[code], detail?: Detail) {
    super(message)
    this.code = code
    this.detail = detail
  }
}

/** How long one command may take, in ms. */
const LIMIT = 25_000
/** Of what Feishu says when it refuses. */
const LONGEST_REASON = 200
/** A whole iteration with its texts can be long. */
const LONGEST_ANSWER = 64 * 1024 * 1024
/** Most of the time they wait for Feishu, which takes no more from one person at the same moment without being asked to wait. */
const AT_ONCE = 5

/** Where the plugin puts the tool when it fetches it, see `get-tool.ts`. */
export const ownTools = () => path.join(homedir(), '.orca-team-sessions', 'tools')

const isWindows = process.platform === 'win32'
export const PROGRAM = `meegle-${process.platform}-${process.arch}${isWindows ? '.exe' : ''}`

/**
 * The program itself, not the script that npm puts into the PATH for it: Windows runs that one only through a shell,
 * which would read what somebody wrote as commands. Where there is something else of that name, such as what other
 * package managers put there, it is that; not on Windows, for the same reason. What the plugin fetched itself comes last:
 * whoever has their own keeps it up to date themselves.
 */
export function findTool(env: Record<string, string | undefined> = process.env, home = homedir()): string | null {
  for (const folder of foldersWithCommands(env, home)) {
    const command = path.join(folder, 'meegle')
    const itself = isWindows ? path.join(folder, 'node_modules', '@lark-project', 'meegle', 'bin', PROGRAM) : existsSync(command) && path.join(path.dirname(realpathSync(command)), PROGRAM)
    if (itself && existsSync(itself)) return itself
    if (itself && !isWindows) return command
  }
  const fetched = namesIn(ownTools()).map((name) => path.join(ownTools(), name, PROGRAM)).filter((file) => existsSync(file))
  return fetched.sort().at(-1) ?? null
}

/** The PATH first. An Orca that was not started from a terminal has a short one, without where npm and the programs that keep several versions of Node put commands. */
function foldersWithCommands(env: Record<string, string | undefined>, home: string): string[] {
  const inHome = (...parts: string[]) => path.join(home, ...parts)
  const versions = (folder: string, ...bin: string[]) => namesIn(folder).map((version) => path.join(folder, version, ...bin))
  const inPath = (env.PATH ?? '').split(path.delimiter).filter(Boolean)
  if (isWindows) {
    const appData = env.APPDATA ?? inHome('AppData', 'Roaming')
    return [...inPath, path.join(appData, 'npm'), ...versions(path.join(appData, 'nvm')), ...versions(path.join(appData, 'fnm', 'node-versions'), 'installation')]
  }
  return [
    ...inPath, inHome('.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', inHome('.npm-global', 'bin'), inHome('.volta', 'bin'), inHome('.local', 'share', 'pnpm'), inHome('Library', 'pnpm'),
    ...versions(inHome('.nvm', 'versions', 'node'), 'bin'), ...versions(inHome('.local', 'share', 'mise', 'installs', 'node'), 'bin'), ...versions(inHome('.asdf', 'installs', 'nodejs'), 'bin'),
    ...versions(inHome('.local', 'share', 'fnm', 'node-versions'), 'installation', 'bin'), ...versions(inHome('Library', 'Application Support', 'fnm', 'node-versions'), 'installation', 'bin')
  ]
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

type Ended = { failed: { code?: number | string | null; killed?: boolean } | null; stdout: string; stderr: string }

/** Those that wait for their turn, in the order in which they came. */
const waiting: (() => void)[] = []
let running = 0

/** One that ends gives its place to the next, so that there are never more at once. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running < AT_ONCE) running++
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

/** Runs it with these words, whatever comes of it. */
export function run(words: string[], limit = LIMIT): Promise<Ended> {
  const file = findTool()
  if (!file) return Promise.reject(new ToolError('no_tool'))
  // On Windows the tool may need this one, which Orca hands on to a plugin since 1.4.280 only.
  const env = { APPDATA: path.join(homedir(), 'AppData', 'Roaming'), ...process.env }
  return inTurn(() => new Promise<Ended>((resolve) => {
    execFile(file, words, { timeout: limit, env, cwd: homedir(), windowsHide: true, maxBuffer: LONGEST_ANSWER }, (failed, stdout, stderr) => {
      resolve({ failed: failed && { code: failed.code, killed: failed.killed }, stdout, stderr })
    })
  }))
}

/** What stands between backticks in a query, or behind an option: no word of anybody else gets in there, see `space.ts`. */
export type Options = Record<string, string | number | undefined>
const asWords = (options: Options) => Object.entries(options).flatMap(([name, value]) => (value === undefined ? [] : [`--${name}=${value}`]))

/** Asks something. `take` fails where the answer does not have what it takes from it. */
export async function ask<T>(command: string[], options: Options, take: (answer: any) => T, limit = LIMIT): Promise<T> {
  const ended = await run([...command, ...asWords(options)], limit)
  if (ended.failed) throw troubleWith(command, ended, limit)
  if (isHelp(ended.stdout)) throw notOpen(command)
  const odd = (answered: string) => new ToolError('odd_answer', undefined, detailOf('odd_answer', command, FINE, [['它的回答', answered]]))
  let answer: unknown
  try {
    answer = parsed(ended.stdout)
  } catch {
    throw odd(shapeOf(ended.stdout))
  }
  try {
    return take(answer)
  } catch {
    throw odd(lackIn(take, answer))
  }
}

const FINE = '没有，它正常结束了'
/** Feishu did not give this command to whoever is signed in: the tool shows its help then, and says of nothing that it went wrong. */
const notOpen = (command: string[]) => new ToolError('not_open', undefined, detailOf('not_open', command, FINE, [['它的回答', '是这个命令的英文帮助，不是数据']]))

/** A command that failed, with what is known of it. `as`: what it is, where that is known already. */
export function troubleWith(command: string[], ended: Ended, limit = LIMIT, as?: ToolCode): ToolError {
  const { code, message } = as ? new ToolError(as) : troubleFrom(ended)
  if (ended.failed?.killed) return new ToolError(code, message, detailOf(code, command, `没有，等了 ${limit / 1_000} 秒没有回答`))
  const said = saidBy(ended.stderr)
  const named = codesIn(said)
  if (!named) return new ToolError(code, message, detailOf(code, command, `没有给，结束时是 ${ended.failed?.code}`, [['它的回答', `只有报错的话：${shapeOf(ended.stderr)}`]]))
  const stuck = whereItStuck(said.message)
  return new ToolError(code, message, detailOf(code, command, named, stuck ? [['卡在哪', stuck]] : []))
}

const detailOf = (code: ToolCode, command: string[], error: string, more: Detail['lines'] = []): Detail => ({
  at: Date.now(), lines: [['在读', whatIsRead(command)], ['哪一类', `${SAYS[code]}（${code}）`], ['命令行工具', `meegle ${versionOf(findTool())}`], ['错误代号', error], ...more]
})

/** By what names the tool and Feishu call what went wrong; '' where they give none. */
function codesIn({ code = '', message = '' }: Said): string {
  return [code, /^error=(\w+)/.exec(message)?.[1] ?? '', /\((\d{3})\)/.exec(message)?.[1] ?? ''].filter((one) => /^\w{1,60}$/.test(one)).join(' ')
}

/**
 * Has something written. What it says goes in a file that nobody else on this computer can read, and that is gone right
 * after: what stands behind a command, others there see, and Windows takes only so much of it. When nothing is heard, it
 * may have been written all the same.
 * @returns what it answers; null where that is nothing one can read
 */
export async function write(command: string[], params: object): Promise<unknown> {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-sessions-'))
  const file = path.join(folder, 'params.json')
  try {
    writeFileSync(file, JSON.stringify(params), { mode: 0o600 })
    const ended = await run([...command, `--params=@${file}`])
    if (!ended.failed && isHelp(ended.stdout)) throw notOpen(command)
    if (!ended.failed) return answered(ended.stdout)
    const trouble = troubleFrom(ended)
    throw trouble.code === 'no_feishu' || trouble.code === 'odd_answer' ? new ToolError('unsure') : trouble
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Some of the ids that Feishu writes as numbers are too long for one: read as such, their last digits would be others. Those are given as they stand there. */
const parsed = (text: string): unknown => (JSON.parse as (text: string, revive: (key: string, value: unknown, context: { source?: string }) => unknown) => unknown)(text, (_, value, { source = '' }) => (
  typeof value === 'number' && !Number.isSafeInteger(value) && /^\d+$/.test(source) ? source : value
))

function answered(stdout: string): unknown {
  try {
    return parsed(stdout)
  } catch {
    return null
  }
}

type Said = { code?: string; message?: string }
function saidBy(stderr: string): Said {
  try {
    return JSON.parse(/^\{[\s\S]*/m.exec(stderr)?.[0] ?? '').error ?? {}
  } catch {
    return {}
  }
}

/** Why a command failed. What the tool itself says of that stands in stderr as JSON, at times after some words of its own. */
function troubleFrom({ failed, stderr }: Ended): ToolError {
  if (failed?.killed) return new ToolError('no_feishu')
  if (typeof failed?.code === 'string') return new ToolError('no_tool') // the system could not start it
  // What commands there are, Feishu tells whoever signs in: before that, the tool knows none of these.
  if (/^unknown command/m.test(stderr)) return new ToolError('tool_signed_out')
  const { code = '', message = '' } = saidBy(stderr)
  if (['AUTH_REQUIRED', 'AUTH_REJECTED', 'AUTH_EXPIRED'].includes(code) || (code === 'SERVER_HTTP_ERROR' && message.includes('(401)'))) return new ToolError('tool_signed_out')
  if (code === 'DEVICE_CODE_FAILED') return new ToolError('refused') // whoever was to agree to a login did not
  // What goes wrong on the way has no name of its own there: no network, a proxy, a certificate, or something else that answers in the place of Feishu.
  if (code === 'UNKNOWN' && /^(http request|decode response): /.test(message)) return new ToolError('no_feishu')
  // Only where Feishu says that trying again is of no use has it decided something.
  const [, name, reason] = /^error=(\w+),message=([\s\S]*),retriable=false$/.exec(message) ?? []
  if (name === 'WorkItemNotFound' || /work item .* not found/i.test(reason ?? '')) return new ToolError('no_defect')
  if (reason) return new ToolError('refused', flat(reason).slice(0, LONGEST_REASON))
  return new ToolError(/^(SERVER|TOOL)_/.test(code) ? 'no_feishu' : 'odd_answer')
}
