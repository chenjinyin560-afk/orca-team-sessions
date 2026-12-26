/**
 * One's own sessions on one's other computers, as the worker has them: the real worker and the real team server; the other
 * computers, behind SSH, in WSL and beside an Orca of their own, say what the test has them say. The numbers in brackets
 * are those of the reviews: M3 the last one of the gaps on real computers, W and V the first and the last one of 我的.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, hostError, mockHost, test, type MockHost } from 'orca/testing'
import { ServerLink } from '../../host/link.mjs'
import { listOlder } from '../../host/sessions.mjs'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import { startProxy } from '../../test/stand-ins.mjs'
import type { Computer, ListedSession } from '../protocol'
import * as main from '../worker'
import { mountPlain, orcaLists, type PlainWorker } from './testing'

const SESSION = '11111111-2222-4333-8444-555555555555'
let root: string
let app: ReturnType<typeof createApp> | null
let store: Store
let server: string
let host: MockHost
let worker: PlainWorker
let ends: (() => void)[]
const web = () => path.join(root, 'ann', 'web')

/** The workspaces of this Orca: one here, one behind SSH and one in WSL, in these folders. */
const workspaces = (there = '/work/app', ubuntu = '/work/app') => ({
  truncated: false, workspaces: [['here', 'local', web()], ['there', 'ssh:box', there], ['ubuntu', 'wsl:Ubuntu', ubuntu]].map(([id, hostId, folder]) => ({ id, kind: 'worktree', name: id, project: 'app', projectId: id, path: folder, branch: 'main', hostId }))
})

beforeEach(async () => {
  await listOlder([], Infinity, 1) // begins anew: what was found for the test before is not gone on with
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-own-'))
  const [home, folder] = [path.join(root, 'ann'), path.join(root, 'ann', '.claude', 'projects', '-web')]
  for (const one of [web(), folder, path.join(home, '.claude', 'sessions')]) mkdirSync(one, { recursive: true })
  const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: web(), sessionId: SESSION, version: '1', message: { role: 'user', content: '这台上的' } }
  writeFileSync(path.join(folder, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
  process.env.HOME = process.env.USERPROFILE = home
  delete process.env.CLAUDE_CONFIG_DIR
  process.env.ORCA_APP_RESOURCES_PATH = path.join(root, 'orca')
  ends = []
  store = new Store(':memory:')
  app = createApp({ store, setupCode: 'setup' })
  await new Promise<void>((resolve) => app!.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  host = mockHost({
    results: {
      'secrets.protection': { status: 'unavailable' }, 'workspace.list': workspaces(), 'agents.list': { agents: [] }, 'agent.listSessions': { truncated: false, sessions: [] },
      'agent.resume': { terminalId: 'resumed', started: true }, 'terminal.create': { terminalId: 'started' }, 'terminal.focus': { focused: true }
    }
  })
  worker = await mountPlain(main, { host })
  await worker.request('team.join', { server, name: '安', code: 'setup' })
  await until(async () => (await worker.request('computers.list')).some(({ place, online }) => place === 'local' && online))
  await until(async () => (await worker.request('team.status')).blocks?.includes('own'))
})
afterEach(async () => {
  for (const end of ends) end()
  await worker.deactivate()
  await app?.stop()
  delete process.env.ORCA_APP_RESOURCES_PATH
  rmSync(root, { recursive: true, force: true })
})

async function until<T>(check: () => Promise<T> | T): Promise<NonNullable<T>> {
  for (const end = Date.now() + 8_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 40))) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}
const refusalOf = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)
/** Another login of the same person, as in an Orca elsewhere. */
async function again(): Promise<ServerLink> {
  const { code } = await worker.request('team.invite', { self: true })
  return new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '', code })).token })
}

