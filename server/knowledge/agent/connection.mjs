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
import { now } from '../../clock.mjs'
import { createLock } from '../../feishu/bot/secrets.mjs'
import { Refusal } from '../../http.mjs'
import { createDoing } from './doing.mjs'
import { KINDS, kindOf } from './kinds.mjs'
import { forgetFolder, homeOf, inLog, installProgram, isEnough, versionOf, whyNotHere } from './program.mjs'
import { createProgramsHere } from './programs-here.mjs'
import { createReady } from './ready.mjs'
import { LINK_FOR, signIn } from './sign-in.mjs'
import { tryWall } from './wall.mjs'

/** @typedef {import('./ready.mjs').Ready} Ready */
/** @typedef {{ kind: string, way: string, locked: string, state: 'untried' | 'ok' | 'failed', why: string, version: string, triedAt: number | null, by: string }} Connected */

const withCode = (message, code) => Object.assign(new Error(message), code && { inLog: code })

/**
 * @param {{ tables: import('../tables.mjs').Tables, root: string | null, log: (line: string) => void, changed: (about: string) => void, isRunning: () => boolean,
 *   setAside: (def: import('./kinds.mjs').Kind, isPlan: boolean, userId: string) => { limit: number, settle(spent: object | null): void } }} parts
 *   `root`: the server's folder for agents; null: it keeps nothing on a disk, and has none. `setAside`: what a try may cost, counted already; throws where there is not enough for one
 */
