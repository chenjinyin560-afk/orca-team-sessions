/** Messages that wait, from one end to the other: the worker as Orca runs it, a real team server, a colleague who asks that; only Orca and its chat are stand-ins. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, mockHost, test, type MockHost } from 'orca/testing'
import { ServerLink } from '../../host/link.mjs'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import { removeMember } from '../../server/test/removing.mjs'
import { ORCA } from '../orca-chats'
import { OrcaCommandError } from '../orca-command'
import type { Queue, QueueAsk } from '../protocol'
import { standInQueue } from '../queue-testing'
import * as main from '../worker'
import { mountPlain, type PlainWorker } from './testing'

const SESSION = '11111111-2222-4333-8444-555555555555'
const real = { ...ORCA }
let root: string
let web: string
let home: string
let app: ReturnType<typeof createApp>
let server: string
let host: MockHost
let worker: PlainWorker
let bob: ServerLink
let chat: ReturnType<typeof standInQueue>
/** Whether the agent is at work; what it was at when it got something is in `chat.went`. */
let busy: boolean

const agentIsAt = (status: string) => writeFileSync(path.join(home, '.claude', 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: SESSION, status, entrypoint: 'orca' }))

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-queue-'))
  home = path.join(root, 'ann')
  web = path.join(home, 'web')
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const folder = path.join(home, '.claude', 'projects', web.replace(/[^a-zA-Z0-9]/g, '-'))
  for (const one of [web, folder]) mkdirSync(one, { recursive: true })
  writeFileSync(path.join(web, '.env'), 'DB_PASSWORD=Zx81Kq77Lm02Tt\n')
  const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: web, sessionId: SESSION, version: '1', message: { role: 'user', content: '修登录' } }
  writeFileSync(path.join(folder, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
  process.env.HOME = process.env.USERPROFILE = home
  delete process.env.CLAUDE_CONFIG_DIR
  process.env.ORCA_APP_RESOURCES_PATH = path.join(root, 'orca')

  chat = standInQueue('chat-1')
  busy = true
  agentIsAt('busy')
  ORCA.askRuntime = chat.ask
  ORCA.askOrca = (async (...words: string[]) => {
    const [, what, whom] = words
    if (what === 'send') {
      const text = words.at(-1)!
      const id = busy ? chat.put(text) : 'none'
      if (!busy) {
        chat.went.push(text)
        chat.stopped = null // a turn begins with it
      }
      return { status: 'accepted', receipt: { delivery: busy ? 'admitted_queued' : 'admitted_submitted', chat: { operationId: id } } }
    }
    if (whom === SESSION && chat.has) throw new OrcaCommandError('agent_unknown', `No agent ${SESSION} on this Orca.`)
    if (whom === SESSION) throw new OrcaCommandError('agent_provider_id', `${SESSION} is the agent's own conversation id. Address it as orca_session_id:chat-1.`)
    return { kind: 'chat', places: [{ worktreeId: 'here', title: null }] }
  }) as unknown as typeof ORCA.askOrca

  app = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  const workspaces = { truncated: false, workspaces: [{ id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: web, branch: 'main', hostId: 'local' }] }
  host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': workspaces, 'agents.list': { agents: [] } } })
  worker = await mountPlain(main, { host })
  await worker.request('team.join', { server, name: '安', code: 'setup' })
  const { code } = await worker.request('team.invite', { self: false })
  bob = new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: '博', code })).token })
  await until(async () => (await worker.request('computers.list')).some(({ place, online }) => place === 'local' && online))
})

afterEach(async () => {
  await worker.deactivate()
  Object.assign(ORCA, real)
  await app.stop()
  rmSync(root, { recursive: true, force: true })
})