type Does = Record<string, (params: any, claim: () => Promise<unknown>) => unknown>
/** A computer of hers that is connected, and does this when it is asked. @returns what the server calls it, and what it was asked */
async function computer(name: string, place: string, does: Does) {
  const link = await again()
  const { id: hostId } = await link.call('POST', '/api/hosts', { name, place }) as { id: string }
  const asked: [method: string, params: Record<string, unknown>][] = []
  const stop = new AbortController()
  ends.push(() => stop.abort())
  void link.listen(`/api/hosts/${hostId}/events?claims=1`, ({ type, data }: { type: string; data: any }) => {
    if (type !== 'call') return
    if (data.method !== 'ping') asked.push([data.method, data.params])
    const claim = () => link.call('POST', `/api/calls/${data.callId}/claim`, {})
    void Promise.resolve().then(() => does[data.method]?.(data.params, claim)).then((value) => ({ value: value ?? null }), ({ code = 'failed', message }) => ({ error: { code, message } }))
      .then((answer) => link.call('POST', `/api/calls/${data.callId}`, answer)).catch(() => {})
  }, stop.signal)
  await until(async () => (await worker.request('computers.list')).some((one) => one.hostId === hostId && one.online))
  return { hostId, asked, link }
}
/** What the program there lists. */
const lists = (sessions: object[], more: object = {}) => ({
  'sessions.list': () => ({ sessions: sessions.map((one) => ({ title: '那边的', updatedAt: 5, model: '', branch: 'main', project: 'app', folder: '/work/app', state: 'closed', sharedId: null, ...one })), agents: ['claude', 'codex', 'opencode'], others: {}, codex: { kind: 'read', unreadable: 0 }, alsoHere: [], ...more })
})
const rowsOf = async (hostId: string) => (await worker.request('computers.allSessions', { hostId })).sessions
const about = ({ id, sharedId, ownId, onlyOn, hasTwin, hostId }: ListedSession) => ({ id, sharedId, ownId, onlyOn, hasTwin, hostId })

for (const [what, name, place] of [['behind SSH', '开发机', 'ssh:box'], ['in WSL', '虚拟机', 'wsl:Ubuntu'], ['with an Orca of its own', '家里的', 'local']] as const) {
  test(`a session on a computer ${what} goes by that computer, and is read, by way of the server, only when its page is opened (W5, W: nothing in advance)`, async () => {
    const there = await computer(name, place, { ...lists([{ id: 'x' }]), 'own.items': () => [{ seq: 1, id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '那边说的' }] }] })
    assert.deepEqual((await rowsOf(there.hostId)).map(about), [{ id: 'x', sharedId: null, ownId: `at ${there.hostId} x`, onlyOn: there.hostId, hasTwin: undefined, hostId: there.hostId }])
    assert.deepEqual(there.asked.map(([method]) => method), ['sessions.list'])
    const { turns } = await worker.request('session.page', { id: `at ${there.hostId} x` })
    assert.deepEqual([turns.map(({ text }) => text), there.asked.at(-1)?.[0], (there.asked.at(-1)?.[1] as { sessionId: string }).sessionId], [['那边说的'], 'own.items', 'x'])
  })
}

test('what a program ran can be asked for, though it goes by no computer; with the block turned off on the server, nothing on another computer can (W15, W11)', async () => {
  const there = await computer('家里的', 'local', lists([{ id: 'ran', byProgram: true }]))
  const [row] = await rowsOf(there.hostId)
  assert.deepEqual([row!.hostId, row!.ownId, row!.onlyOn, row!.composer], [null, `at ${there.hostId} ran`, there.hostId, { kind: 'none', why: 'program' }])
  store.turnFeature('own', false)
  assert.match(await refusalOf(worker.request('session.page', { id: `at ${there.hostId} ran` })), /没有这个接口/, 'at once, also for a panel that knew how to ask')
  await worker.deactivate()
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).blocks?.includes('queue'))
  assert.equal((await rowsOf(there.hostId))[0]!.ownId, undefined, 'and the next one offers nothing that would not work')
})

test('a program from before does not say the folder of a session, and gives nothing of it away: its title is listed, and nothing is offered that would not work (W: older ones on the other computer)', async () => {
  const there = await computer('家里的', 'local', lists([{ id: 'x', folder: undefined }], { alsoHere: undefined }))
  assert.deepEqual((await rowsOf(there.hostId)).map((row) => [row.title, ...Object.values(about(row))]), [['那边的', 'x', null, undefined, there.hostId, undefined, there.hostId]])
  await computer('旧的', 'ssh:box', { 'sessions.list': () => [{ id: 'y', title: '更旧的', updatedAt: 5, state: 'closed', sharedId: null }] })
  const old = (await worker.request('computers.list')).find(({ place }) => place === 'ssh:box')!
  assert.deepEqual((await rowsOf(old.hostId!)).map(({ title, ownId }) => [title, ownId]), [['更旧的', undefined]])
})

