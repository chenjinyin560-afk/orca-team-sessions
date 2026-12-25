/**
 * The program of an agent on this server: found where it is, or installed into a folder of the server's own, never for the
 * whole machine. It is started by its own file and without a shell. What npm puts beside it for Windows is a script for
 * cmd.exe, which Node does not start; so the file behind that is looked up, and started by Node where it is JavaScript.
 *
 * Nothing that somebody has set up on this machine for the same program is touched or used: its settings, its login and its
 * home are in the server's folder, and of the server's own environment it gets only what every program needs.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { howItEnded } from '../../../host/command-failure.mjs'

const run = promisify(execFile)
const isWindows = process.platform === 'win32'
const OWN = { recursive: true, mode: 0o700 }
const [ASKS_FOR, INSTALLS_FOR] = [30_000, 10 * 60_000]

/** How it is started: `file` with `before` in front of its own words. `isOurs`: the server has installed it. @typedef {{ file: string, before: string[], isOurs: boolean }} Program */

/** @param {string} root the server's folder for agents @param {import('./kinds.mjs').Kind} def @returns {Program | null} */
export function findProgram(root, def) {
  const ours = behind(path.join(root, 'programs', 'node_modules', def.package), def)
  if (ours) return { ...ours, isOurs: true }
  const theirs = onPath(def)
  return theirs && { ...theirs, isOurs: false }
}

/** The file that a package of npm names as its program. */
function behind(folder, def) {
  try {
    const { bin } = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'))
    const file = path.join(folder, typeof bin === 'string' ? bin : bin[def.program])
    return existsSync(file) ? startedBy(file) : null
  } catch {
    return null
  }
}

const startedBy = (file) => (/\.[cm]?js$/.test(file) ? { file: process.execPath, before: [file] } : { file, before: [] })

function onPath(def) {
  for (const folder of (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter).filter(Boolean)) {
    if (isWindows) {
      if (existsSync(path.join(folder, `${def.program}.exe`))) return { file: path.join(folder, `${def.program}.exe`), before: [] }
      const found = existsSync(path.join(folder, `${def.program}.cmd`)) && behind(path.join(folder, 'node_modules', def.package), def)
      if (found) return found
    } else if (existsSync(path.join(folder, def.program))) return startedBy(realpathSync(path.join(folder, def.program)))
  }
  return null
}

/** What every program on this system needs, the way out of this network, and nothing else of the server's environment. */
const [NEEDED, WAY_OUT] = [
  isWindows ? ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'ProgramFiles', 'ProgramData'] : ['LANG', 'LC_ALL', 'TZ'],
  ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE']
]
export const waysOut = () => WAY_OUT.flatMap((name) => (process.env[name] ? [process.env[name]] : []))

/**
 * What of an error may stand in the server's log. What a program printed goes nowhere: it can have in it what it has read, or a
 * key. `code`: in one word of the program's own, where it was the agent that said why.
 */
export const inLog = (error) => error.inLog ?? (error.cmd === undefined ? error.syscall ? `${error.syscall}：${error.code}` : error.message : howItEnded('程序', [], error))

/** On Windows a file that a program had open a moment ago cannot go yet: it is tried again for a while, and nobody waits for the server meanwhile. */
export const forgetFolder = (folder) => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })

export const homeOf = (root, def) => path.join(root, `home-${def.kind}`)

/** The whole environment of an agent, with its settings as they are to be. @param {Record<string, string>} secret the one that it signs in with */
export function environmentOf(root, def, secret = {}) {
  const home = homeOf(root, def)
  const temporary = path.join(home, 'tmp')
  mkdirSync(temporary, OWN)
  for (const [name, text] of Object.entries(def.settings)) writeFileSync(path.join(home, name), text, { mode: 0o600 })
  const system = process.env.SystemRoot ?? 'C:\\Windows'
  const folders = isWindows ? [path.join(system, 'System32'), system, path.dirname(process.execPath)] : [path.dirname(process.execPath), '/usr/local/bin', '/usr/bin', '/bin']
  return {
    ...Object.fromEntries([...NEEDED, ...WAY_OUT].flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]]))),
    PATH: folders.join(path.delimiter), HOME: home, TMPDIR: temporary,
    ...(isWindows && { USERPROFILE: home, APPDATA: path.join(home, 'AppData'), LOCALAPPDATA: path.join(home, 'LocalAppData'), TEMP: temporary, TMP: temporary }),
    ...def.env, [def.home]: home, ...secret
  }
}

/** @param {AbortSignal} [signal] @returns {Promise<string>} as `2.1.358`; throws when it cannot be started */
export async function versionOf(root, def, program, signal) {
  const { stdout } = await run(program.file, [...program.before, '--version'], { env: environmentOf(root, def), timeout: ASKS_FOR, windowsHide: true, signal })
  const version = /\d+\.\d+\.\d+/.exec(stdout)?.[0]
  if (!version) throw new Error(`${def.name} 没有说自己是第几版`)
  return version
}

/** @returns whether `one` is `least` or newer */
export function isEnough(one, least) {
  const [have, need] = [one, least].map((version) => version.split('.').map(Number))
  const at = have.findIndex((number, nth) => number !== need[nth])
  return at === -1 || have[at] > need[at]
}

/** npm comes with Node, and is started by Node as well. */
function npm() {
  const folder = path.dirname(process.execPath)
  const file = [path.join(folder, 'node_modules'), path.join(folder, '..', 'lib', 'node_modules')].map((modules) => path.join(modules, 'npm', 'bin', 'npm-cli.js')).find((one) => existsSync(one))
  if (!file) throw new Error('这台服务器的 Node 没有带 npm，装不了。请在服务器上装一个完整的 Node，或者先把它装好再来')
  return file
}

/** Puts it into the server's own folder: this one version, which npm checks against what the registry says of it. @param {AbortSignal} signal */
export async function installProgram(root, def, signal) {
  const folder = path.join(root, 'programs')
  mkdirSync(folder, OWN)
  const env = { ...environmentOf(root, def), npm_config_cache: path.join(folder, 'cache'), npm_config_update_notifier: 'false' }
  try {
    await run(process.execPath, [npm(), 'install', '--prefix', folder, '--no-audit', '--no-fund', '--save-exact', `${def.package}@${def.version}`], { env, cwd: folder, timeout: INSTALLS_FOR, windowsHide: true, maxBuffer: 16 * 1024 * 1024, signal })
  } catch (error) {
    if (error.killed) throw new Error('装了 10 分钟还没装完，停下了。看看这台服务器连不连得上 npm')
    const code = /npm (?:error|ERR!) code ([A-Z][\w-]{1,40})/.exec(String(error.stderr))?.[1] ?? ''
    throw Object.assign(new Error(`没有装上${code && `（npm 说 ${code}）`}：看看这台服务器连不连得上 npm`), { inLog: howItEnded('npm', ['install'], error, code) })
  } finally {
    await forgetFolder(path.join(folder, 'cache')).catch(() => {})
  }
  if (!behind(path.join(folder, 'node_modules', def.package), def)) throw new Error('装完了，但没有找到能运行的程序')
}
