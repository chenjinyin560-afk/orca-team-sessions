/** From the button to the row on the left and back: the worker as Orca runs it, a real team server, a colleague who shares; only Orca is a stand-in. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, mockHost, test, type MockHost } from 'orca/testing'
import { ServerLink } from '../../host/link.mjs'
import { printed } from '../../host/test/orca-command.mjs'
import { orcaWith } from '../../host/test/orca-side-orca.mjs'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import { COMMAND } from './index'
import * as main from '../worker'
import { mountPlain, type PlainWorker } from '../worker/testing'

const real = { ...COMMAND }
let root: string
let app: ReturnType<typeof createApp>
let server: string
let host: MockHost
let worker: PlainWorker
let bob: ServerLink
let hostId: string
/** The remote machines that this Orca knows, as `orca environment list` says them, with the code that each was added with. */
let known: { id: string; name: string; code: string; endpoint?: string }[]
let refuses: string | null
/** Something goes wrong in that Orca once it has the machine. */
let afterAdding: (code: string) => Promise<void>
/** What was to be looked after when the worker ended. */
let watched: { environmentId: string; runtimeId: string }[]
/** Orca says who it is no sooner than this. */
let saysWho: Promise<void>

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-left-'))
  process.env.HOME = process.env.USERPROFILE = root
  known = [{ id: 'e0', name: '自己的服务器', code: '' }]
  refuses = null
  afterAdding = async () => {}
  watched = []
  saysWho = Promise.resolve()
  COMMAND.hasList = () => true
  COMMAND.watchOver = (one) => void watched.push({ ...one })
  let count = 0
  COMMAND.askOrca = (async (...words: string[]) => {
    const [, what] = words
    if (what === refuses) throw new Error('Orca 没有接受')
    if (words[0] === 'status') await saysWho
    const orca = { runtimeId: 'r1', environments: known, count }
    const { answer } = printed(orca, words) as { answer: { ok: boolean; result: unknown; error?: { message: string } } }
    count = orca.count
    known = orca.environments.map((one) => ({ ...one, code: one.code ?? words[words.indexOf('--pairing-code') + 1]! }))
    if (what === 'add') await afterAdding(known.at(-1)!.code)
    if (!answer.ok) throw new Error(answer.error!.message)
    return answer.result
  }) as typeof COMMAND.askOrca

  app = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] }, 'agents.list': { agents: [] } } })
  worker = await mountPlain(main, { host })
  await worker.request('team.join', { server, name: '安', code: 'setup' })
  const { code } = await worker.request('team.invite', { self: false })
  bob = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '博', code })).token })
  hostId = (await bob.call('POST', '/api/hosts', { name: '博的电脑', place: 'local' })).id
})

afterEach(async () => {
  await worker.deactivate()
  Object.assign(COMMAND, real)
  await app.stop()
  rmSync(root, { recursive: true, force: true })
})

