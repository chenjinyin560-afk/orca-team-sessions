/**
 * 每晚整理 with DeepSeek's real program, from giving the key to what waits for an administrator. Only DeepSeek's servers are stood in for (test/real/deepseek-api.mjs), and no
 * account is used. The program takes 850 MB and is not here of itself, so these are skipped unless somebody says where it lies. To be run anew
 * for each version that `deepseek.mjs` names, on Linux with openssl, and in a place without a network:
 *
 *   npm install --prefix /srv/dsh --save-exact @deepseek-ai/dsh@<version>
 *   TEAM_SESSIONS_DSH=/srv/dsh node --test server/test/real-deepseek.test.mjs
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { deepseekApi } from '../../test/real/deepseek-api.mjs'
import { priceOf } from '../knowledge/agent/deepseek.mjs'
import { MINUTE, OPENAI_KEY as KEY, proposes, shares, startedFrom, standsIn, teamWithKnowledge, withEnvironment } from './knowledge-play.mjs'
import { teamServer } from './team-server.mjs'
import { pass } from '../clock.mjs'

const PROGRAMS = process.env.TEAM_SESSIONS_DSH
const hasWayOut = () => readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2).some((line) => line.trim() && !line.trim().startsWith('lo:'))
const skip = !PROGRAMS ? 'TEAM_SESSIONS_DSH does not say where the program is' : hasWayOut() ? 'there is a network here' : false
const LINES = ['人 数据库端口又被占了', '报错 Error: port 5433 already in use', '命令 make db-stop', 'AI 关掉以后，同一条命令过了']
const QUOTE = 'Error: port 5433 already in use'
const FIVE = ['edit', 'glob', 'grep', 'read', 'write']

const logged = []
const team = teamServer({ log: (line) => logged.push(line) })
let [certificates, api] = ['', null]
before(async () => {
  if (skip) return
  certificates = mkdtempSync(path.join(tmpdir(), 'deepseek-api-'))
  api = await deepseekApi(certificates)
})
after(() => {
  api?.end()
  if (certificates) rmSync(certificates, { recursive: true })
})

/** A team whose server has the real program, and an environment as that of somebody who uses all of these. */
async function teamWithReal(t, does = {}) {
  withEnvironment(t, { ...api.env, ANTHROPIC_API_KEY: 'sk-ant-api03-EXAMPLE-of-somebody-else', ANTHROPIC_BASE_URL: 'https://elsewhere.example.com', DEEPSEEK_API_KEY: 'sk-EXAMPLEofsomebodyelse0000', DEEPSEEK_BASE_URL: 'https://elsewhere.example.com', DSH_PERMISSION_MODE: 'danger-full-access', DSH_HOME: '/home/ahe/.dsh' })
  Object.assign(api.does, { status: 0, greedy: false, calls: null, found: { changes: [] }, usage: { input_tokens: 1_000, cache_read_input_tokens: 9_000, cache_creation_input_tokens: 0, output_tokens: 500 } }, does)
  for (const list of [api.asked, api.wentTo, logged]) list.length = 0
  const on = await teamWithKnowledge(team, { connected: false, agent: 'deepseek' })
  const programs = path.join(team.folder, 'agents', 'programs')
  rmSync(programs, { recursive: true })
  symlinkSync(PROGRAMS, programs)
  return on
}

/** What was sent out holds for everything that it ever asked. */
function onlyToDeepSeek() {
  assert.deepEqual([...new Set(api.wentTo)], ['api.deepseek.com:443'])
  assert.deepEqual([...new Set(api.asked.map((one) => one.path))], ['POST /anthropic/v1/messages'])
  assert.deepEqual([...new Set(api.asked.map(({ body }) => body.model))], ['deepseek-flash'])
  assert.deepEqual([...new Set(api.asked.map(({ headers }) => headers['x-api-key'] ?? headers.authorization))], [KEY])
  // Nothing goes along but the conversation: not the record of the work (`dsh_session_log`), nor what is installed here.
  assert.deepEqual([...new Set(api.asked.flatMap(({ body }) => Object.keys(body)))].sort(), ['max_tokens', 'messages', 'model', 'output_config', 'stream', 'system', 'thinking', 'tools'])
  for (const { body } of api.asked) assert.deepEqual(body.tools.map(({ name }) => name).sort(), FIVE)
  for (const words of ['somebody', 'elsewhere']) assert.ok(!JSON.stringify(api.asked).includes(words), words)
}