test('of two copies under one name only that of the computer that the server goes by is the shared one; the other is a row of its own that says so (V1)', async () => {
  const [does, ofHome]: Does[] = [{}, {}]
  const [box, home] = [await computer('开发机', 'ssh:box', does), await computer('家里的', 'local', ofHome)]
  const { id } = await box.link.call('POST', '/api/sessions', { hostId: box.hostId, sourceId: 'x', title: '共享着的', project: 'app', shared: true, access: { visibility: 'team', role: 'view' } })
  await box.link.call('PUT', `/api/sessions/${id}/items`, { hostId: box.hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '说过的' }] }] }) // before that, no list has it
  // Either program knows that the server has one of this name.
  Object.assign(does, lists([{ id: 'x', sharedId: id }]))
  Object.assign(ofHome, lists([{ id: 'x', sharedId: id }]))
  await until(async () => (await rowsOf(box.hostId))[0]!.visibility === 'team') // several computers are read at once, with one question to the server for a moment
  assert.deepEqual((await rowsOf(box.hostId)).map(({ sharedId, onlyOn, hasTwin, visibility }) => [sharedId, onlyOn, hasTwin, visibility]), [[id, undefined, undefined, 'team']])
  assert.deepEqual((await rowsOf(home.hostId)).map(about), [{ id: 'x', sharedId: null, ownId: `at ${home.hostId} x`, onlyOn: home.hostId, hasTwin: true, hostId: home.hostId }])
  Object.assign(ofHome, lists([{ id: 'x', sharedId: id }], { alsoHere: [box.hostId] }))
  assert.deepEqual((await rowsOf(home.hostId)).map(({ sharedId, hasTwin }) => [sharedId, hasTwin]), [[id, undefined]], 'where the server knows that very computer by the other name as well, it is the same one')
})

/** Presses 打开 for a session of this agent that began in this folder there. `isThere`: the folder is. */
async function press(place: string, sessionId: string, cwd: string, isThere = true): Promise<string> {
  const there = (await worker.request('computers.list')).find((one: Computer) => one.place === place)!
  state = { state: sessionId.includes(':') ? 'unknown' : 'closed', cwd, hasFolder: isThere }
  return refusalOf(worker.request('session.show', { hostId: there.hostId!, sessionId }))
}
let state: object = {}
const says = { 'session.state': ({ folders = [] }: { folders?: string[] }) => ({ ...state, there: folders.map(() => true) }) }

for (const [what, place, workspace] of [['behind SSH', 'ssh:box', 'there'], ['in WSL', 'wsl:Ubuntu', 'ubuntu']] as const) {
  test(`${what}: with only the folder above open in Orca, Claude and Codex go to their own first, and an agent that only Orca can resume is not started in the wrong one (M3-3)`, async () => {
    await computer(what, place, says)
    assert.equal(await press(place, 's', '/work/app/sub'), '')
    assert.equal(await press(place, 'codex:c', '/work/app/sub'), '')
    assert.deepEqual(host.callsOf('terminal.create').map((call) => (call as { command: string }).command.split(' && ')[0]), ['cd /work/app/sub', 'cd /work/app/sub'])
    assert.equal(await press(place, 'opencode:o', '/work/app/sub'), '它只能从自己的文件夹接着聊，/work/app/sub 没有加到 Orca，插件也加不了：在 SSH 电脑和 WSL 里，Orca 只让人在它自己的窗口里加。在 Orca 左边栏里加上它，再点一次')
    assert.deepEqual(host.callsOf('agent.resume'), [])
    assert.equal(await press(place, 'opencode:o', '/work/app'), '')
    assert.deepEqual(host.callsOf('agent.resume'), [{ workspaceId: workspace, agent: 'opencode', sessionId: 'o' }])
    assert.equal(await press(place, 'opencode:gone', '/work/deleted', false), '', 'its folder is gone: it goes on in a workspace, as in Orca')
    assert.equal(host.callsOf('agent.resume').length, 2)
  })
}

test('words that were for nobody else do not go into a session that was shared after its owner wrote them: they come back with who sees it (V2)', async () => {
  const typed: string[] = []
  const does: Does = { async say({ text }, claim) { await claim(); typed.push(text); return { queued: null } } }
  const there = await computer('家里的', 'local', does)
  const say = (text: string) => worker.finish('say', { id: `at ${there.hostId} x`, text, messageId: crypto.randomUUID() })
  assert.equal((await say('没共享时说的')).outcome, 'sent')
  const { code } = await worker.request('team.invite', { self: false })
  await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '博', code })
  await there.link.call('POST', '/api/sessions', { hostId: there.hostId, sourceId: 'x', title: '刚共享的', project: 'app', shared: true, access: { visibility: 'team', role: 'view' } })
  assert.deepEqual(await say('发出去那一刻的'), { outcome: 'not_sent', why: '这个会话已经共享给全团队 1 个人，他们会看到这句，所以没有送进去' })
  assert.deepEqual(typed, ['没共享时说的'])
})

