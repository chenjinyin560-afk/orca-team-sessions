/**
 * For tests with several computers of one person: each has a home folder of its own and the real program running there, all
 * with one team server. The programs are connected with the command that a real computer gets. Call it once, at the top of a
 * test file.
 */
import { execFile, spawn } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { connectCommand } from '../host/connect-command.mjs'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'

const run = promisify(execFile)

export async function until(check, limit = 15_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(100)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen within ${limit} ms: ${check}`)
}

export function computersOfOne() {
  const app = createApp({ store: new Store(':memory:'), setupCode: 'setup', log: console.error })
  const computers = []
  const all = { root: '', server: '', ann: null, bob: null, computer }

  before(async () => {
    all.root = await mkdtemp(path.join(tmpdir(), 'team-computers-'))
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    all.server = `http://127.0.0.1:${app.server.address().port}`
    const join = async (name, code) => new ServerLink({ server: all.server, token: (await new ServerLink({ server: all.server }).call('POST', '/api/join', { name, code })).token })
    all.ann = await join('安', 'setup')
    all.bob = await join('博', (await all.ann.call('POST', '/api/invites')).code)
  })
  after(async () => {
    await Promise.allSettled(computers.map(({ program }) => program('--stop')))
    for (const { again } of computers) again?.kill()
    await app.stop()
    await rm(all.root, { recursive: true, force: true })
  })
  return all

  /** One of 安's, connected; `name` is what it goes by in Orca, over SSH. Its project is in the same folder on each. */
  async function computer(name) {
    const home = path.join(all.root, name)
    const cwd = path.join(home, 'web')
    const env = { HOME: home, PATH: process.env.PATH }
    const notes = path.join(home, '.orca-team-sessions', 'host.json')
    await mkdir(path.join(home, '.claude', 'projects', '-web'), { recursive: true })
    await run('git', ['init', '--quiet', '-b', 'main', cwd], { env })
    await run('git', ['-C', cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/web.git'], { env })
    const isOnline = async () => (await all.ann.call('GET', '/api/hosts')).find(({ place, online }) => place === `ssh:${name}` && online)?.id
    const one = {
      name, home, cwd, env, hostId: '', again: null,
      program: (...args) => run(process.execPath, [path.join(home, '.orca-team-sessions', 'host', 'main.mjs'), ...args], { env }),
      ask: async (method, params) => (await all.ann.call('POST', `/api/hosts/${one.hostId}/call`, { method, params })).value,
      share: (sessionId, access = { visibility: 'team', role: 'view', grants: [] }) => one.ask('share', { sessionId, access }),
      sessionFile: (id) => path.join(home, '.claude', 'projects', '-web', `${id}.jsonl`),
      write: (id, ...lines) => appendFile(one.sessionFile(id), lines.map((line) => `${JSON.stringify(line)}\n`).join('')),
      env_: (text) => writeFile(path.join(cwd, '.env'), text),
      noted: async () => JSON.parse(await readFile(notes, 'utf8')),
      /** Stops the program, does `change` with what it had noted, and starts it again. */
      async restart(change = async () => {}) {
        await one.program('--stop')
        await until(async () => !(await isOnline()))
        const state = await one.noted()
        await change(state)
        await writeFile(notes, JSON.stringify(state))
        one.again = spawn(process.execPath, [path.join(home, '.orca-team-sessions', 'host', 'main.mjs'), '--background'], { env, stdio: 'ignore' })
        await until(isOnline)
      }
    }
    const { code } = await all.ann.call('POST', '/api/host-codes')
    await run('sh', ['-c', connectCommand(all.server, code, `ssh:${name}`)], { env })
    one.hostId = await until(isOnline)
    computers.push(one)
    return one
  }
}

/** Something that was said in a session of Claude's, as a line of its file. `from`: the session and the line that it was copied from when the chat was rewound. */
export const said = (sessionId, uuid, parentUuid, words, { cwd, at = new Date(), from } = {}) => ({
  type: 'user', uuid, parentUuid, isSidechain: false, timestamp: at.toISOString(), cwd, sessionId, version: '2.1.354', message: { role: 'user', content: words }, ...(from && { forkedFrom: from })
})
