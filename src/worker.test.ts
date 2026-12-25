/** The worker as Orca runs it, against a real team server; only Orca itself is a stand-in. */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { hostname, tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, hostError, mockHost, test, type MockHost } from 'orca/testing'
import { connectCommand } from '../host/connect-command.mjs'
import { CONNECTED } from '../host/connect-titles.mjs'
import { filesBelow } from '../host/files.mjs'
import { type ServerError, ServerLink } from '../host/link.mjs'
import { knownPrograms } from '../host/program-files.mjs'
import { createApp } from '../server/app.mjs'
import { hostProgram } from '../server/host-files.mjs'
import { Store } from '../server/store.mjs'
import { appendLines, codexFile, codexWriter, THREAD } from '../test/codex-sessions.mjs'
import { orcaIn, startClaude, startLine, startProxy } from '../test/stand-ins.mjs'
import { installOrca } from '../test/windows-orca.mjs'
import type { Filter, HandedOff, Job, TakenOver, Work } from './protocol'
import * as main from './worker'
import { keptBy, mountPlain, orcaLists, type PlainWorker } from './worker/testing'
import { removeMember } from '../server/test/removing.mjs'

/** Of this run alone: whether its agent still runs is looked up among all programs of the computer, by this name (processes.ts), and other test files run beside this one. */
const SESSION: string = randomUUID()
const { platform } = process
let root: string
let store: Store
let app: ReturnType<typeof createApp>
let server: string
let host: MockHost
let worker: PlainWorker
/** 安 joined in this Orca; 博 is a colleague somewhere else. */
let ann: { home: string; web: string }
let bob: ServerLink

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-worker-'))
  ann = { home: path.join(root, 'ann'), web: path.join(root, 'ann', 'web') }
  mkdirSync(path.join(ann.home, '.claude', 'sessions'), { recursive: true })
  mkdirSync(ann.web, { recursive: true })
  writeSession(ann.home, ann.web, '修登录')
  // The worker must not touch this person's own files.
  process.env.HOME = process.env.USERPROFILE = ann.home
  delete process.env.CLAUDE_CONFIG_DIR
  // Nor may it find an Orca that is installed here.
  process.env.ORCA_APP_RESOURCES_PATH = path.join(root, 'orca')

  store = new Store(':memory:')
  app = createApp({ store, setupCode: 'setup', times: { ping: 300, pong: 1_500 } })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  host = mockHost({
    results: {
      'secrets.protection': { status: 'unavailable' },
      'workspace.list': openWorkspaces(),
      'agent.resume': { terminalId: 'resumed', started: true },
      'agent.launch': { terminalId: 'launched' },
      'agents.list': { agents: [] },
      'terminal.focus': { focused: true },
      'terminal.close': { closed: true }
    }
  })
  worker = await mountPlain(main, { host })
  await worker.request('team.join', { server, name: '安', code: 'setup' })
  const { code } = await worker.request('team.invite', { self: false })
  bob = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '博', code })).token })
  await until(async () => (await here()).online)
})

afterEach(async () => {
  await worker.deactivate()
  while (await endPrograms()) await new Promise((resolve) => setTimeout(resolve, 50))
  await app.stop()
  Object.defineProperty(process, 'platform', { value: platform })
  delete process.env.ORCA_APP_RESOURCES_PATH
  rmSync(root, { recursive: true, force: true })
})

/**
 * From here on, the plugin takes this for a Windows computer, with Orca installed on it. `claude` is Claude Code's note of
 * what 安's session is at, or null once it is closed; `hears`: in which terminals Orca has that session.
 */
async function onWindows() {
  await worker.deactivate()
  Object.defineProperty(process, 'platform', { value: 'win32' })
  const orca = installOrca(root)
  process.env.ORCA_APP_RESOURCES_PATH = orca.resources
  const note = path.join(ann.home, '.claude', 'sessions', `${process.pid}.json`)
  const claude = (status: string | null) => (status ? writeFileSync(note, JSON.stringify({ pid: process.pid, sessionId: SESSION, status, version: '2.1.358' })) : rmSync(note))
  const hears = (...terminals: string[]) => host.respond('agents.list', { agents: terminals.map((terminalId) => ({ terminalId, sessionId: SESSION, title: null, agent: 'claude', state: 'done', stateStartedAt: 1 })) })
  hears()
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online && (await here()).online)
  return { orca, claude, hears }
}

/** Those on the computers that were connected here, also when a test failed half-way. @returns whether there were any left */
const endPrograms = () => new Promise<boolean>((resolve) => execFile('pkill', ['-f', `${root}/.*/host/main\\.mjs`], (none) => resolve(!none)))

/** What Orca has open: a workspace on this computer, and one on a computer that it reaches over SSH, in `folder` there. */
const openWorkspaces = (folder = '/srv/api') => ({
  truncated: false,
  workspaces: [
    { id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: ann.web, branch: 'main', hostId: 'local' },
    { id: 'there', kind: 'worktree', name: 'fix', project: 'api', projectId: 'q', path: folder, branch: 'fix', hostId: 'ssh:box' }
  ]
})

/** What Orca types into a terminal that it opens on another computer runs here, with `home` for that computer's files. Once it has ended well, the terminal is called as the program there would call it. */
function terminalsRunIn(home: string): void {
  let title = ''
  host.respond('terminal.list', () => ({ terminals: [{ id: 'connecting', title }], truncated: false }))
  host.respond('terminal.create', ({ command }: { command: string }) => {
    execFile('sh', ['-c', command], { env: { HOME: home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` } }, (error) => {
      if (!error) title = CONNECTED
    })
    return { terminalId: 'connecting' }
  })
}

const here = async () => (await worker.request('computers.list')).find(({ place }) => place === 'local')!
/** The sessions on one of 安's computers, on this one unless it is said which. */
const ownSessions = async (hostId?: string) => (await worker.request('computers.allSessions', { hostId: hostId ?? (await here()).hostId! })).sessions
const calls = (method: string) => host.callsOf(method)

async function until<T>(check: () => Promise<T> | T): Promise<NonNullable<T>> {
  for (const end = Date.now() + 8_000; Date.now() < end;) {
    const found = await check()
    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Did not happen: ${check}`)
}

function writeSession(home: string, cwd: string, words: string, sessionId = SESSION): void {
  const folder = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(folder, { recursive: true })
  const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId, version: '1', message: { role: 'user', content: words } }
  writeFileSync(path.join(folder, `${sessionId}.jsonl`), `${JSON.stringify(record)}\n`)
}

/** Signs 安 in once more, through what is to stand between this Orca and the server. */
async function rejoinThrough(proxy: { server: string }): Promise<void> {
  const { code } = await worker.request('team.invite', { self: true })
  await worker.request('team.leave')
  await worker.request('team.join', { server: proxy.server, name: '安', code })
}

/** Another login of 安's, as in an Orca on another computer. */
async function annElsewhere(): Promise<ServerLink> {
  const { code } = await worker.request('team.invite', { self: true })
  return new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '', code })).token })
}

/** What a program does with all that the server asks it, if only whether it is still there: one that says nothing is cut off soon. */
const saysNothingIsKnown = (me: ServerLink) => ({ type, data }: { type: string; data: { callId: string } }) => {
  if (type === 'call') void me.call('POST', `/api/calls/${data.callId}`, { value: null }).catch(() => {})
}

/** What someone hears whose request does not work out; nothing if it does. */
const refusalOf = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)

/** A session of 博's that the whole team may write into. `bring` says all that is in it, as his computer does. */
async function bobsSession(about = {}) {
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId: 's', title: '博的', project: 'web', shared: true, access: { visibility: 'team', role: 'edit' }, ...about })
  const bring = (count: number) => bob.call('PUT', `/api/sessions/${id}/items`, {
    hostId, currentFrom: 0, items: Array.from({ length: count }, (_, at) => ({ id: `i${at}`, kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: `第 ${at + 1} 句` }] }))
  })
  return { id, hostId, bring }
}

async function share(role: 'view' | 'edit') {
  const { hostId } = await here()
  const { id, ...how } = await worker.finish('share', { hostId: hostId!, sessionId: SESSION, access: { visibility: 'team', role, grants: [] } })
  return { id: id!, ...how }
}

test('stays in the team after a restart, and leaves it', async () => {
  assert.equal((await worker.request('team.status')).me?.name, '安')
  await worker.deactivate()
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online)
  assert.deepEqual((await worker.request('team.leave')).me, null)
  assert.deepEqual(keptBy(host), {})
  await assert.rejects(worker.request('sessions.list', {}), /还没有加入团队/)
  assert.deepEqual(worker.refusals, [])
})

test('says what is wrong with an address that is not the team server’s, and joins nothing', async () => {
  await worker.request('team.leave')
  let status = 200
  const website = createServer((_, response) => response.writeHead(status, { 'content-type': 'text/html' }).end('<!doctype html><p>欢迎</p>'))
  await new Promise<void>((resolve) => website.listen(0, '127.0.0.1', resolve))
  const address = `http://127.0.0.1:${(website.address() as { port: number }).port}`
  const isRefused = async (why: RegExp) => {
    await assert.rejects(worker.request('team.join', { server: address, name: '安', code: 'setup' }), why)
    const { me, server: joined, online } = await worker.request('team.status')
    assert.deepEqual([me, joined, online, keptBy(host)], [null, '', false, {}])
  }
  try {
    for (status of [200, 404, 405]) await isRefused(new RegExp(`${address} 不是团队会话服务器，请检查地址`))
    status = 502 // what stands in front of a team server that is not running says this, too
    await isRefused(new RegExp(`连不上服务器 ${address}，请检查地址和网络`))
  } finally {
    website.closeAllConnections()
    await new Promise((resolve) => website.close(resolve))
  }
  await isRefused(new RegExp(`连不上服务器 ${address}，请检查地址和网络`))
})

test('says why this computer is not connected, and connects in spite of broken notes', async () => {
  const folder = path.join(ann.home, '.orca-team-sessions')
  await worker.deactivate()
  writeFileSync(path.join(folder, 'desktop.json'), '')
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online && (await here()).online)
  assert.equal((await worker.request('team.status')).problem, '')

  await worker.deactivate()
  rmSync(folder, { recursive: true })
  writeFileSync(folder, 'a file where the folder should be')
  worker = await mountPlain(main, { host })
  const { me, problem } = await until(async () => {
    const status = await worker.request('team.status')
    return status.problem ? status : null
  })
  assert.equal(me?.name, '安', 'still in the team')
  assert.match(problem, /^没能写入 .*请检查磁盘空间和文件夹权限（\w+）。处理好以后，重新打开 Orca 会再连一次$/)
  await until(() => worker.posts.some(({ payload }) => (payload as { what: string }).what === 'status'))
  assert.equal((calls('statusBar.update').at(-1) as { tone: string }).tone, 'warning')
})

// Guards 0.2.0-beta.4 and before: where the network went away without a word, the panel said "正在读取" for a minute, and then an address and an English code.
test('on a line that is dead it is said within seconds that the server cannot be reached, in plain words; once that is back, so it is said as well', async () => {
  const proxy = await startProxy(server)
  try {
    await rejoinThrough(proxy)
    const isOnline = async () => (await worker.request('team.status')).online
    await until(isOnline)
    proxy.treat = () => 'hang'
    const began = Date.now()
    const answer = await worker.answer('sessions.list', {})
    assert.deepEqual(answer, { ok: false, kind: 'unreachable', text: '连不上服务器' })
    assert.ok(Date.now() - began < 7_000 && !await isOnline())
    proxy.treat = () => null
    await until(isOnline)
    assert.ok((await worker.answer('sessions.list', {})).ok)
  } finally {
    await worker.deactivate()
    proxy.end()
  }
})

test('stays connected with a server that asks whether it is there', async () => {
  for (const end = Date.now() + 2_500; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    assert.deepEqual([(await worker.request('team.status')).online, (await here()).online], [true, true])
  }
})

test('this computer is not connected yet while the server knows it but cannot reach it', async () => {
  const proxy = await startProxy(server)
  try {
    proxy.treat = (url: string) => (/^\/api\/hosts\/[^/]+\/events/.test(url) ? 502 : null)
    await rejoinThrough(proxy)
    await until(async () => (await worker.request('team.status')).online && (await here()).hostId)
    assert.equal((await here()).online, false)
    proxy.treat = () => null
    await until(async () => (await here()).online)
  } finally {
    await worker.deactivate()
    proxy.end()
  }
})

test('86 号：an administrator removes someone: what they shared is gone from the server', async () => {
  const [me, leaver] = [(await worker.request('team.status')).me!, (await bob.call('GET', '/api/me')).id]
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const share = (sourceId: string, access: object): Promise<{ id: string }> => bob.call('POST', '/api/sessions', { hostId, sourceId, title: sourceId, project: 'web', shared: true, access })
  const forMe = await share('给安的', { visibility: 'people', grants: [{ userId: me.id, role: 'view' }] })
  const goes = await worker.request('team.goesWith', { userId: leaver })
  assert.deepEqual(goes, { sessions: 1, bots: 0, hasSubs: false })
  assert.deepEqual(await worker.answer('team.removeMember', { userId: leaver, goes: { ...goes, sessions: 0 } }).then(({ ok, ...failure }) => failure), { kind: 'refused', text: '会一起删掉的刚刚变了。上面是现在的数，看一眼再点' })
  await worker.request('team.removeMember', { userId: leaver, goes })
  assert.deepEqual([await worker.request('session.get', { id: forMe.id }), await worker.request('sessions.list', {})], [null, []])
  assert.ok((await worker.request('team.members')).find((one) => one.id === leaver)?.leftAt)
})

test('whoever takes another name is called so here at once, and by everybody; one that somebody has is refused in the server’s words', async () => {
  await worker.request('team.rename', { name: ' 小安 ' })
  assert.equal((await worker.request('team.status')).me!.name, '小安')
  assert.ok((await bob.call('GET', '/api/users')).some(({ name }: { name: string }) => name === '小安'))
  assert.deepEqual(await worker.answer('team.rename', { name: '博' }).then(({ ok, ...failure }) => failure), { kind: 'refused', text: '这个名字有人在用，或者以前用过，换一个' })
  // On another computer of theirs: this one hears it.
  const { id } = await worker.request('team.invite', { self: true }).then(async ({ code }) => {
    const { token } = await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '', code })
    const there = new ServerLink({ server, token })
    await there.call('PUT', '/api/settings/name', { name: '安安' })
    return there.call('GET', '/api/me')
  })
  await until(async () => (await worker.request('team.status')).me!.name === '安安')
  assert.equal((await worker.request('team.status')).me!.id, id)
})

test('an administrator turns a page off and on: the panel knows it without being opened anew', async () => {
  assert.deepEqual((await worker.request('team.pages')).map(({ label, isOn }) => [label, isOn]), [['飞书', true], ['知识', true], ['技能', true]])
  await worker.request('team.turnPage', { name: 'skills', isOn: false })
  await until(async () => (await worker.request('team.status')).off?.includes('skills'))
  assert.equal((await worker.request('team.pages')).find(({ name }) => name === 'skills')?.isOn, false)
  await worker.request('team.turnPage', { name: 'skills', isOn: true })
  await until(async () => (await worker.request('team.status')).blocks?.includes('skills'))
})

test('an administrator gives someone a new login', async () => {
  const { id } = await bob.call('GET', '/api/me')
  const { server: address, code } = await worker.request('team.relogin', { userId: id })
  assert.equal(address, server)
  const again = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '', code })).token })
  assert.equal((await again.call('GET', '/api/me')).id, id)
  assert.match(await refusalOf(bob.call('GET', '/api/me')), /登录已失效/, 'what was signed in before is not any more')
})

const REMOVED = '你已经被移出这个团队。如果是误操作，请联系管理员'

test('someone who was removed while Orca was closed hears it later; one whose login ended otherwise hears that', async () => {
  const me = (await worker.request('team.status')).me!
  const bobsId = (await bob.call('GET', '/api/me')).id
  await worker.request('team.promote', { userId: bobsId })
  const relogin = async () => (await bob.call('POST', `/api/users/${me.id}/relogin`)).code
  await worker.deactivate()
  await removeMember(bob, me.id)
  worker = await mountPlain(main, { host })
  assert.equal((await until(async () => {
    const status = await worker.request('team.status')
    return status.me === null && status.problem ? status : null
  })).problem, REMOVED)

  await worker.request('team.join', { server, name: '安', code: await relogin() })
  await until(async () => (await worker.request('team.status')).online)
  await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '', code: await relogin() }) // on another computer
  await until(async () => (await worker.request('team.status')).me === null)
  assert.match((await worker.request('team.status')).problem, /^登录已失效。.*“成员”里给你“重新登录码”.*“设置和成员 → 我的电脑”里点“添加电脑”/)
})

