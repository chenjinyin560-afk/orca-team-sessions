/**
 * Which agent goes through the sessions on this server, and with what it signs in. An administrator sets that up once, in
 * the panel and without going to the server: chooses the agent, has it installed where it is not there, gives a key or signs in
 * with a link; and it only counts as connected once it has answered here and was seen to be held to its folder (`wall.mjs`).
 * Until then the one from before stays what it is: what is only being tried is nowhere but in memory, and a server that
 * starts anew in the middle of that goes on with the old one.
 *
 * What it signs in with is kept locked, as the secrets of the bots are, and is in no answer: not even the administrator who gave it sees it again.
 */
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { howItEnded } from '../../../host/command-failure.mjs'
import { now } from '../../clock.mjs'
import { createLock } from '../../feishu/bot/secrets.mjs'
import { Refusal } from '../../http.mjs'
import { KINDS, kindOf } from './kinds.mjs'
import { forgetFolder, homeOf, installProgram, isEnough, versionOf } from './program.mjs'
import { createProgramsHere } from './programs-here.mjs'
import { createReady } from './ready.mjs'
import { LINK_FOR, signIn } from './sign-in.mjs'
import { tryWall } from './wall.mjs'

/** @typedef {import('./ready.mjs').Ready} Ready */
/** @typedef {{ kind: string, way: string, locked: string, state: 'untried' | 'ok' | 'failed', why: string, version: string, triedAt: number | null, by: string }} Connected */

/**
 * What of an error may stand in the server's log. What a program printed goes nowhere: it can have in it what it has read, or a
 * key. `code`: in one word of the program's own, where it was the agent that said why.
 */
export const inLog = (error) => error.inLog ?? (error.cmd === undefined ? error.syscall ? `${error.syscall}：${error.code}` : error.message : howItEnded('程序', [], error))
const withCode = (message, code) => Object.assign(new Error(message), code && { inLog: code })

/**
 * @param {{ tables: import('../tables.mjs').Tables, root: string | null, log: (line: string) => void, changed: (about: string) => void, isRunning: () => boolean, noteSpent: (kind: string, spent: object, userId: string) => void,
 *   whyNotPay: (def: import('./kinds.mjs').Kind, isPlan: boolean) => string }} parts
 *   `root`: the server's folder for agents; null: it keeps nothing on a disk, and has none. `whyNotPay`: nothing that costs is begun then; '' while it may be
 */
