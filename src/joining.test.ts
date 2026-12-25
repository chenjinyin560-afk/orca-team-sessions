/** Joining a team and leaving it: the worker as Orca runs it, against a real team server. */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, hostError, mockHost, test, type MockHost } from 'orca/testing'
import { type ServerError, ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'
import { startProxy } from '../test/stand-ins.mjs'
import { lastTeam, noteTeam } from './last-team'
import * as main from './worker'
import { keptBy, mountPlain, type PlainWorker } from './worker/testing'

let root: string
let store: Store
let app: ReturnType<typeof createApp>
/** Between this Orca and the team server. */
let proxy: Awaited<ReturnType<typeof startProxy>>
let server: string
let host: MockHost
let worker: PlainWorker

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-joining-'))
  mkdirSync(path.join(root, '.claude', 'projects'), { recursive: true })
  // The worker must not touch this person's own files.
  process.env.HOME = process.env.USERPROFILE = root
  delete process.env.CLAUDE_CONFIG_DIR
  store = new Store(':memory:')
  app = createApp({ store, setupCode: 'setup' })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  proxy = await startProxy(server)
  host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] } } })
  worker = await mountPlain(main, { host })
})

afterEach(async () => {
  await worker.deactivate()
  proxy.end()
  await app.stop()
  rmSync(root, { recursive: true, force: true })
})

const status = () => worker.request('team.status')
const join = (code = 'setup', address = proxy.server) => worker.request('team.join', { server: address, name: '安', code })
const isOnline = () => until(async () => (await status()).online)
/** What someone hears whose request does not work out; nothing if it does. */
const refusalOf = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)
const kept = () => ({ secrets: Object.keys(host.data().secrets), storage: Object.keys(keptBy(host)) })
const keyStoreIs = (state: 'os-keyring' | 'unavailable') => host.respond('secrets.protection', { status: state })
/** The login that this Orca keeps now, for asking the server itself whether it still takes it. */
const loginAt = (address: string) => new ServerLink({ server: address, token: (JSON.parse(host.data().storage.login as string) as { token: string }).token })
const isSignedIn = (link: ServerLink): Promise<boolean> => link.call('GET', '/api/me').then(() => true, (error: ServerError) => error.code !== 'signed_out')

async function restart(): Promise<void> {
  await worker.deactivate()
  worker = await mountPlain(main, { host })
}