test('86 号：someone who is removed brings nothing more, and what they shared is gone; once they are back, on the same computer, nothing is shared until they share it', async () => {
  const { id } = await share('view')
  const before = await here()
  const me = (await worker.request('team.status')).me!
  const said = async () => (await bob.call('GET', `/api/sessions/${id}/items`)).length
  const bobsId = (await bob.call('GET', '/api/me')).id
  await worker.request('team.promote', { userId: bobsId })
  await removeMember(bob, me.id)
  await until(async () => (await worker.request('team.status')).me === null)
  assert.equal((await worker.request('team.status')).problem, REMOVED)
  // The login of then stays for a moment: with it, what others had waiting here is taken out first (#takeOutLeft in team.ts).
  await until(() => Object.keys(keptBy(host)).length === 0)
  const file = path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'), `${SESSION}.jsonl`)
  const next = { type: 'user', uuid: 'u2', parentUuid: 'u1', isSidechain: false, timestamp: new Date().toISOString(), cwd: ann.web, sessionId: SESSION, version: '1', message: { role: 'user', content: '离开以后写的' } }
  writeFileSync(file, `${readFileSync(file, 'utf8')}${JSON.stringify(next)}\n`)
  await new Promise((resolve) => setTimeout(resolve, 2_500))
  const isGone = () => assert.rejects(said(), (error) => (error as ServerError).code === 'not_found')
  await isGone()

  const { code } = await bob.call('POST', `/api/users/${me.id}/relogin`)
  const back = await worker.request('team.join', { server, name: '安', code })
  assert.deepEqual([back.me, back.problem], [{ ...me, isAdmin: false }, ''])
  await until(async () => (await here()).online)
  assert.equal((await here()).hostId, before.hostId, 'the same computer')
  await new Promise((resolve) => setTimeout(resolve, 2_500))
  await isGone()
  assert.deepEqual(await bob.call('GET', '/api/sessions'), [])
  const anew = await share('view')
  assert.equal((await bob.call('GET', `/api/sessions/${anew.id}/items`)).length, 2)
})

test('someone who is made an administrator is one at once', async () => {
  const { code } = await worker.request('team.invite', { self: false })
  const dan = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '丹', code })).token })
  await worker.request('team.promote', { userId: (await dan.call('GET', '/api/me')).id })
  await worker.request('team.leave')
  await worker.request('team.join', { server, name: '新人', code: (await dan.call('POST', '/api/invites', {})).code })
  await until(async () => (await worker.request('team.status')).online)
  const { me } = await worker.request('team.status')
  assert.equal(me?.isAdmin, false)
  await dan.call('POST', `/api/users/${me!.id}/promote`)
  await until(async () => (await worker.request('team.status')).me?.isAdmin)
})

test('shares a session, which a colleague then sees, and hears what they do', async () => {
  const { hostId } = await here()
  const [own] = await ownSessions(hostId!)
  assert.deepEqual([own.title, own.sharedId], ['修登录', null])
  const { id } = await share('view')
  assert.deepEqual((await bob.call('GET', '/api/sessions')).map((session: { id: string }) => session.id), [id])
  assert.equal((await ownSessions(hostId!))[0].visibility, 'team')
  await bob.call('GET', `/api/sessions/${id}/items`)
  assert.deepEqual(store.visitsOf(id).map(({ name, kind }: { name: string; kind: string }) => [name, kind]), [['博', 'view']])
  const bobsId = (await bob.call('GET', '/api/me')).id as string
  await worker.request('session.setAccess', { id, access: { visibility: 'people', role: 'view', grants: [{ userId: bobsId, role: 'edit' }] } })
  assert.deepEqual((await ownSessions(hostId!))[0].grants, [{ userId: bobsId, name: '博', role: 'edit' }], 'and reads in her own list who may do what')
  const { turns } = await worker.request('session.page', { id })
  assert.deepEqual(turns.map(({ from, text }) => [from, text]), [['person', '修登录']])
  await until(() => worker.posts.some(({ payload }) => (payload as { what: string }).what === 'items'))
})

test('says of every message from the team who wrote it, and of every session whether this person may write into it and why not', async () => {
  const { id, hostId } = await bobsSession()
  const said = (item: string, text: string) => ({ id: item, kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text }] })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [said('a', '博自己打的'), said('b', '【安】安发的'), said('c', '【博】博从别处发的'), said('d', '【路人】照原样')] })
  const me = (await worker.request('team.status')).me!
  const { turns } = await worker.request('session.page', { id })
  assert.deepEqual(turns.toReversed().map(({ text, by }) => [text, by?.name ?? null, by?.id === me.id]), [['博自己打的', null, false], ['安发的', '安', true], ['博从别处发的', '博', false], ['【路人】照原样', null, false]])

  // 博's computer is connected and says what the session is at.
  const stop = new AbortController()
  await new Promise<void>((resolve) => void bob.listen(`/api/hosts/${hostId}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  const be = (state: string) => bob.call('PUT', `/api/sessions/${id}/state`, { hostId, state })
  const give = (role: string) => bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role, grants: [] })
  /** As each request says it that tells the panel of the session. */
  const composers = async () => {
    const opening = await worker.request('panel.open', { filter: {} })
    const listed = opening.team?.ok ? opening.team.value.sessions.find((session) => session.id === id)?.composer : undefined
    return [listed, (await worker.request('sessions.list', {})).find((session) => session.id === id)?.composer, (await worker.request('session.get', { id }))?.composer]
  }
  const everywhere = (composer: object) => [composer, composer, composer]
  try {
    await be('idle')
    assert.deepEqual(await composers(), everywhere({ kind: 'direct' }))
    await give('view')
    assert.deepEqual(await composers(), everywhere({ kind: 'none', why: 'view' }))
    await give('edit')
    await be('waiting')
    assert.deepEqual(await composers(), everywhere({ kind: 'direct', waits: true }), 'what is written now the server keeps until he has decided')
    await be('idle')
    const userId = (await worker.request('team.people')).find(({ name }) => name === '博')!.id
    await worker.request('team.removeMember', { userId, goes: await worker.request('team.goesWith', { userId }) })
    assert.deepEqual(await composers(), everywhere(undefined as never), 'he has left, and with him what he shared')
  } finally {
    stop.abort()
  }
  const { hostId: mine } = await here()
  assert.deepEqual((await ownSessions(mine!)).map(({ title, composer }) => [title, composer]), [['修登录', { kind: 'own' }]])
})

test('one’s own list says of a session on the server what it waits for, as the team’s list does', async () => {
  const input = { questions: [{ question: '用方案一还是方案二？', options: [{ label: '方案一' }, { label: '方案二' }] }] }
  const asking = { type: 'assistant', uuid: 'u2', parentUuid: 'u1', isSidechain: false, timestamp: '2026-12-22T08:00:00.000Z', cwd: ann.web, sessionId: SESSION, version: '1', message: { id: 'm1', role: 'assistant', model: 'claude-opus', content: [{ type: 'tool_use', id: 'c1', name: 'AskUserQuestion', input }] } }
  appendFileSync(path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'), `${SESSION}.jsonl`), `${JSON.stringify(asking)}\n`)
  const { hostId } = await here()
  await share('view')
  const claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'term' } })
  try {
    await claude.become('waiting')
    const own = await until(async () => (await ownSessions(hostId!)).find(({ state, doing }) => state === 'waiting' && doing))
    const { at, ...asked } = own.doing!
    assert.deepEqual(asked, { name: 'AskUserQuestion', about: '', asks: [{ text: '用方案一还是方案二？', options: ['方案一', '方案二'] }] })
    // By the clock of the server, which takes for a difference of the clocks also how long the content was on its way.
    assert.ok(at! >= Date.parse(asking.timestamp) && at! < Date.parse(asking.timestamp) + 10_000, new Date(at!).toISOString())
    assert.deepEqual((await bob.call('GET', '/api/sessions'))[0].doing, own.doing)
  } finally {
    claude.end()
  }
})

test('its owner, and a colleague who may write into it, are told the same of whether the agent of a session asked before it did something when somebody spoke there last since it was opened', async () => {
  const { hostId } = await here()
  const asking = () => worker.request('session.asking', { hostId: hostId!, sessionId: SESSION })
  assert.deepEqual(await asking(), { isOpen: false, mode: '' }, 'Claude Code noted nothing of that')
  const says = (uuid: string, parentUuid: string, permissionMode: string) => {
    const said = { type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd: ann.web, sessionId: SESSION, version: '1', permissionMode, message: { role: 'user', content: '继续' } }
    appendFileSync(path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'), `${SESSION}.jsonl`), `${JSON.stringify(said)}\n`)
  }
  says('u2', 'u1', 'default')
  const { id } = await share('edit')
  const colleaguesWord = async () => (await bob.call('GET', `/api/sessions/${id}`)) as { state: string; mode?: string }
  const claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'term' } })
  try {
    await claude.become('idle')
    assert.deepEqual(await asking(), { isOpen: true, mode: '' }, 'it asked yesterday, and may have been opened with another setting today')
    await until(async () => (await colleaguesWord()).state === 'idle')
    assert.equal((await colleaguesWord()).mode, undefined)
    says('u3', 'u2', 'bypassPermissions')
    assert.deepEqual(await asking(), { isOpen: true, mode: 'bypassPermissions' })
    await until(async () => (await colleaguesWord()).mode === 'bypassPermissions')
  } finally {
    claude.end()
  }
  await until(async () => (await colleaguesWord()).state === 'closed')
  assert.equal((await colleaguesWord()).mode, undefined)
  const elsewhere = (await bobsSession()).hostId
  assert.equal((await worker.answer('session.asking', { hostId: elsewhere, sessionId: SESSION })).ok, false, 'of nobody else’s')
})

test('gives all of a text of which a page has the beginning, without the name in front of a message from the team; and says so when it is not there any more', async () => {
  const { id, hostId } = await bobsSession()
  const at = new Date().toISOString()
  const [words, output] = ['长'.repeat(6_000), '出'.repeat(9_000)]
  const bring = (marked: string) => bob.call('PUT', `/api/sessions/${id}/items`, {
    hostId, currentFrom: 0, items: [
      { id: `${marked}1`, kind: 'user', at, blocks: [{ t: 'text', text: `【安】${words}` }] },
      { id: `${marked}2`, kind: 'assistant', at, blocks: [{ t: 'text', text: '看一下' }, { t: 'use', id: 'c', name: 'Bash', input: { command: 'cat a' } }] },
      { id: `${marked}3`, kind: 'user', at, blocks: [{ t: 'result', id: 'c', text: output }] }
    ]
  })
  await bring('a')
  const { turns: [turn] } = await worker.request('session.page', { id })
  assert.deepEqual([turn.by?.name, turn.text.length], ['安', 5_000 - '【安】'.length])
  assert.deepEqual(await worker.request('session.whole', { id, of: turn.cut!.of }), { text: words })
  const step = turn.steps[1]
  assert.ok(step.kind === 'calls' && step.calls[0].output.length === 1_500)
  assert.deepEqual(await worker.request('session.whole', { id, of: step.calls[0].outputCut!.of }), { text: output })

  await bring('b')
  await assert.rejects(worker.request('session.whole', { id, of: turn.cut!.of }), /这个会话的内容刚重新传了一遍/)
})

test('many changes at once reach the panel as a few, the last one of them too, and say whether one’s own sessions are among them', async () => {
  const { id, bring } = await bobsSession()
  type Told = { what: string; mine?: boolean; sessionId?: string }
  const posted = (from: number, what: string) => worker.posts.slice(from).map(({ payload }) => payload as Told).filter((change) => change.what === what)
  await until(() => posted(0, 'sessions').some(({ mine }) => mine)) // which it says once it is connected: one’s own may have changed meanwhile
  const [from, begun] = [worker.posts.length, Date.now()]
  for (let count = 1; count < 20; count++) await bring(count)
  const beforeLast = worker.posts.length
  await bring(20)
  await until(() => posted(beforeLast, 'items').some(({ sessionId }) => sessionId === id))
  const most = (Date.now() - begun) / 300 + 2 // they are passed on together every 300 ms
  for (const what of ['items', 'sessions']) assert.ok(posted(from, what).length <= most, `${what}: ${posted(from, what).length} times in ${Date.now() - begun} ms`)
  assert.ok(posted(from, 'sessions').every(({ mine }) => !mine), 'they are all 博’s')

  // A session of 安's own, from another computer of hers, changes together with 博's.
  const me = await annElsewhere()
  const { id: hostId } = await me.call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
  const { id: own } = await me.call('POST', '/api/sessions', { hostId, sourceId: 'own', title: '安的', project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await until(() => posted(from, 'sessions').some(({ mine }) => mine))
  const both = worker.posts.length
  await me.call('PATCH', `/api/sessions/${own}`, { visibility: 'team', role: 'edit', grants: [] })
  await bring(21)
  await until(() => posted(both, 'items').length > 0)
  assert.equal(posted(both, 'sessions')[0].mine, true, 'what came later, of someone else, does not hide that')
})

test('a page leads to an older one only if there is something on it, and the pages together are the conversation', async () => {
  const { id, bring } = await bobsSession()
  /** What was said on every page from the newest on, each page newest first. */
  const pages = async () => {
    const all: string[][] = []
    for (let before: number | null | undefined; before !== null;) {
      const page = await worker.request('session.page', { id, ...(before && { before }) })
      all.push(page.turns.map(({ text }) => text))
      before = page.before
    }
    return all
  }
  const sentences = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, at) => `第 ${from - at} 句`)
  await bring(80)
  assert.deepEqual(await pages(), [sentences(80, 1)])
  await bring(81)
  assert.deepEqual(await pages(), [sentences(81, 2), ['第 1 句']])
  await bring(161)
  assert.deepEqual(await pages(), [sentences(161, 82), sentences(81, 2), ['第 1 句']])
})

test('steps that were begun at once, more of them than a page holds, each have their result on the page they are on', async () => {
  const { id, hostId } = await bobsSession()
  const ids = Array.from({ length: 45 }, (_, at) => `c${at}`)
  const at = new Date().toISOString()
  // Forty-five steps, then their results: the newest eighty items begin after the first steps and hold all the results.
  await bob.call('PUT', `/api/sessions/${id}/items`, {
    hostId, currentFrom: 0, items: [
      { id: 'asked', kind: 'user', at, blocks: [{ t: 'text', text: '都查一遍' }] },
      ...ids.map((call) => ({ id: `use ${call}`, kind: 'assistant', at, blocks: [{ t: 'use', id: call, name: 'Bash', input: { command: `查 ${call}` } }] })),
      ...ids.map((call) => ({ id: `result ${call}`, kind: 'user', at, blocks: [{ t: 'result', id: call, text: `出 ${call}` }] }))
    ]
  })
  const shown: string[][] = []
  for (let before: number | null | undefined; before !== null;) {
    const page = await worker.request('session.page', { id, ...(before && { before }) })
    shown.unshift(page.turns.flatMap(({ steps }) => steps).flatMap((step) => (step.kind === 'calls' ? step.calls.map(({ about, output }) => `${about} ${output}`) : [])))
    before = page.before
  }
  assert.equal(shown.length, 2, 'it takes two pages')
  assert.deepEqual(shown.flat(), ids.map((call) => `查 ${call} 出 ${call}`))
})

test('says how many files are not committed where a session is shared from, new ones among them, and which commits are only there', async () => {
  const git = (...args: string[]) => new Promise<void>((resolve, reject) => {
    execFile('git', ['-C', ann.web, '-c', 'user.name=安', '-c', 'user.email=ann@example.com', ...args], (error) => (error ? reject(error) : resolve()))
  })
  for (const name of ['README.md', 'login.ts']) writeFileSync(path.join(ann.web, name), '原来的\n')
  await git('init', '--quiet')
  await git('add', '.')
  await git('commit', '--quiet', '-m', '第一次')
  writeFileSync(path.join(ann.web, 'README.md'), '改了，还没提交\n')
  writeFileSync(path.join(ann.web, 'notes.md'), '新的，Git 还不知道它\n')
  // What Git says in which case: host/test/code.test.mjs. A folder is counted once in ten seconds, so this asks once.
  const { id: _, ...counted } = await share('view')
  assert.deepEqual(counted, { removed: 0, changed: 2, unpushed: 1, pushed: 'nowhere' })
  assert.deepEqual(await worker.request('session.code', { hostId: (await here()).hostId!, sessionId: SESSION }), { changed: 2, unpushed: 1, pushed: 'nowhere' }, 'the window before sharing asks for it by itself')
})

test('whoever stops sharing a session has it deleted from the server, also from one of before, which kept what it stored by itself', async () => {
  const { id } = await share('view')
  assert.equal(await worker.request('session.setAccess', { id, access: { visibility: 'private', role: 'view', grants: [] } }), null)
  assert.equal(await worker.request('session.get', { id }), null)

  // One of before keeps what it stored by itself, for its owner alone.
  const { id: kept } = await share('view')
  const deletes = store.deleteSession
  store.deleteSession = (session: { id: string }) => {
    store.deleteSession = deletes
    store.setAccess(session.id, { visibility: 'private', role: 'view', grants: [] })
  }
  await worker.request('session.setAccess', { id: kept, access: { visibility: 'private', role: 'view', grants: [] } })
  assert.equal(store.getSession(kept), undefined)
})

test('what a server had stored of a session by itself is not that session: its owner reads and writes into the one on their computer, and can have what is stored deleted, or share the session as it is now (item 7)', async () => {
  const { id } = await share('view')
  store.setAccess(id, { visibility: 'private', role: 'view', grants: [] })
  await worker.deactivate() // its computer hears anew what is shared
  worker = await mountPlain(main, { host })
  const { hostId } = await until(async () => { const now = await here(); return now.online ? now : null })
  const row = await until(async () => { const [one] = await ownSessions(hostId!); return one?.sharedId === null ? one : null })
  assert.deepEqual([row.stored, row.visibility, row.ownId], [id, 'private', `here ${SESSION}`])
  const file = path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'), `${SESSION}.jsonl`)
  const next = { type: 'user', uuid: 'u2', parentUuid: 'u1', isSidechain: false, timestamp: new Date().toISOString(), cwd: ann.web, sessionId: SESSION, version: '1', message: { role: 'user', content: '后来说的' } }
  writeFileSync(file, `${readFileSync(file, 'utf8')}${JSON.stringify(next)}\n`)
  assert.match(JSON.stringify((await worker.request('session.page', { id: row.ownId! })).turns), /后来说的/)
  assert.equal(/后来说的/.test(JSON.stringify(store.currentItems(id))), false)

  await worker.request('session.remove', { id, ifPrivate: true })
  assert.deepEqual([store.getSession(id), (await ownSessions(hostId!))[0].stored], [undefined, undefined])
  const again = await share('view')
  assert.match(JSON.stringify(store.currentItems(again.id)), /后来说的/)
})

test('narrows the team’s list down as it is asked to: by words, person, project, what is open, and how many', async () => {
  const { id: web, hostId, bring } = await bobsSession()
  await bring(1)
  const register = async (about: object) => (await bob.call('POST', '/api/sessions', { hostId, project: 'api', ...about })).id as string
  const say = (id: string, text: string) => bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text }] }] })
  const api = await register({ sourceId: 'api', title: '另一个', shared: true, access: { visibility: 'team' } })
  await say(api, '找回密码的邮件发不出去')
  await bob.call('PUT', `/api/sessions/${api}/state`, { hostId, state: 'working' })
  const kept = await register({ sourceId: 'kept', title: '没共享的', remote: 'git.example.com/acme/api', shared: true, access: { visibility: 'team' } })
  await say(kept, '只有博能看')
  store.setAccess(kept, { visibility: 'private', role: 'view', grants: [] }) // as the server had stored some by itself
  const { id: own } = await share('view')
  const bobsId = (await bob.call('GET', '/api/me')).id as string
  const found = async (filter: Filter) => (await worker.request('sessions.list', filter)).map(({ id }) => id).sort()
  const ids = (...all: string[]) => all.sort()
  assert.deepEqual(await found({}), ids(web, api, own))
  assert.deepEqual(await found({ search: '找回密码' }), [api])
  assert.match((await worker.request('sessions.list', { search: '找回密码' }))[0].excerpt!, /找回密码的邮件/)
  assert.deepEqual(await found({ ownerId: bobsId }), ids(web, api))
  assert.deepEqual(await found({ ownerId: bobsId, project: 'web' }), [web])
  assert.deepEqual(await found({ running: true }), [api])
  assert.deepEqual(await found({ search: '找回密码', running: true, limit: 80 }), [api])
  assert.equal((await found({ limit: 2 })).length, 2)
  const closed = (await worker.request('sessions.list', {})).filter(({ canOpen }) => !canOpen) // 安 is an administrator, and hears no more of them than anybody
  assert.deepEqual([closed, kept !== ''], [[], true])
  const { team } = await worker.request('panel.open', { filter: {} })
  assert.deepEqual(team?.ok && team.value.projects, ['api', 'web'])
})

test('asks its owner first when passwords may be left in a session', async () => {
  const { hostId } = await here()
  writeSession(ann.home, path.join(ann.home, 'gone'), '用过的')
  rmSync(path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-')), { recursive: true })
  assert.deepEqual(await share('view'), { id: null, removed: 0, changed: 0 })
  assert.deepEqual(await bob.call('GET', '/api/sessions'), [])
  const { id } = await worker.finish('share', { hostId: hostId!, sessionId: SESSION, access: { visibility: 'team', role: 'view', grants: [] }, confirmed: true })
  assert.deepEqual((await bob.call('GET', '/api/sessions')).map((session: { id: string }) => session.id), [id])
  assert.equal((await ownSessions(hostId!))[0].envMissing, true)
})

test('does not ask a computer to share whose program is from before it asked its owner first: the owner is asked here', async () => {
  // The released program lists its sessions without their projects, and shares whatever it is asked to.
  const me = await annElsewhere()
  const { id: hostId } = await me.call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
  const asked: { method: string; params: { askFirst?: boolean } }[] = []
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    void me.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call') return
      if (data.method !== 'ping') asked.push(data) // the server asks every now and then whether it is there
      const answers: Record<string, unknown> = { 'sessions.list': [{ id: SESSION, title: '用过的', updatedAt: 1, state: 'closed', sharedId: null }], share: { sharedId: 'shared-there', removed: 0, changed: 0 } }
      void me.call('POST', `/api/calls/${data.callId}`, { value: answers[data.method] ?? null })
    }, stop.signal)
  })
  const access = { visibility: 'team' as const, role: 'view' as const, grants: [] }
  try {
    assert.deepEqual(await worker.finish('share', { hostId, sessionId: SESSION, access }), { id: null, removed: 0, changed: 0, oldProgram: true })
    assert.deepEqual(asked.map(({ method }) => method), ['sessions.list'], 'it would have shared at once, whatever is in the session')
    assert.equal((await worker.finish('share', { hostId, sessionId: SESSION, access, confirmed: true })).id, 'shared-there')
    assert.deepEqual(asked.map(({ method, params }) => [method, params.askFirst]).at(-1), ['share', false], 'once its owner has said so')
  } finally {
    stop.abort()
  }
})

test('a session on a computer that Orca reaches over SSH is shared at the first press where the program there asks first by itself', async () => {
  const [box, there] = [path.join(root, 'box'), '99999999-2222-4333-8444-555555555555']
  const folder = path.join(box, 'api')
  mkdirSync(folder, { recursive: true })
  writeSession(box, folder, '在开发机上', there)
  host.respond('workspace.list', openWorkspaces(folder))
  terminalsRunIn(box)
  await worker.finish('connect', { place: 'ssh:box' })
  const { hostId } = (await worker.request('computers.list')).find(({ place }) => place === 'ssh:box')!
  const { id } = await worker.finish('share', { hostId: hostId!, sessionId: there, access: { visibility: 'team', role: 'view', grants: [] } })
  assert.deepEqual((await bob.call('GET', '/api/sessions')).map((session: { id: string }) => session.id), [id], 'its owner is not asked for nothing')
})

test('on a computer that Orca reaches over SSH, Codex’s sessions are listed by the program there, older ones too, told of in a few words, and shared at the first press; one with an older program says what it cannot do and that it has to be updated', async () => {
  const box = path.join(root, 'box')
  const folder = path.join(box, 'api')
  mkdirSync(folder, { recursive: true })
  const w = codexWriter({ cwd: folder, begun: Date.now() - 60_000 })
  appendLines(codexFile(path.join(box, '.codex')), w.begins(), w.starts(), w.turn(), w.says('u1', '在开发机上问 Codex'), w.ends())
  host.respond('workspace.list', openWorkspaces(folder))
  host.respond('terminal.create', ({ command }: { command: string }) => {
    execFile('sh', ['-c', command], { env: { HOME: box, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` } })
    return { terminalId: 'connecting' }
  })
  await worker.finish('connect', { place: 'ssh:box' })
  const { hostId } = (await worker.request('computers.list')).find(({ place }) => place === 'ssh:box')!
  const { sessions, agents, others, orca } = await worker.request('computers.allSessions', { hostId: hostId! })
  assert.deepEqual(sessions.map(({ id, agent, title, project, branch, composer }) => [id, agent.name, title, project, branch, composer]), [[`codex:${THREAD}`, 'Codex', '在开发机上问 Codex', 'api', 'main', { kind: 'none', why: 'far' }]])
  assert.deepEqual([agents.includes('codex'), others, orca.kind], [true, { codex: { kind: 'read', unreadable: 0 } }, 'elsewhere'])
  const older = (before: number, place = 'ssh:box') => worker.request('computers.olderSessions', { place, before, limit: 50 })
  const { sessions: [again], more } = await older(Date.now() + 1_000)
  assert.deepEqual([again.id, again.hostId, more, (await older(again.updatedAt)).sessions], [`codex:${THREAD}`, hostId, false, []])
  assert.deepEqual(host.callsOf('agent.listSessions'), [], 'Orca knows nothing of the sessions there')
  const { id } = await worker.finish('share', { hostId: hostId!, sessionId: `codex:${THREAD}`, access: { visibility: 'team', role: 'view', grants: [] } })
  assert.ok(id, 'its owner is not asked for nothing, although there is none of Claude’s to tell by that the program is a new one')
  const [seen] = await worker.request('sessions.list', {})
  assert.deepEqual([seen.id, seen.agent.name, seen.composer], [id, 'Codex', { kind: 'none', why: 'far' }])
  assert.equal((await worker.request('computers.allSessions', { hostId: hostId! })).sessions[0].sharedId, id)

  const me = await annElsewhere()
  const { id: old } = await me.call('POST', '/api/hosts', { name: 'old', place: 'ssh:old' })
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    void me.listen(`/api/hosts/${old}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      const answers: Record<string, unknown> = { 'sessions.list': [{ id: SESSION, title: '用过的', updatedAt: 7, state: 'closed', sharedId: null }], 'session.state': { cwd: '/there', state: 'closed' } }
      if (type === 'call') void me.call('POST', `/api/calls/${data.callId}`, { value: answers[data.method] ?? null })
    }, stop.signal)
  })
  try {
    const first = await worker.request('computers.allSessions', { hostId: old })
    assert.deepEqual([first.isOld, first.agents, first.sessions.length, first.allSince], [true, ['claude'], 1, 8], 'its list is there as before')
    await assert.rejects(older(first.allSince!, 'ssh:old'), /程序是旧版，还不会找更早的会话。到右上角的“设置和成员 → 我的电脑”里点“更新”/)
    await assert.rejects(older(9, 'ssh:never'), /这台电脑还没有连接/)
  } finally {
    stop.abort()
  }
})

test('says how sharing went although the answer was lost on the way', async () => {
  const proxy = await startProxy(server)
  await worker.request('team.leave')
  await worker.request('team.join', { server: proxy.server, name: '博', code: (await bob.call('POST', '/api/invites', { self: true })).code })
  await until(async () => (await here()).online)
  try {
    const isCall = (url: string) => /\/api\/hosts\/[^/]+\/call$/.test(url)
    proxy.treat = (url: string) => (isCall(url) ? 'lose' : null)
    const { id, changed, removed } = await share('view')
    assert.deepEqual([changed, removed], [null, null], 'what the computer counted in the folder and what it left out was lost with the answer: not known, which is not none')
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map((session: { id: string }) => session.id), [id])
    await bob.call('DELETE', `/api/sessions/${id}`)
    proxy.treat = (url: string) => (isCall(url) ? 502 : null)
    await assert.rejects(share('view'), /没有共享成功：连不上服务器。可以再试一次/)
    assert.deepEqual(await bob.call('GET', '/api/sessions'), [])
    proxy.treat = (url: string) => (isCall(url) ? 'lose' : url.endsWith('/settle-share') ? 502 : null)
    await assert.rejects(share('view'), /不确定有没有共享成功。连上后在“我的”里看一下/)
  } finally {
    proxy.treat = () => null
    await worker.deactivate()
    proxy.end()
  }
})

test('does not say that nothing is left to commit when the answer to sharing was lost and a file is not committed', async () => {
  const git = (...args: string[]) => new Promise<void>((resolve, reject) => {
    execFile('git', ['-C', ann.web, '-c', 'user.name=安', '-c', 'user.email=ann@example.com', ...args], (error) => (error ? reject(error) : resolve()))
  })
  writeFileSync(path.join(ann.web, 'README.md'), '原来的\n')
  await git('init', '--quiet')
  await git('add', '.')
  await git('commit', '--quiet', '-m', '第一次')
  writeFileSync(path.join(ann.web, 'README.md'), '改了，还没提交\n')
  const proxy = await startProxy(server)
  try {
    await rejoinThrough(proxy)
    await until(async () => (await here()).online)
    proxy.treat = (url: string) => (/\/api\/hosts\/[^/]+\/call$/.test(url) ? 'lose' : null)
    const { id, changed } = await share('view')
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map((session: { id: string }) => session.id), [id], 'it is shared, as she then hears')
    assert.notEqual(changed, 0, 'one file there is not committed: she hears how many, or that nobody knows, and not that there is none')
  } finally {
    proxy.treat = () => null
    await worker.deactivate()
    proxy.end()
  }
})

test('says that nothing was shared while the computer or the server cannot be reached, and shares once they can', async () => {
  const start = async (port: number) => {
    const one = createApp({ store: new Store(path.join(root, 'other-team.db')), setupCode: 'setup' })
    await new Promise<void>((resolve) => one.server.listen(port, '127.0.0.1', resolve))
    return one
  }
  let team = await start(0)
  const { port } = team.server.address() as { port: number }
  const address = `http://127.0.0.1:${port}`
  const shareFrom = (hostId: string) => worker.finish('share', { hostId, sessionId: SESSION, access: { visibility: 'team', role: 'view', grants: [] } })
  try {
    await worker.request('team.leave')
    await worker.request('team.join', { server: address, name: '安', code: 'setup' })
    const { hostId } = await until(async () => {
      const computer = await here()
      return computer.online ? computer : null
    })
    const { code } = await worker.request('team.invite', { self: true })
    const { token } = await new ServerLink({ server: address, token: '' }).call('POST', '/api/join', { name: '', code })
    const { id: away } = await new ServerLink({ server: address, token }).call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
    await assert.rejects(shareFrom(away), /没有共享成功：那台电脑现在没有连上/)

    await team.stop()
    await until(async () => !(await worker.request('team.status')).online)
    await assert.rejects(shareFrom(hostId!), /没有共享成功：连不上服务器。可以再试一次/)
    team = await start(port)
    await until(async () => (await worker.request('team.status')).online && (await here()).online)
    assert.deepEqual(await worker.request('sessions.list', {}), [])
    const { id } = await shareFrom(hostId!)
    assert.deepEqual((await worker.request('sessions.list', {})).map((session) => session.id), [id])
  } finally {
    await worker.deactivate()
    await team.stop().catch(() => {}) // which it may have been already
  }
})