test('opened anew while the server is away, 我的 has what is on this computer, and a session of it can be read (W14)', async () => {
  await worker.deactivate()
  await app!.stop()
  app = null
  worker = await mountPlain(main, { host })
  const here = await until(async () => {
    const one = await worker.request('computers.here')
    return one.reads ? one : null
  })
  assert.equal(here.online, false)
  const { sessions } = await worker.request('computers.allSessions', { hostId: here.hostId! })
  assert.deepEqual(sessions.map(({ title, ownId }) => [title, ownId]), [['这台上的', `here ${SESSION}`]])
  assert.deepEqual((await worker.request('session.page', { id: `here ${SESSION}` })).turns.map(({ text }) => text), ['这台上的'])

  await worker.finish('takeOver', { id: `here ${SESSION}`, workspaceId: 'here', way: 'terminal' })
  const { sessionId } = host.callsOf('agent.resume').at(-1) as { sessionId: string }
  assert.notEqual(sessionId, SESSION)
  const copy = await until(() => worker.request('session.page', { id: `here ${sessionId}` }))
  assert.ok(copy.turns.some(({ text }) => text === '这台上的'), 'and copied here, for which no server is needed either (the first review of matrix-gaps, 9)')
})

test('a computer that says nothing about its older sessions fails for itself alone (W12)', async () => {
  await computer('开发机', 'ssh:box', { 'sessions.list': () => { throw new Error('那台电脑读不了') } })
  host.respond('agent.listSessions', () => { throw hostError('action_failed') })
  const older = (place: string) => worker.request('computers.olderSessions', { place, before: Date.now() + 60_000, limit: 50 })
  assert.equal(await refusalOf(older('ssh:box')), '那台电脑读不了')
  assert.deepEqual((await older('local')).sessions.map(({ title }) => title), ['这台上的'])
})

test('its folder is gone, and so is that of a workspace: it goes on in one that is there, and in none if there is none (matrix-gaps, first review 11, second 12)', async () => {
  const [app, other] = ['app', 'other'].map((name) => ({ id: name, kind: 'worktree', name, project: 'app', projectId: name, path: `/work/${name}`, branch: 'main', hostId: 'ssh:box' }))
  host.respond('workspace.list', { truncated: false, workspaces: [app, other] })
  let standing = ['/work/other']
  await computer('开发机', 'ssh:box', { 'session.state': ({ folders = [] }: { folders?: string[] }) => ({ ...state, there: folders.map((one) => standing.includes(one)) }) })
  assert.equal(await press('ssh:box', 'opencode:o', '/work/app/sub', false), '')
  assert.deepEqual(host.callsOf('agent.resume'), [{ workspaceId: 'other', agent: 'opencode', sessionId: 'o' }])
  standing = []
  assert.match(await press('ssh:box', 'opencode:p', '/work/app/sub', false), /在 Orca 里一个工作区都没有，插件也加不了/)
  assert.equal(host.callsOf('agent.resume').length, 1)
})

test('小李 leaves a team and joins another one, whose server does not answer yet: a session that was shared in the first one does not stand in 我的 as shared', async () => {
  const hostIdHere = () => until(async () => (await worker.request('computers.here')).hostId)
  const [before, link] = [await hostIdHere(), await again()]
  orcaLists(host, [{ sessionId: 'c1', agent: 'codex', title: '修登录' }])
  const { id } = await link.call('POST', '/api/sessions', { hostId: before, sourceId: 'codex:c1', title: '修登录', project: 'web', shared: true, access: { visibility: 'team', role: 'view', grants: [] } }) as { id: string }
  await link.call('PUT', `/api/sessions/${id}/items`, { hostId: before, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '一' }] }] })
  const row = async (hostId: string, soon = false) => (await worker.request('computers.allSessions', { hostId, soon })).sessions.find(({ title }) => title === '修登录')!
  await until(async () => (await row(before)).visibility === 'team')

  const next = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise<void>((resolve) => next.server.listen(0, '127.0.0.1', resolve))
  const proxy = await startProxy(`http://127.0.0.1:${(next.server.address() as { port: number }).port}`)
  proxy.treat = (url: string) => (url.startsWith('/api/sessions?') ? 'hang' : null)
  try {
    await worker.request('team.leave')
    await worker.request('team.join', { server: proxy.server, name: '安', code: 'setup' })
    const { visibility, sharedId } = await row(await hostIdHere(), true)
    assert.deepEqual([visibility, sharedId], ['private', null])
  } finally {
    await worker.deactivate()
    proxy.end()
    await next.stop()
  }
})
