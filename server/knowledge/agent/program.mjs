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
import { readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { howItEnded } from '../../../host/command-failure.mjs'

const run = promisify(execFile)
const isWindows = process.platform === 'win32'
const OWN = { recursive: true, mode: 0o700 }
const ASKS_FOR = 30_000
/** An installation is looked at so often, and ended once nothing new has come for so long: how long all of it takes is for the line to say. */
const [LOOKS_EVERY, WAITS_FOR_MORE] = [3_000, 15 * 60_000]
/**
 * Of some hundred packages one or two can stop in the middle, and npm gives all of it up then after five minutes. It is begun again by itself, with what is here
 * already: so often at most, and sooner than npm would.
 */
const [TRIES, STOPS_AFTER] = [6, 90_000]
const LINE_FAILED = /^(?:E(?:IDLE|RESPONSE|CONNECTION|TRANSFER)TIMEOUT|ERR_SOCKET_TIMEOUT|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EPIPE|FETCH_ERROR|E5\d\d)$/

/** How it is started: `file` with `before` in front of its own words. `isOurs`: the server has installed it. @typedef {{ file: string, before: string[], isOurs: boolean }} Program */

/** @param {string} root the server's folder for agents @param {import('./kinds.mjs').Kind} def @returns {Program | null} */
export function findProgram(root, def) {
  // Each has a folder of its own. Those from before that lie in the one for all, and are used for as long as nobody puts in a newer one.
  for (const folder of [ownFolder(root, def), path.join(root, 'programs')]) {
    const ours = behind(path.join(folder, 'node_modules', def.package), def)
    if (ours) return { ...ours, isOurs: true }
  }
  const theirs = onPath(def)
  return theirs && { ...theirs, isOurs: false }
}

const ownFolder = (root, { kind }) => path.join(root, 'programs', kind)

/** The file that a package of npm names as its program, by where it really is: Node holds a program to places as they are, and not to links. */
function behind(folder, def) {
  try {
    const { bin } = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'))
    const file = path.join(folder, typeof bin === 'string' ? bin : bin[def.program])
    return existsSync(file) ? startedBy(realpathSync.native(file)) : null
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
    } else if (existsSync(path.join(folder, def.program))) return startedBy(realpathSync.native(path.join(folder, def.program)))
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
  for (const [name, text] of Object.entries(def.settings)) {
    mkdirSync(path.dirname(path.join(home, name)), OWN)
    writeFileSync(path.join(home, name), text, { mode: 0o600 })
  }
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
  const version = /\d+\.\d+\.\d+(?:-[\w.]+)?/.exec(stdout)?.[0]
  if (!version) throw new Error(`${def.name} 没有说自己是第几版`)
  return version
}

/** Whether a program of this version can be held. @param {string} version @param {import('./kinds.mjs').Kind} def */
export function isEnough(version, { least, isExact, version: ours }) {
  if (isExact) return version === ours
  const [have, need] = [version, least].map((one) => one.split('-')[0].split('.').map(Number))
  const at = have.findIndex((number, nth) => number !== need[nth])
  return at === -1 || have[at] > need[at]
}

/** Why an agent cannot run with the Node that this server runs with; '' where it can. @param {import('./kinds.mjs').Kind} def */
export function whyNotHere({ name, node }) {
  if (!node || node.isEnough(process.versions.node.split('.').map(Number))) return ''
  return `${name} 的程序要 Node ${node.words}，这台服务器上的是 ${process.versions.node}。请管服务器的人换好 Node，重启团队服务器，再来接。不换的话，别的 AI 照常能用`
}

/** npm comes with Node, and is started by Node as well. */
function npm() {
  const folder = path.dirname(process.execPath)
  const file = [path.join(folder, 'node_modules'), path.join(folder, '..', 'lib', 'node_modules')].map((modules) => path.join(modules, 'npm', 'bin', 'npm-cli.js')).find((one) => existsSync(one))
  if (!file) throw new Error('这台服务器的 Node 没有带 npm，装不了。请在服务器上装一个完整的 Node，或者先把它装好再来')
  return file
}

/** How much lies in a folder by now, in bytes; 0 where that cannot be said, as npm goes on writing there. */
async function sizeOf(folder) {
  const all = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => [])
  const sizes = await Promise.all(all.filter((one) => one.isFile()).map(({ parentPath, name }) => stat(path.join(parentPath, name)).then(({ size }) => size, () => 0)))
  return sizes.reduce((sum, size) => sum + size, 0)
}