test('a message to a closed session opens it first, and is typed in once it is ready', async () => {
  const { id } = await share('edit')
  let claude: Awaited<ReturnType<typeof startClaude>> | undefined
  host.respond('agent.resume', async () => {
    // Claude Code starts, and is ready a moment later.
    claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'resumed' } })
    await claude.become(undefined)
    setTimeout(() => void claude!.become('idle'), 600)
    return { terminalId: 'resumed', started: true }
  })
  try {
    await bob.call('POST', `/api/sessions/${id}/messages`, { text: '好了吗' })
    assert.deepEqual(calls('agent.resume'), [{ workspaceId: 'here', agent: 'claude', sessionId: SESSION }])
    assert.deepEqual(await claude!.heard(), ['nobody', 'terminal', 'send', '--terminal', 'resumed', '--text', '【博】好了吗', '--json'])
  } finally {
    claude?.end()
  }
})

test('a session that has work to do, or a question, as soon as it is open is open all the same', async () => {
  const { id } = await share('edit')
  const { now } = Date
  for (const [status, expected] of [['busy', '这个会话的 Claude 正在干活，随时可能停下来等它的主人确认，这时候送话进去，会被当成主人按了“同意”。等它停下来再发'], ['waiting', 'waits']] as const) {
    let claude: Awaited<ReturnType<typeof startClaude>> | undefined
    host.respond('agent.resume', async () => {
      claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'resumed' } })
      await claude.become(undefined)
      setTimeout(() => void claude!.become(status), 600)
      return { terminalId: 'resumed', started: true }
    })
    const asked = Date.now()
    try {
      const { said, queued } = await bob.call('POST', `/api/sessions/${id}/messages`, { text: '好了吗' }).then(({ queued }) => ({ said: queued?.waitsForOwner ? 'waits' : 'sent', queued }), (error: Error) => ({ said: error.message, queued: null }))
      assert.equal(said, expected)
      assert.ok(Date.now() - asked < 8_000, status)
      if (queued) await bob.call('POST', `/api/sessions/${id}/queue/acts`, { act: 'delete', id: queued.id }) // or it has the session opened once more
    } finally {
      claude?.end()
    }
    await until(async () => (await bob.call('GET', `/api/sessions/${id}`)).state === 'closed') // before the next one is opened
    Date.now = () => now() + 25_000 // what was just begun would be waited for, and not begun anew
  }
  Date.now = now
})

