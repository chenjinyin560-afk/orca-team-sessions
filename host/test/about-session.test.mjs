/** A few words about one session, as its row in “我的” shows them: what is told, and that the team server, which they go through, keeps none of them. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { teamServer, until } from '../../server/test/team-server.mjs'
import { appendLines, codexFile, codexWriter, THREAD } from '../../test/codex-sessions.mjs'
import { aboutSession } from '../about-session.mjs'
import { Host } from '../host.mjs'

const ID = '11111111-2222-4333-8444-555555555555'
const SECRET = 'hunter2hunter2xyz'
const environment = { ...process.env }
const logged = []
const team = teamServer({ log: (line) => logged.push(line) })
let home
let cwd

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-about-'))
  cwd = path.join(home, 'shop')
  mkdirSync(cwd)
  for (const name of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'ORCA_USER_DATA_PATH', 'XDG_CONFIG_HOME']) delete process.env[name]
  process.env.HOME = home
  logged.length = 0
})
afterEach(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

const says = (content, extra) => ({ type: 'user', message: { role: 'user', content }, ...extra })
const replies = (text, model = 'claude-opus') => ({ type: 'assistant', message: { id: 'm', role: 'assistant', model, content: [{ type: 'text', text }] } })
/** A session of Claude's, from what is particular about each of its records. */
function claudes(...records) {
  const folder = path.join(home, '.claude', 'projects', '-shop')
  mkdirSync(folder, { recursive: true })
  const lines = records.map((record, at) => JSON.stringify({ uuid: `r${at}`, parentUuid: at > 0 ? `r${at - 1}` : null, isSidechain: false, timestamp: '2026-12-22T08:00:00.000Z', cwd, sessionId: ID, version: '1', ...record }))
  writeFileSync(path.join(folder, `${ID}.jsonl`), lines.map((line) => `${line}\n`).join(''))
}

test('says what a person said first and the last things that were said, with the folder and the model, however long the session is and whatever it is called', async () => {
  const result = { type: 'tool_result', tool_use_id: 't', content: 'x'.repeat(600_000) }
  claudes({ type: 'custom-title', customTitle: '自己起的名字' }, says('把 <button> 换成 <a>'), replies('中间的回答', 'claude-old'), says([result]), says('中间的问题'), says([result]),
    says('再跑一遍'), replies('都过了'), says('程序加的', { isMeta: true }), says('后台任务做完了', { origin: { kind: 'task-notification' } }), says('那就提交'))
  assert.deepEqual(await aboutSession(ID), {
    folder: cwd, first: '把 <button> 换成 <a>', last: [{ who: 'person', text: '再跑一遍' }, { who: 'agent', text: '都过了' }, { who: 'person', text: '那就提交' }], model: 'claude-opus'
  })
})

test('texts are cleaned of passwords, on one line, and cut after that', async () => {
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${SECRET}\n`)
  const long = `他说：“用 'a' 和 "b"”\n\n  密码：Abc12345 还有 ${SECRET}，在 ${cwd}/a.ts ${'很长'.repeat(200)}`
  claudes(says(long), replies(`${'长'.repeat(290)}${SECRET}`))
  const { first, last } = await aboutSession(ID)
  assert.match(first, /^他说：“用 'a' 和 "b"” 密码：\[REDACTED:password\] 还有 \[REDACTED[^\]]*\]，在 \.\/a\.ts (很长)+很?$/)
  assert.deepEqual([first.length, last[1].text], [300, `${'长'.repeat(290)}[REDACTED:`])
})

test('of Codex’s, also one that a program ran, one with a name of its own and one that went on in another folder', async () => {
  const w = codexWriter({ cwd })
  appendLines(codexFile(path.join(home, '.codex')), w.begins({ source: 'exec' }), w.starts(), w.turn(), w.says('u1', '列出要改的文件'), w.replies('a1', '一共三个'), w.turn({ cwd: path.join(home, 'later') }), w.says('u2', '改吧'), w.ends())
  writeFileSync(path.join(home, '.codex', 'session_index.jsonl'), `${JSON.stringify({ id: THREAD, thread_name: '起的名字' })}\n`)
  assert.deepEqual(await aboutSession(`codex:${THREAD}`), {
    folder: path.join(home, 'later'), first: '列出要改的文件', last: [{ who: 'person', text: '列出要改的文件' }, { who: 'agent', text: '一共三个' }, { who: 'person', text: '改吧' }], model: 'gpt-6'
  })
})

test('what is not known is null; one that is not here, or in which nobody has said a word, says so', async () => {
  claudes(replies('我先说', null))
  assert.deepEqual(await aboutSession(ID), { folder: cwd, first: null, last: [{ who: 'agent', text: '我先说' }], model: null })
  claudes({ type: 'mode' })
  await assert.rejects(aboutSession(ID), /没有读到这个会话的内容/)
  await assert.rejects(aboutSession('codex:none'), /没有读到这个会话的内容/)
})

test('of a session on another computer they go through the team server, which keeps nothing of them, nor of the lists; and writes nothing down', async () => {
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${SECRET}\n`)
  claudes(says('没共享过的问题'), replies(`没共享过的回答 ${SECRET}`))
  const ann = await team.join('安', 'setup')
  const host = new Host({ link: ann, statePath: path.join(home, 'state.json'), place: 'ssh:box', log: (line) => logged.push(line) })
  const stop = new AbortController()
  const ended = host.run(stop.signal)
  await until(async () => host.id && (await ann.call('GET', '/api/hosts')).some(({ online }) => online))
  const ask = async (method, params) => (await ann.call('POST', `/api/hosts/${host.id}/call`, { method, params })).value
  const { about } = await ask('session.state', { sessionId: ID, about: true })
  assert.deepEqual([about.first, about.last[1].text], ['没共享过的问题', '没共享过的回答 [REDACTED:env:DB_PASSWORD]'])
  const { older } = await ask('sessions.list', { everyAgent: true, before: Date.now() + 1_000, limit: 5 })
  assert.deepEqual(older.map(({ title }) => title), ['没共享过的问题'])
  stop.abort()
  await ended.catch(() => {})
  await team.end()
  const kept = readdirSync(team.folder).map((name) => readFileSync(path.join(team.folder, name)))
  assert.ok(kept.some((bytes) => bytes.includes('安')), 'this is where it keeps things')
  assert.deepEqual([kept.some((bytes) => bytes.includes('没共享过')), logged.filter((line) => line.includes('没共享过'))], [false, []])
})
