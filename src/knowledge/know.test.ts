/**
 * `team know` as an agent types it, with the real program, the real worker and a real team server behind it; only Orca is a stand-in. All
 * that goes from here to the server is written down, whole, and looked through for what nobody was to hear.
 *
 * Behind each test stands what it guards: the review of 知识 by its number (`codex #4`; `last #2` for the last one), or a line
 * of what was to be tested when it was handed over (`handover`).
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, assert, beforeEach, mockHost, test } from 'orca/testing'
import type { ServerLink as Link } from '../../host/link.mjs'
import type { PlainWorker } from '../worker/testing'
import type { KnowledgePage } from './protocol'

// What this person keeps lies in their home folder, whose name is read once: so that is another one before anything is read, also by the server, which has the same programs.
const home = mkdtempSync(path.join(tmpdir(), 'team-know-worker-'))
process.on('exit', () => rmSync(home, { recursive: true, force: true }))
process.env.HOME = process.env.USERPROFILE = home
process.env.ORCA_APP_RESOURCES_PATH = path.join(home, 'no-orca')
delete process.env.CLAUDE_CONFIG_DIR
const { ServerLink } = await import('../../host/link.mjs')
const { createApp } = await import('../../server/app.mjs')
const { Store } = await import('../../server/store.mjs')
const main = await import('../worker')
const { mountPlain } = await import('../worker/testing')

const TEAM = fileURLToPath(new URL('../../host/cli/team.mjs', import.meta.url))
const COPIES = path.join(home, '.orca-team-sessions', 'knowledge')
const SESSION = '11111111-2222-4333-8444-555555555555'
/** Stands in the sessions of this person alone. */
const SECRET = '青松商行三号机房'
const ERROR = `port 5433 already in use（${SECRET}）`
const WHOLE = { when: '看到 port 5433 already in use', do: 'make db-stop，再跑一遍', good: '同一条命令不再报这个错', repository: '', kind: '坑和解法' }

let app: ReturnType<typeof createApp>
let server: string
let worker: PlainWorker
let boss: Link
/** What a test has ended already. */
let hasOrca: boolean
let hasServer: boolean
/** Every request that left this process, with all that was in it. */
let sent: string[]
const { fetch } = globalThis

async function until<T>(check: () => Promise<T> | T, limit = 15_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + limit; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

async function serverStarts() {
  const store = new Store(':memory:')
  const begun = createApp({ store, setupCode: 'setup' })
  await new Promise<void>((resolve) => begun.server.listen(0, '127.0.0.1', resolve))
  const address = `http://127.0.0.1:${(begun.server.address() as { port: number }).port}`
  const { token } = await new ServerLink({ server: address, token: '' }).call('POST', '/api/join', { name: '老板', code: 'setup' })
  const boss = new ServerLink({ server: address, token })
  /** An entry holds, as if it had been found in a night and published: what comes before that is not what is tried here. */
  const holds = async (fields: object) => {
    const { id: by } = await boss.call('GET', '/api/me')
    const [tables, json] = [store.tables(''), JSON.stringify({ ...WHOLE, signs: [], said: [], sure: 'high', why: '', places: [], ...fields, by, at: Date.now() })]
    const { lastInsertRowid: version } = tables.run('INSERT INTO knowledge_versions (at, user_id, taken, words) VALUES (?, ?, 1, ?)', Date.now(), by, '发布了 1 处')
    const { lastInsertRowid: id } = tables.run(`INSERT INTO knowledge_entries (state, json) VALUES ('on', ?)`, json)
    tables.run(`INSERT INTO knowledge_history (version, entry_id, state, json) VALUES (?, ?, 'on', ?)`, version, id, json)
  }
  return { begun, address, boss, holds }
}

beforeEach(async () => {
  sent = []
  globalThis.fetch = async (where, how) => {
    sent.push(`${String(where)} ${String(how?.body ?? '')}`)
    return fetch(where, how)
  }
  const folder = path.join(home, '.claude', 'projects', path.join(home, 'web').replace(/[^a-zA-Z0-9]/g, '-'))
  for (const one of [folder, path.join(home, '.claude', 'sessions'), path.join(home, 'web')]) mkdirSync(one, { recursive: true })
  const record = { type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: new Date().toISOString(), cwd: path.join(home, 'web'), sessionId: SESSION, version: '1', message: { role: 'user', content: '修登录' } }
  writeFileSync(path.join(folder, `${SESSION}.jsonl`), `${JSON.stringify(record)}\n`)
  const team = await serverStarts()
  ;[app, server, boss] = [team.begun, team.address, team.boss]
  await team.holds({})
  worker = await mountPlain(main, { host: mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] }, 'agents.list': { agents: [] } } }) })
  hasOrca = hasServer = true
  await joins(server, boss)
})
const closeOrca = async () => {
  if (hasOrca) await worker.deactivate()
  hasOrca = false
}
const stopServer = async () => {
  if (hasServer) await app.stop()
  hasServer = false
}
afterEach(async () => {
  await closeOrca()
  await stopServer()
  globalThis.fetch = fetch
  rmSync(path.join(home, '.orca-team-sessions'), { recursive: true, force: true })
})

