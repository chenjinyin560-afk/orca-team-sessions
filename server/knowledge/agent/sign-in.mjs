/** An agent's program signs in by itself, with an account of the team: it says a link and a code, and ends once somebody has agreed there. */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { environmentOf, homeOf } from './program.mjs'

/** How long a link is good for. */
export const LINK_FOR = 15 * 60_000

/**
 * @param {{ root: string, def: import('./kinds.mjs').Kind, program: import('./program.mjs').Program, onStop: (stop: () => void) => void, onLink: (link: string, code: string) => void }} what `onStop`: is given by what it is called off
 * @returns {Promise<string>} what the program keeps of the login
 */
export async function signIn({ root, def, program, onStop, onLink }) {
  const file = path.join(homeOf(root, def), def.login)
  const child = spawn(program.file, [...program.before, ...def.signIn], { env: environmentOf(root, def), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const limit = setTimeout(() => child.kill(), LINK_FOR)
  onStop(() => child.kill())
  let [said, isTold] = ['', false]
  const hear = (piece) => {
    said = `${said}${piece}`.replace(/\x1b\[[0-9;]*m/g, '').slice(-4_000)
    const [link, code] = [/https:\/\/[^\s"']+/.exec(said)?.[0], /\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b/.exec(said)?.[0]]
    if (isTold || !link || !code) return
    isTold = true
    onLink(link, code)
  }
  child.stdout.setEncoding('utf8').on('data', hear)
  child.stderr.setEncoding('utf8').on('data', hear)
  const isDone = await new Promise((resolve) => child.on('error', () => resolve(false)).on('close', (code) => resolve(code === 0)))
  clearTimeout(limit)
  if (!isDone || !existsSync(file)) throw new Error('没有登录上：链接过期了，或者没有点同意。再点一次就有新的链接')
  const login = readFileSync(file, 'utf8')
  rmSync(file, { force: true })
  return login
}
