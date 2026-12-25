/** What the worker tells the team's server of itself, as Orca runs it, against a real team server: what somebody does is not among it, and of what goes wrong nothing that is theirs. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request as forward, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, hostError, mockHost, test, type MockHost } from 'orca/testing'
import type { Step } from '../../host/reports/steps.mjs'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import type { Answer } from '../protocol'
import * as main from '../worker'
import { mountPlain, type PlainWorker } from '../worker/testing'
import { brokenIn } from './answers'

const SESSION = '5f0c1c5e-3d0a-4b53-9c61-6a1f0f2f7c11'
/** All that is somebody's in this: none of it may be in what is told. */
const THEIRS = ['小李', '小王', '发薪系统', '密送名单', '报价改成三折', '王总', '甲方', 'hunter2', 'xiaoli', SESSION]
let root: string
let home: string
let app: ReturnType<typeof createApp>
let store: Store
let server: string
let host: MockHost
let worker: PlainWorker

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-told-'))
  home = path.join(root, 'xiaoli')
  const folder = path.join(home, '甲方 发薪系统')
  const kept = path.join(home, '.claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'))
  for (const one of [kept, folder, path.join(home, '.claude', 'sessions')]) mkdirSync(one, { recursive: true })
  writeFileSync(path.join(kept, `${SESSION}.jsonl`), `${JSON.stringify({ type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: folder, sessionId: SESSION, version: '1', gitBranch: '密送名单', message: { role: 'user', content: '报价改成三折，别告诉王总，密码 hunter2' } })}\n`)
  process.env.HOME = process.env.USERPROFILE = home
  delete process.env.CLAUDE_CONFIG_DIR
  process.env.ORCA_APP_RESOURCES_PATH = path.join(root, 'orca')
  store = new Store(':memory:')
  app = createApp({ store, setupCode: 'setup' })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] }, 'agents.list': { agents: [] }, 'agent.listSessions': { truncated: false, sessions: [] } } })
  worker = await mountPlain(main, { host })
})

afterEach(async () => {
  await worker.deactivate()
  await app.stop()
  delete process.env.ORCA_APP_RESOURCES_PATH
  rmSync(root, { recursive: true, force: true })
})