async function shares(title: string): Promise<void> {
  const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId: title, title, project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: 'i1', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: title }] }] })
}
const mine = () => known.find(({ code }) => code)!
/** As the panel of whoever removes somebody does it: with what goes along, as they read it. */
const removes = async (id: string) => bob.call('POST', `/api/users/${id}/remove`, { goes: await bob.call('GET', `/api/users/${id}/leaving`) })
/** What stands on the left of the Orca that was given this code. */
async function left(code = mine().code): Promise<string[]> {
  const orca = await orcaWith(code)
  try {
    await orca.ask('repo.list', {}) // as its window does
    const { snapshots } = await orca.ask('session.tabs.listAll', {}) as { snapshots: { tabs: { title: string }[] }[] }
    return snapshots.flatMap(({ tabs }) => tabs.map(({ title }) => title))
  } finally {
    orca.close()
  }
}
async function until(check: () => Promise<boolean> | boolean): Promise<void> {
  for (const end = Date.now() + 8_000; !await check();) {
    if (Date.now() > end) throw new Error('it did not come')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}
async function orcaStartsAgain(): Promise<void> {
  await worker.deactivate()
  worker = await mountPlain(main, { host })
}

test('nothing is on the left until this person asks for it; then there is what colleagues share, and what they share later', async () => {
  await shares('先共享的')
  assert.deepEqual([await worker.request('orca-side.shown'), known.length], [{ state: 'off' }, 1])
  assert.deepEqual(await worker.request('orca-side.show'), { state: 'coming' }, 'until the window of Orca has looked')
  assert.deepEqual([known.map(({ name }) => name), await left(), await worker.request('orca-side.shown')], [['自己的服务器', '团队会话'], ['先共享的'], { state: 'on' }])
  await shares('后共享的')
  await until(async () => (await left()).length === 2)
  await worker.request('orca-side.show')
  assert.equal(known.length, 2, 'pressed twice it is there once')
})

test('a press on a colleague’s session has Orca go to it: put on the left for that, in front of another one, and there again after its tab was closed', async () => {
  for (const title of ['修登录', '补测试']) await shares(title)
  const all = await bob.call('GET', '/api/sessions?shared=1&limit=9') as { id: string; title: string }[]
  type Orca = Awaited<ReturnType<typeof orcaWith>>
  let orca: Orca | undefined
  let events: ReturnType<Orca['follow']> | undefined
  let lists: ReturnType<Orca['follow']> | undefined
  afterAdding = async (code) => {
    orca = await orcaWith(code)
    lists = orca.follow('session.tabs.subscribeAll', {})
    events = orca.follow('runtime.clientEvents.subscribe', {})
  }
  /** As the window of an Orca does it: it goes to the project that it is sent to, and opens the chat there that it was told to follow. */
  const goes = async () => {
    await until(() => events !== undefined)
    const { worktreeId, navigation } = await events!.came(({ type }: { type: string }) => type === 'activateWorktree')
    const list = lists!.all.findLast((one: { navigationIntent?: string }) => one.navigationIntent === 'follow')
    events!.clear()
    assert.deepEqual([list.worktree, navigation], [worktreeId, 'clients'])
    const { title, sessionId } = list.tabs.find(({ id }: { id: string }) => id === list.activeTabId)
    return { title, sessionId, worktreeId, chat: orca!.follow('agentSession.subscribe', { sessionId }) }
  }
  const press = async (title: string) => {
    const [isThere, shown] = await Promise.all([worker.request('orca-side.open', { id: all.find((one) => one.title === title)!.id }), goes()])
    assert.deepEqual([isThere, shown.title], [true, title])
    return shown
  }
  try {
    const { chat: before } = await press('修登录')
    await press('补测试')
    const { worktreeId, sessionId, chat } = await press('修登录')
    for (const one of [before, chat]) await orca!.stops(sessionId, one)
    await orca!.ask('session.tabs.close', { worktree: worktreeId, tabId: `team-${sessionId}` })
    assert.deepEqual(await left(), ['补测试'])
    await press('修登录')
    await assert.rejects(worker.request('orca-side.open', { id: 'nobody-has-it' }))
  } finally {
    orca?.close()
  }
})

test('taken away, nothing of it stays: not at Orca, not with this plugin, and nobody gets in any more', async () => {
  await worker.request('orca-side.show')
  const { code } = mine()
  const { deviceToken } = JSON.parse(Buffer.from(new URL(code).searchParams.get('code')!, 'base64url').toString()) as { deviceToken: string }
  for (const token of ['', null, deviceToken.slice(1), `${deviceToken}0`, 'cd'.repeat(32)]) await assert.rejects(orcaWith(code, { token }), /unauthorized/)
  assert.deepEqual(await worker.request('orca-side.takeAway'), { state: 'off', isDeclined: true })
  assert.deepEqual(known.map(({ name }) => name), ['自己的服务器'])
  await assert.rejects(orcaWith(code))
  await orcaStartsAgain()
  await until(async () => (await worker.request('team.status')).online)
  assert.deepEqual([await worker.request('orca-side.shown'), known.length], [{ state: 'off', isDeclined: true }, 1])
})

// Against: whoever pressed on a colleague's session for the first time waited for 8 to 20 seconds, as Orca looks twice a minute only whether it has a list of machines by now.
test('an Orca that never had a remote machine has a list of them before anybody presses, with nothing of ours in it', async () => {
  await worker.deactivate()
  known = []
  const [ask, asked]: [typeof COMMAND.askOrca, string[]] = [COMMAND.askOrca, []]
  COMMAND.hasList = () => asked.includes('add')
  COMMAND.askOrca = (async (...words: string[]) => {
    asked.push(words[1]!)
    return ask(...words)
  }) as typeof COMMAND.askOrca
  worker = await mountPlain(main, { host })
  await until(() => asked.includes('rm'))
  assert.deepEqual([known, await worker.request('orca-side.shown')], [[], { state: 'off' }])
  await orcaStartsAgain()
  await worker.request('orca-side.shown')
  assert.equal(asked.filter((what) => what === 'add').length, 1)
})

test('91 号: whoever said no to it is not asked again, also after Orca was started anew; and can have it all the same', async () => {
  assert.deepEqual(await worker.request('orca-side.shown'), { state: 'off' })
  assert.deepEqual(await worker.request('orca-side.takeAway'), { state: 'off', isDeclined: true })
  await orcaStartsAgain()
  await until(async () => (await worker.request('team.status')).online)
  assert.deepEqual([await worker.request('orca-side.shown'), known.length], [{ state: 'off', isDeclined: true }, 1])
  assert.deepEqual(await worker.request('orca-side.show'), { state: 'coming' })
})

test('14 号: Orca is told by its command alone: not a letter in its own folders changes, whatever is done here', async () => {
  await shares('修登录')
  const folders = [['.orca'], ['.config', 'orca']].map((names) => path.join(root, ...names))
  for (const folder of folders) {
    mkdirSync(path.join(folder, 'profiles', 'one'), { recursive: true })
    for (const name of ['orca-environments.json', 'remote-runtime-e2ee-v2-hosts.json', path.join('profiles', 'one', 'settings.json')]) writeFileSync(path.join(folder, name), JSON.stringify({ environments: [], name }))
  }
  const orcas = () => folders.flatMap((folder) => readdirSync(folder, { recursive: true, withFileTypes: true }).map((one) => [path.join(one.parentPath, one.name), one.isFile() ? readFileSync(path.join(one.parentPath, one.name), 'utf8') : 'a folder']))
  const was = orcas()
  await worker.request('orca-side.show')
  const orca = await orcaWith(mine().code)
  const { repos: [{ id }] } = await orca.ask('repo.list', {}) as { repos: { id: string }[] }
  await orca.ask('repo.update', { repo: id, updates: { hiddenAt: 1 } })
  orca.close()
  await orcaStartsAgain()
  await until(async () => (await left().catch(() => [])).length === 1)
  await worker.request('orca-side.takeAway')
  assert.deepEqual([orcas(), known.length], [was, 1])
})

test('when Orca starts again it is there again, at the place where that Orca looks for it', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  const before = mine()
  await orcaStartsAgain()
  assert.deepEqual(await worker.request('orca-side.shown'), { state: 'on' }, 'on its way it counts as there')
  await until(async () => (await left(before.code).catch(() => [])).length === 1)
  assert.deepEqual([mine(), await left(before.code)], [before, ['修登录']])
})

