/** What the server says that it can do, and turning one block of that off while it runs. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { OTHERS } from '../../host/agents.mjs'
import { RELEASE } from '../../host/release.mjs'
import { needsOlder as needsReleased, OLDER, releasedInto } from '../../test/released.mjs'
import { pass } from '../clock.mjs'
import { FEATURES } from '../features.mjs'
import { refused, startProgram, teamServer } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const rest = FEATURES.filter((name) => name !== 'safety')

const DAY = 86_400_000
const run = promisify(execFile)
const team = teamServer()
const { join, guest } = team
const invite = async (admin) => (await admin.call('POST', '/api/invites')).code
const features = async (person) => (await person.call('GET', '/api/features')).features
/** The command, run next to the server of this test. @returns what it says */
const turn = async (how = [], data = team.folder) => (await run(process.execPath, [fileURLToPath(new URL('../switch.mjs', import.meta.url)), ...how], { env: { DATA: data } })).stdout.trim()
/** What the command says without anything: first of the blocks, of which those of the agents are left out here, then of the oldest plugin or program that is in use. */
const said = async () => (await turn()).split('\n').filter((line) => !OTHERS.some((kind) => line.startsWith(`${kind}：`)))
const NOT_THERE = [404, { code: 'no_route', message: '没有这个接口' }]
let root
let released

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-features-'))
  released = path.join(root, 'released')
  await releasedInto(released, OLDER)
})

after(() => rm(root, { recursive: true, force: true }))

/** What a server answers to each of these, with this login or without one. */
function answers(server, asked, token) {
  return Promise.all(asked.map(async ([method, where]) => {
    const response = await fetch(server + where, { method, headers: token ? { authorization: `Bearer ${token}` } : {} })
    return [response.status, await response.json()]
  }))
}

test('every login hears what the server can do, that of a computer as well; nobody hears it without one', async () => {
  const ann = await join('安', 'setup')
  const [bob, remote] = [await join('博', await invite(ann)), await team.computer(ann, '开发机')]
  for (const one of [ann, bob, remote]) assert.deepEqual(await one.call('GET', '/api/features'), { features: FEATURES, off: [], can: ['earlier'] })
  await assert.rejects(guest().call('GET', '/api/features'), refused('signed_out'))
  await turn(['off', 'safety'])
  await assert.rejects(guest().call('GET', '/api/features'), refused('signed_out'), 'nor which blocks are turned off')
})

test('a block that is turned off is not there while the rest goes on, and what it decided still holds; turned on again, all of it is back', async () => {
  const ann = await join('安', 'setup')
  const [bob, laptop] = [await join('博', await invite(ann)), await team.another(ann)]
  const before = await ann.call('GET', '/api/logins')
  const mine = ({ current }) => current
  const asked = [['GET', '/api/logins'], ['DELETE', `/api/logins/${before.find((login) => !mine(login)).id}`]]

  assert.match(await turn(['off', 'safety']), /^safety 关掉了：它的接口从现在起回“没有这个接口”/)
  assert.deepEqual([await features(ann), await features(bob)], [rest, rest], 'at once, without starting the server anew')
  assert.deepEqual((await ann.call('GET', '/api/features')).off, ['safety'], 'and it says that it knows it: nobody takes it for an older server')
  assert.deepEqual(await answers(team.address, asked, ann.token), [NOT_THERE, NOT_THERE])
  assert.deepEqual(await answers(team.address, asked), [NOT_THERE, NOT_THERE], 'not there for anyone, so nobody is asked who they are')
  assert.deepEqual([(await laptop.call('GET', '/api/me')).name, (await bob.call('GET', '/api/users')).length], ['安', 2], 'everything else is as it was')

  pass(89 * DAY)
  await Promise.all([ann, bob].map((person) => person.call('GET', '/api/me')))
  pass(DAY + 1_000)
  await assert.rejects(laptop.call('GET', '/api/me'), refused('signed_out'), 'a login that nobody used for 90 days still ends')
  await team.end()
  await team.start()
  assert.deepEqual(await features(ann), rest, 'it stays off when the server is started anew')

  assert.equal(await turn(['on', 'safety']), 'safety 打开了')
  assert.deepEqual(await features(ann), FEATURES)
  const now = await ann.call('GET', '/api/logins')
  assert.deepEqual(now.map(({ id, createdAt }) => [id, createdAt]), before.filter(mine).map(({ id, createdAt }) => [id, createdAt]), 'what was noted is all there')
  assert.ok(now[0].usedAt - before.find(mine).usedAt >= 90 * DAY, 'and was noted all the time')
})