async function until<T>(check: () => Promise<T> | T): Promise<NonNullable<T>> {
  for (const end = Date.now() + 8_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

// Against: 12-25, somebody with one computer who had left right after joining read that they are signed in on another one, which was this.
test('80 号：whoever leaves right after they have joined does not read of this computer as of another one of theirs', async () => {
  await join()
  await until(async () => (await worker.request('computers.list')).some(({ place, online }) => place === 'local' && online))
  await until(() => existsSync(path.join(root, '.orca-team-sessions', 'team.json')))
  await worker.request('team.leave')
  assert.deepEqual((await status()).before?.others, [])
})

test('80 号：while the server has not said yet which computer this one is, none is noted as another; once it has, the others are', async () => {
  const hosts = [{ id: 'h1', name: '这台', place: 'local' }, { id: 'h2', name: '家里的电脑', place: 'local' }, { id: 'h3', name: '开发机', place: 'ssh:box' }]
  const link = { call: async (_: string, where: string) => (where === '/api/hosts' ? hosts : []) } as unknown as ServerLink
  const others = async (about: { hostId: string | null; isBeingConnected: boolean }) => {
    await noteTeam(link, { server: 'https://team.example.com', me: { id: 'ann', name: '安', isAdmin: false }, ...about }, assert.fail)
    return (await lastTeam(assert.fail))?.others
  }
  assert.deepEqual(await others({ hostId: null, isBeingConnected: true }), [])
  assert.deepEqual(await others({ hostId: 'h1', isBeingConnected: false }), ['家里的电脑'])
  assert.deepEqual(await others({ hostId: null, isBeingConnected: false }), ['这台', '家里的电脑'], 'whoever reads along from here only has all of them somewhere else')
})

test('the address of the server can be typed in any usual way', async () => {
  const [address, real] = ['https://team.example.com', globalThis.fetch]
  const asked: string[] = []
  globalThis.fetch = ((url: string, how: RequestInit) => {
    asked.push(url)
    return real(url.replace(/^.*team\.example\.com(?=\/api\/)/, server), how)
  }) as typeof fetch
  try {
    for (const typed of ['team.example.com', '  team.example.com/ ', 'https://team.example.com//', 'HTTPS://team.example.com']) {
      const code = (await status()).me ? (await worker.request('team.invite', { self: true })).code : 'setup'
      assert.equal(await refusalOf(join(code, typed)), '', typed)
      await isOnline()
      assert.equal((await status()).server, address, typed)
    }
    assert.deepEqual(asked.filter((url) => !url.startsWith(`${address}/api/`)), [])
  } finally {
    await worker.deactivate()
    globalThis.fetch = real
  }
})

test('the login is in the system’s key store where there is one, and nowhere else', async () => {
  keyStoreIs('os-keyring')
  await join()
  assert.deepEqual(kept(), { secrets: ['login'], storage: [] })
  await restart()
  await isOnline()
  assert.equal((await status()).me?.name, '安')
  await worker.request('team.leave')
  assert.deepEqual(kept(), { secrets: [], storage: [] })
})

test('a login from before there was a key store still counts, and leaves with its owner', async () => {
  await join()
  assert.deepEqual(kept(), { secrets: [], storage: ['login'] })
  keyStoreIs('os-keyring')
  await restart()
  await isOnline()
  await worker.request('team.leave')
  assert.deepEqual(kept(), { secrets: [], storage: [] })
})

test('says so when the key store that has the login cannot be opened, and is back once it can', async () => {
  keyStoreIs('os-keyring')
  await join()
  const { code } = await worker.request('team.invite', { self: true })
  keyStoreIs('unavailable')
  host.respond('secrets.get', () => {
    throw hostError('action_failed', 'OS-backed encryption is unavailable')
  })
  await restart()
  const { me, problem } = await until(async () => {
    const now = await status()
    return now.problem ? now : null
  })
  assert.equal(me, null)
  assert.match(problem, /密码库.*重新打开 Orca.*重新登录码/)

  host.respond('secrets.get', ({ key }: { key: string }) => ({ value: host.data().secrets[key] ?? null }))
  keyStoreIs('os-keyring')
  await restart()
  await isOnline()
  assert.deepEqual([(await status()).me?.name, (await status()).problem], ['安', ''])

  keyStoreIs('unavailable')
  await join(code)
  assert.deepEqual(kept(), { secrets: [], storage: ['login'] }, 'the newest login is the only one')
})

/** From here on the answers to this are lost on the way, though the server does what it is asked. */
const lost = (path: string) => { proxy.treat = (url: string) => (url === path ? 'lose' : null) }

test('whoever does not hear that they were let in is in all the same: at once if only that one answer was lost, else with the same code, and as one person', async () => {
  // Guards: function review, 待办和加入 6 (the code was used, this computer had no login, and the others had lost theirs).
  let times = 0
  proxy.treat = (url: string) => (url === '/api/join' && times++ === 0 ? 'lose' : null)
  assert.equal(await refusalOf(join()), '')
  assert.deepEqual([(await status()).me?.name, store.listUsers().length], ['安', 1])

  const { code } = await worker.request('team.invite', { self: false })
  await worker.request('team.leave')
  lost('/api/join')
  const joinAs = (name: string) => worker.request('team.join', { server: proxy.server, name, code })
  assert.match(await refusalOf(joinAs('博')), /^连不上服务器 .*也可能已经加入了.*再点一次“加入”.*不用换码/)
  assert.deepEqual([store.listUsers().length, (await status()).me], [2, null])
  proxy.treat = () => null
  assert.equal(await refusalOf(joinAs('博')), '')
  assert.deepEqual([(await status()).me?.name, store.listUsers().length], ['博', 2])
  assert.equal('joining' in host.data().storage, false, 'nothing of it is left')
})

// Against: the answer for 小王 was lost, 小周 used the same invitation in the same Orca after him, and was 小王 from then on.
test('80 号：somebody else joins in the same Orca by the same invitation after an answer was lost: they are who they say, and not whoever tried before', async () => {
  await join()
  const { code } = await worker.request('team.invite', { self: false })
  await worker.request('team.leave')
  const joinAs = (name: string) => worker.request('team.join', { server: proxy.server, name, code })
  lost('/api/join')
  assert.match(await refusalOf(joinAs('小王')), /也可能已经加入了/)
  proxy.treat = () => null
  assert.equal(await refusalOf(joinAs('小周')), '')
  assert.deepEqual([(await status()).me?.name, store.listUsers().map(({ name }: { name: string }) => name).toSorted()], ['小周', ['安', '小王', '小周'].toSorted()])
})

test('Orca is closed before it was heard that somebody is in: opened again it goes on by itself, whatever the code did to their other logins', async () => {
  await join()
  const elsewhere = loginAt(proxy.server)
  const code = store.addCode('relogin', store.listUsers()[0]!.id, 60_000)
  await worker.deactivate()
  host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] } } })
  worker = await mountPlain(main, { host })
  lost('/api/join')
  assert.match(await refusalOf(join(code)), /不用换码/)
  assert.equal(await isSignedIn(elsewhere), false, 'the code did what it does')
  proxy.treat = () => null
  await restart()
  assert.equal((await until(async () => (await status()).me)).name, '安')
  await isOnline()
})

