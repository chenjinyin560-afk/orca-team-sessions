/**
 * A conversation that Codex goes on with as with one of its own. Read here by what reads Codex's own files, which is
 * Orca's code for the most part. That the real Codex takes such a file, shows what was said and sends all of it to the
 * model, was tried by hand with 0.180, see codex-session.mjs.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { CodexConversationReader } from '../codex-conversation.mjs'
import { codexRecords, writeCodexSession } from '../codex-session.mjs'
import { filesBelow } from '../files.mjs'

const ID = '7f0e9d55-1b7a-4c63-9f0b-2a4d1c1e5a10'
const COPY = { sessionId: ID, cwd: '/home/wang/web', branch: 'main', version: '0.179.0', title: '接自 小李：修登录', note: '（这个会话接自 小李。）' }
const NOW = new Date('2026-12-24T10:00:00.000Z')
const at = (second) => `2026-12-23T08:00:0${second}.000Z`
const text = (words) => ({ t: 'text', text: words })
const TALK = [
  { id: '1', kind: 'summary', at: at(0), blocks: [text('之前：登录报 500')] },
  { id: '2', kind: 'user', at: at(1), blocks: [text('登录按钮点了没反应'), { t: 'image' }] },
  { id: '3', kind: 'assistant', at: at(2), mid: 'm', blocks: [text('我先看代码。')] },
  { id: '4', kind: 'assistant', at: at(3), mid: 'm', blocks: [{ t: 'use', id: 'exec-1', name: 'shell', input: { command: 'cat login.js' } }, { t: 'use', id: 'x:2', name: 'mcp: 飞书/read', input: { id: 5 } }] },
  { id: '5', kind: 'user', at: at(4), blocks: [{ t: 'result', id: 'exec-1', text: 'button.onclik = login' }] },
  { id: '6', kind: 'assistant', at: at(5), blocks: [text('少了一个 c，改好了。')] },
  { id: '7', kind: 'user', at: at(6), blocks: [text('【小王】再加一个测试')] },
  { id: '8', kind: 'assistant', at: at(7), blocks: [text('You have hit your usage limit')], failed: { error: 'usage_limit_exceeded' } }
]
const written = (items = TALK, copy = {}) => codexRecords(items, { ...COPY, ...copy }, { provider: 'openai', now: NOW })

function read(records) {
  const reader = new CodexConversationReader()
  const items = records.flatMap((record) => reader.read(JSON.stringify(record))).flatMap(({ change }) => (change ? [change.item] : []))
  return { items, about: reader.about, folders: [...reader.folders], isAtWork: reader.isAtWork }
}

test('all that was said and done is there again, in its order and at its time, and at the end what is different here; an answer that did not come is none', () => {
  const { items, about, folders, isAtWork } = read(written())
  assert.deepEqual(items.map(({ kind, at: when, blocks }) => [kind, when, ...blocks.map((block) => block.text ?? [block.name, block.input])]), [
    ['user', at(0), '之前：登录报 500'],
    ['user', at(1), '登录按钮点了没反应\n\n[图片没有随会话共享]'],
    ['assistant', at(2), '我先看代码。'],
    ['assistant', at(2), ['shell', { command: 'cat login.js' }]],
    ['assistant', at(2), ['mcp_____read', { id: 5 }]],
    ['user', at(2), 'button.onclik = login'],
    ['user', at(2), '（交接时这一步还没有结果）'],
    ['assistant', at(5), '少了一个 c，改好了。'],
    ['user', at(6), '【小王】再加一个测试'],
    ['user', NOW.toISOString(), '（这个会话接自 小李。）']
  ])
  assert.deepEqual([about.cwd, about.branch, about.version, about.byProgram, about.byAgent, folders, isAtWork], ['/home/wang/web', 'main', '0.179.0', false, false, ['/home/wang/web'], false])
})

test('the model’s server takes all of it: each call has a plain name and one result under the same id, whatever the steps were called', () => {
  const steps = written([...TALK, { id: '9', kind: 'assistant', at: at(8), blocks: [{ t: 'use', id: 'x'.repeat(300), name: '长'.repeat(200), input: {} }, { t: 'use', id: 'last', name: '', input: { a: 1 } }] }])
    .filter(({ type, payload }) => type === 'response_item' && payload.type !== 'message').map(({ payload }) => payload)
  const [calls, results] = ['function_call', 'function_call_output'].map((type) => steps.filter((one) => one.type === type))
  assert.equal(calls.length, 4)
  for (const { name, call_id, arguments: given } of calls) assert.ok(/^[A-Za-z0-9_-]{1,64}$/.test(name) && call_id.length <= 64 && typeof JSON.parse(given) === 'object', name)
  assert.deepEqual(results.map(({ call_id }) => call_id), calls.map(({ call_id }) => call_id))
})

test('what the agent said before anybody asked has a turn, too; and whoever does not know the branch or the version says so', () => {
  const [{ payload: meta }, begins, said] = written([{ id: '1', kind: 'assistant', at: at(1), blocks: [text('在')] }], { branch: '', version: '' })
  assert.deepEqual([meta.git, meta.cli_version, begins.payload.type, said.payload.role], [undefined, '0.0.0', 'task_started', 'assistant'])
})

test('it lies where Codex looks for it, for nobody else to read, with its name, and says through whom the model is reached here', async (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'team-codex-written-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const provider = async (config) => {
    rmSync(path.join(home, 'sessions'), { recursive: true, force: true })
    if (config !== null) writeFileSync(path.join(home, 'config.toml'), config)
    await writeCodexSession(home, TALK, COPY)
    const [file, ...others] = await filesBelow(path.join(home, 'sessions'))
    assert.deepEqual(others, [])
    assert.match(path.relative(home, file).replaceAll(path.sep, '/'), new RegExp(`^sessions/(\\d{4})/(\\d\\d)/(\\d\\d)/rollout-\\1-\\2-\\3T\\d\\d-\\d\\d-\\d\\d-${ID}\\.jsonl$`))
    return JSON.parse(readFileSync(file, 'utf8').split('\n')[0]).payload.model_provider
  }
  assert.equal(await provider(null), 'openai')
  assert.equal(await provider('model = "gpt-6"\nmodel_provider = "relay"\n'), 'relay')
  assert.equal(await provider('profile = "work"\nmodel_provider = "relay"\n[profiles.work]\nmodel_provider = "ours"\n'), 'ours')
  assert.equal(await provider('this is no such file ='), 'openai')
  const names = readFileSync(path.join(home, 'session_index.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  assert.deepEqual([names.length, names[0].id, names[0].thread_name], [4, ID, '接自 小李：修登录'])
})