export function createConnection({ tables, root, log, changed, isRunning, setAside }) {
  const lock = root && createLock(path.join(root, 'key'))
  /** It ends what goes on, with the server; and what goes on then. */
  const closing = new AbortController()
  const programs = createProgramsHere({ root, changed })
  const doing = createDoing({ log, changed, signal: closing.signal })
  const { begin } = doing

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
    return {
      hasRoom: root !== null, busy: doing.shown(), failed: doing.failed(),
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
    if (doing.isBusy()) throw new Refusal(409, 'busy', '正在弄，等这一步完了再来')
    if (isRunning()) throw new Refusal(409, 'busy', '正在整理。等它完了，或者先停下它')
  }

  /** What a try may cost is there before anything is begun: whoever presses hears at once when it is not. */
  const paidFor = (def, wayId, userId) => setAside(def, def.ways.find(({ id }) => id === wayId)?.isPlan === true, userId)

  function defOf(kind) {
    const def = kindOf(kind)
    if (!def) throw new Refusal(400, 'bad_input', '没有这种 AI')
    return def
  }

  function install(user, kind) {
    requireIdle(user)
    const def = defOf(kind)
    if (whyNotHere(def)) throw new Refusal(409, 'other_node', whyNotHere(def))
    begin('installing', def, async () => {
      const begun = Date.now()
      await installProgram(root, def, closing.signal, (bytes) => {
        const [megabytes, minutes] = [Math.floor(bytes / 1_000_000), Math.floor((Date.now() - begun) / 60_000)]
        const told = doing.shown()
        if (megabytes !== told?.megabytes || minutes !== told?.minutes) doing.goesOn({ megabytes, minutes })
      })
      await programs.look(def)
    })
  }

  /** @param {{ kind: string, way: string, secret?: string }} asked */
  function connect(user, { kind, way: wayId, secret }) {
    requireIdle(user)
    const def = defOf(kind)
    const way = def.ways.find(({ id }) => id === wayId)
    if (!way) throw new Refusal(400, 'bad_input', '没有这种登录办法')
    const said = String(secret ?? '').trim()
    if (way.env && !way.looks.test(said)) throw new Refusal(400, 'bad_input', `这不像${way.name}：应该是 ${way.hint} 这样开头的一整串，中间没有空格`)
    const paid = paidFor(def, way.id, user.id)
    /** Where there is one that works, that stays until the new one has passed. @param {string} locked */
    const tryNew = async (locked) => {
      const at = { kind, way: way.id, locked, state: 'untried', why: '', version: '', triedAt: null, by: user.id }
      const before = row()
      if (before?.state === 'ok') return tryNow(at, paid).catch((error) => { throw withCode(`${error.message}。照旧用原来的 ${kindOf(before.kind)?.name}`, inLog(error)) })
      put(at)
      return tryNow(at, paid)
    }
    /** What cannot even be tried has cost nothing. @template T @param {() => T | Promise<T>} work */
    const orNothing = async (work) => {
      try {
        return await work()
      } catch (error) {
        paid.settle(null)
        throw error
      }
    }
    if (way.env) return begin('trying', def, async () => tryNew(await orNothing(() => lock.lock(said))))
    begin('signing', def, async () => {
      const locked = await orNothing(async () => {
        const login = await signIn({ root, def, program: programOf(def), onStop: (stop) => doing.goesOn({ until: now() + LINK_FOR, stop }), onLink: (link, code) => doing.goesOn({ link, code }) })
        return lock.lock(login)
      })
      doing.goesOn({ what: 'trying', link: undefined, code: undefined, until: undefined, stop: undefined })
      await tryNew(locked)
    })
  }

  /** Somebody signs in with the wrong account, or not at all: the link counts no more, and nothing has failed. What was connected before stays. */
  function cancel(user) {
    requireAdmin(user)
    if (!doing.callOff()) throw new Refusal(409, 'too_late', '现在没有在等登录')
  }

  function retry(user) {
    requireIdle(user)
    const at = row()
    const def = kindOf(at?.kind)
    if (!def) throw new Refusal(409, 'no_agent', '还没有接上')
    const paid = paidFor(def, at.way, user.id)
    begin('trying', def, () => tryNow(at, paid))
  }

  function disconnect(user) {
    requireIdle(user)
    tables.run('DELETE FROM knowledge_agent')
    for (const def of KINDS) void forgetFolder(homeOf(root, def)).catch((error) => log(`断开以后，AI 的文件夹没有删干净：${inLog(error)}`))
    changed('ai')
  }

  // ----- whether it is held, and being used -----

  /**
   * Throws when it does not pass. One that took the place of nothing is noted down with why; one that would take the place of another is
   * forgotten then.
   * @param {Connected} at @param {ReturnType<typeof setAside>} paid what it may cost @param {AbortSignal} [signal] nobody waits for it any more: nothing has come of it then, neither one way nor the other
   */
  async function tryNow(at, paid, signal = closing.signal) {
    const isOther = row()?.state === 'ok' && row().locked !== at.locked
    let [why, version, code, ready, spent] = ['', '', '', null, null]
    try {
      ready = open(at)
      version = await versionOf(root, ready.def, ready.program, signal)
      if (!isEnough(version, ready.def)) why = `服务器上的 ${ready.def.name} 是 ${version}，${ready.def.isExact ? `没有试过管不管得住，要正好是 ${ready.def.version}` : `太旧了，管不住它，要 ${ready.def.least} 以上`}。点“装上”，会在服务器自己的文件夹里装一份`
      else {
        const tried = await tryWall({ root, ready, limit: paid.limit, signal, log })
        why = tried.why
        code = tried.code ?? ''
        spent = tried.spent
      }
    } catch (error) {
      // What the system says of a file has the place of it in it, and what it says of a program all that this printed.
      log(`试整理用的 AI：${inLog(error)}`)
      why = error.syscall || error.cmd !== undefined ? '服务器上出了别的错，原因在服务器的日志里' : error.message
    } finally {
      paid.settle(spent)
      await ready?.done()
    }
    signal.throwIfAborted()
    if (!why || !isOther) put({ ...at, state: why ? 'failed' : 'ok', why, version, triedAt: now() })
    log(`整理用的 AI：${kindOf(at.kind)?.name} ${version}，${why ? code || why : '试过了，出不了给它的文件夹'}`)
    if (why) throw withCode(why, code)
    changed('')
  }

  /** Before each run: a program that is another one than was tried is tried first. Throws when it is not held any more. @param {AbortSignal} signal */
  async function prove(signal) {
    const at = row()
    const def = kindOf(at?.kind)
    if (!at || !def || at.state !== 'ok') throw new Error('还没有给团队服务器接上 AI')
    if (await versionOf(root, def, programOf(def), signal) !== at.version) await tryNow(at, paidFor(def, at.way, at.by), signal)
  }

  /** With the server. It is done once nothing of it is there any more. */
  function stop() {
    closing.abort(new Error('团队服务器停了'))
    doing.callOff()
    return doing.over()
  }

  return { shown, forAdmins, connect, retry, cancel, install, disconnect, isReady: () => row()?.state === 'ok', kind: () => kindOf(row()?.kind), open, prove, isBusy: doing.isBusy, stop }
}