test('says whether a message may have arrived, and sends it only once', async () => {
  const { id } = await share('edit')
  const { code } = await worker.request('team.invite', { self: true })
  const proxy = await startProxy(server)
  const claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'term' } })
  const typed = async () => (await claude.commands()).filter((what: string) => what.includes('【')).length
  const say = (messageId: string) => worker.finish('say', { id, text: '在吗', messageId })
  try {
    await claude.become('idle')
    await worker.request('team.leave')
    assert.equal((await worker.request('team.join', { server: proxy.server, name: 'x', code })).unsure?.name, '安')
    await worker.request('team.settle', { isMine: true })
    await until(async () => (await here()).online && (await worker.request('session.get', { id }))?.state === 'idle')
    assert.deepEqual(await say('m1'), { outcome: 'sent', why: '' })
    for (const treatment of ['lose', 502] as const) {
      let tries = 0
      // It tries again within moments: that is held until it was seen that it does.
      let goOn = (_: null) => {}
      const isSeen = new Promise<null>((resolve) => { goOn = resolve })
      proxy.treat = (url: string) => (!url.endsWith('/messages') ? null : ++tries === 1 ? treatment : isSeen)
      const { id: job } = await worker.request('jobs.start', { kind: 'say', title: '', id, text: '在吗', messageId: `m ${treatment}` })
      const { waits } = await until(async () => (await jobs()).find((one) => one.id === job && one.away))
      goOn(null)
      assert.equal(waits, undefined, 'it may have arrived, so it cannot be called off')
      const { result, away } = await ended(job)
      assert.deepEqual([result, away, tries], [{ outcome: 'sent', why: '' }, undefined, 2])
    }
    assert.equal(await typed(), 3)
    proxy.treat = () => null
    assert.equal((await say('m1')).outcome, 'repeated', 'only whoever sends it twice is told that it was there')
    assert.deepEqual(store.visitsOf(id), [], 'nobody visits their own session')
    await bob.call('POST', `/api/sessions/${id}/messages`, { text: '我也看看' })
    assert.deepEqual([calls('notifications.show'), await typed()], [[], 1], 'nothing pops up for what somebody says')
    await claude.become('waiting')
    const { outcome, why } = await say('m2')
    assert.deepEqual([outcome, why], ['not_sent', '这个会话正在等你确认一步操作。先到 Orca 里打开它、确认完，再发这条'], 'it is her own session')
    proxy.end()
    await until(async () => !(await worker.request('team.status')).online)
    const { id: job } = await worker.request('jobs.start', { kind: 'say', title: '', id, text: '在吗', messageId: 'm3' })
    await until(async () => (await jobs()).find((one) => one.id === job && one.away && one.waits))
    await worker.request('jobs.stop', { id: job })
    assert.deepEqual([(await ended(job)).result, await typed()], [{ outcome: 'not_sent', why: '你不等了，这句话没有送出去' }, 0], 'it did not even leave')
  } finally {
    claude.end()
    await worker.deactivate()
    proxy.end()
  }
})

test('a message may have arrived when the server fails after it was typed in', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  const typed: string[] = []
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    // 博's computer types what it is asked to, and says so.
    void bob.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call' || data.method !== 'say') return
      typed.push(data.params.text)
      void bob.call('POST', `/api/calls/${data.callId}`, { value: null })
    }, stop.signal)
  })
  store.noteVisit = () => {
    throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR' })
  }
  try {
    const { outcome, why } = await worker.finish('say', { id, text: '在吗', messageId: 'm1' })
    assert.deepEqual([outcome, why, typed], ['unsure', '服务器内部出错了', ['在吗']])
  } finally {
    stop.abort()
  }
})

test('two messages to a closed session open it once, and both are typed in', async () => {
  const { id } = await share('edit')
  const started: Awaited<ReturnType<typeof startClaude>>[] = []
  host.respond('agent.resume', async () => {
    const claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'resumed' } })
    started.push(claude)
    await claude.become('idle')
    return { terminalId: 'resumed', started: true }
  })
  try {
    await Promise.all(['一', '二'].map((text) => bob.call('POST', `/api/sessions/${id}/messages`, { text })))
    assert.equal(calls('agent.resume').length, 1)
    const typed = (await started[0].commands()).filter((what: string) => what.startsWith('send 【')).sort()
    assert.deepEqual(typed, ['send 【博】一', 'send 【博】二'])
  } finally {
    for (const claude of started) claude.end()
  }
})

test('on Windows, a message gets into the terminal where Orca has the session, and a closed session is opened there first', async () => {
  const { orca, claude, hears } = await onWindows()
  const { id } = await share('edit')
  orca.terminal('t9', { file: path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'), `${SESSION}.jsonl`) })
  host.respond('agent.resume', () => {
    claude('idle')
    setTimeout(() => hears('t9'), 700) // the status script tells Orca a moment later
    return { terminalId: 't9', started: true }
  })
  const say = (text: string) => refusalOf(bob.call('POST', `/api/sessions/${id}/messages`, { text }))
  assert.equal(await say('在吗'), '')
  assert.equal(await say('那继续'), '')
  assert.deepEqual([calls('agent.resume'), orca.look().terminals.t9.sent], [[{ workspaceId: 'here', agent: 'claude', sessionId: SESSION }], ['【博】在吗', '【博】那继续']])
  assert.deepEqual([calls('terminal.sendText'), worker.refusals], [[], []], 'the plugin interface only types into the workspace that is selected; and what else is asked of Orca, the plugin has the permission for')
})

test('on Windows, a session that is open outside Orca, or twice there, says so to its owner in the place of the box; in one place or closed it takes words', async () => {
  const { claude, hears } = await onWindows()
  const { id } = await share('edit')
  const { hostId } = await here()
  const composers = async () => {
    const opened = await worker.request('panel.open', { filter: {} })
    if (!opened.team?.ok) throw new Error('no list')
    const ofEveryAgent = await worker.request('computers.allSessions', { hostId: hostId! })
    const all = [await worker.request('session.get', { id }), ...await worker.request('sessions.list', {}), ...opened.team.value.sessions, ...opened.team.value.active, ...ofEveryAgent.sessions]
    return [...new Set(all.map((session) => JSON.stringify(session?.composer)))]
  }
  const isAt = (state: string) => until(async () => (await worker.request('session.get', { id }))?.state === state)
  claude('idle')
  await isAt('idle')
  assert.deepEqual(await composers(), ['{"kind":"none","why":"outside"}'], 'wherever the panel hears of it')
  const { outcome, why } = await worker.finish('say', { id, text: '在吗', messageId: 'm1' })
  assert.deepEqual([outcome, why.startsWith('这个会话开着，但 Orca 没有说它在哪个终端里，话送不进去。')], ['not_sent', true], `words that were typed already do not get in: ${why}`)
  hears('t9', 't8')
  assert.deepEqual(await composers(), ['{"kind":"none","why":"several"}'])
  hears('t9')
  assert.deepEqual(await composers(), ['{"kind":"own"}'])
  claude(null)
  await isAt('closed')
  hears()
  assert.deepEqual(await composers(), ['{"kind":"own"}'], 'it is opened for a message')
})

test('says so when it opened a session that then does not get ready', async () => {
  const { id } = await share('edit')
  const send = () => bob.call('POST', `/api/sessions/${id}/messages`, { text: '好了吗' })
  host.respond('agent.resume', () => Promise.reject(new Error('打不开')))
  await assert.rejects(send(), (error) => {
    const { code, message } = error as ServerError
    return code === 'failed' /* another Orca may be able to */ && message === '这个会话没开着，主人的 Orca 也没能自动打开它。请主人自己打开它以后，再发'
  })
  host.respond('agent.resume', () => {
    rmSync(path.join(ann.home, '.claude', 'projects'), { recursive: true })
    return { terminalId: 'resumed', started: true }
  })
  await assert.rejects(send(), (error) => {
    const { code, message } = error as ServerError
    return code === 'not_ready' && message === '这个会话刚打开，还没有准备好，稍后再发一次'
  })
})

test('a session that it opened and that keeps starting is not opened once more for the next message', async () => {
  const { id } = await share('edit')
  const now = Date.now
  /** Sends a message; whatever waits for the session to get ready has waited this long a moment later. */
  const sendAndWait = async (seconds: number) => {
    const waited = setTimeout(() => {
      Date.now = () => now() + seconds * 1_000 // nobody has to wait for that long here
    }, 1_000)
    try {
      return await bob.call('POST', `/api/sessions/${id}/messages`, { text: '好了吗' }).then(() => 'sent', ({ code, message }: ServerError) => `${code}: ${message}`)
    } finally {
      clearTimeout(waited)
      Date.now = now
    }
  }
  let claude: Awaited<ReturnType<typeof startClaude>> | undefined
  host.respond('agent.resume', async () => {
    // Claude Code is there, and stays at a question of its own, like whether it may trust the folder.
    claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'resumed' } })
    await claude.become(undefined)
    return { terminalId: 'resumed', started: true }
  })
  try {
    assert.equal(await sendAndWait(36), 'not_ready: 这个会话刚打开，还没有准备好，稍后再发一次')
    assert.equal(await sendAndWait(21), 'busy: 这个会话现在收不了消息，稍后再发一次')
    assert.equal(calls('agent.resume').length, 1)
    assert.deepEqual((await claude!.commands()).filter((what: string) => what.startsWith('send 【')), [], 'and nothing was typed')
  } finally {
    claude?.end()
  }
})

/** 安's only session began in this folder, and is shared. @returns has 博 write into it while it is closed, and gives what he hears if that does not work out */
async function closedIn(folder: string): Promise<() => Promise<string>> {
  mkdirSync(folder, { recursive: true })
  rmSync(path.join(ann.home, '.claude', 'projects'), { recursive: true })
  writeSession(ann.home, folder, '写说明')
  const { id } = await share('edit')
  return () => refusalOf(bob.call('POST', `/api/sessions/${id}/messages`, { text: '好了吗' }))
}

