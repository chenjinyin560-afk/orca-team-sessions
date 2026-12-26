/**
 * Runs the host on a computer that Orca reaches over SSH, where the plugin itself cannot run.
 * The plugin starts it in a terminal there, with the command in `connect-command.mjs`. It starts itself once
 * more in the background, and says that the computer is connected when that one is, so the terminal can
 * close. `node main.mjs --stop` ends it.
 */
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { CONNECTED, DONE, FAILED, setTitle, STAYS } from './connect-titles.mjs'
import { Host } from './host.mjs'
import { ServerLink } from './link.mjs'
import { RELEASE } from './release.mjs'
import { Reports, watchUncaught } from './reports/reports.mjs'
import { agentVersions } from './reports/versions.mjs'
import { idsIn, otherNotes, readState, saveState } from './state-file.mjs'

const HOME = path.join(homedir(), '.orca-team-sessions')
const LOGIN = path.join(HOME, 'login.json')
const STATE = path.join(HOME, 'host.json')
/** Who runs here. Computers can share this folder, and older programs only know the first name. */
const PIDS = ['host.pid', `host-${hostname()}.pid`].map((name) => path.join(HOME, name))
const LOG = path.join(HOME, 'host.log')
/** What went wrong here and could not be told to the team's server yet. */
const REPORTS = path.join(HOME, 'reports-host.json')
/** Of the program in the background: what it writes into its log, the team's server hears of as well. @type {Reports | null} */
let reports = null
/** Together these take less than the plugin waits, so that it finds the reason in the terminal. */
const LOGIN_LIMIT = 10_000
const LIVE_LIMIT = 20_000

const { values } = parseArgs({
  options: {
    server: { type: 'string' }, place: { type: 'string' },
    background: { type: 'boolean' }, stop: { type: 'boolean' }
  }
})

try {
  mkdirSync(HOME, { recursive: true, mode: 0o700 })
  if (values.stop) stopRunning()
  else if (values.background) await serve()
  else {
    await connect(values)
    await sayLast(CONNECTED)
  }
} catch (error) {
  console.error(`团队会话：没有连上。${error.inFull ?? error.message}。处理好以后，回到 Orca 再点一次“连接”或“更新”。`)
  process.exitCode = 1
  await sayLast(`${FAILED}${error.message}`)
}

/** The plugin reads how it went in the title of the terminal, and needs a moment for that. */
async function sayLast(title) {
  if (!process.stdout.isTTY) return
  setTitle(title)
  await sleep(STAYS * 1_000)
}

async function connect({ server, place }) {
  const { TEAM_SESSIONS_CODE: code, TEAM_SESSIONS_ORCA: orca, ...env } = process.env
  if (!server || !code || !place) throw new Error('用法：TEAM_SESSIONS_CODE=<一次性连接码> node main.mjs --server <地址> --place <Orca 里这台电脑的编号>')
  const { hostId = null } = await readState(STATE, log)
  const about = { id: hostId, alsoHere: idsIn(await otherNotes(STATE, log)), name: hostname(), place }
  const { token } = await new ServerLink({ server }).call('POST', '/api/host-login', { code, ...about }, { timeout: LOGIN_LIMIT })
  const output = openSync(LOG, 'a', 0o600)
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--background'], { detached: true, stdio: ['ignore', output, output, 'ipc'], env })
  child.send({ server, token, place, ...(orca && { orca }) }, () => {}) // one that has ended already is noticed below
  const problem = await problemOf(child)
  child.unref()
  if (child.connected) child.disconnect()
  if (problem) {
    child.kill()
    // The panel shows the one, and the terminal here the other, with what an administrator has to know.
    const [message, inFull] = [problem.message, problem.inFull ?? problem.message].map((why) => `后台程序没能连上：${why}。请把这段话发给管理员`)
    throw Object.assign(new Error(message), { inFull })
  }
  console.log(`${DONE}，可以关掉这个终端了。`)
}

/** Waits until the program in the background is connected. @returns {Promise<{ message: string, inFull?: string } | null>} why, when it is not */
async function problemOf(child) {
  let latest = null
  let timer
  const problem = await new Promise((resolve) => {
    timer = setTimeout(() => resolve(latest ?? { message: `等了 ${LIVE_LIMIT / 1_000} 秒，和服务器的实时连接一直没有建立` }), LIVE_LIMIT)
    child.on('message', ({ connected, problem }) => {
      latest = problem ?? null
      if (connected) resolve(null)
    })
    child.on('disconnect', () => resolve(latest ?? { message: `它刚启动就退出了，记录在 ${LOG}` }))
  })
  clearTimeout(timer)
  return problem
}

/**
 * The program in the background. The one that connects this computer hands it the new login and waits
 * to hear how it goes; until it is connected, whatever ran here before keeps running.
 */
async function serve() {
  const isNew = Boolean(process.send)
  const login = isNew ? (await once(process, 'message'))[0] : await readState(LOGIN, log)
  if (!login.token) throw new Error('这台电脑还没有登录')
  const { server, token, place, orca = null } = login
  reports = new Reports({ where: 'program', place: place.startsWith('wsl') ? 'wsl' : 'ssh', file: REPORTS, versions: async () => ({ program: RELEASE, tools: await agentVersions() }) })
  reports.begin({ server, token })
  watchUncaught(reports, 'program.uncaught')
  const stop = new AbortController()
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => stop.abort())
  let told = Promise.resolve()
  const tell = (what) => {
    if (process.connected) told = new Promise((resolve) => process.send(what, resolve))
  }
  let failure = null
  let replacing = isNew ? null : replaceRunning()
  try {
    await new Host({ link: new ServerLink({ server, token, asked: reports.asked }), statePath: STATE, place, orca, log, knows: (names) => reports.knows(names) }).run(stop.signal, (message, inFull) => {
      if (message) return tell({ problem: { message, inFull } })
      replacing ??= replaceRunning(login).then(() => tell({ connected: true })).catch((error) => {
        failure = error
        stop.abort()
      })
    })
  } catch (error) {
    if (!stop.signal.aborted) failure = error
  }
  if (failure) {
    log(failure.stack, { what: '小程序停了', error: failure, code: 'program.uncaught' })
    tell({ problem: { message: failure.message, inFull: failure.inFull } })
  } else if (!stop.signal.aborted) {
    reports.end()
    log('这台电脑已从团队会话断开')
    if ((await readState(LOGIN, log)).token === token) rmSync(LOGIN) // and not a newer one
  }
  await told
  reports.stop()
  process.exit(failure ? 1 : 0)
}

/** From here on, this is the program that runs on this computer, with this login if it is a new one. */
async function replaceRunning(login) {
  if (login) await saveState(LOGIN, login)
  stopRunning()
  for (const file of PIDS) writeFileSync(file, String(process.pid), { mode: 0o600 })
}

/** Only ever stops a process that really is this program, and not itself: numbers are used again after a restart. */
function stopRunning() {
  for (const file of PIDS) {
    try {
      const pid = Number(readFileSync(file, 'utf8'))
      if (pid !== process.pid && commandOf(pid).includes(fileURLToPath(import.meta.url))) process.kill(pid, 'SIGTERM')
    } catch {
      // Nothing is running.
    }
  }
}

/** Not every Linux has `ps`. */
function commandOf(pid) {
  if (process.platform === 'linux') return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ')
  return execFileSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8' })
}

/** @param {string} line @param {import('./reports/reports.mjs').About} [about] */
function log(line, about) {
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`)
  } catch {
    // On a full disk the program can go on without it.
  }
  reports?.line(line, about)
}