test('Orca comes as soon as it starts, before it says anything itself: it is let in, and hears what is there once that is known', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  const { code } = mine()
  const { promise, resolve } = Promise.withResolvers<void>()
  saysWho = promise
  await orcaStartsAgain()
  let orca: Awaited<ReturnType<typeof orcaWith>> | null = null
  await until(async () => Boolean(orca = await orcaWith(code).catch(() => null)))
  const asked = orca!.ask('session.tabs.listAll', {}) as Promise<{ snapshots: { tabs: { title: string }[] }[] }>
  resolve()
  assert.deepEqual((await asked).snapshots.flatMap(({ tabs }) => tabs.map(({ title }) => title)), ['修登录'])
  orca!.close()
})

test('14 号: whoever leaves the team while this is still beginning is out at once, with an Orca that was let in already', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  const { code } = mine()
  const { promise, resolve } = Promise.withResolvers<void>()
  saysWho = promise
  await orcaStartsAgain()
  let orca: Awaited<ReturnType<typeof orcaWith>> | null = null
  await until(async () => Boolean(orca = await orcaWith(code).catch(() => null)))
  const isLeaving = worker.request('team.leave')
  await orca!.isClosed()
  await assert.rejects(orcaWith(code))
  resolve()
  await isLeaving
  await until(() => known.length === 1)
  assert.deepEqual(await worker.request('orca-side.shown'), { state: 'off' })
})