test('a closed session that began in a folder of a workspace goes on in that folder, in a terminal of the nearest workspace around it', async () => {
  const inner = path.join(ann.web, 'packages') // a workspace within the workspace
  const folder = path.join(inner, 'what\'s new')
  // The last one is on another computer, where that folder is something else.
  const [web, there] = openWorkspaces(folder).workspaces
  host.respond('workspace.list', { truncated: false, workspaces: [web, { ...web, id: 'inner', name: 'packages', path: inner }, there] })
  const [bin, ran] = [path.join(root, 'bin'), path.join(root, 'ran')]
  mkdirSync(bin)
  writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nprintf '%s\\n' "$PWD" "$@" > "${ran}"\n`, { mode: 0o755 })
  let claude: Awaited<ReturnType<typeof startClaude>> | undefined
  host.respond('terminal.create', async ({ command }: { command: string }) => {
    await new Promise((resolve) => execFile('sh', ['-c', command], { env: { PATH: `${bin}:/usr/bin:/bin` } }, resolve))
    claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'opened' } })
    await claude.become('idle')
    return { terminalId: 'opened' }
  })
  try {
    const write = await closedIn(folder)
    assert.equal(await write(), '')
    assert.deepEqual(calls('terminal.create').map((call) => (call as { workspaceId: string }).workspaceId), ['inner'])
    assert.deepEqual(readFileSync(ran, 'utf8').trim().split('\n'), [folder, '--resume', SESSION])
    assert.deepEqual(calls('agent.resume'), [], 'which would go on with it in the folder of the workspace')
    assert.ok((await claude!.heard()).includes('【博】好了吗'))
  } finally {
    claude?.end()
  }
})

test('9 号：a closed session whose folder is in no workspace is opened for a colleague’s message in that very folder, which is added to Orca: its owner has nothing to do, and nothing goes into another workspace', async () => {
  const folder = `${ann.web}-old`
  const [web, there] = openWorkspaces(folder).workspaces // and one on another computer has the same path
  const write = await closedIn(folder)
  process.env.ORCA_APP_RESOURCES_PATH = path.join(root, 'orca-app') // the stand-in for Claude has a file by the name of the usual one
  const orca = await orcaIn(process.env.ORCA_APP_RESOURCES_PATH, { ok: true, result: {} })
  const isAdded = async () => (await orca.heard()).some(([what, how]: string[]) => what === 'repo' && how === 'add')
  host.respond('workspace.list', async () => ({ truncated: false, workspaces: [web, there, ...(await isAdded() ? [{ ...web, id: 'added', name: 'web-old', path: folder }] : [])] }))
  let claude: Awaited<ReturnType<typeof startClaude>> | undefined
  host.respond('agent.resume', async () => {
    claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'opened' } })
    await claude.become('idle')
    return { terminalId: 'opened', started: true }
  })
  try {
    assert.equal(await write(), '')
    assert.deepEqual((await orca.heard()).filter(([what]: string[]) => what === 'repo'), [['repo', 'add', '--path', folder, '--kind', 'folder', '--json']])
    assert.deepEqual([calls('agent.resume'), calls('terminal.create'), calls('terminal.focus')], [[{ workspaceId: 'added', agent: 'claude', sessionId: SESSION }], [], []], 'and nothing comes to the front')
    assert.ok((await claude!.heard()).includes('【博】好了吗'))
  } finally {
    claude?.end()
  }
})

test('9 号：to take a session over nobody has to open the project in Orca first: a folder of it on this computer can be chosen, and is added when that is begun', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  const api = { ...openWorkspaces().workspaces[0], id: 'api', name: 'api', path: path.join(ann.home, 'api'), project: 'api', projectId: 'api' }
  const orca = await orcaIn(path.join(root, 'orca'), { ok: true, result: { agents: [{ id: 'claude', name: 'Claude', default: true }] } })
  const isAdded = async () => (await orca.heard()).some(([what, how]: string[]) => what === 'repo' && how === 'add')
  host.respond('workspace.list', async () => ({ truncated: false, workspaces: [api, ...(await isAdded() ? [{ ...api, id: 'added', name: 'web', path: ann.web, project: 'web' }] : [])] }))
  const choices = await worker.request('workspaces.list', { project: 'web' })
  assert.deepEqual(choices.map(({ id: one, name, project, isNew }) => [one, name, project, isNew]), [['api', 'api', 'api', undefined], [`new:${ann.web}`, 'web', 'web', true]])
  assert.deepEqual((await worker.request('workspaces.agents', { workspaceId: `new:${ann.web}` })).map(({ kind }) => kind), ['claude'])
  assert.equal(await isAdded(), false, 'nothing is added before that')
  const { said } = await worker.finish('takeOver', { id, workspaceId: `new:${ann.web}` })
  assert.deepEqual([said, (calls('agent.resume')[0] as { workspaceId: string }).workspaceId, copiesHere().length], ['已把文件夹 web 加到 Orca', 'added', 1])
  assert.deepEqual((await worker.request('workspaces.list', { project: 'web' })).map(({ id: one }) => one), ['added', 'api'], 'and is one of Orca’s from then on')
  await assert.rejects(worker.finish('takeOver', { id, workspaceId: `new:${ann.web}-gone` }), /文件夹 .*-gone 不在了，可能删掉、改名或者挪走了/)
})

test('where Orca does not add its folder, a closed session of Claude’s goes on where it began all the same, in a terminal of a workspace that is there', async () => {
  const folder = `${ann.web}-old` // beside the workspace `web`: only its name begins the same
  const [web, there] = openWorkspaces(folder).workspaces // and one on another computer has the same path
  const write = await closedIn(folder)
  host.respond('workspace.list', { truncated: false, workspaces: [] })
  assert.equal(await write(), '这个会话没开着，主人的 Orca 也没能自动打开它。请主人自己打开它以后，再发')
  assert.ok(worker.logs.some((line) => line.includes('Orca 里没有打开这台电脑上的工作区')), 'which is in the log on her computer alone')
  host.respond('workspace.list', { truncated: false, workspaces: [web, there] })
  host.respond('workspace.readContext', null)
  let claude: Awaited<ReturnType<typeof startClaude>> | undefined
  host.respond('terminal.create', async () => {
    claude = await startClaude({ root, home: ann.home, sessionId: SESSION, env: { ORCA_TERMINAL_HANDLE: 'opened' } })
    await claude.become('idle')
    return { terminalId: 'opened' }
  })
  try {
    assert.equal(await write(), '')
    assert.deepEqual([calls('agent.resume'), calls('terminal.create'), calls('terminal.focus')], [[], [{ workspaceId: 'here', command: `cd ${folder} && claude --resume ${SESSION}` }], []], 'nothing comes to the front: its owner may be typing elsewhere')
    assert.ok((await claude!.heard()).includes('【博】好了吗'))
  } finally {
    claude?.end()
  }
})

test('gives a terminal no folder with a character in its name that is a key there', async () => {
  const write = await closedIn(path.join(ann.web, 'docs\necho'))
  assert.match(await write(), /^这个会话没开着，主人的 Orca 也没能自动打开它/)
  assert.ok(worker.logs.some((line) => line.includes('文件夹名字里有特殊字符')))
  assert.deepEqual([calls('agent.resume'), calls('terminal.create')], [[], []])
})

test('continues a colleague’s session in a workspace on this computer', async () => {
  const { id } = await share('view')
  const choices = await worker.request('workspaces.list', { project: 'web' })
  assert.deepEqual(choices.map(({ id: workspace, ready }) => [workspace, ready]), [['here', true], ['there', false]])
  await worker.finish('takeOver', { id, workspaceId: 'here' })
  const { sessionId } = calls('agent.resume')[0] as { sessionId: string }
  const file = path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)
  assert.match(readFileSync(file, 'utf8'), /修登录/)
  assert.deepEqual(calls('terminal.focus'), [{ terminalId: 'resumed' }])
  await assert.rejects(worker.finish('takeOver', { id, workspaceId: 'there' }), /还没有连接，先到“设置和成员 → 我的电脑”里点“连接”/)

  assert.deepEqual(store.visitsOf(id), [], 'the session is her own: she did not come to see it')
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.deepEqual(calls('notifications.show'), [], 'nor is she told that she took it over')
})

/** The copies of sessions that were written into 安's workspace on this computer. */
const copiesHere = () => readdirSync(path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'))).map((name) => name.replace('.jsonl', '')).filter((name) => name !== SESSION)

test('a copy that Orca could not open is opened the next time, not made once more', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  const takeOver = () => refusalOf(worker.finish('takeOver', { id, workspaceId: 'here' }))
  const opened = () => calls('agent.resume').map((call) => (call as { sessionId: string }).sessionId)
  /** How often 博 was told that his session was taken over. */
  const takenOver = async () => store.readDeeds({ userId: '', limit: 200 }).filter(({ kind }: { kind: string }) => kind === 'takeover').length
  const orcaOpens = (works: boolean) => host.respond('agent.resume', () => (works ? { terminalId: 'resumed', started: true } : Promise.reject(new Error('没有可用的终端'))))
  orcaOpens(false)
  const said = await takeOver()
  const [first] = copiesHere()
  // What Orca said is for the log since every session is opened the same way; the person hears what to do.
  assert.match(said, /^对话已经带到「web \/ main」，但 Orca 没能打开它：.*原因记在 Orca 左边“插件 → 团队会话”的日志里.*。再点一次会接着打开这一份；也可以在那个工作区的终端里运行 claude --resume /)
  assert.ok(said.endsWith(first) && worker.logs.some((line) => line.includes('没有可用的终端')), said)
  orcaOpens(true)
  assert.equal(await takeOver(), '')
  assert.deepEqual([copiesHere(), opened(), await takenOver()], [[first], [first, first], 1])

  orcaOpens(false)
  await takeOver()
  await bring(2) // the session goes on before the next try
  orcaOpens(true)
  assert.equal(await takeOver(), '')
  const newest = opened().at(-1)!
  assert.deepEqual([copiesHere().length, await takenOver()], [3, 3], 'what was said since is not left out for the sake of an old copy')
  assert.match(readFileSync(path.join(ann.home, '.claude', 'projects', ann.web.replace(/[^a-zA-Z0-9]/g, '-'), `${newest}.jsonl`), 'utf8'), /第 2 句/)
})

test('whoever asks for the same copy again while it is being made and opened gets that one', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  let letOpen = () => {}
  const mayOpen = new Promise<void>((resolve) => {
    letOpen = resolve
  })
  host.respond('agent.resume', async () => {
    await mayOpen
    return { terminalId: 'resumed', started: true }
  })
  const takeOver = () => worker.finish('takeOver', { id, workspaceId: 'here' })
  const first = takeOver()
  await until(() => calls('agent.resume').length === 1) // Orca takes its time, and whoever waits presses once more
  const second = takeOver()
  letOpen()
  assert.deepEqual((await Promise.all([first, second])).map(({ warnings }) => warnings), [[], []])
  const told = store.visitsOf(id).filter(({ kind }: { kind: string }) => kind === 'takeover').length
  assert.deepEqual([copiesHere().length, calls('agent.resume').length, told], [1, 1, 1])
})

test('says that a copy may be there when nobody heard how making it went', async () => {
  const { id } = await share('view')
  const takeOver = (workspaceId: string) => refusalOf(worker.finish('takeOver', { id, workspaceId }))
  const mayBeThere = (where: string) => `。可能已经带过去了，或者过一会儿才好：在「${where}」的终端里运行 claude --resume，有“接自”开头的会话就是它；没有的话再点一次`
  const me = await annElsewhere()
  const { id: box } = await me.call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
  const gone = new AbortController() // the computer goes away as soon as it is asked for the copy
  void me.listen(`/api/hosts/${box}/events?version=${hostProgram().version}`, ({ type, data }) => type === 'call' && data.method === 'takeover' && gone.abort(), gone.signal)
  await until(async () => (await worker.request('workspaces.list', { project: 'api' })).find((one) => one.id === 'there')?.ready)
  assert.equal(await takeOver('there'), `那台电脑断开了，不确定这一步做完没有${mayBeThere('api / fix')}`)

  const proxy = await startProxy(server)
  try {
    await rejoinThrough(proxy)
    await until(async () => (await here()).online)
    proxy.treat = (url: string) => (url.endsWith('/call') ? 'lose' : null)
    const said = await takeOver('here')
    assert.ok(said.startsWith('连不上服务器') && said.endsWith(mayBeThere('web / main')), said)
    await until(() => copiesHere().length === 1) // and so it is
    assert.deepEqual(calls('agent.resume'), [])
  } finally {
    await worker.deactivate()
    proxy.end()
  }
})

test('asks Orca’s own command which agents can start in a workspace, and says what went wrong when it does not tell', async () => {
  const agents = (workspaceId: string) => worker.request('workspaces.agents', { workspaceId })
  assert.equal(await refusalOf(agents('here')), 'Orca 没有答上来', 'there is no such command')
  const orca = await orcaIn(path.join(root, 'orca'), { ok: true, result: { agents: [{ id: 'claude', name: 'Claude', default: false }, { id: 'codex', name: 'Codex', default: true }] } })
  assert.deepEqual(await agents('here'), [{ kind: 'claude', name: 'Claude', isDefault: false }, { kind: 'codex', name: 'Codex', isDefault: true }])
  await agents('identity:abc')
  assert.deepEqual(await orca.heard(), ['id:here', 'identity:abc'].map((one) => ['agent', 'installed', '--worktree', one, '--json']), 'by the ids that Orca lists workspaces with')
  await orcaIn(path.join(root, 'orca'), { ok: false, error: { code: 'ssh_host_not_served', message: 'Remote connection dropped.' } })
  assert.equal(await refusalOf(agents('there')), 'Orca 现在连不上这台 SSH 电脑上它自己的服务，先在 Orca 里重新连接这台电脑')
  assert.ok(worker.logs.some((line) => line.includes('Remote connection dropped')), 'what Orca said is in the log')
})

const [CLAUDE, CODEX] = [{ kind: 'claude', name: 'Claude' }, { kind: 'codex', name: 'Codex' }]
/** Has the worker go on with a session, and waits for what becomes of it. */
async function goOn(id: string, about: Partial<Extract<Work, { kind: 'takeOver' }>>): Promise<Job & { result?: TakenOver }> {
  const { id: job } = await worker.request('jobs.start', { kind: 'takeOver', title: '博的', id, workspaceId: 'here', agent: CODEX, ...about })
  // Counted, not timed: the clock is moved on in one of these tests.
  for (let tries = 0; tries < 200; tries++) {
    const ended = (await worker.request('jobs.list')).find((one) => one.id === job && one.state !== 'running')
    if (ended) return ended as Job & { result?: TakenOver }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`It did not end: ${job}`)
}
const atWork = { agents: [{ terminalId: 'other', title: null, agent: 'claude', state: 'done', stateStartedAt: 1 }, { terminalId: 'launched', title: null, agent: 'codex', state: 'working', stateStartedAt: 1 }] }
/** What Orca was to tell the agent that it started last. */
const promptGiven = () => (calls('agent.launch').at(-1) as { prompt: string }).prompt
/** The file that a prompt points to. */
const fileIn = (prompt: string) => /^\/.*\.md$/m.exec(prompt)![0]
const takenOver = async (id: string) => store.visitsOf(id).filter(({ kind }: { kind: string }) => kind === 'takeover').length

test('hands a colleague’s session to another agent: Orca starts it with a prompt that points to a file here, brings it to the front, and it is seen to begin', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(2)
  host.respond('agents.list', atWork)
  const { state, result } = await goOn(id, {})
  const prompt = promptGiven()
  assert.deepEqual([state, result], ['done', { warnings: [], opened: 'terminal', place: { terminalId: 'launched', workspaceId: 'here' }, handedOff: { agent: CODEX, began: 'yes' } }], 'nobody needs the prompt any more; where it runs is said for whoever has to find out which session that is')
  assert.deepEqual([calls('agent.launch'), calls('terminal.focus'), calls('agent.resume')], [[{ workspaceId: 'here', agent: 'codex', prompt }], [{ terminalId: 'launched' }], []])
  assert.deepEqual(calls('agents.list'), [{ workspaceId: 'here' }])
  assert.match(prompt, /\nIt was the session of a colleague, .*\n```text\nOwner: 博\nOriginal agent: Claude\nSession: 博的\nProject: web\n```\n/)
  assert.match(prompt, /\n\[博\] 第 1 句\n\[博\] 第 2 句\n/)
  assert.ok(fileIn(prompt).startsWith(path.join(ann.home, '.orca-team-sessions', 'hand-offs', 'web-')))
  assert.match(readFileSync(fileIn(prompt), 'utf8'), /\n> 第 1 句\n[^]*\n> 第 2 句\n$/)
  assert.deepEqual([copiesHere(), await takenOver(id)], [[], 1], 'no copy for Claude; and its owner heard of it')
  assert.deepEqual(worker.refusals, [], 'the plugin has asked for all that it uses')

  const said = (item: string, text: string) => ({ id: item, kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text }] })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [said('a', '改吧'), said('b', '【安】先别动 main')] })
  await goOn(id, {})
  assert.match(promptGiven(), /\n\[博\] 改吧\n\[安\] 先别动 main\n/, 'what I wrote into it is mine')

  // One's own session, from Claude to Codex; and to Claude, that can go on with it as it is.
  const own = (await share('view')).id
  await goOn(own, {})
  assert.match(promptGiven(), /\nIt was my own session:\n[^]*\nIt ran in this very workspace, so its files are here as they were left\.\n[^]*\nRead all of the saved chat record at this path before continuing:\n/)
  assert.deepEqual([calls('agent.launch').length, calls('agent.resume')], [3, []])
  const { result: exact } = await goOn(own, { agent: CLAUDE })
  const [{ sessionId }] = calls('agent.resume') as { sessionId: string }[]
  const place = { session: { workspaceId: 'here', agent: 'claude', sessionId }, hostId: (await here()).hostId }
  assert.deepEqual([exact, calls('agent.resume').length], [{ warnings: [], opened: 'terminal', place }, 1], 'as it is, it is resumed; which one it is, whoever has something to say to it has to know')
})

test('only where one’s own session goes on in the folder where it was is its agent told that nothing is missing there', async () => {
  host.respond('agents.list', atWork)
  const { workspaces: [web] } = openWorkspaces()
  const inside = path.join(ann.web, 'docs')
  mkdirSync(inside)
  host.respond('workspace.list', { truncated: false, workspaces: [web, { ...web, id: 'copy', name: 'copy', path: ann.home }, { ...web, id: 'inside', name: 'docs', path: inside }] })
  const { id } = await share('view')
  const toldIn = async (workspaceId: string) => {
    await goOn(id, { workspaceId })
    return ['It ran in this very workspace', 'What was not committed and pushed there is not here'].map((words) => promptGiven().includes(words))
  }
  assert.deepEqual([await toldIn('here'), await toldIn('copy'), await toldIn('inside')], [[true, false], [false, true], [false, true]])
})

test('a session of Codex’s goes on with Codex as it is, in a file of Codex’s own; with any other agent in a new one, with what its steps ran and what came of it', async () => {
  host.respond('agents.list', atWork)
  const { hostId } = await here()
  const w = codexWriter({ cwd: ann.web, begun: Date.now() - 60_000 })
  const folder = path.join(ann.home, '.codex')
  appendLines(codexFile(folder), w.begins(), w.starts(), w.turn(), w.says('u1', '【博】跑测试'), w.calls('c1', 'exec', 'go()'), w.ran('e1', 'npm test', '1 failed', 1), w.gives('c1', 'x'), w.replies('a1', '有一个没过'), w.ends())
  const own = (await worker.finish('share', { hostId: hostId!, sessionId: `codex:${THREAD}`, access: { visibility: 'team', role: 'view', grants: [] } })).id!
  const { state, result } = await goOn(own, {})
  const [{ sessionId }] = calls('agent.resume') as { sessionId: string }[]
  assert.deepEqual([state, result, calls('agent.launch')], ['done', { warnings: ['原来在分支 main'], opened: 'terminal', place: { session: { workspaceId: 'here', agent: 'codex', sessionId }, hostId } }, []], 'what differs in the code is said as of any other')
  const written = readFileSync((await filesBelow(path.join(folder, 'sessions'))).find((file: string) => file.endsWith(`-${sessionId}.jsonl`))!, 'utf8')
  for (const words of [`"cwd":"${ann.web}"`, '【博】跑测试', 'npm test', '1 failed', '有一个没过']) assert.ok(written.includes(words), words)

  await goOn(own, { agent: CLAUDE })
  const prompt = promptGiven()
  assert.match(prompt, /\nIt was my own session:\n```text\nOwner: 安\nOriginal agent: Codex\n[^]*\nIt ran in this very workspace,[^]*\n\[博\] 跑测试\n\[Codex, shell\] command: npm test\n\[Codex\] 有一个没过\n/, 'what a colleague wrote into it is said to be theirs')
  assert.match(readFileSync(fileIn(prompt), 'utf8'), /\n- AI 工具：Codex\n[^]*\n### 步骤 shell（出错）\n\n> command: npm test\n\n结果：\n\n> 1 failed\n/)
  assert.deepEqual(copiesHere(), [])
})

test('where Codex has no folder on that computer, a session of Codex’s goes on in a new one of Codex, which reads the record', async () => {
  host.respond('agents.list', atWork)
  const { id, bring } = await bobsSession({ sourceId: 'codex:01a00000-2222-7222-8333-444444444444', access: { visibility: 'team', role: 'view' } })
  await bring(1)
  const { state, result } = await goOn(id, {})
  assert.deepEqual([state, result!.handedOff, calls('agent.resume')], ['done', { agent: CODEX, began: 'yes' }, []])
  assert.equal(result!.said, '对话没能原样接上，所以 Codex 新开了一个会话，先读一遍对话记录再接着做', 'the window had said that it goes on as it is')
  assert.match(promptGiven(), /\nIt was the session of a colleague, [^]*\nOriginal agent: Codex\n/)
  assert.deepEqual([copiesHere(), await takenOver(id)], [[], 1])
})

test('when Orca does not start the agent, says so and gives the prompt; the next try uses what was left, for whichever agent', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  host.respond('agent.launch', () => Promise.reject(new Error('Orca could not complete this action')))
  const failed = await goOn(id, {})
  assert.deepEqual([failed.state, failed.failure], ['failed', { ok: false, kind: 'failed', text: '对话已经带过去，但 Orca 没能启动 Codex。再点一次会重新启动；也可以自己在那个工作区里打开 Codex，点“复制提示”，粘进去再回车' }])
  assert.deepEqual([failed.result?.handedOff?.began, calls('terminal.focus')], ['no', []])
  const prompt = failed.result!.handedOff!.prompt!
  assert.ok(existsSync(fileIn(prompt)))
  // Orca's own words are not in the log any more: they can have the prompt in them, and with it what somebody wrote.
  assert.ok(worker.logs.some((line) => line.startsWith('Orca 没有启动 codex')) && !worker.logs.some((line) => line.includes('Orca could not complete this action')), worker.logs.join('\n'))

  host.respond('agent.launch', { terminalId: 'launched' })
  host.respond('agents.list', atWork)
  const cursor = { kind: 'cursor', name: 'Cursor' }
  await goOn(id, { agent: cursor })
  assert.equal(promptGiven(), prompt)
  assert.deepEqual([(calls('agent.launch').at(-1) as { agent: string }).agent, await takenOver(id)], ['cursor', 1], 'its owner hears of it once')
  await goOn(id, {})
  assert.notEqual(promptGiven(), prompt, 'what an agent has begun with is not given to the next')
  await bring(2)
  await goOn(id, {})
  assert.match(promptGiven(), /第 2 句/)
})

test('an agent that ends at once is told from one that waits, as nobody is to paste its prompt into the shell that is left; the next try uses what was left', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  const now = Date.now
  /** Orca shows this in the terminal, and so much time has gone by. */
  const shows = async (screen: string[], passed: number) => {
    await orcaIn(path.join(root, 'orca'), { ok: true, result: { terminal: { source: 'screen', tail: ['PS D:\\web> codex', ...screen] } } })
    host.respond('agent.launch', () => {
      setTimeout(() => {
        Date.now = () => now() + passed
      }, 100)
      return { terminalId: 'launched' }
    })
    try {
      return await goOn(id, {})
    } finally {
      Date.now = now
    }
  }
  const { state, failure, result } = await shows(['codex cannot be started', 'PS D:\\web>'], 11_000)
  assert.deepEqual([state, result?.handedOff?.began, failure?.text], ['failed', 'ended', '对话已经带过去，但 Codex 一启动就退出了，原因写在刚打开的终端里。弄好以后再点一次；也可以自己在那个工作区里打开 Codex，点“复制提示”，粘进去再回车'])
  const again = await shows(['Do you trust the files in this folder?', '1. Yes  2. No'], 76_000)
  assert.deepEqual([again.state, again.result?.handedOff], ['done', { ...result!.handedOff, began: 'unsure' }])
  assert.equal(await takenOver(id), 1, 'its owner hears of it once')
})

test('an agent that is not seen to begin may not have its prompt, and that is said; one that did not come to the front runs all the same', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  const began = async () => {
    const { state, result } = await goOn(id, {})
    assert.equal(result?.handedOff?.prompt, promptGiven(), 'to be given to it by hand')
    return [state, result?.handedOff?.began] as [string, HandedOff['began']]
  }
  host.respond('terminal.focus', () => Promise.reject(new Error('no window')))
  const now = Date.now
  host.respond('agent.launch', () => {
    setTimeout(() => {
      Date.now = () => now() + 76_000 // nobody has to wait for that long here
    }, 100)
    return { terminalId: 'launched' }
  })
  host.respond('agents.list', { agents: [{ terminalId: 'launched', title: null, agent: 'codex', state: 'done', stateStartedAt: 1 }] })
  try {
    assert.deepEqual(await began(), ['done', 'unsure'], 'it is there, and waits for something to do')
  } finally {
    Date.now = now
  }
  host.respond('agent.launch', { terminalId: 'launched' })
  host.respond('agents.list', () => Promise.reject(new Error('not permitted')))
  assert.deepEqual(await began(), ['done', 'unsure'], 'Orca does not tell what it is at')
})

