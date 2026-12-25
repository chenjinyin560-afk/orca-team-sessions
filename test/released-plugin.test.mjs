/**
 * The team server is updated first, and people keep the plugin they have for a while: the released plugin has to work
 * with this server. Its worker is the real one, from the code in Git, with the program for this computer that came
 * with it; only Orca is a stand-in. The server is the one here.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'
import { needsOlder as options, OLDER as RELEASED } from './released.mjs'
import { startClaude } from './stand-ins.mjs'

const run = promisify(execFile)
const HERE = fileURLToPath(new URL('..', import.meta.url))
const SESSION = '11111111-2222-4333-8444-555555555555'
const root = await mkdtemp(path.join(tmpdir(), 'team-sessions-released-plugin-'))
const home = process.env.HOME
after(async () => {
  process.env.HOME = home
  await rm(root, { recursive: true, force: true })
})

// The plugin's files name each other without `.ts`, as Orca reads them.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (error) {
      if (!specifier.startsWith('.') || !context.parentURL?.endsWith('.ts')) throw error
      return next(`${specifier}.ts`, context)
    }
  }
})

async function until(check, limit = 15_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(50)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

/** Orca, as far as that worker uses it: `results` are what it answers, or what it does when it is asked. `ask` is what its panel does; `asked` is what the worker wanted of Orca. */
function orcaWith(results) {
  const [answers, kept, asked] = [new Map(), new Map(), []]
  return {
    asked,
    ask: (name, input) => answers.get(name)(input),
    api: {
      log: () => {},
      panels: { handle: (name, answer) => void answers.set(name, answer), post: () => {} },
      host: {
        call: async (name, input) => {
          asked.push([name, input])
          return typeof results[name] === 'function' ? results[name](input) : results[name] ?? {}
        }
      },
      storage: { get: async (key) => kept.get(key) ?? null, set: async (key, value) => void kept.set(key, value), delete: async (key) => void kept.delete(key) }
    }
  }
}

test(`the worker of the released plugin (${RELEASED}) joins this server, connects this computer, shares a session, opens it for a colleague’s message and takes it back, reads a colleague’s and goes on with it`, options, async () => {
  const released = path.join(root, 'released')
  await mkdir(released)
  await run('git', ['-C', HERE, 'archive', '--format=tar', '-o', `${released}.tar`, RELEASED, 'host', 'src', 'package.json'])
  await run('tar', ['-xf', `${released}.tar`, '-C', released])
  const web = path.join(root, 'ann', 'web')
  const folder = path.join(root, 'ann', '.claude', 'projects', web.replace(/[^a-zA-Z0-9]/g, '-'))
  for (const one of [path.join(root, 'ann', '.claude', 'sessions'), web, folder]) await mkdir(one, { recursive: true })
  const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: web, sessionId: SESSION, version: '1', message: { role: 'user', content: '修登录' } }
  await writeFile(path.join(folder, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
  process.env.HOME = path.join(root, 'ann') // that worker reads the sessions of whoever runs it

  const app = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const server = `http://127.0.0.1:${app.server.address().port}`
  let claude
  const orca = orcaWith({
    'secrets.protection': { status: 'unavailable' },
    'workspace.list': { truncated: false, workspaces: [{ id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: web, branch: 'main', hostId: 'local' }] },
    'agent.resume': async ({ sessionId }) => {
      if (sessionId === SESSION) {
        claude = await startClaude({ root, home: path.join(root, 'ann'), sessionId, env: { ORCA_TERMINAL_HANDLE: 'resumed' } })
        await claude.become('idle')
      }
      return { terminalId: 'resumed', started: true }
    }
  })
  const plugin = await import(pathToFileURL(path.join(released, 'src', 'worker.ts')).href)
  try {
    plugin.default(orca.api)
    assert.equal((await orca.ask('team.join', { server, name: '安', code: 'setup' })).me.name, '安')
    const { hostId } = await until(async () => (await orca.ask('computers.list')).find(({ online }) => online))
    // That plugin calls this computer connected as soon as the server has a name for it: its program gets there a moment later.
    const sessions = await until(() => orca.ask('computers.sessions', { hostId }).catch((error) => (error.code === 'offline' ? null : Promise.reject(error))))
    assert.deepEqual(sessions.map(({ title, sharedId }) => [title, sharedId]), [['修登录', null]])
    const { id, ...counted } = await orca.ask('session.share', { hostId, sessionId: SESSION, access: { visibility: 'team', role: 'edit', grants: [] } })
    assert.deepEqual(counted, { removed: 0, changed: 0 })

    const { code } = await orca.ask('team.invite', { self: false })
    const bob = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '博', code })).token })
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map((session) => [session.id, session.title, session.owner]), [[id, '修登录', '安']])
    assert.deepEqual((await bob.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text), ['修登录'])

    // He writes into it while it is closed: her Orca is asked to open it, and what he wrote is typed there.
    await bob.call('POST', `/api/sessions/${id}/messages`, { text: '好了吗' })
    assert.deepEqual(orca.asked.filter(([name]) => name === 'agent.resume').map(([, input]) => input), [{ workspaceId: 'here', agent: 'claude', sessionId: SESSION }])
    assert.ok((await claude.heard()).includes('【博】好了吗'))

    const { id: bobsHost } = await bob.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
    const { id: bobs } = await bob.call('POST', '/api/sessions', { hostId: bobsHost, sourceId: 's', title: '博的', project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })
    await bob.call('PUT', `/api/sessions/${bobs}/items`, { hostId: bobsHost, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '先跑测试' }] }] })
    assert.deepEqual((await orca.ask('sessions.list', {})).map(({ title }) => title).sort(), ['修登录', '博的'].sort())
    assert.equal((await orca.ask('session.page', { id: bobs })).turns[0].text, '先跑测试')
    assert.deepEqual((await orca.ask('team.people')).map(({ name }) => name).sort(), ['博', '安'].sort())

    // She goes on with his session in a workspace of hers: the copy is among her files, and Orca is asked to open it.
    assert.ok(Array.isArray((await orca.ask('session.takeOver', { id: bobs, workspaceId: 'here' })).warnings))
    const [, { sessionId: copied }] = orca.asked.findLast(([name]) => name === 'agent.resume')
    assert.match(await readFile(path.join(folder, `${copied}.jsonl`), 'utf8'), /先跑测试/)

    // The server writes down that she shared it, and then that it ended: nothing of that gets among what this plugin shows.
    assert.deepEqual((await orca.ask('session.get', { id })).visits, [], 'nobody is told any more who came by, and the plugin from before takes that')
    await orca.ask('session.remove', { id })
    assert.deepEqual((await orca.ask('team.log')).map(({ text }) => text), ['生成了一个邀请码'])
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map(({ title }) => title), ['博的'])
    assert.equal((await orca.ask('team.leave')).me, null)
  } finally {
    claude?.end()
    plugin.deactivate()
    await app.stop()
  }
})