async function joins(address: string, admin: Link) {
  const { code } = await admin.call('POST', '/api/invites', { self: false })
  await worker.request('team.join', { server: address, name: '安', code })
  await until(() => existsSync(COPIES) && readdirSync(COPIES).some((name) => name.startsWith('list-')))
}

/** An agent in the session types this. */
const types = (...words: string[]) => new Promise<{ text: string; code: number }>((resolve) => {
  execFile(process.execPath, [TEAM, 'know', ...words], { cwd: path.join(home, 'web'), env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CODE_SESSION_ID: SESSION } }, (error, stdout) => resolve({ text: stdout, code: Number(error?.code ?? 0) }))
})
const shares = async () => {
  const { hostId } = await until(async () => (await worker.request('computers.list')).find(({ place, online }) => place === 'local' && online))
  await worker.finish('share', { hostId: hostId!, sessionId: SESSION, access: { visibility: 'team', role: 'view', grants: [] } })
}
const page = (): Promise<KnowledgePage> => boss.call('GET', '/api/knowledge')
const heardByServer = (words: string) => sent.filter((one) => one.includes(words))

for (const isShared of [false, true]) {
  test(`an agent looks an error up in a session that is ${isShared ? 'shared with the whole team' : 'not shared'}: it has the entry, and the server has not got the words`, async () => {
    // Guards: codex #4, last #2; handover (看团队服务器收到的请求里没有查的字).
    if (isShared) await shares()
    sent = []
    const { text, code } = await types('find', ERROR)
    assert.equal(code, 0, text)
    assert.ok(text.includes(WHOLE.do), text)
    assert.ok(heardByServer('/api/knowledge/fetch').some((one) => one.includes('"ids":[1]')), 'it was asked for by its number')
    assert.deepEqual([heardByServer(SECRET), heardByServer('already in use')], [[], []])
  })
}

test('the entry was changed a moment ago: what the agent reads is what holds now', async () => {
  // Guards: handover (全文永远是最新的).
  const { rev } = (await page()).entries[0]!
  await boss.call('PUT', '/api/knowledge/entries/1', { do: '换一个端口', rev })
  assert.ok((await types('find', ERROR)).text.includes('换一个端口'))
  await boss.call('POST', '/api/knowledge/entries/1/withdraw', {})
  assert.ok(!(await types('find', ERROR)).text.includes('换一个端口'), 'and one that was taken out is not given to anybody')
})

test('Orca is closed: the same is found in what was kept here, with the day that it is from', async () => {
  // Guards: handover (Orca 开着和关着各一次).
  await closeOrca()
  const { text, code } = await types('find', ERROR)
  assert.equal(code, 0, text)
  assert.ok(text.includes(WHOLE.do) && text.includes('连不上团队服务器') && text.includes(new Date().toLocaleDateString('zh-CN')), text)
})