test('a program from before, on another computer, cannot leave a session for any agent: it is said to be old, and nothing else is done', async () => {
  const { id } = await share('view')
  const me = await annElsewhere()
  const { id: box } = await me.call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
  const old = new AbortController()
  const asked: { cwd: string }[] = []
  void me.listen(`/api/hosts/${box}/events`, ({ type, data }) => {
    if (type !== 'call') return
    if (data.method === 'takeover') asked.push(data.params)
    // As the released one says it of a folder that is not there.
    void me.call('POST', `/api/calls/${data.callId}`, data.method === 'takeover' ? { error: { code: 'failed', message: `这台电脑上没有文件夹 ${data.params.cwd}` } } : { value: null })
  }, old.signal)
  try {
    await until(async () => (await worker.request('workspaces.list', { project: 'api' })).find((one) => one.id === 'there')?.ready)
    const { state, failure } = await goOn(id, { workspaceId: 'there' })
    assert.deepEqual([state, failure?.text], ['failed', '那台电脑上的程序是旧版，还不会给别的 AI 工具留记录。到“设置和成员 → 我的电脑”里点它旁边的“更新”；那里没有“更新”的话，要请管理员先更新团队服务器'])
    assert.deepEqual([asked.map(({ cwd }) => cwd), calls('agent.launch')], [['?record'], []], 'it was told no folder into which it could have written a copy')
  } finally {
    old.abort()
  }
})

test('one’s own session on this computer is brought to the front in Orca: opened if it is closed, in its own folder, and not once more if it is open', async () => {
  const { hostId } = await here()
  const { id } = await share('view')
  const mine = await worker.request('session.get', { id })
  assert.deepEqual([mine?.here, mine?.hostId, mine?.sourceId, mine?.ownId], [true, hostId, SESSION, `here ${SESSION}`], 'Orca can open it from here, and it is read here once it is not shared')
  const { id: his, bring } = await bobsSession()
  await bring(1)
  assert.equal((await worker.request('session.get', { id: his }))?.here, undefined)
  const opening = await worker.request('panel.open', { filter: {} })
  assert.deepEqual(opening.team?.ok && opening.team.value.sessions.map((session) => [session.title, session.here]).sort(), [['修登录', true], ['博的', undefined]])

  const show = () => refusalOf(worker.request('session.show', { hostId: hostId!, sessionId: SESSION }))
  const { workspaces: [web] } = openWorkspaces()
  const file = path.join(ann.home, '.claude', 'sessions', `${process.pid}.json`)
  writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId: SESSION, status: 'idle' }))
  assert.equal(await show(), '这个会话正开着，但不在 Orca 的终端里。到你打开它的地方接着用；要在 Orca 里打开，先把那边关掉')
  host.respond('workspace.list', { truncated: false, workspaces: [{ ...web, status: { state: 'active', unread: false, terminalCount: 1, lastActivityAt: null } }] })
  host.respond('agents.list', { agents: [{ terminalId: 'running', title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: SESSION }] })
  assert.equal(await show(), '')
  assert.deepEqual([calls('agent.resume'), calls('terminal.focus')], [[], [{ terminalId: 'running' }]])
  // Another one that is pressed right after it stays in front, though it takes longer to find out about this one.
  host.respond('agents.list', { agents: [['running', 'claude', SESSION], ['codexs', 'codex', 'other']].map(([terminalId, agent, sessionId]) => ({ terminalId, title: null, agent, state: 'done', stateStartedAt: 1, sessionId })) })
  assert.deepEqual(await Promise.all([show(), refusalOf(worker.request('session.openInOrca', { workspaceId: 'here', agent: 'codex', sessionId: 'other' }))]), ['', ''])
  assert.deepEqual(calls('terminal.focus').slice(1), [{ terminalId: 'codexs' }])

  rmSync(file)
  host.respond('agents.list', { agents: [] })
  host.respond('workspace.list', { truncated: false, workspaces: [] })
  assert.equal(await show(), 'Orca 里没有打开这台电脑上的工作区，没有地方开终端。先在 Orca 里打开随便一个文件夹，再点一次')
  // Its folder is in none of the workspaces: it goes on there all the same, as a session of any other agent does.
  host.respond('workspace.list', { truncated: false, workspaces: [{ ...web, id: 'elsewhere', path: '/elsewhere' }] })
  host.respond('workspace.readContext', null)
  host.respond('terminal.create', { terminalId: 'started' })
  assert.equal(await show(), '')
  assert.deepEqual([calls('terminal.create'), calls('terminal.focus').at(-1)], [[{ workspaceId: 'elsewhere', command: `cd ${ann.web} && claude --resume ${SESSION}` }], { terminalId: 'started' }])
  // That terminal is closed. In a workspace, Orca resumes it.
  host.respond('terminal.focus', ({ terminalId }: { terminalId: string }) => (terminalId === 'started' ? Promise.reject(new Error('no live terminal has this id')) : { focused: true }))
  host.respond('workspace.list', openWorkspaces())
  assert.equal(await show(), '')
  assert.deepEqual([calls('agent.resume'), calls('terminal.focus').at(-1)], [[{ workspaceId: 'here', agent: 'claude', sessionId: SESSION }], { terminalId: 'resumed' }])
  assert.deepEqual(worker.refusals, [], 'the plugin has asked for all that it uses')

  const me = await annElsewhere()
  const { id: laptop } = await me.call('POST', '/api/hosts', { name: '笔记本', place: 'local' })
  assert.equal(await refusalOf(worker.request('session.show', { hostId: laptop, sessionId: SESSION })), '这个会话在你的另一台电脑上，到那边打开')
})

test('one’s own session of Codex’s on this computer is opened by the name that Codex knows it by; that a turn goes on in it does not say that it is open', async () => {
  const { hostId } = await here()
  const w = codexWriter({ cwd: ann.web, begun: Date.now() - 60_000 })
  appendLines(codexFile(path.join(ann.home, '.codex')), w.begins(), w.starts(), w.turn(), w.says('u1', '修支付'), w.replies('a1', '好'))
  const show = () => refusalOf(worker.request('session.show', { hostId: hostId!, sessionId: `codex:${THREAD}` }))
  assert.equal(await show(), '')
  assert.deepEqual([calls('agent.resume'), calls('terminal.focus')], [[{ workspaceId: 'here', agent: 'codex', sessionId: THREAD }], [{ terminalId: 'resumed' }]])
})

test('one’s own session on another desktop of one’s own is not said to be one that Orca can open here; one on a computer that Orca reaches is', async () => {
  const me = await annElsewhere()
  const sharedFrom = async (name: string, place: string) => {
    const { id: hostId } = await me.call('POST', '/api/hosts', { name, place })
    const { id } = await me.call('POST', '/api/sessions', { hostId, sourceId: name, title: name, project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
    await me.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: name, kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '一' }] }] })
    return id as string
  }
  const ids = [await sharedFrom('家里的电脑', 'local'), await sharedFrom('开发机', 'ssh:box'), await sharedFrom('虚拟机', 'wsl:Ubuntu')]
  assert.deepEqual(await Promise.all(ids.map(async (id) => (await worker.request('session.get', { id }))?.here)), [false, true, true])
  const { team } = await worker.request('panel.open', { filter: {} })
  assert.deepEqual(team?.ok && ids.map((id) => team.value.sessions.find((session) => session.id === id)?.here), [false, true, true], 'nor in the list')
})

test('one’s own session on a computer that Orca reaches over SSH is opened in the workspace around its folder there, or from any other one there; where that cannot be done, its owner is told why', async () => {
  const me = await annElsewhere()
  const { id: box } = await me.call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
  let there = { state: 'closed', cwd: '/srv/api' }
  const stop = new AbortController()
  void me.listen(`/api/hosts/${box}/events`, ({ type, data }) => {
    if (type === 'call') void me.call('POST', `/api/calls/${data.callId}`, { value: there })
  }, stop.signal)
  const show = (about: Partial<typeof there> = {}, sessionId = SESSION) => {
    there = { ...there, ...about }
    return refusalOf(worker.request('session.show', { hostId: box, sessionId }))
  }
  try {
    await until(async () => (await worker.request('computers.list')).find(({ place }) => place === 'ssh:box')?.online)
    assert.equal(await show(), '')
    assert.deepEqual([calls('agent.resume'), calls('terminal.focus')], [[{ workspaceId: 'there', agent: 'claude', sessionId: SESSION }], [{ terminalId: 'resumed' }]])
    host.respond('terminal.create', { terminalId: 'started' })
    assert.deepEqual([await show({ cwd: '/srv/api/docs' }, 'inside'), await show({}, 'inside')], ['', ''], 'pressed again before the program there sees it run')
    assert.deepEqual([calls('terminal.create'), calls('terminal.focus').slice(1)], [[{ workspaceId: 'there', command: 'cd /srv/api/docs && claude --resume inside' }], [{ terminalId: 'started' }, { terminalId: 'started' }]], 'started once')

    assert.equal(await show({ cwd: '/srv/api/docs\necho' }, 'odd'), '它所在的文件夹名字里有特殊字符，开终端不安全，所以没有打开。到那台电脑上自己打开它')
    assert.equal(await show({ cwd: '/srv/other' }, 'elsewhere'), '', 'its folder need not be a workspace')
    assert.deepEqual(calls('terminal.create').at(-1), { workspaceId: 'there', command: 'cd /srv/other && claude --resume elsewhere' })
    assert.equal(await show({ cwd: '/srv/api', state: 'idle' }, 'other'), '这个会话正开着，但不在 Orca 的终端里。到你打开它的地方接着用；要在 Orca 里打开，先把那边关掉')
    host.respond('agents.list', { agents: [{ terminalId: 'running', title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: SESSION }] })
    assert.equal(await show(), '')
    assert.deepEqual([calls('agent.resume').length, calls('terminal.create').length, calls('terminal.focus').at(-1)], [1, 2, { terminalId: 'running' }])

    // One of Codex's: where it runs, only Orca knows.
    const codexs = `codex:${THREAD}`
    assert.equal(await show({ state: 'closed' }, codexs), '')
    assert.deepEqual(calls('agent.resume').at(-1), { workspaceId: 'there', agent: 'codex', sessionId: THREAD })
    const other = THREAD.replace('1111', '2222')
    assert.deepEqual([await show({ cwd: '/srv/api/docs', state: 'working' }, `codex:${other}`), await show({}, `codex:${other}`)], ['', ''], 'pressed again before Orca hears of it')
    assert.deepEqual([calls('terminal.create').slice(2), calls('terminal.focus').slice(-2)], [[{ workspaceId: 'there', command: `cd /srv/api/docs && codex -c 'tui.resume_cwd=current' resume ${other}` }], [{ terminalId: 'started' }, { terminalId: 'started' }]], 'started once')
    host.respond('agents.list', { agents: [{ terminalId: 'codexs', title: null, agent: 'codex', state: 'done', stateStartedAt: 1, sessionId: THREAD }] })
    assert.equal(await show({ state: 'closed' }, codexs), '')
    assert.deepEqual([calls('agent.resume').length, calls('terminal.create').length, calls('terminal.focus').at(-1)], [2, 3, { terminalId: 'codexs' }])

    // The terminal that it runs in can be one of another workspace there, and its folder in none.
    const { workspaces: [web, api] } = openWorkspaces()
    host.respond('workspace.list', { truncated: false, workspaces: [web, api, { ...api, id: 'tools', path: '/srv/tools' }] })
    host.respond('agents.list', ({ workspaceId }: { workspaceId: string }) => ({ agents: workspaceId === 'tools' ? [{ terminalId: 'in tools', title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: SESSION }] : [] }))
    for (const cwd of ['/srv/api', '/srv/other']) {
      assert.equal(await show({ cwd, state: 'idle' }), '')
      assert.deepEqual(calls('terminal.focus').at(-1), { terminalId: 'in tools' })
    }
    assert.ok(!calls('agents.list').some((asked) => (asked as { workspaceId: string }).workspaceId === 'here'), 'it is not looked for on this computer')
    // Of one of them Orca cannot tell. Where the session was not found then, it may be in that one.
    let isInTools = true
    host.respond('agents.list', ({ workspaceId }: { workspaceId: string }) => {
      if (workspaceId === 'there') throw hostError('action_failed', 'no workspace has this id')
      return { agents: isInTools ? [{ terminalId: 'in tools', title: null, agent: 'claude', state: 'done', stateStartedAt: 1, sessionId: SESSION }] : [] }
    })
    const before = calls('terminal.focus').length
    assert.deepEqual([await show(), calls('terminal.focus').slice(before)], ['', [{ terminalId: 'in tools' }]])
    isInTools = false
    assert.equal(await show({}, 'other'), 'no workspace has this id')
    host.respond('agents.list', { agents: [] })
    assert.equal(await show({ cwd: '/srv/other' }, 'other'), '这个会话正开着，但不在 Orca 的终端里。到你打开它的地方接着用；要在 Orca 里打开，先把那边关掉', 'opening its folder would not help')
  } finally {
    stop.abort()
  }
})

test('continues a session in a workspace on a computer that Orca reaches over SSH', async () => {
  const box = path.join(root, 'box')
  const folder = path.join(box, 'api')
  for (const one of [folder, path.join(box, '.claude', 'projects')]) mkdirSync(one, { recursive: true })
  host.respond('workspace.list', openWorkspaces(folder))
  terminalsRunIn(box)
  const { id } = await share('view')
  await worker.finish('connect', { place: 'ssh:box' })
  assert.deepEqual((await worker.request('workspaces.list', { project: 'api' })).map(({ id: workspace, ready }) => [workspace, ready]), [['there', true], ['here', true]])
  await worker.finish('takeOver', { id, workspaceId: 'there' })
  const [{ sessionId, ...how }] = calls('agent.resume') as { sessionId: string }[]
  assert.deepEqual([how, calls('terminal.focus')], [{ workspaceId: 'there', agent: 'claude' }, [{ terminalId: 'resumed' }]])
  const file = (home: string) => path.join(home, '.claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)
  /** What was said in it, without its title. */
  const said = readFileSync(file(box), 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(({ message }) => message)
    .map(({ message }) => message.content.map(({ text }: { text: string }) => text).join(''))
  assert.deepEqual([said.length, said[0], said[1].startsWith('（这个会话接自 安。')], [2, '修登录', true])
  assert.equal(existsSync(file(ann.home)), false, 'it is written where it is to go on, not here')
})

test('leaves the terminal open, and in front, when a computer does not get connected', async () => {
  const now = Date.now
  host.respond('terminal.create', () => {
    setTimeout(() => {
      Date.now = () => now() + 41_000 // nobody has to wait for that long here
    }, 100)
    return { terminalId: 'connecting' }
  })
  try {
    await assert.rejects(worker.finish('connect', { place: 'ssh:box' }), /没有连上，原因在刚打开的终端里/)
  } finally {
    Date.now = now
  }
  assert.deepEqual([calls('terminal.focus'), calls('terminal.close')], [[{ terminalId: 'connecting' }], []])
})

test('goes on waiting for a computer when the connection to the server breaks for a moment', async () => {
  const proxy = await startProxy(server)
  const me = await annElsewhere()
  const { id } = await me.call('POST', '/api/hosts', { name: 'box', place: 'ssh:box' })
  const stop = new AbortController()
  let asked = 0
  try {
    await rejoinThrough(proxy)
    await until(async () => (await here()).online)
    host.respond('terminal.create', () => {
      proxy.treat = (url: string) => (url === '/api/hosts' && asked++ === 0 ? 502 : null)
      // The program there is connected a moment later.
      setTimeout(() => void me.listen(`/api/hosts/${id}/events?version=${hostProgram().version}`, saysNothingIsKnown(me), stop.signal), 700)
      return { terminalId: 'connecting' }
    })
    assert.equal(await refusalOf(worker.finish('connect', { place: 'ssh:box' })), '')
    assert.ok(asked > 1, 'it asked again after the one time that failed')
    assert.deepEqual([calls('terminal.focus'), calls('terminal.close')], [[], [{ terminalId: 'connecting' }]])
  } finally {
    stop.abort()
    await worker.deactivate()
    proxy.end()
  }
})

test('puts a new program in the place of an old one, and says when that did not work', async () => {
  const me = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '', code: (await worker.request('team.invite', { self: true })).code })).token })
  const box = path.join(root, 'box')
  mkdirSync(path.join(box, '.claude', 'projects'), { recursive: true })
  const there = async () => (await worker.request('computers.list')).find(({ place }) => place === 'ssh:box')!
  const { id } = await me.call('POST', '/api/hosts', { name: hostname(), place: 'ssh:box' })
  const old = new AbortController() // a program from before they said which they are
  void me.listen(`/api/hosts/${id}/events`, saysNothingIsKnown(me), old.signal)
  /** What is said of the workspaces, for whoever copies a session into one of them. */
  const isOldAt = async () => (await worker.request('workspaces.list', { project: 'web' })).map((one) => [one.id, one.outdated])
  try {
    await until(async () => (await there()).outdated)
    assert.deepEqual(await isOldAt(), [['here', undefined], ['there', true]])

    const now = Date.now
    host.respond('terminal.create', () => {
      setTimeout(() => {
        Date.now = () => now() + 41_000
      }, 100)
      return { terminalId: 'connecting' }
    })
    try {
      await assert.rejects(worker.finish('connect', { place: 'ssh:box' }), /没有更新成功，原因在刚打开的终端里。原来的程序还在运行/)
    } finally {
      Date.now = now
    }
    assert.deepEqual(calls('terminal.close'), [])

    mkdirSync(path.join(box, '.orca-team-sessions'))
    writeFileSync(path.join(box, '.orca-team-sessions', 'host.json'), JSON.stringify({ server, hostId: id, known: {} }))
    terminalsRunIn(box)
    old.abort() // the program that is started there ends the one that runs
    await worker.finish('connect', { place: 'ssh:box' })
    const { online, outdated, hostId } = await there()
    assert.deepEqual([online, outdated, hostId], [true, false, id])
    assert.deepEqual(await isOldAt(), [['here', undefined], ['there', undefined]])
    assert.deepEqual(calls('terminal.close'), [{ terminalId: 'connecting' }])
    const login = path.join(box, '.orca-team-sessions', 'login.json')
    await until(() => existsSync(login))
    await worker.request('computers.disconnect', { hostId: id })
    await until(() => !existsSync(login))
  } finally {
    old.abort()
  }
})