/** On Windows whatever looks through new files holds on to them for a moment. */
async function moved(from, to) {
  for (let tries = 1; ; tries++) {
    try {
      return await rename(from, to)
    } catch (error) {
      if (!isWindows || tries === 60) throw error
      await sleep(500)
    }
  }
}

/**
 * Puts it into the server's own folder: this one version, which npm downloads, checks against what the registry says of it, and unpacks by itself, without any other program of the system.
 *
 * It is put together beside the place where it is to be, and goes there once it is whole: npm takes a part that it was ended in the middle of for one that is there. What was
 * downloaded stays until then, and the next time goes on from there, also after the server has started anew.
 * @param {AbortSignal} signal @param {(bytes: number) => void} onGot how much of it is here by now
 */
export async function installProgram(root, def, signal, onGot) {
  const by = npm()
  const [folder, downloads] = ['next', 'cache'].map((name) => path.join(root, 'programs', name))
  const env = { ...environmentOf(root, def), npm_config_cache: downloads, npm_config_update_notifier: 'false', npm_config_fetch_timeout: String(STOPS_AFTER) }
  const still = new AbortController()
  let [got, gotAt, isLooking, isOver] = [0, Date.now(), false, false]
  const looks = setInterval(async () => {
    if (isLooking) return
    isLooking = true
    const size = await sizeOf(downloads)
    isLooking = false
    if (isOver) return
    if (size > got) [got, gotAt] = [size, Date.now()]
    if (Date.now() - gotAt > WAITS_FOR_MORE) still.abort()
    else onGot(got)
  }, LOOKS_EVERY)
  const once = async () => {
    await forgetFolder(folder)
    mkdirSync(folder, OWN)
    await run(process.execPath, [by, 'install', '--prefix', folder, '--no-audit', '--no-fund', '--save-exact', `${def.package}@${def.version}`], { env, cwd: folder, windowsHide: true, maxBuffer: 16 * 1024 * 1024, signal: AbortSignal.any([signal, still.signal]) })
  }
  try {
    for (let tries = 1, isIn = false; !isIn; tries++) {
      try {
        await once()
        isIn = true
      } catch (error) {
        signal.throwIfAborted()
        const code = /npm (?:error|ERR!) code ([A-Z][\w-]{1,40})/.exec(String(error.stderr))?.[1] ?? ''
        if (!still.signal.aborted && tries < TRIES && LINE_FAILED.test(code)) continue
        throw Object.assign(new Error(`${whyNotIn(still.signal.aborted, code)}。已经下载的留着，再点“装上”接着装`), { inLog: howItEnded('npm', ['install'], error, code) })
      }
    }
  } finally {
    isOver = true
    clearInterval(looks)
  }
  if (!behind(path.join(folder, 'node_modules', def.package), def)) throw new Error('装完了，但没有找到能运行的程序')
  await forgetFolder(ownFolder(root, def))
  await moved(folder, ownFolder(root, def))
  await forgetFolder(downloads).catch(() => {})
}

function whyNotIn(isStuck, code) {
  if (isStuck) return `${WAITS_FOR_MORE / 60_000} 分钟没有新的东西下载下来，停下了。看看这台服务器连不连得上 npm`
  if (code === 'ENOSPC') return '没有装上：这台服务器的硬盘满了，先空出 2 GB'
  return `没有装上${code && `（npm 说 ${code}）`}：看看这台服务器连不连得上 npm`
}
