/** The program beside an Orca that is opened while the team server is away: what is on its own computer is there all the same. The number in brackets is that of the review of 我的 over all computers. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { teamServer, until } from '../../server/test/team-server.mjs'
import { Host } from '../host.mjs'

const [CLAUDES, PROGRAMS] = ['11111111-2222-4333-8444-555555555555', '22222222-2222-4333-8444-555555555555']
const team = teamServer()
const environment = { ...process.env }
let home
let running

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-away-'))
  process.env.HOME = home
  delete process.env.CLAUDE_CONFIG_DIR
  running = []
  write(CLAUDES, '修登录', '再跑一遍测试')
})
afterEach(async () => {
  for (const one of running) await one.stop()
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

function write(sessionId, ...words) {
  const folder = path.join(home, '.claude', 'projects', '-web')
  mkdirSync(folder, { recursive: true })
  const lines = words.map((content, at) => JSON.stringify({ type: 'user', uuid: `${sessionId}-${at}`, parentUuid: at ? `${sessionId}-${at - 1}` : null, isSidechain: false, timestamp: new Date().toISOString(), cwd: path.join(home, 'web'), sessionId, version: '1', ...(sessionId === PROGRAMS && { entrypoint: 'sdk-cli' }), message: { role: 'user', content } }))
  writeFileSync(path.join(folder, `${sessionId}.jsonl`), `${lines.join('\n')}\n`)
}

/** The program for this login; `userId`: whose the plugin says that it is. */
function start(link, userId) {
  const stop = new AbortController()
  const problems = []
  const host = new Host({ link, statePath: path.join(home, '.orca-team-sessions', 'desktop.json'), place: 'local', log: () => {}, userId })
  const ended = host.run(stop.signal, (problem) => problems.push(problem)).catch((error) => (stop.signal.aborted ? undefined : error))
  const one = { host, problems, ended, stop: () => (stop.abort(), ended) }
  running.push(one)
  return one
}
const list = async ({ host }) => (await host.answerHere('sessions.list', { everyAgent: true })).sessions

test('what is on this computer is listed, with what was said last, and read, before the server is there; once it is, it is the same computer (14)', async () => {
  const ann = await team.join('安', 'setup')
  const first = start(ann, ann.user.id)
  await until(() => first.host.online)
  const { id } = first.host
  await first.stop()
  await team.end()

  const again = start(ann, ann.user.id)
  await until(() => again.host.id)
  assert.deepEqual([again.host.id, again.host.online], [id, false])
  assert.deepEqual((await list(again)).map(({ title, preview, sharedId }) => [title, preview?.text, sharedId]), [['修登录', '再跑一遍测试', null]])
  const items = await again.host.answerHere('own.items', { sessionId: CLAUDES, limit: 9 })
  const { seq } = items.at(-1)
  assert.equal((await again.host.answerHere('session.state', { sessionId: CLAUDES, withLastSeq: true })).lastSeq, seq)
  assert.deepEqual([await again.host.answerHere('own.items', { sessionId: CLAUDES, after: seq, limit: 9 }), (await again.host.answerHere('own.items', { sessionId: CLAUDES, after: seq - 1, limit: 9 })).length], [[], 1])
  assert.deepEqual(items.map(({ blocks }) => blocks[0].text), ['修登录', '再跑一遍测试'])
  assert.equal((await again.host.answerHere('session.state', { sessionId: CLAUDES })).state, 'closed')
  assert.deepEqual(await again.host.answerHere('feishu.reach', { sessionId: CLAUDES }), { reads: true }, 'and whether a copy of it could look things up, which its owner alone asks before they connect it')
  await until(() => again.problems.length > 0)
  assert.match(again.problems[0], /连不上服务器/, 'and that it is away is said')

  await team.start()
  await until(() => again.host.online, 40_000)
  assert.equal(again.host.id, id)
  assert.equal((await ann.call('GET', '/api/hosts')).length, 1)
})

test('for somebody else, or where nobody says for whom, nothing is known before the server has said so; and not for a login that has ended (14)', async () => {
  const ann = await team.join('安', 'setup')
  const bob = await team.join('博', (await ann.call('POST', '/api/invites')).code)
  const first = start(ann, ann.user.id)
  await until(() => first.host.online)
  await first.stop()

  await ann.call('POST', '/api/logout')
  const over = start(ann, ann.user.id)
  await over.ended
  assert.equal(over.host.id, null, 'who is signed out here has no computer here')

  await team.end()
  const others = [start(bob, bob.user.id), start(ann, undefined)]
  await until(() => others.every(({ problems }) => problems.length > 0))
  assert.deepEqual(others.map(({ host }) => host.id), [null, null])
})

test('what a program ran by itself says so in the list, and can be read like any other (15)', async () => {
  write(PROGRAMS, '列出要改的文件')
  const ann = await team.join('安', 'setup')
  const one = start(ann, ann.user.id)
  await until(() => one.host.online)
  const found = (await list(one)).find(({ id }) => id === PROGRAMS)
  assert.deepEqual([found?.title, found?.byProgram], ['列出要改的文件', true])
  assert.deepEqual((await one.host.answerHere('own.items', { sessionId: PROGRAMS, limit: 9 })).map(({ blocks }) => blocks[0].text), ['列出要改的文件'])
  await assert.rejects(ann.call('POST', `/api/hosts/${one.host.id}/call`, { method: 'share', params: { sessionId: PROGRAMS, access: { visibility: 'team', role: 'view', grants: [] } } }), /程序自己跑的/)
})