test('connects a computer that Orca reaches over SSH, and disconnects it for good', async () => {
  const box = path.join(root, 'box')
  mkdirSync(path.join(box, '.claude', 'projects'), { recursive: true })
  terminalsRunIn(box)
  const there = async () => (await worker.request('computers.list')).find(({ place }) => place === 'ssh:box')!
  assert.deepEqual([(await there()).online, (await there()).name], [false, 'SSH 电脑（项目 api）'])
  await worker.finish('connect', { place: 'ssh:box' })
  assert.equal((await there()).online, true)
  assert.deepEqual(calls('terminal.create').map((call) => (call as { workspaceId: string }).workspaceId), ['there'])
  assert.ok((calls('terminal.create')[0] as { command: string }).command.includes(`'${knownPrograms().join()}'`), 'the command says which programs this plugin knows: the computer runs no other')
  assert.deepEqual(calls('terminal.close'), [{ terminalId: 'connecting' }])
  const login = path.join(box, '.orca-team-sessions', 'login.json')
  await until(() => existsSync(login)) // which it notes once it is connected
  host.respond('workspace.list', { truncated: false, workspaces: [] }) // its workspace is closed in Orca; the program there goes on
  const { hostId, name, online } = await there()
  assert.deepEqual([name, online], [hostname(), true])
  await worker.request('computers.disconnect', { hostId: hostId! })
  await until(() => !existsSync(login))
  assert.equal(await there(), undefined)
  host.respond('workspace.list', openWorkspaces())
  assert.deepEqual([(await there()).online, (await there()).hostId], [false, null])
})

test('a computer without an open workspace is still listed, so that its system account can be given to a colleague', async () => {
  const signIn = async (link: ServerLink, id?: string) => new ServerLink({ server, token: '' }).call('POST', '/api/host-login', { code: (await link.call('POST', '/api/host-codes')).code, id, name: 'lab', place: 'ssh:lab' })
  const there = async () => (await worker.request('computers.list')).find(({ place }) => place === 'ssh:lab')
  await signIn(await annElsewhere())
  const { hostId, name, online } = (await there())!
  assert.deepEqual([name, online], ['lab', false])
  assert.match(await refusalOf(signIn(bob, hostId!)), /正由 安 使用.*断开这台电脑/)
  assert.equal(await refusalOf(worker.finish('connect', { place: 'ssh:lab' })), '在你的 Orca 里，要连接的那台电脑没有打开的工作区。先打开它的一个工作区，再试一次')
  assert.deepEqual(calls('terminal.create'), [])
  await worker.request('computers.disconnect', { hostId: hostId! })
  assert.equal(await there(), undefined)
  assert.equal(await refusalOf(signIn(bob, hostId!)), '')
})

test('lists a computer once however often it was connected, and another one with an Orca of one’s own whether that is open or not', async () => {
  const me = await annElsewhere()
  const register = async (name: string, place: string) => (await me.call('POST', '/api/hosts', { name, place })).id as string
  const [stop, others] = [new AbortController(), async () => (await worker.request('computers.list')).slice(1)]
  const connect = (id: string) => void me.listen(`/api/hosts/${id}/events?version=${hostProgram().version}`, () => {}, stop.signal)
  const [first, second] = [await register('box', 'ssh:box'), await register('box', 'ssh:box')]
  const laptop = await register('家里的电脑', 'local')
  assert.deepEqual((await others()).map(({ place, hostId, online }) => [place, hostId, online]), [['ssh:box', first, false], [`other:${laptop}`, laptop, false]], 'the other Orca is not open')
  connect(second)
  connect(laptop)
  await until(async () => (await others()).filter(({ online }) => online).length === 2)
  assert.deepEqual((await others()).map(({ place, hostId, name }) => [place, hostId, name]), [['ssh:box', second, 'box'], [`other:${laptop}`, laptop, '家里的电脑']])
  stop.abort()
  await until(async () => (await others()).every(({ online }) => !online))
  assert.deepEqual((await others()).map(({ place, online }) => [place, online]), [['ssh:box', false], [`other:${laptop}`, false]])
})

test('the list of another computer has what the program there reads, and nothing of what Orca lists, which is on this one', async () => {
  const [box, there] = [path.join(root, 'box'), '99999999-2222-4333-8444-555555555555']
  mkdirSync(path.join(box, 'api'), { recursive: true })
  writeSession(box, path.join(box, 'api'), '在开发机上', there)
  orcaLists(host, [{ title: '这台上 Codex 的' }, { agent: 'claude', title: '这台上 Claude 的' }])
  terminalsRunIn(box)
  await worker.finish('connect', { place: 'ssh:box' })
  const listedAt = async (place: string) => {
    const { hostId } = (await worker.request('computers.list')).find((one) => one.place === place)!
    const { sessions, orca } = await worker.request('computers.allSessions', { hostId: hostId! })
    return [sessions.map(({ title }) => title).sort(), orca.kind]
  }
  assert.deepEqual(await listedAt('ssh:box'), [['在开发机上'], 'elsewhere'])
  assert.deepEqual(await listedAt('local'), [['修登录', '这台上 Claude 的', '这台上 Codex 的'].sort(), 'listed'])
})

test('a session of Claude’s that Orca lists here and another computer brings is at what the server says, in 我的 as in the team’s list: Orca knows only what runs in it', async () => {
  const me = await annElsewhere()
  const { id: box } = await me.call('POST', '/api/hosts', { name: 'box', place: 'wsl:Ubuntu' })
  const { id } = await me.call('POST', '/api/sessions', { hostId: box, sourceId: 'far', title: '在 WSL 里的', project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await me.call('PUT', `/api/sessions/${id}/items`, { hostId: box, currentFrom: 0, items: [{ id: 'i', kind: 'assistant', at: new Date().toISOString(), blocks: [{ t: 'use', id: 'c', name: 'Bash', input: { command: 'npm test' } }] }] })
  const stop = new AbortController()
  await new Promise<void>((resolve) => void me.listen(`/api/hosts/${box}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  orcaLists(host, [{ sessionId: 'far', agent: 'claude' }])
  const { hostId } = await here()
  /** What is said of it, once both lists say the same. */
  const said = async () => {
    const own = (await worker.request('computers.allSessions', { hostId: hostId! })).sessions.find(({ sharedId }) => sharedId === id)!
    const inTeam = (await worker.request('sessions.list', {})).find((session) => session.id === id)!
    const [mine, teams] = [own, inTeam].map(({ state, lastState, disconnected, doing, composer }) => ({ state, lastState, disconnected, doing, composer }))
    assert.deepEqual(mine, teams)
    return mine
  }
  const be = (state: string) => me.call('PUT', `/api/sessions/${id}/state`, { hostId: box, state })
  const nothing = { lastState: undefined, disconnected: undefined, doing: null }
  try {
    await be('working')
    const { doing } = await said()
    assert.deepEqual([doing?.name, doing?.about], ['Bash', 'npm test'])
    assert.deepEqual(await said(), { ...nothing, state: 'working', doing, composer: { kind: 'own' } })
    await be('waiting')
    assert.deepEqual(await said(), { ...nothing, state: 'waiting', doing, composer: { kind: 'none', why: 'waiting' } })
  } finally {
    stop.abort()
  }
  await until(async () => (await worker.request('session.get', { id }))?.lastState)
  assert.deepEqual(await said(), { ...nothing, state: 'closed', lastState: 'waiting', composer: { kind: 'own' } })
  await worker.request('computers.disconnect', { hostId: box })
  assert.deepEqual(await said(), { ...nothing, state: 'closed', disconnected: true, composer: { kind: 'none', why: 'disconnected' } })
})

test('an Orca and a colleague who connects from another one do not share a system account', async () => {
  const env = { HOME: ann.home, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` }
  const connectAsBob = async () => {
    const { code } = await bob.call('POST', '/api/host-codes')
    return new Promise<string>((resolve) => execFile('sh', ['-c', connectCommand(server, code, 'ssh:desk')], { env }, (_error, output, errors) => resolve(output + errors)))
  }
  const bobsHosts = () => bob.call('GET', '/api/hosts')
  const { code } = await worker.request('team.invite', { self: true })
  assert.match(await connectAsBob(), /没有连上。这个系统账号正由 安 使用，.*先请 安 在这台电脑的 Orca 里退出团队。/)
  await worker.deactivate()
  assert.match(await connectAsBob(), /正由 安 使用/, 'it is still hers while Orca is closed')
  assert.deepEqual(await bobsHosts(), [])

  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online && (await here()).online)
  await worker.request('team.leave')
  assert.match(await connectAsBob(), /已经连上/)
  await worker.request('team.join', { server, name: '安', code })
  const { me, problem } = await until(async () => {
    const status = await worker.request('team.status')
    return status.problem ? status : null
  })
  assert.equal(me?.name, '安', 'the team’s sessions can be read all the same')
  assert.match(problem, /^这个系统账号正由 博 使用，.*先请 博 在“设置和成员 → 我的电脑”里断开这台电脑。处理好以后，重新打开 Orca 会再连一次$/)
  assert.equal((await here()).online, false)
  assert.deepEqual((await bobsHosts()).map(({ online }: { online: boolean }) => online), [true])

  await worker.deactivate()
  await bob.call('DELETE', `/api/hosts/${(await bobsHosts())[0].id}`)
  await until(() => !existsSync(path.join(ann.home, '.orca-team-sessions', 'login.json')))
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online && (await here()).online)
  assert.equal((await worker.request('team.status')).problem, '')
})

test('who joins without connecting this computer sees what colleagues share, brings nothing, and connects it later', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  const myId = (await worker.request('team.status')).me!.id
  const { code } = await worker.request('team.invite', { self: true })
  await worker.request('team.leave')
  const known = store.hostsOf(myId).length
  assert.equal((await worker.request('team.join', { server, name: '安', code, connect: false })).connects, false)
  await until(async () => (await worker.request('team.status')).online)
  assert.deepEqual((await worker.request('sessions.list', {})).map((session) => session.id), [id])
  await new Promise((resolve) => setTimeout(resolve, 600)) // long enough for a computer to say that it is there
  const local = () => worker.request('computers.list').then(([first]) => ({ place: first.place, hostId: first.hostId, online: first.online }))
  assert.deepEqual(await local(), { place: 'local', hostId: null, online: false })
  assert.equal(store.hostsOf(myId).length, known, 'the server did not hear of this computer again')
  const keptAs = () => ['login', 'unconnected'].filter((key) => key in host.data().storage)
  assert.deepEqual(keptAs(), ['unconnected'], 'not where the released plugin looks: put back, it connects the computer of every login it finds')

  await worker.deactivate()
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online)
  assert.equal((await worker.request('team.status')).connects, false, 'nor after Orca is opened again')
  assert.deepEqual(await local(), { place: 'local', hostId: null, online: false })

  await worker.finish('connect', { place: 'local' })
  assert.equal((await worker.request('team.status')).connects, true)
  assert.deepEqual(keptAs(), ['login'])
  assert.equal((await here()).online, true)
  assert.deepEqual((await ownSessions()).map(({ title }) => title), ['修登录'])
  await worker.request('team.leave')
  assert.deepEqual(keptBy(host), {})
})

test('with a login goes what its owner had written into the team’s sessions and not sent; where they were in the panel stays', async () => {
  await worker.deactivate()
  const before = { ...host.data().storage, panel: { tab: 'mine' }, 'draft s1': { text: '写到一半' }, 'draft s2': { text: '另一句' } }
  host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': openWorkspaces(), 'agents.list': { agents: [] } }, storage: before as never })
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online)
  assert.ok('draft s1' in host.data().storage)
  await worker.request('team.leave')
  assert.deepEqual(keptBy(host), { panel: { tab: 'mine' } })
})

/** What takes long and is still going on or not yet read, as the panel is told. */
const jobs = () => worker.request('jobs.list')
const ended = (id: string) => until(async () => (await jobs()).find((job) => job.id === id && job.state !== 'running'))
const kept = () => Object.entries(host.data().storage).filter(([key]) => key.startsWith('job ')).map(([, job]) => job as Job)

test('sharing goes on as a job while the panel does other things, and what became of it is kept until it was read', async () => {
  const { hostId } = await here()
  const work = { kind: 'share' as const, title: '修登录', hostId: hostId!, sessionId: SESSION, access: { visibility: 'team' as const, role: 'view' as const, grants: [] } }
  const [first, second] = await Promise.all([worker.request('jobs.start', work), worker.request('jobs.start', work)])
  assert.deepEqual([first.state, first.about, second.id], ['running', `${hostId}/${SESSION}`, first.id], 'asked for twice at once, it is one job')
  assert.equal((await worker.request('team.people')).length, 2, 'other requests are answered meanwhile')
  const done = await ended(first.id)
  assert.deepEqual([done.state, typeof (done.result as { id: string }).id, done.failure], ['done', 'string', undefined])
  assert.equal((await bob.call('GET', '/api/sessions')).length, 1, 'and it was shared once')
  await until(() => worker.posts.some(({ payload }) => (payload as { what: string }).what === 'jobs'))

  await worker.deactivate()
  worker = await mountPlain(main, { host })
  await until(async () => (await worker.request('team.status')).online)
  assert.deepEqual((await jobs()).map(({ id, state }) => [id, state]), [[first.id, 'done']], 'Orca was closed and opened: what became of it is still there to read')
  await worker.request('jobs.dismiss', { id: first.id })
  assert.deepEqual(await jobs(), [])
  await until(() => kept().length === 0)
})

test('a job that fails says what kind of trouble it was, and a new try takes its place', async () => {
  const work = { kind: 'connect' as const, title: 'SSH 电脑', place: 'ssh:nowhere' }
  const failed = await ended((await worker.request('jobs.start', work)).id)
  assert.deepEqual([failed.state, failed.failure], ['failed', { ok: false, kind: 'failed', text: '在你的 Orca 里，要连接的那台电脑没有打开的工作区。先打开它的一个工作区，再试一次' }])
  const again = await ended((await worker.request('jobs.start', work)).id)
  assert.deepEqual((await jobs()).map(({ id }) => id), [again.id], 'one line about one computer')
  await worker.request('team.leave')
  assert.deepEqual(keptBy(host), {}, 'with the login, what it was doing goes')
})

test('a message is kept with its id and its words before it is sent, and sent again under that id it is the same message', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  const heard: { text: string; messageId: string; kept: string[] }[] = []
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    // 博's computer types what it is asked to, and says so.
    void bob.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call' || data.method !== 'say') return
      heard.push({ text: data.params.text, messageId: data.params.messageId, kept: kept().map(({ work }) => (work.kind === 'say' ? `${work.messageId} ${work.text}` : '')) })
      void bob.call('POST', `/api/calls/${data.callId}`, { value: null })
    }, stop.signal)
  })
  const note = store.noteVisit
  store.noteVisit = () => {
    throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR' })
  }
  const say = (text: string, messageId: string) => worker.request('jobs.start', { kind: 'say', title: '博的', id, text, messageId })
  const messageOf = (job: Job) => (job.work.kind === 'say' ? job.work.messageId : undefined)
  try {
    const first = await say('在吗', 'm1')
    const unsure = await ended(first.id)
    assert.deepEqual([unsure.state, unsure.failure, unsure.result], ['failed', { ok: false, kind: 'unsure', text: '服务器内部出错了' }, { outcome: 'unsure', why: '服务器内部出错了' }])
    assert.deepEqual(heard[0].kept, ['m1 在吗'], 'it was written down by the time his computer heard of it')

    await worker.deactivate()
    worker = await mountPlain(main, { host })
    await until(async () => (await worker.request('team.status')).online)
    assert.deepEqual((await jobs()).map((job) => [messageOf(job), job.state]), [['m1', 'failed']], 'after Orca was closed, too')
    await worker.request('jobs.dismiss', { id: first.id })
    assert.deepEqual((await jobs()).map((job) => [messageOf(job), job.read]), [['m1', true]], 'and after its author has read that it may not have arrived: its words are nowhere else')
    store.noteVisit = note
    const again = await say('在吗', 'm1')
    assert.equal((await ended(again.id)).state, 'done')
    assert.deepEqual(heard.map(({ text, messageId }) => [text, messageId.endsWith(' m1')]), [['在吗', true], ['在吗', true]], 'his computer can tell that it is the same one')
    assert.deepEqual((await jobs()).map(({ id }) => id), [again.id])

    const other = await say('在吗', 'm2')
    await ended(other.id)
    assert.ok(heard[2].messageId.endsWith(' m2'), 'the same words once more are another one')
    assert.deepEqual((await jobs()).map(({ id }) => id), [again.id, other.id], 'nobody has seen yet what became of the one before it')
  } finally {
    stop.abort()
    store.noteVisit = note
  }
})

/*
 * What 小王 met in a real Orca on 2026-12-24: the network went away so many milliseconds after 发送 and was back three seconds
 * later. Sent 380 to 450 ms before, a message had reached the server, and only the answer was lost: 重试 was offered at once,
 * and 小李's computer was told of it a second time.
 */