test('a code that is good for nothing is not made good by asking once more', async () => {
  assert.match(await refusalOf(join('nonsense')), /^这个码不能用/)
  assert.match(await refusalOf(join('nonsense')), /^这个码不能用/)
  assert.deepEqual([store.listUsers().length, kept()], [0, { secrets: [], storage: [] }])
})

test('whom the server let in has joined, also when the connection breaks right after that', async () => {
  let failures = 0
  proxy.treat = (url: string) => (url === '/api/me' && failures++ === 0 ? 502 : null)
  assert.equal(await refusalOf(join()), '')
  assert.equal((await status()).me?.name, '安')
  await isOnline()

  const { code } = await worker.request('team.invite', { self: true })
  await worker.request('team.leave')
  proxy.treat = (url: string) => (url === '/api/me' ? 502 : null)
  assert.match(await refusalOf(join(code)), /^你已经加入了.*再点一次“加入”.*不用换码/)
  proxy.treat = () => null
  assert.equal(await refusalOf(join(code)), '', 'with the code that was used')
  await isOnline()
})

test('who leaves while the server is away is signed out there as soon as it is back', async () => {
  const link = new ServerLink({ server, token: '' })
  await join()
  await isOnline()
  const { code } = await worker.request('team.invite', { self: false })
  const bob = new ServerLink({ server, token: (await link.call('POST', '/api/join', { name: '博', code })).token })
  const hostId = await until(async () => (await worker.request('computers.list'))[0].hostId)
  /** 博 connects from the same system account. */
  const connect = () => refusalOf(bob.call('POST', '/api/hosts', { name: 'desk', place: 'local', alsoHere: [hostId] }))
  proxy.treat = () => 502
  const { me, problem } = await worker.request('team.leave')
  assert.equal(me, null)
  assert.match(problem, /已经退出.*服务器.*连上以后/)
  assert.match(await connect(), /正由 安 使用/)

  await restart()
  assert.match(await connect(), /正由 安 使用/, 'nor does it matter that Orca is opened again meanwhile')
  proxy.treat = () => null
  await until(async () => (await connect()) === '')
  await until(() => kept().storage.length === 0) // this Orca hears a moment later than the server that it worked
  assert.deepEqual([kept(), (await status()).problem], [{ secrets: [], storage: [] }, ''])
})

test('nor does it count as signed out there when something in front of the server answers, such as a proxy that says 404 while it is away', async () => {
  await join()
  await isOnline()
  const login = loginAt(server)
  proxy.treat = () => 404
  assert.match((await worker.request('team.leave')).problem, /已经退出.*连上以后/)
  assert.equal(await isSignedIn(login), true)
  proxy.treat = () => null
  await until(async () => !(await isSignedIn(login)))
  await until(async () => kept().storage.length === 0 && (await status()).problem === '')
})

test('nor does one who left stay signed in there because something in front of the server refused for a while: it is tried again until the server itself has said so', async () => {
  let code = 'setup'
  for (const refusal of [401, 403, 429]) {
    await join(code)
    await isOnline()
    code = (await worker.request('team.invite', { self: true })).code
    const login = loginAt(server)
    let refused = 0
    proxy.treat = (url: string) => (url === '/api/logout' && ++refused ? refusal : null)
    assert.match((await worker.request('team.leave')).problem, /已经退出.*连上以后/)
    await until(() => refused > 1) // once when it was pressed, and once after that
    assert.equal(await isSignedIn(login), true)
    proxy.treat = () => null
    assert.equal(await until(async () => !(await isSignedIn(login))).catch(() => false), true, `after ${refusal}`)
    await until(async () => kept().storage.length === 0 && (await status()).problem === '')
  }
})

test('who has joined again before the answer to a second press on leaving comes stays in the team', async () => {
  await join()
  await isOnline()
  const { code } = await worker.request('team.invite', { self: true })
  let asked = 0
  let answer = () => {}
  const late = new Promise<null>((resolve) => {
    answer = () => resolve(null)
  })
  proxy.treat = (url: string) => (url === '/api/logout' && ++asked === 2 ? late : null)
  const both = [worker.request('team.leave'), worker.request('team.leave')]
  await Promise.race(both)
  await join(code)
  answer()
  await Promise.all(both)
  assert.deepEqual([(await status()).me?.name, kept().storage], ['安', ['login']])
})

