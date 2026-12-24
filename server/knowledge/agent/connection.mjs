/**
 * Which agent goes through the sessions on this server, and with what it signs in. An administrator sets that up once, in
 * the panel and without going to the server: chooses the agent, has it installed where it is not there, gives a key or signs in
 * with a link; and it only counts as connected once it has answered here and was seen to be held to its folder (`wall.mjs`).
 *
 * What it signs in with is kept locked, as the secrets of the bots are, and is in no answer: not even the administrator who gave it sees it again.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { now } from '../../clock.mjs'
import { createLock } from '../../feishu/bot/secrets.mjs'
import { Refusal } from '../../http.mjs'
import { KINDS, kindOf } from './kinds.mjs'
import { environmentOf, findProgram, forgetFolder, homeOf, installProgram, isEnough, versionOf } from './program.mjs'
import { createProgramsHere } from './programs-here.mjs'
import { LINK_FOR, signIn } from './sign-in.mjs'
import { tryWall } from './wall.mjs'

/** All that an agent is started with. `done`: it is not needed any more, and what it left in its folder goes. @typedef {{ def: import('./kinds.mjs').Kind, program: import('./program.mjs').Program, env: Record<string, string>, secret: string, done(): Promise<void> }} Ready */
/** @typedef {{ kind: string, way: string, locked: string, state: 'untried' | 'ok' | 'failed', why: string, version: string, triedAt: number | null, by: string }} Connected */

/**
 * @param {{ tables: import('../tables.mjs').Tables, root: string | null, log: (line: string) => void, changed: (about: string) => void, isRunning: () => boolean, noteSpent: (kind: string, spent: object, userId: string) => void }} parts
 *   `root`: the server's folder for agents; null: it keeps nothing on a disk, and has none
 */