test('whenever the network goes away around a message, it goes there once, and nobody is asked to try again before the server has said what became of it', async () => {
  const line = await startLine(server)
  const { hostId } = await bobsSession()
  const heard: string[] = []
  const stop = new AbortController()
  try {
    // His computer takes half a second for each, and knows none of them again.
    await new Promise<void>((resolve) => void bob.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type === 'call' && data.method === 'ping') void bob.call('POST', `/api/calls/${data.callId}`, { value: null }).catch(() => {})
      if (type !== 'call' || data.method !== 'say') return
      heard.push(data.params.text)
      setTimeout(() => void bob.call('POST', `/api/calls/${data.callId}`, { value: null }).catch(() => {}), 500)
    }, stop.signal))
    await rejoinThrough(line)
    await until(async () => (await worker.request('team.status')).online)
    /** So long before the network goes; the last one while it is away. */
    const before = [1_000, 700, 550, 450, 400, 380, 250, -100]
    const works = await Promise.all(before.map(async (ms): Promise<Work> => {
      const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId: `s ${ms}`, title: '博的', project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })
      return { kind: 'say', title: '博的', id, text: `${ms}`, messageId: `m ${ms}` }
    }))
    const sent = works.map((work, nth) => new Promise<Job>((resolve) => setTimeout(() => resolve(worker.request('jobs.start', work)), 1_200 - before[nth]!)))
    await new Promise((resolve) => setTimeout(resolve, 1_200))
    line.cut()
    const ids = (await Promise.all(sent)).map(({ id }) => id)
    await new Promise((resolve) => setTimeout(resolve, 3_000))
    line.renew()
    // Whoever is quick presses right away: that is the same message, and no other try.
    assert.deepEqual((await Promise.all(works.map((work) => worker.request('jobs.start', work)))).map(({ id }) => id), ids)
    const said = new Set<string>()
    await until(async () => {
      const all = await jobs()
      for (const { state, asks } of all) said.add(asks ? 'asks' : state)
      return all.every(({ state }) => state !== 'running')
    })
    assert.deepEqual((await jobs()).map(({ result }) => result), before.map(() => ({ outcome: 'sent', why: '' })))
    assert.deepEqual([said.has('failed'), said.has('asks')], [false, true])
    assert.deepEqual(heard.toSorted(), before.map(String).toSorted())
  } finally {
    stop.abort()
    await worker.deactivate()
    line.end()
  }
})

// Guards the review of this: back in the network, what waited could be there before the server heard that its author had left.
test('what waits for the network does not go in once its author leaves the team', async () => {
  const line = await startLine(server)
  const { id, hostId } = await bobsSession()
  const computer = await bobsComputer(hostId, [])
  try {
    await rejoinThrough(line)
    await until(async () => (await worker.request('team.status')).online)
    line.cut()
    const { id: job } = await worker.request('jobs.start', { kind: 'say', title: '博的', id, text: '还没到的', messageId: 'm1' })
    await until(async () => (await jobs()).find((one) => one.id === job)?.away)
    const leaving = worker.request('team.leave')
    line.renew()
    assert.equal((await leaving).me, null)
    await new Promise((resolve) => setTimeout(resolve, 3_000))
    assert.deepEqual(computer.heard, [])
  } finally {
    computer.stop()
    await worker.deactivate()
    line.end()
  }
})

// The server hears of the message before it has heard of the leaving, unless what waits is stopped first.
test('小王 leaves the team while a message of theirs waits for the network, and the server is back but takes its time to sign them out: the message does not go in meanwhile', async () => {
  const proxy = await startProxy(server)
  const { id, hostId } = await bobsSession()
  const computer = await bobsComputer(hostId, [])
  try {
    await rejoinThrough(proxy)
    await until(async () => (await worker.request('team.status')).online)
    proxy.treat = () => 502
    const { id: job } = await worker.request('jobs.start', { kind: 'say', title: '博的', id, text: '还没到的', messageId: 'm1' })
    await until(async () => (await jobs()).find((one) => one.id === job)?.away)
    let signOut = () => {}
    const late = new Promise<null>((resolve) => { signOut = () => resolve(null) })
    proxy.treat = (url: string) => (url === '/api/logout' ? late : null)
    const leaving = worker.request('team.leave')
    await new Promise((resolve) => setTimeout(resolve, 4_000)) // it is looked every two seconds whether the server is back
    signOut()
    assert.equal((await leaving).me, null)
    assert.deepEqual(computer.heard, [])
  } finally {
    computer.stop()
    await worker.deactivate()
    proxy.end()
  }
})

test('a message that did not arrive is kept while others are sent after it, until its author has its words again', async () => {
  const { id, bring } = await bobsSession()
  await bring(1)
  // His computer is not connected, so nothing arrives.
  const say = async (text: string) => ended((await worker.request('jobs.start', { kind: 'say', title: '博的', id, text, messageId: `m ${text}` })).id)
  const words = async () => (await jobs()).map(({ work, state }) => [work.kind === 'say' && work.text, state])
  const first = await say('第一句')
  await say('第二句')
  await worker.request('jobs.dismiss', { id: first.id })
  await say('第三句')
  assert.deepEqual(await words(), [['第一句', 'failed'], ['第二句', 'failed'], ['第三句', 'failed']], 'who has read of it does not have the words by that')
  await say('第二句')
  assert.deepEqual(await words(), [['第一句', 'failed'], ['第三句', 'failed'], ['第二句', 'failed']], 'a new try takes the place of the one before')
  await worker.request('jobs.dismiss', { id: first.id, takenBack: true })
  assert.deepEqual(await words(), [['第三句', 'failed'], ['第二句', 'failed']])
})

/** 博's computer as the server sees it: `answers` says what it answers to each message, one after the other; `heard` which came. */
async function bobsComputer(hostId: string, answers: object[]) {
  const heard: string[] = []
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    void bob.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      // Like a real one it says that it is there, or it would be taken for gone while the message waits.
      if (type === 'call' && data.method === 'ping') void bob.call('POST', `/api/calls/${data.callId}`, { value: null }).catch(() => {})
      if (type !== 'call' || data.method !== 'say') return
      heard.push(`${data.params.messageId.split(' ')[1]} ${data.params.text}`)
      void bob.call('POST', `/api/calls/${data.callId}`, answers.shift() ?? { value: null })
    }, stop.signal)
  })
  return { heard, stop: () => stop.abort() }
}
const AT_WORK = { error: { code: 'working', message: '等它停下来再发' } }

test('a message that Claude cannot take at work, as it may ask its owner something, waits here until it rests, and is one message', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  const be = (state: string) => bob.call('PUT', `/api/sessions/${id}/state`, { hostId, state })
  const computer = await bobsComputer(hostId, [AT_WORK, AT_WORK])
  try {
    await be('working')
    const { id: job } = await worker.request('jobs.start', { kind: 'say', title: '博的', id, text: '在吗', messageId: 'm1' })
    const waiting = await until(async () => (await jobs()).find((one) => one.id === job && one.waits))
    assert.equal(waiting.state, 'running')
    await until(() => kept()[0]?.waits)
    await be('waiting')
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    assert.equal(computer.heard.length, 1, 'while Claude works, or asks its owner, it is not tried again')

    await be('idle')
    await until(() => computer.heard.length === 2) // its owner was faster, and Claude is at work again
    await until(async () => (await jobs()).find((one) => one.id === job)?.waits)
    const done = await ended(job)
    assert.deepEqual([done.state, done.waits, done.result], ['done', undefined, { outcome: 'sent', why: '' }])
    assert.deepEqual([computer.heard.length, new Set(computer.heard).size], [3, 1])
  } finally {
    computer.stop()
  }
})

test('a message that got into the session with what its owner was typing has arrived, and its author hears that it is one with that', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  const computer = await bobsComputer(hostId, [{ value: { joined: true } }, { value: { repeated: true, joined: true } }])
  try {
    for (const outcome of ['sent', 'repeated']) {
      const { id: job } = await worker.request('jobs.start', { kind: 'say', title: '博的', id, text: '在吗', messageId: `m ${outcome}` })
      assert.deepEqual((await ended(job)).result, { outcome, why: '这句话已经送进去了，不过当时 博 正在打字，两边的字连成了一句。看一眼对话，意思不对的话再说一句' })
    }
  } finally {
    computer.stop()
  }
})

test('a message that waits can be taken back, and is not sent when its computer goes, when it is not shared any more, or when Orca is closed', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  const be = (state: string) => bob.call('PUT', `/api/sessions/${id}/state`, { hostId, state })
  let computer = await bobsComputer(hostId, Array.from({ length: 9 }, () => AT_WORK))
  const waits = async (text: string) => {
    const { id: job } = await worker.request('jobs.start', { kind: 'say', title: '博的', id, text, messageId: `m ${text}` })
    await until(async () => (await jobs()).find((one) => one.id === job && one.waits))
    return job
  }
  const outcome = async (job: string) => (await ended(job)).result
  try {
    await be('working')
    const first = await waits('甲')
    await worker.request('jobs.stop', { id: first })
    assert.deepEqual(await outcome(first), { outcome: 'not_sent', why: '你不等了，这句话没有送出去' })

    const second = await waits('乙')
    await worker.deactivate()
    worker = await mountPlain(main, { host })
    await until(async () => (await worker.request('team.status')).online)
    assert.deepEqual((await ended(second)).failure, { ok: false, kind: 'refused', text: '还没等到能送的时候，Orca 就关掉了，这句话没有送出去' })

    const third = await waits('丙')
    computer.stop()
    assert.deepEqual(await outcome(third), { outcome: 'not_sent', why: '等 Claude 停下来的时候，那台电脑断开了，这句话没有送进去，之后也不会再送', isAway: true })

    computer = await bobsComputer(hostId, [AT_WORK])
    await be('working')
    const fourth = await waits('丁')
    await bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
    assert.equal(((await outcome(fourth)) as { outcome: string }).outcome, 'not_sent')
    assert.equal(computer.heard.length, 1)
  } finally {
    computer.stop()
  }
})

test('what was going on when Orca was closed has no known end', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  const stop = new AbortController()
  // 博's computer hears the message and never says how it went.
  await new Promise<void>((resolve) => void bob.listen(`/api/hosts/${hostId}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  try {
    const going = await worker.request('jobs.start', { kind: 'say', title: '博的', id, text: '在吗', messageId: 'm1' })
    await until(() => kept().length === 1)
    await worker.deactivate()
    worker = await mountPlain(main, { host })
    await until(async () => (await worker.request('team.status')).online)
    const [job] = await jobs()
    assert.deepEqual([job.id, job.state, job.failure?.kind, job.failure?.text], [going.id, 'failed', 'unsure', 'Orca 在中途关掉了，不知道这件事做完没有'])
  } finally {
    stop.abort()
  }
})

test('a worker that is stopped while it still reads its login does not connect after that', async () => {
  const elsewhere = await annElsewhere()
  const connected = async () => (await elsewhere.call('GET', '/api/hosts')).filter(({ online }: { online: boolean }) => online).length
  await worker.deactivate()
  await until(async () => (await connected()) === 0)
  worker = await mountPlain(main, { host })
  await worker.deactivate()
  await new Promise((resolve) => setTimeout(resolve, 700)) // long enough for a computer to say that it is there
  assert.equal(await connected(), 0)
})

test('opening the panel is one answer: who one is, the list, who is in the team, and what goes on', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  await bob.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'working' })
  const { id: own } = await share('view')
  const before = host.calls.length
  const answer = await worker.answer('panel.open', { filter: { limit: 40 } })
  assert.ok(answer.ok && answer.value.team?.ok)
  const { status, jobs: going, team } = answer.value
  assert.deepEqual([status.me?.name, status.online, going], ['安', true, []])
  assert.deepEqual(team.value.sessions.map((session) => session.id).sort(), [id, own].sort())
  assert.deepEqual(team.value.active.map((session) => [session.id, session.state]), [[id, 'working']])
  const numbers = (people: typeof team.value.people) => Object.fromEntries(people.map(({ name, id: _, ...counted }) => [name, counted]))
  assert.deepEqual(numbers(team.value.people), {
    安: { isAdmin: true, online: true }, 博: { isAdmin: false, online: false }
  })
  assert.deepEqual(team.value.people.map((person) => person.id).sort(), [status.me!.id, (await bob.call('GET', '/api/me')).id].sort())
  assert.deepEqual(team.value.projects, ['web'])
  assert.equal(host.calls.length, before, 'and Orca was not asked for anything on the way')

  const narrowed = await worker.answer('panel.open', { filter: { ownerId: status.me!.id, limit: 40 } })
  assert.ok(narrowed.ok && narrowed.value.team?.ok)
  assert.deepEqual([narrowed.value.team.value.sessions.map((session) => session.id), narrowed.value.team.value.active], [[own], []])
  assert.deepEqual(numbers(narrowed.value.team.value.people), numbers(team.value.people), 'the members’ numbers do not go by the filter')

  await worker.request('team.leave')
  const left = await worker.answer('panel.open', { filter: {} })
  assert.ok(left.ok)
  // Who one was there is said on, for whoever wants to be back: that is what the page where one joins begins with.
  const { before: was, blocks: _, ...now } = left.value.status
  assert.deepEqual([now, was?.name, left.value.jobs, left.value.team], [{ me: null, server: '', online: false, problem: '', connects: true }, '安', [], null])
})

test('what opening the panel says about the jobs is as they are when it answers, though the server took long over the list', async () => {
  const proxy = await startProxy(server)
  let letConnect = () => {}
  let letList = () => {}
  try {
    await rejoinThrough(proxy)
    await until(async () => (await worker.request('team.status')).online)
    // A computer is being connected, and Orca takes its time to say which workspaces are open there.
    const mayConnect = new Promise<void>((resolve) => {
      letConnect = resolve
    })
    host.respond('workspace.list', async () => {
      await mayConnect
      return openWorkspaces()
    })
    const job = await worker.request('jobs.start', { kind: 'connect', title: 'SSH 电脑', place: 'ssh:nowhere' })
    assert.equal(job.state, 'running')
    // The panel reads the list anew, and the server takes long over it.
    const mayList = new Promise<null>((resolve) => {
      letList = () => resolve(null)
    })
    let asked = 0
    proxy.treat = (url: string) => {
      if (!url.startsWith('/api/sessions?')) return null
      asked++
      return mayList
    }
    const opening = worker.answer('panel.open', { filter: { limit: 40 } })
    await until(() => asked > 0)
    // Meanwhile the connecting fails. The panel hears of it and asks what goes on: that answer says so.
    letConnect()
    assert.equal((await ended(job.id)).state, 'failed')
    // Then the list arrives, and the panel takes what comes with it about the jobs for what is so now.
    letList()
    const answer = await opening
    assert.ok(answer.ok && answer.value.team?.ok)
    assert.deepEqual(answer.value.jobs.map(({ id, state }) => [id, state]), [[job.id, 'failed']], 'not as they were before the server was asked')
  } finally {
    letConnect()
    letList()
    await worker.deactivate()
    proxy.end()
  }
})

test('a member counts of a colleague only what they may open, and learns nothing else about the rest', async () => {
  const { id, hostId, bring } = await bobsSession()
  await bring(1)
  await bob.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'working' })
  for (const name of ['一', '二', '三']) {
    // For 博 alone, as the server had stored some by itself; and it runs.
    const { id: hidden } = await bob.call('POST', '/api/sessions', { hostId, sourceId: name, title: `不给看的${name}`, project: 'secret-project', remote: 'git.example.com/acme/secret', shared: true, access: { visibility: 'team' } })
    await bob.call('PUT', `/api/sessions/${hidden}/items`, { hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '悄悄话' }] }] })
    await bob.call('PUT', `/api/sessions/${hidden}/state`, { hostId, state: 'working' })
    store.setAccess(hidden, { visibility: 'private', role: 'view', grants: [] })
  }
  // 丹 joins in this Orca as an ordinary member.
  const { code } = await worker.request('team.invite', { self: false })
  await worker.request('team.leave')
  await worker.request('team.join', { server, name: '丹', code, connect: false })
  await until(async () => (await worker.request('team.status')).online)

  const answer = await worker.answer('panel.open', { filter: { limit: 40 } })
  assert.ok(answer.ok && answer.value.team?.ok)
  assert.equal(answer.value.status.me?.isAdmin, false)
  assert.deepEqual(answer.value.team.value.people.find(({ name }) => name === '博'), { id: (await bob.call('GET', '/api/me')).id, name: '博', isAdmin: false, online: false })
  assert.equal(/不给看的|secret-project|悄悄话/.test(JSON.stringify(answer)), false, 'neither titles nor projects nor words of what is not shared with them')
  assert.deepEqual(answer.value.team.value.sessions.map((session) => session.title), ['博的'])
})

test('opening the panel says who one is also when the server cannot be asked for the rest', async () => {
  const proxy = await startProxy(server)
  try {
    await rejoinThrough(proxy)
    await until(async () => (await worker.request('team.status')).online)
    proxy.treat = (url: string) => (url.startsWith('/api/sessions') ? 502 : null)
    const answer = await worker.answer('panel.open', { filter: {} })
    assert.ok(answer.ok)
    assert.deepEqual([answer.value.status.me?.name, answer.value.team?.ok, answer.value.team?.ok === false && answer.value.team.kind], ['安', false, 'unreachable'])
  } finally {
    await worker.deactivate()
    proxy.end()
  }
})