test('who leaves two teams while their servers are away is signed out of both once they are back', async () => {
  // A second team, on a server of its own.
  const other = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise<void>((resolve) => other.server.listen(0, '127.0.0.1', resolve))
  const otherServer = `http://127.0.0.1:${(other.server.address() as { port: number }).port}`
  const otherProxy = await startProxy(otherServer)
  try {
    await join()
    await isOnline()
    const first = loginAt(server)
    proxy.treat = () => 502
    await worker.request('team.leave')
    await join('setup', otherProxy.server)
    await isOnline()
    const second = loginAt(otherServer)
    otherProxy.treat = () => 502
    await worker.request('team.leave')
    assert.deepEqual([await isSignedIn(first), await isSignedIn(second)], [true, true], 'neither server has heard of it yet')

    await restart() // Orca is closed and opened again before either server is back
    proxy.treat = otherProxy.treat = () => null
    await until(async () => !(await isSignedIn(second)))
    const hasFirstEnded = await until(async () => !(await isSignedIn(first))).then(() => true, () => false)
    assert.equal(hasFirstEnded, true, 'the server of the team that was left first still takes that login')
  } finally {
    await worker.deactivate()
    otherProxy.end()
    await other.stop()
  }
})

test('the status bar and the panel hear when the server goes away, and when it is back', async () => {
  const shown = () => {
    const { tone, tooltip } = host.callsOf('statusBar.update').at(-1) as { tone: string; tooltip: string }
    return [tone, tooltip]
  }
  const posted = () => worker.posts.map(({ payload }) => payload)
  await join()
  await isOnline()
  assert.deepEqual(shown(), ['neutral', `已连接 ${proxy.server}`])

  proxy.treat = () => 502
  app.server.closeAllConnections()
  await until(async () => !(await status()).online)
  assert.deepEqual(shown(), ['warning', '连不上团队服务器，正在重试'])
  await new Promise((resolve) => setTimeout(resolve, 400)) // changes are passed on together
  const before = posted().length
  proxy.treat = () => null
  await isOnline()
  assert.deepEqual(shown(), ['neutral', `已连接 ${proxy.server}`])
  await until(() => {
    const since = JSON.stringify(posted().slice(before))
    return since.includes('"status"') && since.includes('{"what":"sessions","mine":true}')
  })

  await worker.request('team.leave')
  assert.deepEqual(shown(), ['neutral', '还没有加入团队'])
})

test('an answer says what kind of trouble there was, besides the words for it', async () => {
  const kindOf = async (answer: Promise<{ ok: boolean; kind?: string }>) => {
    const { ok, kind } = await answer
    return ok ? 'ok' : kind
  }
  assert.deepEqual(await worker.answer('team.people'), { ok: false, kind: 'not_joined', text: '还没有加入团队' })
  assert.deepEqual(await worker.answer('team.join', { server: proxy.server, name: '安', code: 'wrong' }), { ok: false, kind: 'refused', text: '这个码不能用：可能没有粘贴完整，或者已经用过、过期、作废了。请发码给你的管理员再生成一个' })
  proxy.treat = (url: string) => (url === '/api/join' ? 'lose' : null)
  assert.equal(await kindOf(worker.answer('team.join', { server: proxy.server, name: '安', code: 'setup' })), 'unsure')
  assert.equal(store.listUsers().length, 1, 'and the server did let them in')
})

test('what could not be read says that the server was not reached; of a change, nobody knows then whether it was made', async () => {
  const kindOf = async (answer: Promise<{ ok: boolean; kind?: string }>) => {
    const { ok, kind } = await answer
    return ok ? 'ok' : kind
  }
  await join()
  await isOnline()
  assert.deepEqual([await kindOf(worker.answer('team.people')), await kindOf(worker.answer('team.invite', { self: false }))], ['ok', 'ok'])
  for (const away of [502, 'lose'] as const) {
    proxy.treat = () => away
    assert.deepEqual([await kindOf(worker.answer('team.people')), await kindOf(worker.answer('team.invite', { self: false }))], ['unreachable', 'unsure'], String(away))
  }
  proxy.treat = (url: string) => (url === '/api/users' ? 500 : null)
  assert.equal(await kindOf(worker.answer('team.people')), 'failed', 'the server heard and failed')
  proxy.treat = () => null
  assert.deepEqual(await worker.answer('team.removeMember', { userId: 'nobody', goes: {} }).then(({ ok, ...failure }) => failure), { kind: 'refused', text: '要选一位还在团队里的同事' })
})

test('who joined only to see what colleagues share and leaves again is still out of the team when Orca is opened the next time', async () => {
  await worker.request('team.join', { server: proxy.server, name: '安', code: 'setup', connect: false })
  await isOnline()
  assert.equal((await worker.request('team.leave')).me, null)
  assert.deepEqual(kept(), { secrets: [], storage: [] })
  await restart()
  assert.equal((await status()).me, null)
})
