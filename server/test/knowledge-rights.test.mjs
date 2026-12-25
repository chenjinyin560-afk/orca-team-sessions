/**
 * Who may do what with 知识. What the panel does not show somebody is no protection: here every route is asked for directly, by a
 * member, by a computer and by somebody who has left. Administrators decide what the others are given; a member proposes.
 *
 * Behind each test stands what it guards: the review of this block by its number (`codex #7`), or a line of what was to
 * be tested when it was handed over (`handover`).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { KEY, proposes, shares, teamWithKnowledge, WHOLE } from './knowledge-play.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer()
const LINES = ['人 数据库端口又被占了', '报错 Error: port 5433 already in use']
const QUOTE = 'Error: port 5433 already in use'

/** For administrators alone, with what is asked. `:entry` and the like are filled in with something that is there. @type {[method: string, where: string, body?: object][]} */
const ADMINS = [
  ['POST', '/versions/:version'], ['POST', '/proposals/preview', { ids: [] }], ['POST', '/proposals/publish', { seen: {}, skill: '' }], ['POST', '/proposals/leave', {}], ['PUT', '/proposals/:proposal', { fields: WHOLE }], ['POST', '/proposals/:proposal/leave', { why: '不对' }],
  ['PUT', '/entries/:entry', { do: '别的' }], ['POST', '/entries/:entry/withdraw'], ['POST', '/undo', { undo: 'x' }],
  ['POST', '/standard/back', { id: 0 }], ['POST', '/standard/ideas/:idea', { isTaken: true }],
  ['PATCH', '/night', { isOn: false }], ['POST', '/night/start'], ['POST', '/night/halt'], ['POST', '/runs/:run/take'],
  ['GET', '/agent'], ['POST', '/agent/install', { kind: 'claude' }], ['POST', '/agent/connect', { kind: 'claude', way: 'key', secret: KEY }], ['POST', '/agent/try'], ['POST', '/agent/cancel'], ['POST', '/agent/disconnect']
]

test('a member asks for each of what only administrators may: no, every time, and nothing is different afterwards', async () => {
  // Guards: handover (普通成员直接调管理员的接口：被拒绝).
  const on = await teamWithKnowledge(team)
  on.agents.claude.play({ put: [{ do: 'puts', result: { changes: [proposes(QUOTE)], standard: [{ under: '不留什么', add: '- 只跑一次的命令。', why: '六条里有四条是这一种' }] } }] })
  await on.quietly(on.bob, LINES)
  const run = await on.night()
  const [entry] = await on.holds({ when: '要登录预发' })
  const page = await on.page()
  const there = { ':version': page.version.id, ':idea': page.ideas[0].id, ':run': run.id, ':entry': entry, ':proposal': page.proposals[0].id }
  const filled = (where) => where.replace(/:\w+/, (name) => String(there[name]))
  const seen = async () => {
    const { entries, proposals, ideas, version, night } = await on.page()
    return { entries, proposals, ideas, version, night: { ...night, last: { ...night.last } } }
  }
  const before = await seen()
  for (const [method, where, body] of ADMINS) {
    await assert.rejects(on.ask(on.bob, method, filled(where), method === 'GET' ? undefined : body ?? {}), refused('forbidden'), `${method} ${where}`)
  }
  assert.deepEqual(await seen(), before)
})

test('no route for administrators is missing above', () => {
  // Guards: a route that is added later and that nobody has asked for here.
  const source = readFileSync(new URL('../knowledge/index.mjs', import.meta.url), 'utf8')
  const routes = [...source.matchAll(/\['(\w+)', '\/api\/knowledge([^']*)', admin,/g)].map(([, method, where]) => `${method} ${where.replace(/:\w+/, ':')}`)
  assert.ok(routes.length > 10)
  assert.deepEqual(routes.sort(), ADMINS.map(([method, where]) => `${method} ${where.replace(/:\w+/, ':')}`).sort())
})

test('there is one way in: nobody writes an entry down, proposes one, or says how one is, by any address that there was for it', async () => {
  // Guards: what was decided (知识只有一个来源，就是中央服务器每晚整理).
  const on = await teamWithKnowledge(team)
  const [id] = await on.holds({})
  const gone = [['/entries', WHOLE], ['/notes', WHOLE], [`/used/${id}`, { isUseful: true }], ...['wrong', 'useful', 'holds', 'black', 'try', 'checked', 'skill', 'root'].map((what) => [`/entries/${id}/${what}`, { why: 'x' }]), ['/standard/try', {}]]
  for (const person of [on.bob, on.ann]) for (const [where, body] of gone) await assert.rejects(on.ask(person, 'POST', where, body), refused('no_route'), where)
  assert.equal((await on.page()).entries.length, 1)
})

test('who may say of a session whether it is read at night: its owner, and not even an administrator', async () => {
  // Guards: handover (每个人能把自己的设成不给读).
  const on = await teamWithKnowledge(team, { connected: false })
  const { id } = await shares(on.bob, LINES)
  for (const person of [on.cat, on.ann]) await assert.rejects(on.ask(person, 'PUT', `/reading/${id}`, { isRead: false }), ({ code }) => ['forbidden', 'not_found'].includes(code))
  await on.ask(on.bob, 'PUT', `/reading/${id}`, { isRead: false })
  assert.deepEqual((await on.ask(on.bob, 'GET', '/reading')).sessions.map(({ isRead }) => isRead), [false])
})

test('the login of a computer gets the copy that it keeps, and nothing else', async () => {
  // Guards: handover (权限在服务器上判).
  const on = await teamWithKnowledge(team)
  await on.holds({})
  const box = await team.computer(on.bob, 'box')
  const handed = await box.call('GET', '/api/knowledge/handed')
  assert.deepEqual([handed.entries.length, handed.owner], [1, on.bob.user.id])
  for (const [method, where] of [['GET', ''], ['GET', '/versions'], ['GET', '/standard'], ['POST', '/fetch']]) {
    await assert.rejects(box.call(method, `/api/knowledge${where}`, method === 'GET' ? undefined : {}), refused('forbidden'), where)
  }
})

test('somebody leaves the team: their logins open nothing, on no computer', async () => {
  // Guards: handover (退出团队), codex #6 for the server’s part.
  const on = await teamWithKnowledge(team, { connected: false })
  const box = await team.computer(on.bob, 'box')
  await on.ann.call('POST', `/api/users/${on.bob.user.id}/remove`, { successorId: on.cat.user.id })
  await assert.rejects(on.page(on.bob), refused('signed_out'))
  await assert.rejects(box.call('GET', '/api/knowledge/handed'), refused('signed_out'))
})
