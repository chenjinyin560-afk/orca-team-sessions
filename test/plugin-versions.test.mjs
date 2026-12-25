/**
 * A computer keeps the program it got when it was connected, and a plugin that was updated can be put back: this
 * plugin's worker with the released program on a computer that Orca reaches over SSH, and the released plugin's worker
 * on what this one left in Orca. Workers, programs and servers are the real ones, from this folder and from Git; only
 * Orca is a stand-in.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { ServerLink } from '../host/link.mjs'
import { startProgram } from '../server/test/team-server.mjs'
import { needsOlder as options, OLDER as RELEASED } from './released.mjs'

const run = promisify(execFile)
const HERE = fileURLToPath(new URL('..', import.meta.url))
const SESSION = '11111111-2222-4333-8444-555555555555'
const home = process.env.HOME
let root
let released

// The plugin's files name each other without `.ts`, and a folder by its name for the `index.ts` in it, as Orca reads them.
registerHooks({
  resolve(specifier, context, next) {
    let failure
    for (const ending of ['', '.ts', '/index.ts']) {
      try {
        return next(`${specifier}${ending}`, context)
      } catch (error) {
        failure ??= error
        if (!specifier.startsWith('.') || !context.parentURL?.endsWith('.ts')) break
      }
    }
    throw failure
  }
})

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-plugin-versions-'))
  released = path.join(root, 'released')
  if (options.skip) return
  await mkdir(released)
  await run('git', ['-C', HERE, 'archive', '--format=tar', '-o', `${released}.tar`, RELEASED, 'host', 'server', 'src', 'package.json'])
  await run('tar', ['-xf', `${released}.tar`, '-C', released])
})

after(async () => {
  process.env.HOME = home
  await rm(root, { recursive: true, force: true })
})

async function until(check, limit = 20_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(50)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

/** The worker of the plugin in the folder `code`. */
const pluginIn = (code) => import(pathToFileURL(path.join(code, 'src', 'worker.ts')).href)

/** The panel that is open, as Orca tells the worker of it. What goes out is done for no other: src/cli/known-panels.ts. */
const PANEL = { panel: { id: 'open', surface: 'panel', contributionId: 'sessions' } }

/**
 * Orca, as far as a worker uses it, with no key store. `ask` is what its panel does. `kept` is what plugins store there:
 * Orca keeps it when another version of the plugin is installed.
 */
function orcaWith(kept = new Map()) {
  const answers = new Map()
  const results = { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] } }
  return {
    ask: (name, input) => answers.get(name)(input, PANEL),
    api: {
      log: () => {},
      panels: { handle: (name, answer) => void answers.set(name, answer), post: (event, word) => void (event === 'cli.hello' && answers.get('cli.greet')(word, PANEL)) },
      host: { call: async (name) => results[name] ?? {} },
      events: { on: () => () => {} },
      commands: { register: () => () => {} },
      storage: { keys: async () => [...kept.keys()], get: async (key) => kept.get(key) ?? null, set: async (key, value) => void kept.set(key, value), delete: async (key) => void kept.delete(key) },
      secrets: { get: async () => null, set: async () => {}, delete: async () => {} }
    }
  }
}

/** What this plugin's worker was asked for; an error with what it said when it did not do that. */
async function valueOf(answer) {
  const got = await answer
  assert.ok(got.ok, JSON.stringify(got))
  return got.value
}

/** A home folder for whoever runs a worker: it reads the sessions there. */
async function homeFor(name) {
  const folder = path.join(root, name)
  await mkdir(path.join(folder, '.claude', 'projects'), { recursive: true })
  process.env.HOME = folder
}

const join = async (server, name, code) => new ServerLink({ server, token: (await new ServerLink({ server }).call('POST', '/api/join', { name, code })).token })

