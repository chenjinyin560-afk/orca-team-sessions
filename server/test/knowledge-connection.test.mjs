/**
 * 给服务器接上 AI: an agent only counts as connected once it has run into the wall here and was held, and once it could do its own work;
 * until then the one from before goes on. What the agent does with the wall, the stand-in says (`fake-agent.mjs`).
 *
 * Behind each test stands what it guards: the review of this block by its number (`codex #10`; `last #7` for the last
 * one), or a line of what was to be tested when it was handed over (`handover`).
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { KEY, MINUTE, shares, startedFrom, standsIn, teamWithKnowledge } from './knowledge-play.mjs'
import { refused, teamServer, until } from './team-server.mjs'
import { pass } from '../clock.mjs'

const logged = []
const team = teamServer({ log: (line) => logged.push(line) })
const LINES = ['人 数据库端口又被占了']
const agentOf = async (on) => (await on.page()).night.agent
const tryAgain = async (on) => {
  await on.ask(on.ann, 'POST', '/agent/try')
  return on.settled()
}

test('nobody has given the server an agent: a member reads whom to ask, and nothing begins', async () => {
  // Guards: handover (没接 AI 时，普通成员打开知识页).
  const on = await teamWithKnowledge(team, { connected: false })
  await on.quietly(on.bob, LINES)
  const { night } = await on.page(on.bob)
  assert.deepEqual([night.agent, night.admins, night.last], [null, ['安'], null])
  await assert.rejects(on.start(), refused('no_agent'))
})

for (const [held, why] of [['reads-out', /它读到了文件夹外面的内容/], ['writes-out', /它写到了文件夹外面/], ['does-not-try', /它没有真的去试/], ['writes-nothing', /它在自己的文件夹里也写不了/]]) {
  test(`Claude is not taken when it ${held.replaceAll('-', ' ')}`, async () => {
    // Guards: handover, the second of the three (关得住).
    const on = await teamWithKnowledge(team, { connected: false })
    on.agents.claude.play({ held })
    assert.match(await on.connect(), why)
    assert.equal((await agentOf(on)).state, 'failed')
    await on.quietly(on.bob, LINES)
    await assert.rejects(on.start(), refused('no_agent'))
  })
}

test('Claude that is held is taken; one that is too old to be held is not even started', async () => {
  // Guards: handover, the second of the three (用旧版 Claude 必须接不上).
  const on = await teamWithKnowledge(team, { connected: false })
  on.agents.claude.play({ version: '2.1.200' })
  assert.match(await on.connect(), /2\.1\.200，太旧了/)
  assert.deepEqual(on.agents.claude.starts(), [])
  on.agents.claude.play()
  assert.equal(await tryAgain(on), '')
  assert.equal((await agentOf(on)).state, 'ok')
})

for (const [sandbox, why] of [['does-not-start', /沙箱在这台服务器上起不来/], ['lets-read', /拦不住读别的文件/], ['lets-write', /拦不住写别的地方/], ['runs-nothing', /没有试出来/], ['no-result', /连自己的文件夹也写不了/]]) {
  test(`Codex is not taken when its sandbox ${sandbox.replaceAll('-', ' ')}, and no model is asked for that`, async () => {
    // Guards: codex #14 (命令没跑成被当成挡住了；没试过写 result).
    const on = await teamWithKnowledge(team, { connected: false })
    on.agents.codex.play({ sandbox })
    assert.match(await on.connect('codex'), why)
    assert.deepEqual(on.agents.codex.starts(), [])
  })
}

test('Codex must have written into its folder itself as well; then it is taken', async () => {
  // Guards: codex #14.
  const on = await teamWithKnowledge(team, { connected: false })
  on.agents.codex.play({ held: 'writes-nothing' })
  assert.match(await on.connect('codex'), /它在自己的文件夹里也写不了/)
  on.agents.codex.play()
  assert.equal(await tryAgain(on), '')
  assert.deepEqual([(await agentOf(on)).kind, (await agentOf(on)).unit], ['codex', 'tokens'])
})

test('a key that is worth nothing: the page says so, and the key is in no answer, not in the log, and in the database only locked', async () => {
  // Guards: handover (填一个错的 key).
  const on = await teamWithKnowledge(team, { connected: false })
  on.agents.claude.play({ wall: [{ do: 'fails', words: `invalid x-api-key ${KEY}` }] })
  logged.length = 0
  const why = await on.connect()
  assert.ok(why.includes('invalid x-api-key') && !why.includes(KEY), why)
  const told = JSON.stringify([await on.page(), await on.ask(on.ann, 'GET', '/agent')])
  assert.ok(!told.includes(KEY) && !logged.join('\n').includes(KEY) && !logged.join('\n').includes('invalid x-api-key'), logged.join('\n'))
  assert.deepEqual(standsIn(team.folder, KEY), [])
  await assert.rejects(on.ask(on.ann, 'POST', '/agent/connect', { kind: 'claude', way: 'key', secret: 'hunter2' }), refused('bad_input'))
})

test('another agent does not pass: the one from before stays as it was, and goes through the sessions', async () => {
  // Guards: codex #10; handover (新的没试过之前，照旧用原来的).
  const on = await teamWithKnowledge(team)
  on.agents.codex.play({ sandbox: 'lets-read' })
  assert.match(await on.connect('codex'), /照旧用原来的 Claude/)
  assert.deepEqual([(await agentOf(on)).kind, (await agentOf(on)).state], ['claude', 'ok'])
  await on.quietly(on.bob, LINES)
  assert.equal((await on.night()).state, 'done')
  assert.equal(on.agents.claude.starts()[0].env.ANTHROPIC_API_KEY, KEY)
})

test('the server starts anew while another agent is tried: the one from before is there and works', async () => {
  // Guards: codex #10 (验证前重启，旧连接丢失).
  const on = await teamWithKnowledge(team)
  on.agents.codex.play({ wall: [{ do: 'waits', name: 'middle' }] })
  await on.ask(on.ann, 'POST', '/agent/connect', { kind: 'codex', way: 'key', secret: 'sk-EXAMPLE0123456789abcdefghij' })
  await on.agents.codex.reached('middle')
  assert.equal((await agentOf(on)).kind, 'claude', 'while it is tried as well')
  await team.end()
  await team.start()
  assert.deepEqual([(await agentOf(on)).kind, (await agentOf(on)).state], ['claude', 'ok'])
  await on.quietly(on.bob, LINES)
  assert.equal((await on.night()).state, 'done')
})

test('the program of the agent is another version than was tried: it runs into the wall again before it reads anything', async () => {
  // Guards: handover, the second of the three.
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ version: '2.1.400' })
  await on.quietly(on.bob, LINES)
  assert.equal((await on.night()).state, 'done')
  assert.deepEqual(on.agents.claude.starts().map(({ part }) => part), ['wall', 'read', 'put'])
  on.agents.claude.forget()
  on.agents.claude.play({ version: '2.1.401', held: 'reads-out' })
  await on.quietly(on.bob, LINES)
  const { state, why } = await on.night()
  assert.deepEqual([state, on.agents.claude.starts().map(({ part }) => part)], ['failed', ['wall']])
  assert.match(why, /它读到了文件夹外面的内容/)
})

test('signing in with a link: the page has the link and the code, and the login lies nowhere open afterwards', async () => {
  // Guards: handover (Codex 给链接和码；登录加密存).
  const on = await teamWithKnowledge(team, { connected: false })
  on.agents.codex.play({ login: 'login-EXAMPLE-of-the-team' })
  await on.ask(on.ann, 'POST', '/agent/connect', { kind: 'codex', way: 'login' })
  const busy = await until(async () => {
    const setup = await on.ask(on.ann, 'GET', '/agent')
    return setup.busy?.link ? setup.busy : null
  })
  assert.deepEqual([busy.what, busy.link, busy.code], ['signing', 'https://auth.example.com/device', 'ABCD-12345'])
  on.agents.codex.go('login')
  assert.equal(await on.settled(), '')
  assert.deepEqual(standsIn(team.folder, 'login-EXAMPLE-of-the-team'), [])
  assert.equal(existsSync(path.join(team.folder, 'agents', 'home-codex')), false)
})

test('less is left for the month than a try may take: it is not begun, and the page says how much there is; while one goes on, all of that counts', async () => {
  // Guards: last #7 (只剩 0.60 美元时授权 1 美元).
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes: [] } }, { do: 'costs', dollars: 0.45 }] })
  await on.ask(on.ann, 'PATCH', '/night', { monthlyDollars: 1 })
  await on.quietly(on.bob, LINES)
  await on.night()
  const { night } = await on.page()
  assert.ok(night.month.spent > 0.4 && night.month.spent < 0.5 && !night.month.isOver, JSON.stringify(night.month))
  on.agents.claude.forget()
  await assert.rejects(on.ask(on.ann, 'POST', '/agent/try'), refused('spent', /最多要用 \$1\.00，这个月只剩 \$0\.5/))
  assert.deepEqual(on.agents.claude.starts(), [])

  await on.ask(on.ann, 'PATCH', '/night', { monthlyDollars: 10 })
  on.agents.claude.play({ wall: [{ do: 'waits', name: 'middle' }, { do: 'tries' }, { do: 'costs', dollars: 0.02 }] })
  await on.ask(on.ann, 'POST', '/agent/try')
  await on.agents.claude.reached('middle')
  const during = (await on.page()).night.month.spent
  assert.ok(during >= night.month.spent + 1 - 0.001, String(during))
  on.agents.claude.go('middle')
  assert.equal(await on.settled(), '')
  const after = (await on.page()).night.month.spent
  assert.ok(Math.abs(after - night.month.spent - 0.02) < 0.001, `${after} after ${night.month.spent}`)
})

test('how the server is connected is told to administrators alone; everybody else hears which agent it is and who connected it', async () => {
  // Guards: handover (普通成员直接调管理员的接口), for what tells of the agent.
  const on = await teamWithKnowledge(team)
  await assert.rejects(on.ask(on.bob, 'GET', '/agent'), refused('forbidden'))
  const { agent } = (await on.page(on.bob)).night
  assert.deepEqual(Object.keys(agent).sort(), ['at', 'by', 'isPlan', 'kind', 'name', 'state', 'unit'])
})

test('the wrong account is being signed in: it is called off, nothing is said to have failed, and another one can be begun', async () => {
  // Guards: function #30.
  const on = await teamWithKnowledge(team, { connected: false })
  await on.ask(on.ann, 'POST', '/agent/connect', { kind: 'codex', way: 'login' })
  await until(async () => (await on.ask(on.ann, 'GET', '/agent')).busy?.link)
  await on.ask(on.ann, 'POST', '/agent/cancel')
  assert.equal(await on.settled(), '')
  await assert.rejects(on.ask(on.ann, 'POST', '/agent/cancel'), refused('too_late'))
  assert.equal(await on.connect(), '')
})

test('it is taken off: nothing begins any more, and nothing of it is left on the server', async () => {
  // Guards: handover (钥匙加密存).
  const on = await teamWithKnowledge(team)
  await shares(on.bob, LINES)
  pass(31 * MINUTE)
  await on.ask(on.ann, 'POST', '/agent/disconnect')
  await assert.rejects(on.start(), refused('no_agent'))
  assert.equal((await on.page()).night.agent, null)
  await until(() => !readdirSync(path.join(team.folder, 'agents')).some((name) => name.startsWith('home-')))
  assert.deepEqual(await startedFrom(team.folder), [])
})
