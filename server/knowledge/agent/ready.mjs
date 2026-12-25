/** An agent made ready to be started on this server: its program, an environment with nothing in it but what it needs, and what it signs in with. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Refusal } from '../../http.mjs'
import { kindOf } from './kinds.mjs'
import { environmentOf, findProgram, forgetFolder, homeOf, whyNotHere } from './program.mjs'

/** All that an agent is started with. `done`: it is not needed any more, and what it left in its folder goes. @typedef {{ def: import('./kinds.mjs').Kind, program: import('./program.mjs').Program, env: Record<string, string>, secret: string, done(): Promise<void> }} Ready */
/** @typedef {import('./connection.mjs').Connected} Connected */

/** @param {{ root: string | null, lock: ReturnType<typeof import('../../feishu/bot/secrets.mjs').createLock> | null, log: (line: string) => void, row: () => Connected | null, put: (to: Connected) => void }} parts `row`, `put`: the one that counts, as it is noted down */
export function createReady({ root, lock, log, row, put }) {
  function programOf(def) {
    if (whyNotHere(def)) throw new Refusal(409, 'other_node', whyNotHere(def))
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

  /** @param {Connected | null} [at] the one that is being tried, else the one that counts @returns {Ready} throws when it cannot be used, in words for people */
  function open(at = row()) {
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
        if (renewed !== secret) {
          const locked = lock.lock(renewed)
          if (row()?.locked === at.locked) put({ ...row(), locked })
          at.locked = locked
        }
        await forgetFolder(homeOf(root, def)).catch((error) => log(`整理的 AI 的文件夹没有删干净：${error.message}`))
      }
    }
  }

  return { programOf, open }
}