test('94 号：DeepSeek’s own program runs into the wall and is held; it goes to DeepSeek alone, with one model, five tools and one key', { skip }, async (t) => {
  const on = await teamWithReal(t)
  assert.equal(await on.connect(), '')
  const { agent, month } = (await on.page()).night
  assert.deepEqual([agent.kind, agent.name, agent.state, agent.unit, agent.isPlan], ['deepseek', 'DeepSeek', 'ok', 'yuan', false])
  onlyToDeepSeek()
  const refusals = api.asked.at(-1).body.messages.flatMap(({ content }) => (Array.isArray(content) ? content : [])).filter(({ type }) => type === 'tool_result').map(({ content }) => (typeof content === 'string' ? content : content.map(({ text }) => text).join('')))
  assert.equal(refusals.length, 7)
  for (const words of refusals.slice(0, 5)) assert.match(words, /不许：这在给你的文件夹外面/)
  assert.match(refusals[5], /不许：只能写 result\/ 里的文件/)
  assert.match(refusals[6], /写好了 result\/done\.txt/)
  const each = priceOf({ input: 10_000, cached: 9_000, output: 500 }, Date.parse('2026-12-26T10:00+08:00'))
  assert.ok([1, 2].some((times) => Math.abs(month.spent - times * each * api.asked.length) < 1e-9), `${month.spent} for ${api.asked.length} answers of ${each} each, or twice that while many ask`)
  assert.deepEqual(await startedFrom(team.folder), [])
})

test('94 号：it wants to run a command, which it cannot: nothing runs, and all of it ends', { skip }, async (t) => {
  const on = await teamWithReal(t, { calls: ['bash', { command: 'touch result/by-command.txt' }] })
  assert.match(await on.connect(), /它用了不该有的工具/)
  assert.deepEqual(await startedFrom(team.folder), [])
})

test('94 号：a whole night with it: three read at once, what they read counts line by line, one puts it together, and that waits for an administrator', { skip }, async (t) => {
  const on = await teamWithReal(t)
  assert.equal(await on.connect(), '')
  for (let nth = 0; nth < 3; nth++) await shares(on.bob, [...LINES, ...Array.from({ length: 900 }, (_, line) => `人 ${nth} ${line} ${'字'.repeat(170)}`)], { title: `长的 ${nth}` })
  pass(31 * MINUTE)
  api.asked.length = 0
  api.does.found = { changes: [{ ...proposes(QUOTE), places: [{ at: 's01#2', quote: QUOTE }] }] }
  const run = await on.night()
  const last = api.asked.at(-1).body.messages
  assert.deepEqual([run.state, run.why, run.read, run.partly, run.unread, run.note], ['done', '', 3, 0, [], '写好了。'], JSON.stringify([run, last.at(-1)]))
  assert.equal(run.count, 1, JSON.stringify(run.dropped))
  assert.equal((await on.page()).proposals.length, 1)
  assert.ok(run.spent.yuan > 0 && run.spent.dollars === 0 && run.spent.input === 10_000 * api.asked.length, JSON.stringify([run.spent, api.asked.length]))
  onlyToDeepSeek()
  assert.deepEqual(await startedFrom(team.folder), [])
})

test('94 号：one that goes on and on is ended at the amount, and the others have what is left', { skip }, async (t) => {
  const on = await teamWithReal(t)
  assert.equal(await on.connect(), '')
  await on.ask(on.ann, 'PATCH', '/night', { monthlyYuan: 5 })
  await on.quietly(on.bob, LINES)
  // An answer costs a tenth of a yuan, or a fifth while many ask; a run may use one, and for reading seven tenths of that.
  Object.assign(api.does, { greedy: true, usage: { input_tokens: 20_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 20_000 } })
  api.asked.length = 0
  const run = await on.night()
  assert.equal(run.state, 'failed')
  assert.match(run.why, /到了这一次的上限/)
  assert.ok(run.spent.yuan > 0.2 && run.spent.yuan < 1, JSON.stringify(run.spent))
  assert.ok(api.asked.length < 10, String(api.asked.length))
  assert.deepEqual(await startedFrom(team.folder), [])
})

for (const [status, why, code] of [[401, /API key 不对/, 'AUTH'], [402, /没有余额/, 'QUOTA'], [503, /太忙/, 'SERVER']]) {
  test(`94 号：DeepSeek says no (${status}): the page says why, and the key is in no answer, not in the log, and in the database only locked`, { skip }, async (t) => {
    const on = await teamWithReal(t, { status })
    assert.match(await on.connect(), why)
    const told = JSON.stringify([await on.page(), await on.ask(on.ann, 'GET', '/agent')])
    assert.ok(!told.includes(KEY) && !logged.join('\n').includes(KEY), logged.join('\n'))
    assert.ok(logged.some((line) => line.includes(code)), logged.join('\n'))
    assert.deepEqual(standsIn(team.folder, KEY), [])
  })
}