test('the list cannot be read as Orca starts: it is there a moment later, and the left does not stay empty', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  const { code } = mine()
  const { call } = ServerLink.prototype
  let fails = 1
  ServerLink.prototype.call = function (this: ServerLink, ...said: Parameters<typeof call>) {
    return said[1].startsWith('/api/sessions?shared=1') && fails-- > 0 ? Promise.reject(new Error('没有回答')) : call.apply(this, said)
  } as typeof call
  try {
    await orcaStartsAgain()
    await until(async () => (await left(code).catch(() => [])).length === 1)
    assert.ok(fails < 0)
  } finally {
    ServerLink.prototype.call = call
  }
})

test('another program has its place by then: it gets another one, and stands on the left once', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  const before = mine()
  const { port } = new URL(JSON.parse(Buffer.from(new URL(before.code).searchParams.get('code')!, 'base64url').toString()).endpoint)
  await worker.deactivate()
  const other = net.createServer()
  await new Promise<void>((resolve, reject) => other.once('error', reject).listen(Number(port), '127.0.0.1', resolve))
  try {
    worker = await mountPlain(main, { host })
    await until(() => mine() !== undefined && mine().id !== before.id) // until then an Orca that looks for it finds the other program
    assert.deepEqual([known.length, await left()], [2, ['修登录']])
  } finally {
    other.close()
  }
})

test('whoever takes it away in Orca itself does not find it there again', async () => {
  await worker.request('orca-side.show')
  known = known.filter(({ code }) => !code)
  await orcaStartsAgain()
  await until(async () => (await worker.request('team.status')).online)
  assert.deepEqual([await worker.request('orca-side.shown'), known.length], [{ state: 'off' }, 1])
  await worker.request('orca-side.show')
  known = known.filter(({ code }) => !code)
  assert.deepEqual(await worker.request('orca-side.shown'), { state: 'off' }, 'nor while Orca goes on')
  await worker.request('orca-side.show')
  assert.equal(known.length, 2, 'until they ask for it again')
})

test('14 号: the plugin that ends with its machine on the left leaves somebody behind who looks after it; without one nobody is', async () => {
  await orcaStartsAgain()
  assert.deepEqual(watched, [])
  await worker.request('orca-side.show')
  await orcaStartsAgain()
  assert.deepEqual(watched, [{ environmentId: 'e1', runtimeId: 'r1' }])
})

test('14 号: turned off it was taken away, and turned on again it is put there again, without a press', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  await worker.deactivate()
  known = known.filter(({ code }) => !code) // as caretaker.cjs does, and notes
  mkdirSync(path.join(root, '.orca-team-sessions'), { recursive: true })
  writeFileSync(path.join(root, '.orca-team-sessions', 'left-is-off'), 'e1')
  worker = await mountPlain(main, { host })
  await until(() => known.length === 2)
  assert.deepEqual([await left(), await worker.request('orca-side.shown')], [['修登录'], { state: 'on' }])
  known = known.filter(({ code }) => !code) // and what this person takes away in Orca later stays away
  await orcaStartsAgain()
  await until(async () => (await worker.request('team.status')).online)
  assert.deepEqual([await worker.request('orca-side.shown'), known.length], [{ state: 'off' }, 1])
})

