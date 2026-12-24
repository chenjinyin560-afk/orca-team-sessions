/**
 * What 飞书项目 still knows when the team server is started anew, that each thing is read and told once for all of them, and what of it is written down.
 * Against, in the reviews of 飞书项目: Codex 12 and 13 (told once), Codex 2 of the last one (a login that is over stays so), Codex 3
 * (what a defect says goes nowhere); and of the first list of what to test: 断线和重启, 一张单的改动只读一份, 数据库和日志, 开单以后关掉和退回.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { SPACE, SPRINT, WANG } from '../../test/fake-meegle.mjs'
import { pass } from '../clock.mjs'
import { madeDefects } from '../feishu/project/made.mjs'
import { Store } from '../store.mjs'
import { feishuTeam, MINUTE } from './feishu-team.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const lines = []
const log = (line) => lines.push(line)
const team = teamServer({ log })
const play = feishuTeam(team)

const looks = async () => { for (const who of [play.li, play.wang]) await who.round() }
/** As after a new version was put there: the database is what it was. */
async function restart(more = {}) {
  await team.end()
  await team.start({ log, ...more })
}
const news = async () => (await play.li.mine()).news.map(({ change }) => change.number)

test('what did not get to an address before the server ended gets there after it is back, once', async () => {
  let status = 200
  const to = await play.listen(() => status)
  const number = play.put()
  const id = await play.hook(play.li, to)
  const line = async () => (await play.li.toldIn(SPRINT, SPACE.key)).subs.find((sub) => sub.id === id)
  await looks()
  status = 500
  play.does(WANG, number, { to: '已修复' })
  await looks()
  await until(async () => (await line()).failed)
  await restart()
  status = 200
  to.heard.length = 0
  await play.sends(12)
  assert.deepEqual(to.heard.map(({ body }) => [body.type, body.defect.number]), [['defect.status_changed', number]])
  assert.equal((await line()).failed, null)
})

test('who sees what, what was told, and what is on its way into a session is known after it as before', async () => {
  const [one, two] = [play.put({ state: '已修复' }), play.put({ state: '已修复' })]
  const subId = await play.watch(play.li, { mode: 'fix' })
  await looks()
  await restart()
  for (const number of [one, two]) play.does(WANG, number, { to: '重新打开' })
  await play.wang.round() // with the login from before; 小李's computer is not there meanwhile
  assert.deepEqual((await news()).toSorted(), [one, two])
  const changes = (await play.li.mine()).news.map(({ change }) => change)
  const taken = (number, how) => play.li.call('taken', { subId, changeId: changes.find((change) => change.number === number).id, how, place: 'place-1', mode: 'fix' })
  await taken(one, 'done')
  assert.equal((await taken(two, 'begins')).isFirst, true)
  await restart()
  assert.deepEqual([await news(), (await taken(two, 'begins')).isFirst], [[], false], 'it may be in the session: nobody begins with it a second time')
  pass(11 * MINUTE)
  assert.deepEqual(await news(), [two])
})

test('a login that is over is over after it as well', async () => {
  play.put()
  await play.watch(play.li)
  await looks()
  const old = play.li.login
  await play.li.leave()
  await restart()
  await assert.rejects(play.li.link.call('POST', '/api/feishu/project/lists', { login: old, lists: [] }), refused('feishu_left'))
  assert.deepEqual(await play.hears(play.li), [])
})

test('two computers find the same change: one of them reads what it was, and both hear of it', async () => {
  const number = play.put()
  await play.watch(play.li)
  await looks()
  play.does(WANG, number, { to: '已修复' })
  const lists = async (who) => {
    const { watched } = await who.begin()
    return (await who.lists(watched.map(who.list))).toRead
  }
  const [mine, other] = [await lists(play.li), await lists(play.wang)]
  assert.deepEqual([mine.map((one) => one.number), other], [[number], []])
  await play.li.changes(mine.map(play.li.findOut))
  assert.deepEqual([await play.hears(play.li), await play.hears(play.wang)], [['1 state'], ['1 state']])
})

test('neither the database nor the log has what a defect or a comment says; the log has no address and no key', async () => {
  const [note, comment, secret] = ['客户电话 13800000001', '还是打 13800000002', 'token-in-the-address']
  lines.length = 0
  let status = 200
  const to = await play.listen(() => status)
  const number = play.put({ note })
  await play.hook(play.li, { ...to, address: `${to.address}/${secret}` })
  await looks()
  status = 500
  play.does(WANG, number, { to: '已修复', comment })
  play.does(WANG, number, { note: `${note}，下午打` })
  await looks()
  await play.sends(6)
  assert.ok((await play.hears(play.li)).length >= 2, 'that something happened is known')
  await team.end()
  const kept = Buffer.concat(readdirSync(team.folder).filter((name) => name.startsWith('team-sessions.db')).map((name) => readFileSync(path.join(team.folder, name))))
  assert.ok(kept.includes(number))
  for (const words of [note, comment, '13800000001', '13800000002']) assert.ok(!kept.includes(words), words)
  assert.ok(!lines.some((line) => [secret, note, comment].some((words) => String(line).includes(words))), 'the log')
})

test('whoever waits for a defect that was made for something hears once that it is done, and once more when it came back', async () => {
  const number = play.put()
  await play.li.link.call('POST', '/api/feishu/project/made', { about: 'pit 12', number, space: SPACE.key, iteration: SPRINT, title: '缺陷 01', link: '', waits: [] })
  const heard = []
  await team.end()
  const store = new Store(path.join(team.folder, 'team-sessions.db'))
  await team.start({ log, store })
  madeDefects({ store, log }).whenDefect(({ about, stage }) => heard.push([about, stage]))
  await play.watch(play.li)
  await looks()
  play.does(WANG, number, { to: '已关闭' })
  await looks()
  await looks()
  await until(() => heard.length > 0)
  play.does(WANG, number, { to: '重新打开' })
  await looks()
  await until(() => heard.length > 1)
  assert.deepEqual(heard, [['pit 12', 'closed'], ['pit 12', 'again']])
})