export function createConnection({ tables, root, log, changed, isRunning, noteSpent, whyNotPay }) {
  const lock = root && createLock(path.join(root, 'key'))
  /** What goes on now, for administrators. @type {{ what: 'installing' | 'signing' | 'trying', kind: string, link?: string, code?: string, until?: number, stop?: () => void } | null} */
  let busy = null
  /** It ends what goes on, with the server; and what goes on then. */
  const closing = new AbortController()
  let goesOn = Promise.resolve()
  const programs = createProgramsHere({ root, changed })
  /** Why the last thing that was begun came to nothing, where it is not said by the connection itself. */
  let failed = ''

  /** @returns {Connected | null} */
  function row() {
    const found = tables.get('SELECT json FROM knowledge_agent')
    return found ? JSON.parse(found.json) : null
  }
  const put = (/** @type {Connected} */ to) => void tables.run('INSERT INTO knowledge_agent (only, json) VALUES (1, ?) ON CONFLICT (only) DO UPDATE SET json = excluded.json', JSON.stringify(to))

  const { programOf, open } = createReady({ root, lock, log, row, put })

  // ----- what is shown -----

  /** For everybody: whether there is one, and which. */
  function shown() {
    const at = row()
    const def = kindOf(at?.kind)
    return at && { kind: at.kind, name: def?.name ?? at.kind, state: at.state, unit: def?.unit ?? 'dollars', isPlan: def?.ways.find(({ id }) => id === at.way)?.isPlan === true, byId: at.by, at: at.triedAt }
  }

  function forAdmins() {
    const at = row()
    const { stop: _, ...going } = busy ?? {}
    return {
      hasRoom: root !== null, busy: busy && going, failed,
      now: at && { way: at.way, why: at.why, version: at.version, triedAt: at.triedAt },
      kinds: programs.list()
    }
  }

  // ----- what administrators do -----

  function requireAdmin(user) {
    if (!user.isAdmin) throw new Refusal(403, 'forbidden', '只有管理员能给团队服务器接 AI')
    if (!root) throw new Refusal(409, 'no_room', '这台服务器没有存东西的文件夹，接不了 AI')
  }

  function requireIdle(user) {
    requireAdmin(user)
    mkdirSync(root, { recursive: true, mode: 0o700 })
    if (busy) throw new Refusal(409, 'busy', '正在弄，等这一步完了再来')
    if (isRunning()) throw new Refusal(409, 'busy', '正在整理。等它完了，或者先停下它')
  }

  function requirePaid(def, way) {
    const why = whyNotPay(def, way?.isPlan === true)
    if (why) throw new Refusal(409, 'spent', why)
  }

  /** Does something that takes a while, one at a time; the page hears of it when that is over. */
  function begin(what, def, work) {
    busy = { what, kind: def.kind }
    failed = ''
    changed('ai')
    goesOn = work().catch((error) => {
      failed = error.message
      log(`给服务器接 ${def.name}：${inLog(error)}`)
    }).finally(() => {
      busy = null
      if (!closing.signal.aborted) changed('ai')
    })
  }

  function defOf(kind) {
    const def = kindOf(kind)
    if (!def) throw new Refusal(400, 'bad_input', '没有这种 AI')
    return def
  }

  function install(user, kind) {
    requireIdle(user)
    const def = defOf(kind)
    begin('installing', def, async () => {
      await installProgram(root, def, closing.signal)
      await programs.look(def)
    })
  }

  /** @param {{ kind: string, way: string, secret?: string }} asked */
  function connect(user, { kind, way: wayId, secret }) {
    requireIdle(user)
    const def = defOf(kind)
    const way = def.ways.find(({ id }) => id === wayId)
    if (!way) throw new Refusal(400, 'bad_input', '没有这种登录办法')
    requirePaid(def, way)
    /** Where there is one that works, that stays until the new one has passed. */
    const tryNew = async (login) => {
      const at = { kind, way: way.id, locked: lock.lock(login), state: 'untried', why: '', version: '', triedAt: null, by: user.id }
      const before = row()
      if (before?.state === 'ok') return tryNow(at, user.id).catch((error) => { throw withCode(`${error.message}。照旧用原来的 ${kindOf(before.kind)?.name}`, inLog(error)) })
      put(at)
      return tryNow(at, user.id)
    }
    if (!way.env) return begin('signing', def, async () => {
      const program = programOf(def)
      const login = await signIn({ root, def, program, onStop: (stop) => { busy = { ...busy, until: now() + LINK_FOR, stop } }, onLink: (link, code) => {
        busy = { ...busy, link, code }
        changed('ai')
      } })
      requirePaid(def, way) // that can have taken a while
      busy = { what: 'trying', kind }
      changed('ai')
      await tryNew(login)
    })
    const said = String(secret ?? '').trim()
    if (!way.looks.test(said)) throw new Refusal(400, 'bad_input', `这不像${way.name}：应该是 ${way.hint} 这样开头的一整串，中间没有空格`)
    begin('trying', def, () => tryNew(said))
  }

  function retry(user) {
    requireIdle(user)
    const at = row()
    const def = kindOf(at?.kind)
    if (!def) throw new Refusal(409, 'no_agent', '还没有接上')
    requirePaid(def, def.ways.find(({ id }) => id === at.way))
    begin('trying', def, () => tryNow(at, user.id))
  }

  function disconnect(user) {
    requireIdle(user)
    tables.run('DELETE FROM knowledge_agent')
    for (const def of KINDS) void forgetFolder(homeOf(root, def)).catch(() => {})
    changed('ai')
  }

  // ----- whether it is held, and being used -----

  /**
   * Throws when it does not pass. One that took the place of nothing is noted down with why; one that would take the place of another is
   * forgotten then.
   * @param {Connected} at @param {string} userId whose doing it is @param {AbortSignal} [signal] nobody waits for it any more: nothing has come of it then, neither one way nor the other
   */
  async function tryNow(at, userId, signal = closing.signal) {
    const isOther = row()?.state === 'ok' && row().locked !== at.locked
    const ready = open(at)
    let [why, version, code] = ['', '', '']
    try {
      version = await versionOf(root, ready.def, ready.program, signal)
      if (!isEnough(version, ready.def.least)) why = `服务器上的 ${ready.def.name} 是 ${version}，太旧了，管不住它，要 ${ready.def.least} 以上。点“装上”，会在服务器自己的文件夹里装一份新的`
      else {
        const tried = await tryWall({ root, ready, signal, log })
        why = tried.why
        code = tried.code ?? ''
        if (tried.spent) noteSpent(ready.def.kind, tried.spent, userId)
      }
    } catch (error) {
      // What the system says of a file has the place of it in it, and what it says of a program all that this printed.
      log(`试整理用的 AI：${inLog(error)}`)
      why = error.syscall || error.cmd !== undefined ? '服务器上出了别的错，原因在服务器的日志里' : error.message
    } finally {
      await ready.done()
    }
    signal.throwIfAborted()
    if (!why || !isOther) put({ ...at, state: why ? 'failed' : 'ok', why, version, triedAt: now() })
    log(`整理用的 AI：${ready.def.name} ${version}，${why ? code || why : '试过了，出不了给它的文件夹'}`)
    if (why) throw withCode(why, code)
    changed('')
  }

  /** Before each run: a program that is another one than was tried is tried first. Throws when it is not held any more. @param {AbortSignal} signal */
  async function prove(signal) {
    const at = row()
    const def = kindOf(at?.kind)
    if (!at || !def || at.state !== 'ok') throw new Error('还没有给团队服务器接上 AI')
    if (await versionOf(root, def, programOf(def), signal) !== at.version) await tryNow(at, at.by, signal)
  }

  /** With the server. It is done once nothing of it is there any more. */
  function stop() {
    closing.abort(new Error('团队服务器停了'))
    busy?.stop?.()
    return goesOn
  }

  return { shown, forAdmins, connect, retry, install, disconnect, isReady: () => row()?.state === 'ok', kind: () => kindOf(row()?.kind), open, prove, isBusy: () => busy !== null, stop }
}