test('14 号: whoever is taken out of the team has nothing of it on the left any more', async () => {
  const people = await bob.call('GET', '/api/users') as { id: string; name: string }[]
  const [ann, bobs] = ['安', '博'].map((name) => people.find((one) => one.name === name)!.id)
  await worker.request('orca-side.show')
  await worker.request('team.promote', { userId: bobs! })
  await removes(ann!)
  await until(() => known.length === 1)
})

test('14 号: whoever is taken out of the team while their Orca is closed finds nothing of it on the left once that opens', async () => {
  await shares('修登录')
  const people = await bob.call('GET', '/api/users') as { id: string; name: string }[]
  const [ann, bobs] = ['安', '博'].map((name) => people.find((one) => one.name === name)!.id)
  await worker.request('orca-side.show')
  const { code } = mine()
  assert.deepEqual(await left(code), ['修登录'])
  await worker.request('team.promote', { userId: bobs! })
  await worker.deactivate()
  await removes(ann!)
  assert.equal(known.length, 2, 'closed, it cannot do anything about that')
  worker = await mountPlain(main, { host })
  await until(async () => {
    assert.deepEqual(await left(code).catch(() => []), [], 'nor is a title there until it is gone')
    return known.length === 1
  })
  await assert.rejects(orcaWith(code))
  assert.deepEqual(await worker.request('orca-side.shown'), { state: 'off' })
})

test('14 号: Orca does not answer as somebody leaves the team: nobody gets in any more all the same, and the machine is gone once Orca answers', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  const { code } = mine()
  refuses = 'rm'
  await worker.request('team.leave')
  await until(async () => (await worker.request('orca-side.shown')).isLeftover === true)
  await assert.rejects(orcaWith(code))
  assert.equal(known.length, 2)
  await orcaStartsAgain()
  await until(async () => (await worker.request('orca-side.shown')).state === 'trouble')
  refuses = null
  await orcaStartsAgain()
  await until(() => known.length === 1)
  await until(async () => (await worker.request('orca-side.shown')).state === 'off')
})

test('14 号: Orca has taken it and says nothing: it does not stay there with nobody who knows of it', async () => {
  afterAdding = async () => { throw new Error('没有回话') }
  await assert.rejects(worker.request('orca-side.show'), /没有回话/)
  assert.deepEqual([known.map(({ name }) => name), await worker.request('orca-side.shown')], [['自己的服务器'], { state: 'off' }])
})

test('14 号: a machine of their own that has our name is not taken away for ours', async () => {
  // Orca has ours and gives no answer. By the time that it does, they have taken it away and added one of that name themselves.
  afterAdding = async () => { refuses = 'list'; throw new Error('没有回话') }
  await assert.rejects(worker.request('orca-side.show'), /没有回话/)
  known = [known[0]!, { id: 'theirs', name: '团队会话', code: '', endpoint: 'ws://192.0.2.7:6768' }]
  refuses = null
  await orcaStartsAgain()
  await until(async () => (await worker.request('orca-side.shown')).state === 'off')
  assert.deepEqual(known.map(({ id }) => id), ['e0', 'theirs'])
})

test('91 号: whoever closes what is wrong has turned nothing off: it is tried again by itself, the same words do not come again, others do, and once Orca answers they stand there', async () => {
  await shares('修登录')
  await worker.request('orca-side.show')
  let tries = 0
  const ask = COMMAND.askOrca
  COMMAND.askOrca = ((...words: string[]) => { if (words[0] === 'status') tries++; return ask(...words) }) as typeof COMMAND.askOrca
  const saysNothing = (why: string) => { saysWho = Promise.reject(new Error(why)); saysWho.catch(() => {}) }
  const triesAgain = async () => { const before = tries; app.server.closeAllConnections(); await until(() => tries > before) }
  saysNothing('第一种')
  await orcaStartsAgain()
  const why = '左边的团队会话没有起来：第一种'
  await until(async () => (await worker.request('orca-side.shown')).why === why)
  assert.deepEqual(await worker.request('orca-side.read', { why }), { state: 'trouble', why, isRead: true })
  await triesAgain()
  assert.deepEqual([await worker.request('orca-side.shown'), known.length], [{ state: 'trouble', why, isRead: true }, 2])
  saysNothing('第二种')
  await triesAgain()
  await until(async () => (await worker.request('orca-side.shown')).why === '左边的团队会话没有起来：第二种')
  assert.equal((await worker.request('orca-side.shown')).isRead, undefined)
  saysWho = Promise.resolve()
  await triesAgain()
  await until(async () => (await worker.request('orca-side.shown')).state === 'on')
  assert.deepEqual(await left(), ['修登录'])
})