test('the routes of a block that is turned off answer like the released server, which never had them', needsReleased, async () => {
  const ann = await join('安', 'setup')
  const [{ id }] = await ann.call('GET', '/api/logins')
  const asked = [['GET', '/api/logins'], ['DELETE', `/api/logins/${id}`], ['GET', '/api/users'], ['GET', '/api/me']]
  await turn(['off', 'safety'])
  const here = [await answers(team.address, asked, ann.token), await answers(team.address, asked)]
  await team.end()
  const program = await startProgram(released, team.folder)
  try {
    assert.deepEqual(here, [await answers(program.address, asked, ann.token), await answers(program.address, asked)])
    assert.deepEqual(await answers(program.address, [['GET', '/api/features']], ann.token), [NOT_THERE], 'which is how a plugin knows that a server has no blocks at all')
  } finally {
    await program.end()
  }
})

test('the command says which blocks are on, and turns nothing that it does not know', async () => {
  const ann = await join('安', 'setup')
  const use = `用法：node server/switch.mjs off <名字> 关掉一块功能，on <名字> 再打开，什么都不带就列出现在哪些开着。名字有：${FEATURES.join('、')}`
  const wrong = ({ code, stdout }) => code === 1 && stdout.trim() === use
  assert.equal((await said())[0], 'safety：开着')
  for (const how of [['off', 'search'], ['off'], ['away', 'safety'], ['safety', 'off']]) await assert.rejects(turn(how), wrong)
  assert.deepEqual(await features(ann), FEATURES)
  await turn(['off', 'safety'])
  await turn(['off', 'safety'])
  assert.equal((await said())[0], 'safety：关着')
  await turn(['on', 'safety'])
  assert.equal((await said())[0], 'safety：开着')
  await assert.rejects(turn([], path.join(team.folder, 'elsewhere')), /没有找到 .*DATA 要和服务器用的一样/)

  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  database.prepare('INSERT INTO features_off (name) VALUES (?)').run('search') // a newer server knew this block, and the update was taken back
  database.close()
  assert.deepEqual([await features(ann), (await said())[0]], [FEATURES, 'safety：开着'])
})

test('the command says how old the oldest plugin or program is that people still use, and who has it', async () => {
  const oldest = async () => (await said()).at(-1)
  assert.equal(await oldest(), '现在没有人登录着。')
  const ann = await join('安', 'setup')
  const same = `还在用的插件和小程序里，最旧的是第 ${RELEASE} 版，这台服务器的代码是第 ${RELEASE} 版。`
  assert.equal(await oldest(), same)

  const [bob, cat] = [await join('博', await invite(ann)), await join('晨', await invite(ann))]
  const remote = await team.computer(ann, '开发机')
  await team.from('203.0.113.7', bob, '/api/me') // his plugin is from before they said which release they are
  await team.from('203.0.113.7', remote, '/api/me') // and so is the program on her computer; her Orca is not
  await team.from('203.0.113.7', cat, '/api/me', String(RELEASE + 1)) // the plugin is released before the server is updated
  assert.equal(await oldest(), `还在用的插件和小程序里，最旧的是第 1 版以前的（那时还不报自己是第几版），这台服务器的代码是第 ${RELEASE} 版。用着最旧那一版的有：博、安`)

  await removeMember(ann, bob.user.id)
  assert.match(await oldest(), /用着最旧那一版的有：安$/, 'who has left does not use anything')
  await remote.call('GET', '/api/me') // her computer got the program of this server
  assert.equal(await oldest(), same)
  await ann.call('POST', '/api/logout')
  assert.equal(await oldest(), same, 'the login of her computer is still there')
})