test('this person leaves the team while its server cannot be reached: nothing of it is found here any more, with Orca open and closed', async () => {
  // Guards: codex #6; handover (换团队以后).
  await stopServer()
  await worker.request('team.leave')
  assert.deepEqual(readdirSync(COPIES).filter((name) => name.startsWith('list-')), [])
  assert.ok(!(await types('find', ERROR)).text.includes(WHOLE.do))
  await closeOrca()
  assert.ok(!(await types('find', ERROR)).text.includes(WHOLE.do))
})

test('they join another team: an agent finds what that one knows, and nothing of the one before', async () => {
  // Guards: codex #6; handover (换团队以后).
  const other = await serverStarts()
  try {
    await other.holds({ when: '要登录预发', do: '先跑 make login' })
    await worker.request('team.leave')
    await joins(other.address, other.boss)
    assert.ok(!(await types('find', ERROR)).text.includes(WHOLE.do))
    assert.ok((await types('find', '要登录预发')).text.includes('先跑 make login'))
  } finally {
    await closeOrca()
    await other.begun.stop()
  }
})

test('whoever got to the worker past the panel changes nothing of the team’s knowledge', async () => {
  // Guards: what was decided about agents (要发给别人的，人点了才算).
  const asAgent = await import('../cli/asks')
  for (const name of ['knowledge.do', 'knowledge.connect']) {
    const answer = await new asAgent.Asks({}).forCommand(name, { do: 'withdraw', id: 1 }, { from: { sessions: [] }, hostId: null })
    assert.equal(answer.ok, false, name)
  }
  assert.equal((await page()).entries.length, 1)
})

test('a server of up to 0.2.0-beta.5 gives a page that this panel cannot draw: it is said that the server is old, and nothing is drawn from it', async () => {
  // Guards: everybody gets the newer plugin first, as the guide for administrators has it; the page then broke on what is not in that answer.
  const through = globalThis.fetch
  globalThis.fetch = async (where, how) => {
    const answer = await through(where, how)
    if (!String(where).endsWith('/api/knowledge')) return answer
    const { groups: _, ...older } = await answer.json() as KnowledgePage
    return Response.json(older)
  }
  await assert.rejects(worker.request('knowledge.page'), /团队服务器是旧版/)
  globalThis.fetch = through
  assert.equal((await worker.request('knowledge.page')).entries.length, 1)
})

test('the same of the standard and its history: with such a server, whoever opened the standard had it standing over every page after that', async () => {
  // Guards: found as the panel of now was walked through with the server of 0.2.0-beta.5 (12-25): the drawing broke on a history of another shape.
  const through = globalThis.fetch
  globalThis.fetch = async (where, how) => {
    const answer = await through(where, how)
    const older = String(where).endsWith('/standard') ? { fixed: ['密码和个人信息都不会记'], history: [], ideas: [] } : String(where).includes('/standard/history') ? { history: [] } : null
    if (!older) return answer
    const { changes: _, hasMore: __, ...now } = await answer.json()
    return Response.json({ ...now, ...older })
  }
  await assert.rejects(worker.request('knowledge.standard'), /团队服务器是旧版/)
  await assert.rejects(worker.request('knowledge.standardHistory', { repository: '', before: 0 }), /团队服务器是旧版/)
  globalThis.fetch = through
  assert.ok((await worker.request('knowledge.standard')).headings.length > 0)
  assert.deepEqual((await worker.request('knowledge.standardHistory', { repository: '', before: 0 })).changes, [])
})

test('the number of an entry goes into an address: anything that is no number is refused before it does', async () => {
  // Guards: a way around every rule, found while the review was worked through (编号拼进网址能绕到别的接口).
  for (const id of ['1/withdraw', '../entries/1/withdraw', '../../users', 0, -1, 1.5]) {
    for (const name of ['knowledge.show', 'knowledge.entry'] as const) {
      const before = sent.length
      await assert.rejects((worker.request as (name: string, input: object) => Promise<unknown>)(name, { id, session: null }), /要写第几条/)
      assert.ok(!sent.slice(before).some((one) => one.includes('/api/knowledge/')), String(id))
    }
  }
})