async function until<T>(check: () => Promise<T | false> | T | false): Promise<NonNullable<T>> {
  for (const end = Date.now() + 8_000; Date.now() < end;) {
    const found = await check()
    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Did not happen: ${check}`)
}

async function share(role: 'view' | 'edit' = 'edit'): Promise<string> {
  const { hostId } = (await worker.request('computers.list')).find(({ place }) => place === 'local')!
  const { id } = await worker.finish('share', { hostId: hostId!, sessionId: SESSION, access: { visibility: 'team', role, grants: [] } })
  await new Promise((resolve) => setTimeout(resolve, 200)) // the server answers a moment before this computer has noted it down
  return id!
}
type Listed = Extract<Queue, { kind: 'listed' }>
const listed = (ask: () => Promise<Queue>) => until(async () => { const queue = await ask(); return queue.kind === 'listed' && queue }) as Promise<Listed>
const mine = (id: string) => listed(() => worker.request('session.queue', { id }))
const bobs = (id: string) => listed(() => bob.call('GET', `/api/sessions/${id}/queue`) as Promise<Queue>)
const words = ({ entries }: Listed) => entries.map(({ by, text }) => `${by?.name}：${text}`)
const refused = (code: string) => (error: unknown) => (error as { code?: string }).code === code
const texts = () => chat.cards.map(({ body }) => body.blocks[0]!.text)

test('what a colleague writes while the agent works waits in Orca’s own queue; both see the same list, with what was typed in Orca, and the owner’s panel hears of every change', async () => {
  const id = await share()
  const { queued } = await bob.call('POST', `/api/sessions/${id}/messages`, { text: '先跑测试' })
  chat.put('主人在 Orca 里打的')
  await until(async () => (await bobs(id)).entries.length === 2)
  assert.deepEqual([words(await bobs(id)), words(await mine(id))], [['博：先跑测试', '安：主人在 Orca 里打的'], ['博：先跑测试', '安：主人在 Orca 里打的']])
  assert.equal(queued.id, chat.cards[0]!.messageId)
  chat.turnEnds()
  await until(async () => (await bobs(id)).entries.length === 1)
  await until(() => worker.posts.some(({ payload }) => JSON.stringify(payload) === JSON.stringify({ what: 'queue', sessionId: id }))) // nobody had to ask
})

test('a message goes before the others, moves, is changed and taken out: from the panel, in Orca’s queue', async () => {
  const id = await share()
  for (const text of ['一', '二', '三']) await bob.call('POST', `/api/sessions/${id}/messages`, { text })
  const act = (what: Record<string, unknown>) => worker.request('session.queueAct', { id, ...what } as QueueAsk)
  const [one, two, three] = (await mine(id)).entries.map(({ id: entry }) => entry)
  await act({ act: 'move', entry: three })
  await act({ act: 'now', entry: two })
  assert.deepEqual([texts(), chat.went], [['【博】三', '【博】一'], ['【博】二']])
  assert.deepEqual((await bobs(id)).wentFirst.map(({ by, of }) => [by, of]), [['安', '博']])
  const held = await act({ act: 'hold', entry: one, editId: 'e' }) as { seen: string; text: string }
  await act({ act: 'edit', entry: one, editId: 'e', seen: held.seen, text: '改过的' })
  await act({ act: 'delete', entry: three })
  assert.deepEqual(texts(), ['改过的'])
  assert.deepEqual(await act({ act: 'delete', entry: two }), { lost: 'gone', text: '此消息已发送' })
})

test('立即发送 from the box of the panel: into the turn that runs; while the owner is asked something, nothing', async () => {
  const id = await share()
  await bob.call('POST', `/api/sessions/${id}/messages`, { text: '排着的' })
  await worker.request('jobs.start', { kind: 'say', title: '修登录', id, text: '急', messageId: 'm1', now: true })
  await until(() => chat.went.length === 1)
  assert.deepEqual([chat.went, texts()], [['【安】急'], ['【博】排着的']])
  agentIsAt('waiting')
  const { queued } = await bob.call('POST', `/api/sessions/${id}/messages`, { text: '抢着说', now: true })
  assert.deepEqual([queued.waitsForOwner, queued.first, chat.went.length], [true, 'not', 1])
  chat.asks = true
  await assert.rejects(bob.call('POST', `/api/sessions/${id}/queue/acts`, { act: 'now', id: chat.cards[0]!.messageId }), refused('waiting'))
})

test('a password out of .env does not get to a colleague while it waits', async () => {
  const id = await share()
  await bobs(id)
  chat.put('数据库密码 Zx81Kq77Lm02Tt，别写进日志')
  const [entry] = (await until(async () => { const list = await bobs(id); return list.entries.length === 1 && list })).entries
  assert.ok(!JSON.stringify(entry).includes('Zx81') && entry!.text!.includes('别写进日志') && entry!.cleaned, JSON.stringify(entry))
})

test('one’s own message waits as such; when it does not go in, it is there again with the reason, and sent again it is a new one', async () => {
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '博的电脑', place: 'local' })
  const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId: 's', title: '博的', project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '一' }] }] })
  const names: string[] = []
  const answers = async ({ type, data }: { type: string; data: { callId: string; method: string; params: { messageId: string; act?: string } } }) => {
    if (type !== 'call') return
    if (data.method === 'say') names.push(data.params.messageId)
    const value = data.method === 'say' ? { queued: `card-${names.length}` }
      : data.method === 'queue.follow' ? { kind: 'chat', queue: { paused: null, gone: [], cards: names.map((_, at) => ({ id: `card-${at + 1}`, by: '安', from: 'person', text: '在吗', at: 1 })) } }
        : data.params.act === 'delete' ? { done: 'deleted' } : null
    await bob.call('POST', `/api/calls/${data.callId}`, { value })
  }
  const over = new AbortController()
  for (const where of [`/api/hosts/${hostId}/events`, '/api/events']) await new Promise<void>((resolve) => void bob.listen(where, (event) => (event.type === 'connected' ? resolve() : void answers(event as never).catch(() => {})), over.signal))
  try {
    await worker.request('jobs.start', { kind: 'say', title: '博的', id, text: '在吗', messageId: 'm1' })
    const [job] = await until(async () => { const jobs = await worker.request('jobs.list'); return jobs[0]?.state === 'done' && jobs })
    assert.deepEqual(job!.result, { outcome: 'queued', why: '' })
    await worker.request('jobs.dismiss', { id: job!.id })
    await bob.call('GET', `/api/sessions/${id}/queue`)
    await until(async () => (await bob.call('GET', `/api/sessions/${id}/queue`) as Queue).kind === 'listed')
    await bob.call('POST', `/api/sessions/${id}/queue/acts`, { act: 'delete', id: 'card-1' })
    const [back] = await until(async () => { const jobs = await worker.request('jobs.list'); return jobs.length === 1 && jobs })
    assert.deepEqual([back!.state, back!.failure?.text], ['failed', '它在排队时，博 把它删掉了，所以没有送进去'])
    await worker.request('jobs.start', back!.work)
    await until(() => names.length === 2)
    assert.notEqual(names[0], names[1], 'under its old name, his computer would take it for one that it had')
  } finally {
    over.abort()
  }
})

// Guards: Orca begins again with whatever is written after a stop. What was stopped is the owner's work, so it is theirs to have it go on.
test('the owner stops the agent: what a colleague writes then does not get to the chat before the owner presses 继续 in the panel', async () => {
  const id = await share()
  busy = false
  agentIsAt('idle')
  chat.stopped = 'turn-1'
  const { queued } = await bob.call('POST', `/api/sessions/${id}/messages`, { text: '再跑一遍' })
  assert.equal(queued.waitsForOwner, true)
  const list = await until(async () => { const now = await mine(id); return now.entries.length === 1 && now })
  assert.deepEqual([words(list), list.paused, list.mayResume, chat.went], [['博：再跑一遍'], 'stopped', true, []])
  await worker.request('session.queueAct', { id, act: 'resume' })
  await until(() => chat.went.length === 1)
  assert.deepEqual([chat.went, chat.cards], [['【博】再跑一遍'], []])
})

// Guards: Orca puts what waits in a chat into whatever session that has by then. Here from one end to the other: what the server knows to be the team's is taken out, and what only looks like it stays.
test('the owner uses /clear while a colleague’s message waits: it does not get into the new session, its author reads why, and what the owner typed stays', async () => {
  const id = await share()
  const { queued } = await bob.call('POST', `/api/sessions/${id}/messages`, { text: '先跑测试' })
  await bobs(id)
  for (const typed of ['主人在新会话里打的', '【重要】明天发版']) chat.put(typed)
  chat.has = '99999999-2222-4333-8444-555555555555'
  const fate = await until(async () => {
    const { fates } = await bob.call('POST', `/api/sessions/${id}/queue/fates`, { ids: [queued.id] })
    return fates[queued.id].fate !== 'waits' && fates[queued.id]
  })
  assert.deepEqual(fate, { fate: 'withdrawn', why: '安 在那个聊天里用 /clear 开了新的会话' })
  assert.deepEqual([texts(), chat.held.size, chat.went], [['主人在新会话里打的', '【重要】明天发版'], 0, []])
})

// Found by review of 12-24: 博 had read that it came back, and 安's Orca had it still, and would have put it into the session.
test('86 号：安 is removed from the team while her Orca is closed: what 博 has waiting there is taken out once it is open, however often it takes, and what she typed stays', async () => {
  const id = await share()
  await bob.call('POST', `/api/sessions/${id}/messages`, { text: '先跑测试' })
  chat.put('主人在 Orca 里打的')
  await bobs(id)
  const { id: me } = (await worker.request('team.status')).me!
  await worker.request('team.promote', { userId: (await bob.call('GET', '/api/me')).id })
  await worker.deactivate()
  await removeMember(bob, me)
  chat.fails.add('agentSession.queuedMessageDelete')
  const opens = async () => {
    worker = await mountPlain(main, { host })
    await until(async () => (await worker.request('team.status')).me === null)
  }
  await opens()
  await until(() => chat.asked.includes('agentSession.queuedMessageDelete'))
  assert.deepEqual([texts(), (await worker.request('team.status')).problem], [['【博】先跑测试', '主人在 Orca 里打的'], '你已经被移出这个团队。如果是误操作，请联系管理员'], 'Orca does not do it now')
  await worker.deactivate()
  chat.fails.clear()
  await opens()
  await until(() => chat.cards.length === 1)
  assert.deepEqual([texts(), chat.went], [['主人在 Orca 里打的'], []])
  const asked = chat.asked.length
  await worker.deactivate()
  await opens()
  await new Promise((resolve) => setTimeout(resolve, 500))
  assert.equal(chat.asked.slice(asked).includes('agentSession.queuedMessageDelete'), false, 'once it is out, that is over')
})

// Whatever waits there was written for the team before; and with every server that is there again, all that is followed is told anew.
test('小王 leaves the team while a colleague’s message waits in their chat, and joins another one: that server hears nothing of the chat', async () => {
  const id = await share()
  await bob.call('POST', `/api/sessions/${id}/messages`, { text: '先跑测试' })
  await bobs(id)
  const next = createApp({ store: new Store(':memory:'), setupCode: 'setup' })
  const asked: string[] = []
  next.server.on('request', ({ method, url }) => asked.push(`${method} ${url}`))
  await new Promise<void>((resolve) => next.server.listen(0, '127.0.0.1', resolve))
  try {
    await worker.request('team.leave')
    await worker.request('team.join', { server: `http://127.0.0.1:${(next.server.address() as { port: number }).port}`, name: '安', code: 'setup' })
    await until(async () => (await worker.request('team.status')).online)
    await new Promise((resolve) => setTimeout(resolve, 3_000)) // it is looked at every second
    assert.deepEqual(asked.filter((one) => one.includes(id) || one.endsWith('/queue')), [])
  } finally {
    await worker.deactivate()
    await next.stop()
  }
})
