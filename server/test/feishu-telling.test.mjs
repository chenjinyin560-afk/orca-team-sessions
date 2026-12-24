/**
 * What the team server sends to a group and to an address, and when not. Feishu's own bot is asked at an address of
 * Feishu's: here that request goes to a stand-in.
 * Against: Codex 3, 10 and 13 of the first review of 飞书项目, Gemini 4; each test names its own.
 */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { afterEach, mock, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { LI, SPACE, SPRINT, WANG, ZHOU } from '../../test/fake-meegle.mjs'
import { now, pass } from '../clock.mjs'
import { projectTables } from '../feishu/project/tables.mjs'
import { createTelling } from '../feishu/project/telling.mjs'
import { NotSent, send } from '../feishu/project/webhook.mjs'
import { Store } from '../store.mjs'
import { feishuTeam, HERE, MINUTE } from './feishu-team.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer({ log: () => {} })
const play = feishuTeam(team)
const FEISHU = 'https://open.feishu.cn/open-apis/bot/v2/hook/00000000-1111-2222-3333-444444444444'
afterEach(() => {
  mock.restoreAll()
  syncBuiltinESMExports()
})

/** What goes to Feishu's bot comes here in its place. */
function insteadOfFeishu(port) {
  mock.method(https, 'request', ({ pathname }, { lookup: _, agent: __, ...options }, answered) => http.request({ ...options, host: '127.0.0.1', port, path: pathname }, answered))
}
const hookFor = (who, address, more = {}) => who.link.call('POST', '/api/feishu/project/hooks', { ...HERE, name: '第一个迭代', link: '', address, ...more })
const lineOf = async (who, id) => (await who.toldIn(SPRINT, SPACE.key)).subs.find((sub) => sub.id === id)
/** Everybody's computer looks. */
const looks = async () => { for (const who of [play.li, play.wang]) await who.round() }

test('an address gets each change once, signed, and nothing of what the defect says (Codex 3)', async () => {
  const number = play.put({ title: '导出是空的', note: '客户电话 13800000000' })
  const to = await play.listen()
  const { id } = await hookFor(play.li, to.address, { allow: true, key: 'whsec_c2VjcmV0' })
  await play.watch(play.li, {}, { kind: 'webhook', id })
  to.heard.length = 0
  await looks()
  play.does(WANG, number, { to: '已修复' })
  play.does(WANG, number, { comment: '电话还是 13800000000' })
  await looks()
  await play.sends(3)
  assert.deepEqual(to.heard.map(({ body }) => [body.type, body.defect.number, body.defect.title, body.by]), [['defect.status_changed', number, '导出是空的', '小王'], ['defect.commented', number, '导出是空的', '小王']])
  assert.doesNotMatch(JSON.stringify(to.heard), /13800000000/)
  const [{ headers, body }] = to.heard
  const signed = createHmac('sha256', 'secret').update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${JSON.stringify(body)}`).digest('base64')
  assert.equal(headers['webhook-signature'], `v1,${signed}`)
})

test('once it is turned off, or whoever set it up has left, nothing more of what waits goes out (Codex 10)', async () => {
  for (const ends of [(id) => play.watch(play.wang, { on: false }, { kind: 'webhook', id }), () => play.li.link.call('POST', `/api/users/${play.wang.user.id}/remove`, { successorId: play.li.user.id })]) {
    let release
    const to = await play.listen(() => new Promise((resolve) => { release = () => resolve(200) }))
    const waiting = play.hook(play.wang, to)
    // What is sent to try it is answered at once.
    for (let count = 0; count < 2; count++) {
      const before = await until(() => release)
      release = undefined
      before()
    }
    const id = await waiting
    const numbers = [play.put(), play.put(), play.put()]
    await looks()
    for (const number of numbers) play.does(LI, number, { to: '已修复' })
    await looks()
    await until(() => to.heard.length === 1)
    await ends(id)
    release()
    await play.sends(3)
    assert.equal(to.heard.length, 1, 'the one that was on its way')
  }
})

test('pressed while it is being sent anyway, it does not go twice (Codex 13)', async () => {
  let release = null
  let isDown = false
  const to = await play.listen(() => (isDown ? 500 : release ? new Promise((resolve) => { release.now = () => resolve(200) }) : 200))
  const number = play.put()
  const id = await play.hook(play.li, to)
  await looks()
  isDown = true
  play.does(WANG, number, { to: '已修复' })
  await looks()
  await until(async () => (await lineOf(play.li, id)).failed)
  isDown = false
  release = {}
  to.heard.length = 0
  pass(6 * MINUTE)
  await until(() => release.now)
  const pressed = play.li.link.call('POST', `/api/feishu/project/subs/${id}/again`)
  await sleep(100)
  release.now()
  await pressed
  assert.equal(to.heard.length, 1)
  assert.equal((await lineOf(play.li, id)).failed, null)
})

test('Feishu’s bot gets one message for all, in its own form; when it does not answer, that is not said again, and the line says that nobody knows (Codex 13)', async () => {
  let answer = 200
  const to = await play.listen(() => answer, '{"code":0}')
  insteadOfFeishu(to.port)
  const { id } = await hookFor(play.li, FEISHU)
  await play.watch(play.li, { merged: true }, { kind: 'webhook', id })
  const numbers = [play.put({ title: '<at user_id="all">大家</at>' }), play.put()]
  await looks()
  to.heard.length = 0
  for (const number of numbers) play.does(WANG, number, { to: '已修复' })
  await looks()
  await play.sends(6)
  assert.equal(to.heard.length, 1)
  const [{ body }] = to.heard
  assert.equal(body.msg_type, 'post')
  assert.match(body.content.post.zh_cn.title, /^缺陷 · 第一个迭代/)
  assert.deepEqual(body.content.post.zh_cn.content.map((line) => line.map(({ tag }) => tag)), [['text', 'a'], ['text', 'a']], 'a title is words and nothing else')
  assert.match(JSON.stringify(body), /…0001 <at user_id/)
  // From now on it takes what is sent and never answers.
  answer = 'hang'
  play.does(WANG, numbers[0], { to: '重新打开' })
  await looks()
  pass(6 * MINUTE)
  await until(() => to.heard.length === 2)
  const line = await until(async () => { const one = await lineOf(play.li, id); return one.last.isUnsure && one }, 20_000) // nobody waits longer than ten seconds
  assert.equal(line.failed, null)
  answer = 200
  await play.sends(20)
  assert.equal(to.heard.length, 2)
})

test('what does not get there is tried again later, and then no more by itself; whoever set it up reads why', async () => {
  let status = 200
  const to = await play.listen(() => status)
  const number = play.put()
  const id = await play.hook(play.li, to)
  await looks()
  status = 500
  play.does(WANG, number, { to: '已修复' })
  await looks()
  for (const minutes of [1, 6, 31, 121, 301]) {
    pass(minutes * MINUTE)
    await sleep(80)
  }
  // The last one can still be on its way while the machine is busy.
  for (let heard = -1; heard !== to.heard.length; await sleep(300)) heard = to.heard.length
  const tries = to.heard.length
  assert.ok(tries >= 5 && tries <= 7, `${tries} times`)
  pass(24 * 60 * MINUTE)
  await sleep(80)
  assert.equal(to.heard.length, tries)
  const [failed] = (await play.li.mine()).failed
  assert.deepEqual([failed.id, failed.why, failed.missed], [id, '对方回了 500', 1])
  status = 410
  await assert.rejects(play.li.link.call('POST', `/api/feishu/project/subs/${id}/again`), refused('not_sent', /不用再发/))
})

test('an address inside, however it is written, is for an administrator to let through (Gemini 4)', async () => {
  const at = (address) => hookFor(play.zhou, address)
  for (const address of ['http://127.0.0.1:7420/x', 'http://[::1]/x', 'http://[::ffff:127.0.0.1]/x', 'http://[::ffff:a00:1]/x', 'http://[::7f00:1]/x', 'http://[2002:7f00:1::]/x', 'http://[64:ff9b::7f00:1]/x', 'http://[fe80::1]/x', 'http://2130706433/x', 'http://0x7f.1/x', 'http://169.254.169.254/latest', 'http://10.0.0.8/x', 'http://100.64.0.1/x']) {
    const { taken, why } = await at(address)
    assert.deepEqual([taken, why], [false, 'inner'], address)
  }
  assert.equal((await hookFor(play.zhou, 'http://127.0.0.1:7420/x', { allow: true })).why, 'inner', 'nobody lets themselves through')
  for (const address of ['ftp://example.com/x', 'http://ann:secret@example.com/x', '不是网址']) assert.equal((await at(address)).why, 'address', address)
})

test('a name is looked at by where it leads when it is asked, each of its addresses; one that leads nowhere does no harm (Gemini 4)', async () => {
  const leadsTo = (addresses) => {
    mock.method(dns, 'lookup', (_, __, done) => setImmediate(done, null, addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))))
    syncBuiltinESMExports()
  }
  const sending = () => send({ address: 'http://hook.example.com/x', id: '1', body: {}, allowed: [] })
  for (const [addresses, code] of [[['127.0.0.1'], 'inner'], [['93.184.216.34', '10.0.0.1'], 'inner'], [['::ffff:7f00:1'], 'inner'], [[], 'address']]) {
    leadsTo(addresses)
    await assert.rejects(sending(), (error) => error instanceof NotSent && error.code === code, addresses.join() || 'nowhere')
    mock.restoreAll()
  }
})

/** The part that tells by itself, for what goes to a group: there a bot says it, in whose place is `toGroup`. */
function telling(toGroup) {
  const store = new Store(':memory:')
  const known = projectTables((schema) => store.tables(schema))
  const [li, zhou] = ['小李', '小周'].map((name) => store.addUser(name, false))
  for (const [id, key] of [[li, LI], [zhou, ZHOU]]) known.notePerson(id, { key, name: '', login: key }, now())
  const heard = []
  const parts = createTelling({ known, toGroup, needs: { tell: (ids) => heard.push(...ids), log: () => {}, isOn: () => parts.isOn } })
  parts.isOn = true
  known.noteIteration(SPRINT, SPACE.key, now(), null)
  const add = (number, seenBy) => {
    known.noteDefect({ number, title: `缺陷 ${number}`, state: '重新打开', isDone: false, isBack: true, severity: '', waits: [{ key: LI, name: '小李' }], fixers: [{ key: LI, name: '小李' }], reporter: null, link: 'https://project.feishu.cn/x', updatedAt: now() }, { line: number, space: SPACE.key, iterations: [SPRINT], at: now(), from: null })
    for (const id of seenBy) known.noteSeen(id, { number, line: number, iteration: SPRINT }, now())
  }
  const happens = (number) => known.addChange({ id: `${number} reopen ${now()}`, number, line: number, iterations: [SPRINT], what: 'reopen', at: now(), foundAt: now(), by: { key: WANG, name: '小王' }, waits: [{ key: LI, name: '小李' }] })
  const group = (userId, options = {}) => known.addSub({ id: `group of ${userId}`, userId, kind: 'group', ...HERE, name: '第一个迭代', link: '', chat: 'oc_demo', onAt: now(), options: { what: ['new', 'reopen', 'state'], everyones: true, merged: false, quiet: false, mode: 'tell', ...options } })
  return { known, parts, add, happens, group, li, zhou, heard }
}

test('Feishu does not say whether the bot’s message stands in the group: it is not said again, and the line says that nobody knows', async () => {
  let count = 0
  const { known, parts, add, happens, group, li } = telling(async () => { count++; throw Object.assign(new Error('不确定发出去没有'), { code: 'unsure' }) })
  group(li)
  add('1000000001', [li])
  happens('1000000001')
  parts.look()
  await until(() => known.sub(`group of ${li}`)?.isUnsure)
  pass(6 * MINUTE)
  parts.look()
  await sleep(30)
  assert.equal(count, 1)
  parts.stop()
})

test('a group hears what whoever set it up sees, by its bot, in lines with the number, the title and who has it now (Codex 3, 4)', async () => {
  const said = []
  const { parts, add, happens, group, li, zhou } = telling(async (target, lines) => { said.push([target.by, target.chat, lines.map(({ text }) => text)]) })
  group(zhou)
  add('1000000001', [li, zhou])
  add('1000000002', [li])
  for (const number of ['1000000001', '1000000002']) happens(number)
  parts.look()
  await until(() => said.length > 0)
  parts.look()
  await sleep(30)
  assert.deepEqual(said, [[zhou, 'oc_demo', ['退回：…0001 缺陷 1000000001（小王 → 小李）']]])
  parts.stop()
})

test('at night it waits for the morning, unless that was turned off', async () => {
  const said = []
  const { parts, add, happens, group, li } = telling(async (_, lines) => { said.push(...lines) })
  group(li, { quiet: true })
  add('1000000001', [li])
  // To eleven in the evening by the clock of Beijing.
  const hour = new Date(now() + 8 * 3_600_000).getUTCHours()
  pass(((23 - hour + 24) % 24) * 60 * MINUTE)
  happens('1000000001')
  parts.look()
  await sleep(30)
  assert.equal(said.length, 0)
  pass(11 * 60 * MINUTE)
  await until(() => said.length === 1)
  parts.stop()
})