test('Orca does not come: the panel does not say for ever that it is on its way', async () => {
  COMMAND.comesWithin = 30
  await worker.request('orca-side.show')
  await until(async () => /还没有来连/.test((await worker.request('orca-side.shown')).why ?? ''))
  await left()
  assert.deepEqual(await worker.request('orca-side.shown'), { state: 'on' })
})

test('the login that stood in the command is good for no more than that: the Orca that was given it brings another one', async () => {
  await shares('修登录')
  const next = 'ab'.repeat(24)
  // As in src/shared/remote-runtime/pairing/remote-pairing-ticket-exchange.ts in Orca's source.
  afterAdding = async (code) => {
    const first = await orcaWith(code)
    assert.deepEqual(await first.ask('pairing.exchangeTicket', { deviceToken: next }), { deviceId: 'team' })
    const second = await orcaWith(code, { token: next })
    second.close()
    first.close()
  }
  await worker.request('orca-side.show')
  const { code } = mine()
  const titles = async (token?: string) => {
    const orca = await orcaWith(code, { token })
    try { return (await orca.ask('session.tabs.listAll', {}) as { snapshots: { tabs: { title: string }[] }[] }).snapshots.flatMap(({ tabs }) => tabs.map(({ title }) => title)) } finally { orca.close() }
  }
  await assert.rejects(titles(), /unauthorized/)
  assert.deepEqual(await titles(next), ['修登录'])
  for (const token of ['', null, next.slice(1), `${next}a`, 'ef'.repeat(24)]) await assert.rejects(titles(token as string), /unauthorized/)
  assert.deepEqual(await titles(next), ['修登录'], 'and none of them has changed it')
  const late = await orcaWith(code, { token: next })
  await assert.rejects(late.ask('pairing.exchangeTicket', { deviceToken: 'cd'.repeat(24) }), (error: unknown) => (error as { code?: string }).code === 'ticket_already_exchanged')
  late.close()
  await orcaStartsAgain()
  await until(async () => (await titles(next).catch(() => [])).length === 1)
  await assert.rejects(titles(), /unauthorized/)
})

test('Orca does not take it: this person reads why, and nothing half done stays', async () => {
  refuses = 'add'
  await assert.rejects(worker.request('orca-side.show'), /Orca 没有接受/)
  assert.deepEqual([await worker.request('orca-side.shown'), known.length], [{ state: 'off' }, 1])
  refuses = null
  assert.deepEqual(await worker.request('orca-side.show'), { state: 'coming' })
})

test('14 号: whoever leaves the team has nothing of it on the left any more, also where something else of theirs cannot be put away', async () => {
  await worker.request('orca-side.show')
  const { code } = mine()
  host.respond('storage.keys', () => { throw new Error('存不了') }) // as their drafts are looked for
  await worker.request('team.leave')
  await until(() => known.length === 1)
  await assert.rejects(orcaWith(code))
})

test('14 号: nor where their login itself cannot be put away', async () => {
  await worker.request('orca-side.show')
  const { code } = mine()
  host.respond('storage.delete', (what: unknown) => {
    if ((what as { key: string }).key === 'login') throw new Error('密码库打不开')
    return { ok: true }
  })
  await assert.rejects(worker.request('team.leave'))
  await until(() => known.length === 1)
  await assert.rejects(orcaWith(code))
})

test('whoever leaves the team has nothing of it on the left any more', async () => {
  await worker.request('orca-side.show')
  await worker.request('team.leave')
  await until(() => known.length === 1)
})