export function createConnection({ tables, root, log, changed, isRunning, noteSpent }) {
  const lock = root && createLock(path.join(root, 'key'))
  /** What goes on now, for administrators. @type {{ what: 'installing' | 'signing' | 'trying', kind: string, link?: string, code?: string, until?: number, stop?: () => void } | null} */
  let busy = null
  const programs = createProgramsHere({ root, changed })
  /** Why the last thing that was begun came to nothing, where it is not said by the connection itself. */
  let failed = ''

  /** @returns {Connected | null} */
  function row() {
    const found = tables.get('SELECT json FROM knowledge_agent')
    return found ? JSON.parse(found.json) : null
  }
  const put = (/** @type {Connected} */ to) => void tables.run('INSERT INTO knowledge_agent (only, json) VALUES (1, ?) ON CONFLICT (only) DO UPDATE SET json = excluded.json', JSON.stringify(to))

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

  /** Does something that takes a while, one at a time; the page hears of it when that is over. */
  function begin(what, def, work) {
    busy = { what, kind: def.kind }
    failed = ''
    changed('ai')
    void work().catch((error) => {
      failed = error.message
      log(`给服务器接 ${def.name}：${error.message}`)
    }).finally(() => {
      busy = null
      changed('ai')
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
      await installProgram(root, def)
      await programs.look(def)
    })
  }

  /** @param {{ kind: string, way: string, secret?: string }} asked */
  function connect(user, { kind, way: wayId, secret }) {
    requireIdle(user)
    const def = defOf(kind)
    const way = def.ways.find(({ id }) => id === wayId)
    if (!way) throw new Refusal(400, 'bad_input', '没有这种登录办法')
    const at = { kind, way: way.id, state: 'untried', why: '', version: '', triedAt: null, by: user.id }
    const before = row()
    /** Until the new one has passed, the one from before is what counts; and it does again when the new one has not. */
    const tryNew = () => tryNow(user.id).catch((error) => {
      if (before?.state !== 'ok') throw error
      put(before)
      throw new Error(`${error.message}。照旧用原来的 ${kindOf(before.kind)?.name}`)
    })
    if (!way.env) return begin('signing', def, async () => {
      const program = programOf(def)
      const login = await signIn({ root, def, program, onStop: (stop) => { busy = { ...busy, until: now() + LINK_FOR, stop } }, onLink: (link, code) => {
        busy = { ...busy, link, code }
        changed('ai')
      } })
      put({ ...at, locked: lock.lock(login) })
      busy = { what: 'trying', kind }
      changed('ai')
      await tryNew()
    })
    const said = String(secret ?? '').trim()
    if (!way.looks.test(said)) throw new Refusal(400, 'bad_input', `这不像${way.name}：应该是 ${way.hint} 这样开头的一整串，中间没有空格`)
    put({ ...at, locked: lock.lock(said) })
    begin('trying', def, tryNew)
  }

  function retry(user) {
    requireIdle(user)
    const def = kindOf(row()?.kind)
    if (!def) throw new Refusal(409, 'no_agent', '还没有接上')
    begin('trying', def, () => tryNow(user.id))
  }

  function disconnect(user) {
    requireIdle(user)
    tables.run('DELETE FROM knowledge_agent')
    for (const def of KINDS) void forgetFolder(homeOf(root, def)).catch(() => {})
    changed('ai')
  }

  // ----- whether it is held, and being used -----

  function programOf(def) {
    const program = findProgram(root, def)
    if (!program) throw new Refusal(409, 'no_program', `服务器上还没有 ${def.name} 的程序。先点“装上”`)
    return program
  }

  /** null as well where the key is there and is none: whose file that is, only the log says. */
  function unlocked(locked) {
    try {
      return lock.unlock(locked)
    } catch (error) {
      log(error.message)
      return null
    }
  }

  /** @returns {Ready} throws when it cannot be used, in words for people */
  function open() {
    const at = row()
    const def = kindOf(at?.kind)
    if (!at || !def) throw new Refusal(409, 'no_agent', '还没有给团队服务器接上 AI')
    const program = programOf(def)
    const secret = unlocked(at.locked)
    if (secret === null) throw new Refusal(409, 'no_key', '存着的登录读不出来了，请管理员重新接一次')
    const way = def.ways.find(({ id }) => id === at.way)
    const env = environmentOf(root, def, way?.env ? { [way.env]: secret } : {})
    const file = way?.env || !def.login ? null : path.join(homeOf(root, def), def.login)
    if (file) writeFileSync(file, secret, { mode: 0o600 })
    return {
      def, program, env, secret,
      async done() {
        // It renews its login by itself, and the one from before is worth nothing then.
        const renewed = file && existsSync(file) ? readFileSync(file, 'utf8') : secret
        if (renewed !== secret && row()?.locked === at.locked) put({ ...row(), locked: lock.lock(renewed) })
        await forgetFolder(homeOf(root, def)).catch((error) => log(`整理的 AI 的文件夹没有删干净：${error.message}`))
      }
    }
  }

  async function tryNow(userId) {
    const ready = open()
    let [why, version] = ['', '']
    try {
      version = await versionOf(root, ready.def, ready.program)
      if (!isEnough(version, ready.def.least)) why = `服务器上的 ${ready.def.name} 是 ${version}，太旧了，管不住它，要 ${ready.def.least} 以上。点“装上”，会在服务器自己的文件夹里装一份新的`
      else {
        const tried = await tryWall({ root, ready, log })
        why = tried.why
        if (tried.spent) noteSpent(ready.def.kind, tried.spent, userId)
      }
    } catch (error) {
      // What the system says of a file has the place of it in it.
      log(`试整理用的 AI：${error.message}`)
      why = error.syscall ? '服务器上出了别的错，原因在服务器的日志里' : error.message
    } finally {
      await ready.done()
    }
    put({ ...row(), state: why ? 'failed' : 'ok', why, version, triedAt: now() })
    log(`整理用的 AI：${ready.def.name} ${version}，${why || '试过了，出不了给它的文件夹'}`)
    if (why) throw new Error(why)
    changed('')
  }

  /** Before each run: a program that is another one than was tried is tried first. Throws when it is not held any more. */
  async function prove() {
    const at = row()
    const def = kindOf(at?.kind)
    if (!at || !def || at.state !== 'ok') throw new Error('还没有给团队服务器接上 AI')
    if (await versionOf(root, def, programOf(def)) !== at.version) await tryNow(at.by)
  }

  return { shown, forAdmins, connect, retry, install, disconnect, isReady: () => row()?.state === 'ok', kind: () => kindOf(row()?.kind), open, prove, isBusy: () => busy !== null, stop: () => busy?.stop?.() }
}