test(`with the released program (${RELEASED}) on a computer that Orca reaches over SSH, this plugin shares no session whose project folder is gone before its owner has said that she wants it all the same`, options, async (t) => {
  // The team server is this one; the computer was connected before, and still runs what it got then.
  const server = await startProgram(HERE, path.join(root, 'data-old-program'), { HOST_FILES: path.join(released, 'host') })
  t.after(() => server.end()) // also when this does not get far: a program that goes on keeps the whole run from ending
  const box = path.join(root, 'box')
  const env = { HOME: box, PATH: process.env.PATH }
  await homeFor('ann')
  const [plugin, orca] = [await pluginIn(HERE), orcaWith()]
  try {
    plugin.default(orca.api)
    await valueOf(orca.ask('team.join', { server: server.address, name: '安', code: 'setup' }))
    const me = await join(server.address, '安', (await valueOf(orca.ask('team.invite', { self: true }))).code) // another login of hers, to ask the server with
    const bob = await join(server.address, '博', (await valueOf(orca.ask('team.invite', { self: false }))).code)

    const gone = path.join(box, 'gone') // where the session was: the folder is not there any more, nor its `.env`
    const folder = path.join(box, '.claude', 'projects', gone.replace(/[^a-zA-Z0-9]/g, '-'))
    await mkdir(folder, { recursive: true })
    const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: gone, sessionId: SESSION, version: '1', message: { role: 'user', content: '用过的' } }
    await writeFile(path.join(folder, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
    const { connectCommand } = await import(pathToFileURL(path.join(released, 'host', 'connect-command.mjs')).href)
    await run('sh', ['-c', connectCommand(server.address, (await me.call('POST', '/api/host-codes')).code, 'ssh:box')], { env })
    const { id: hostId } = await until(async () => (await me.call('GET', '/api/hosts')).find(({ place, online }) => place === 'ssh:box' && online))

    const access = { visibility: 'team', role: 'view', grants: [] }
    // She presses “共享” once. With this plugin's own program nothing is shared yet: src/worker.test.ts, 'asks its owner first …'.
    const first = await orca.ask('session.share', { hostId, sessionId: SESSION, access })
    assert.deepEqual(await bob.call('GET', '/api/sessions'), [], `a colleague sees it before she was asked; she was told ${JSON.stringify(first)}`)
    const { id } = await valueOf(orca.ask('session.share', { hostId, sessionId: SESSION, access, confirmed: true }))
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map((session) => session.id), [id], 'once she has said so it is shared, as with every program')
  } finally {
    plugin.deactivate()
    await run(process.execPath, [path.join(box, '.orca-team-sessions', 'host', 'main.mjs'), '--stop'], { env }).catch(() => {})
  }
})

test(`the released plugin (${RELEASED}), put back in the place of this one, does not connect the computer of someone who joined without connecting it`, options, async (t) => {
  // The plugin is released before the team server is updated: when it is put back, the server may still be the released one.
  const server = await startProgram(released, path.join(root, 'data-put-back'))
  t.after(() => server.end())
  await homeFor('zoe')
  const kept = new Map()
  const [plugin, orca] = [await pluginIn(HERE), orcaWith(kept)]
  const [older, orcaOfOlder] = [await pluginIn(released), orcaWith(kept)] // which starts with what this one left
  try {
    plugin.default(orca.api)
    await valueOf(orca.ask('team.join', { server: server.address, name: '周', code: 'setup', connect: false }))
    const me = await join(server.address, '周', (await valueOf(orca.ask('team.invite', { self: true }))).code) // another login of hers, to ask the server with
    const heardOf = (limit) => until(async () => (await me.call('GET', '/api/hosts')).length > 0, limit).then(() => true, () => false)
    assert.equal(await heardOf(1_000), false, 'with this plugin, the server does not hear of her computer')
    plugin.deactivate()
    older.default(orcaOfOlder.api)
    assert.equal(await heardOf(3_000), false, 'she chose not to connect this computer: its sessions are not read, whichever plugin runs')
  } finally {
    plugin.deactivate()
    older.deactivate()
  }
})