type Told = { code: string; where: string; level: string; text: string; stack?: string; trail?: Step[] }
const FILE = () => path.join(home, '.orca-team-sessions', 'reports-desktop.json')
/** All that the server would hear of until now: right after it, nothing was brought there yet. */
async function told(): Promise<Told[]> {
  await worker.deactivate()
  if (!existsSync(FILE())) return []
  const { waiting } = JSON.parse(readFileSync(FILE(), 'utf8')) as { waiting: { entry: Told }[] }
  return waiting.map(({ entry }) => entry)
}
const join = () => worker.request('team.join', { server, name: '小李', code: 'setup' })
const here = async () => {
  for (;;) {
    const found = (await worker.request('computers.list')).find(({ place }) => place === 'local')
    if (found?.online) return found.hostId!
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test('what somebody does while all goes well is not told: only which versions they have', async () => {
  await join()
  const hostId = await here()
  await worker.request('panel.open', { filter: {} })
  await worker.request('computers.allSessions', { hostId })
  const { id } = await worker.finish('share', { hostId, sessionId: SESSION, access: { visibility: 'team', role: 'edit', grants: [] } })
  await worker.request('session.page', { id: id! })
  await worker.request('team.people')
  await worker.request('team.members')
  await worker.request('team.invite', { self: false })
  await worker.request('team.rename', { name: '小王' })
  await worker.request('skills.list')
  assert.deepEqual((await told()).map(({ code, level }) => [code, level]), [['env.now', 'info']])
})

test('of what goes wrong nothing is told that is theirs, also not in what was done before', async () => {
  await join()
  const hostId = await here()
  await worker.finish('share', { hostId, sessionId: SESSION, access: { visibility: 'team', role: 'edit', grants: [] } })
  await worker.request('panel.open', { filter: {} })
  host.respond('agents.list', () => { throw hostError('internal', `cannot read ${home}/甲方 发薪系统/报价改成三折.md: it says "密码 hunter2"`) })
  host.respond('agent.listSessions', () => { throw hostError('internal', `no such workspace 小李 甲方/发薪系统 on branch 密送名单`) })
  await worker.answer('computers.allSessions', { hostId })
  await worker.asProgram('reports.note', { code: 'panel.draw', level: 'error', at: Date.now(), text: `TypeError: 「报价改成三折」 is not a function`, stack: `TypeError: 报价改成三折\n    at Skills (orca-plugin-frame://x/src/view/skills/page.ts:12:3)\n    at open (${home}/甲方 发薪系统/a.js:1:2)`, trail: [{ at: 1, what: 'panel.page skills' }] })
  const all = await told()
  const text = JSON.stringify(all)
  for (const one of THEIRS) assert.ok(!text.includes(one), `${one} is in ${text}`)
  const drawn = all.find(({ code }) => code === 'panel.draw')!
  assert.deepEqual([drawn.where, drawn.trail], ['panel', [{ at: 1, what: 'panel.page skills' }]])
  assert.match(drawn.stack!, /at Skills \(src\/view\/skills\/page\.ts:12:3\)/)
  const failed = all.filter(({ where, level }) => where === 'worker' && level === 'error')
  assert.ok(failed.length > 0, text)
  assert.ok(failed.some(({ trail }) => trail?.some(({ what }) => what === 'worker.answer panel.open')), text)
})

test('whoever is in no team tells nothing, also what went wrong before they joined', async () => {
  await worker.asProgram('reports.note', { code: 'panel.draw', level: 'error', at: Date.now(), text: '在加入以前' })
  await join()
  assert.ok(!JSON.stringify(await told()).includes('在加入以前'))
})

test('whoever leaves leaves nothing of it behind on this computer', async () => {
  await join()
  await worker.asProgram('reports.note', { code: 'panel.draw', level: 'error', at: Date.now(), text: '在那个团队里' })
  await worker.request('team.leave')
  await worker.deactivate()
  assert.throws(() => readFileSync(FILE()), /ENOENT/)
})

test('the panel is told at once, whatever becomes of it, and what is no name of ours is not taken', async () => {
  await join()
  const began = Date.now()
  for (let time = 0; time < 200; time++) await worker.asProgram('reports.note', { code: 'panel.draw', level: 'error', at: Date.now(), text: `第 ${time} 次` })
  assert.ok(Date.now() - began < 2_000)
  assert.deepEqual(await worker.asProgram('reports.note', { code: 'something', level: 'error', at: 1, text: 'x' }), { ok: true, value: null })
  assert.ok(!(await told()).some(({ code }) => code === 'something'))
})

type Brought = { from: { plugin?: string; tools: Record<string, string>; place: string }; entries: Told[] }
/** Stands before the team server and takes what is told; all else goes on to that one. `answer`: what becomes of what is told. */
async function inFront(answer: (response: ServerResponse) => void) {
  const brought: Brought[] = []
  const front = createServer((request, response) => {
    if (request.url === '/api/reports') {
      let text = ''
      request.on('data', (piece) => { text += piece })
      request.on('end', () => {
        brought.push(JSON.parse(text) as Brought)
        answer(response)
      })
      return
    }
    const passedOn = forward(server + request.url, { method: request.method, headers: request.headers }, (said) => {
      if (request.url !== '/api/features') return void said.pipe(response.writeHead(said.statusCode!, said.headers))
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ features: ['queue', 'reports'], off: [] }))
      said.resume()
    })
    passedOn.on('error', () => response.destroy())
    response.on('close', () => passedOn.destroy())
    request.pipe(passedOn)
  })
  await new Promise<void>((resolve) => front.listen(0, '127.0.0.1', resolve))
  return {
    brought, server: `http://127.0.0.1:${(front.address() as { port: number }).port}`,
    end() {
      front.close()
      front.closeAllConnections()
    }
  }
}
const went = (time: number) => ({ code: 'panel.draw', level: 'error', at: Date.now(), text: `第 ${time} 种错` })

test('what goes wrong is at the server some seconds later, with which versions this computer has', async () => {
  const front = await inFront((response) => response.writeHead(200, { 'content-type': 'application/json' }).end('{"taken":1}'))
  try {
    await worker.request('team.join', { server: front.server, name: '小李', code: 'setup' })
    await worker.asProgram('reports.note', went(1))
    while (front.brought.length === 0) await new Promise((resolve) => setTimeout(resolve, 50))
    const [{ from, entries }] = front.brought
    assert.deepEqual([from.place, entries.map(({ code, where, text }) => [code, where, text])], ['local', [['panel.draw', 'panel', '第 1 种错']]])
    assert.ok(!JSON.stringify(front.brought).includes('小李'))
  } finally {
    front.end()
  }
})

for (const [how, answer] of [
  ['never answers', () => {}],
  ['fails each time', (response: ServerResponse) => response.writeHead(500, { 'content-type': 'application/json' }).end('{"code":"error","message":"坏了"}')],
  ['has no room for it', (response: ServerResponse) => response.writeHead(503).end()]
] as [string, (response: ServerResponse) => void][]) {
  test(`while the server ${how} when it is told something, nobody waits for that, and nobody takes it for away`, async () => {
    const front = await inFront(answer)
    try {
      await worker.request('team.join', { server: front.server, name: '小李', code: 'setup' })
      const online = async () => { while (!(await worker.request('team.status')).online) await new Promise((resolve) => setTimeout(resolve, 20)) }
      await online()
      const took = async () => {
        const each: number[] = []
        for (let time = 0; time < 30; time++) {
          const began = performance.now()
          await worker.request('panel.open', { filter: {} })
          each.push(performance.now() - began)
        }
        return each.sort((one, other) => one - other)[15]
      }
      await took() // what comes first takes longer
      const before = await took()
      for (let time = 0; time < 100; time++) await worker.asProgram('reports.note', went(time))
      while (front.brought.length === 0) await new Promise((resolve) => setTimeout(resolve, 50))
      const during = await took()
      console.log(`${how}: ${before.toFixed(1)} ms before, ${during.toFixed(1)} ms during`)
      assert.ok(during < before * 2 + 10, `${before} ms before, ${during} ms during`)
      // As long as it takes to find out that a server is away: see `ASK_AFTER` and `PATIENCE` in reach.ts.
      await new Promise((resolve) => setTimeout(resolve, 6_000))
      assert.equal((await worker.request('team.status')).online, true)
    } finally {
      front.end()
    }
  })
}

test('of an answer that fails, it is told where something is broken, and not where somebody was only told no', () => {
  const failure = (kind: string, more = {}) => ({ ok: false, kind, text: '没有成', ...more }) as unknown as Answer<never>
  assert.deepEqual(brokenIn('feishu.project.iterations', failure('no_tool', { detail: { at: 1, lines: [['命令行工具', 'meegle 1.0.9'], ['错误代号', 'E1']] } })).map(({ code, what }) => [code, what]),
    [['feishu.tool', 'ask=feishu.project.iterations；kind=no_tool；命令行工具=meegle 1.0.9；错误代号=E1']])
  assert.equal(brokenIn('feishu.project.iterations', failure('no_feishu'))[0].code, 'feishu.read')
  for (const kind of ['refused', 'not_joined', 'unreachable', 'offline', 'tool_signed_out']) assert.deepEqual(brokenIn('session.page', failure(kind)), [])
  assert.deepEqual(brokenIn('panel.open', { ok: true, value: { status: {} } }), [])
})

test('a skill or a server that could not be put somewhere is told of by the computer it was for, without its name there', () => {
  const value = [{ place: 'local', name: '小李的笔记本', text: null }, { place: 'ssh:7', name: '小李的服务器', text: '没有回音，不知道装上没有：连不上' }]
  assert.deepEqual(brokenIn('skills.install', { ok: true, value }), [{ code: 'skills.install', level: 'error', names: ['小李的服务器', ''], what: 'ask=skills.install；place=ssh；why=没有回音，不知道装上没有：连不上' }])
  const put = { place: 'local', computer: '笔记本', name: '库存', put: null }
  assert.deepEqual(brokenIn('skills.installServer', { ok: true, value: [{ ...put, tried: { kind: 'missing', program: 'uvx' } }, { ...put, tried: { kind: 'ended', said: '密码 hunter2 不对' } }, { ...put, tried: { kind: 'works', tools: [], tokens: 1, about: '' } }] }).map(({ code, what }) => [code, what]),
    [['mcp.install', 'ask=skills.installServer；place=local；tried=missing；program=uvx'], ['mcp.install', 'ask=skills.installServer；place=local；tried=ended']])
})
