/**
 * What the team server sends to a group and to an address, and when not. Feishu's own bot is asked at an address of
 * Feishu's: here that request goes to a stand-in.
 * Against: Codex 3, 10 and 13 of the first review of 飞书项目, Gemini 4, and 6 and 10 of the review of what it does; each test names its own.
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
import { createSubs } from '../feishu/project/subs.mjs'
import { createReading } from '../feishu/project/reading.mjs'
import { projectTables } from '../feishu/project/tables.mjs'
import { createTelling } from '../feishu/project/telling.mjs'
import { NotSent, send } from '../feishu/project/webhook.mjs'
import { createTell } from '../feishu/tell.mjs'
import { Store } from '../store.mjs'
import { feishuTeam, HERE, MINUTE } from './feishu-team.mjs'
import { refused, teamServer, until } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const team = teamServer({ log: () => {} })
const play = feishuTeam(team)
const FEISHU = 'https://open.feishu.cn/open-apis/bot/v2/hook/00000000-1111-2222-3333-444444444444'
/** Each looks every minute, until it is stopped. */
const looking = []
afterEach(() => {
  for (const parts of looking.splice(0)) parts.stop()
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
  const { id, key } = await hookFor(play.li, to.address, { allow: true, key: 'whsec_c2VjcmV0' })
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
  // Whoever set it up can give it to whoever checks that; nobody else is told what it is (Review 22).
  const keyFor = (who) => who.link.call('GET', `/api/feishu/project/subs/${id}/key`)
  assert.deepEqual([key, await keyFor(play.li)], ['whsec_c2VjcmV0', { key: 'whsec_c2VjcmV0' }])
  await assert.rejects(keyFor(play.wang), refused('not_found'))
  assert.doesNotMatch(JSON.stringify(await play.wang.toldIn(SPRINT, SPACE.key)), /whsec_/)
})

test('once it is turned off, or whoever set it up has left, nothing more of what waits goes out (Codex 10)', async () => {
  for (const ends of [(id) => play.watch(play.wang, { on: false }, { kind: 'webhook', id }), () => removeMember(play.li.link, play.wang.user.id)]) {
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

// Found by review of 12-24.
test('86 号：小王 is removed from the team while an address of his is being tried: it is not there after that, so nothing goes there once he is back', async () => {
  let release
  const to = await play.listen((nth) => (nth === 1 ? 200 : new Promise((resolve) => { release = () => resolve(200) })))
  await hookFor(play.li, to.address, { allow: true })
  const isRefused = assert.rejects(hookFor(play.wang, to.address), refused('signed_out'))
  await until(() => release)
  await removeMember(play.li.link, play.wang.user.id)
  release()
  await isRefused
  assert.equal((await play.li.link.call('GET', `/api/users/${play.wang.user.id}/leaving`)).hasSubs, false)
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
  assert.match(body.content.post.zh_cn.title, /^缺陷 · 第一个迭代 · \d\d:\d\d$/)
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
  await until(() => to.heard.length === 1)
  for (const minutes of [1, 6, 31, 121, 301]) {
    const before = to.heard.length
    await sleep(50) // that the last one failed is written down by then
    pass(minutes * MINUTE)
    await until(() => to.heard.length > before)
  }
  // The last one can still be on its way while the machine is busy.
  for (let heard = -1; heard !== to.heard.length; await sleep(300)) heard = to.heard.length
  const tries = to.heard.length
  assert.equal(tries, 6)
  pass(24 * 60 * MINUTE)
  await sleep(80)
  assert.equal(to.heard.length, tries)
  const { failed } = await lineOf(play.li, id)
  assert.deepEqual([failed.why, failed.missed], ['对方回了 500', 1])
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
  looking.push(parts)
  parts.isOn = true
  known.noteIteration(SPRINT, SPACE.key, now(), null)
  const add = (number, seenBy) => {
    known.noteDefect({ number, title: `缺陷 ${number}`, state: '重新打开', isDone: false, isBack: true, severity: '', waits: [{ key: LI, name: '小李' }], fixers: [{ key: LI, name: '小李' }], reporter: null, link: 'https://project.feishu.cn/x', updatedAt: now() }, { line: number, space: SPACE.key, iterations: [SPRINT], at: now(), from: null })
    for (const id of seenBy) known.noteSeen(id, { number, line: number, iteration: SPRINT }, now())
  }
  const happens = (number) => known.addChange({ id: `${number} reopen ${now()}`, number, line: number, iterations: [SPRINT], what: 'reopen', at: now(), foundAt: now(), by: { key: WANG, name: '小王' }, waits: [{ key: LI, name: '小李' }] })
  const group = (userId, options = {}) => known.addSub({ id: `group of ${userId}`, userId, kind: 'group', ...HERE, name: '第一个迭代', link: '', chat: 'oc_demo', onAt: now(), options: { what: ['new', 'reopen', 'state'], everyones: true, merged: false, mode: 'tell', ...options } })
  return { known, parts, add, happens, group, li, zhou, heard }
}

test('Feishu does not say whether the bot’s message stands in the group: it is not said again, and the line says that nobody knows', async () => {
  let count = 0
  const { known, parts, add, happens, group, li } = telling(async (_, lines) => { count += lines().length; throw Object.assign(new Error('不确定发出去没有'), { code: 'unsure' }) })
  group(li)
  add('1000000001', [li])
  happens('1000000001')
  parts.look()
  await until(() => known.sub(`group of ${li}`)?.isUnsure)
  pass(6 * MINUTE)
  parts.look()
  await sleep(30)
  assert.equal(count, 1)
})

test('a group hears what whoever set it up sees, by its bot, in lines with the number, the title and who has it now (Codex 3, 4)', async () => {
  const said = []
  const { parts, add, happens, group, li, zhou } = telling(async (target, lines) => { said.push([target.by, target.chat, lines().map(({ text }) => text)]) })
  group(zhou)
  add('1000000001', [li, zhou])
  add('1000000002', [li])
  for (const number of ['1000000001', '1000000002']) happens(number)
  parts.look()
  await until(() => said.length > 0)
  parts.look()
  await sleep(30)
  assert.deepEqual(said, [[zhou, 'oc_demo', ['退回：…0001 缺陷 1000000001（小王 → 小李）']]])
})

test('whoever wants it every half an hour gets what happened meanwhile together, and not before', async () => {
  const said = []
  const { add, happens, group, li } = telling(async (_, lines) => { said.push(lines().map(({ text }) => text)) })
  group(li, { merged: true, every: 30 })
  for (const number of ['1000000001', '1000000002', '1000000003']) add(number, [li])
  happens('1000000001')
  pass(MINUTE)
  await until(() => said.length === 1)
  await sleep(30) // that it was told is written down
  happens('1000000002')
  pass(20 * MINUTE)
  await sleep(30)
  assert.equal(said.length, 1)
  happens('1000000003')
  pass(11 * MINUTE)
  await until(() => said.length === 2)
  assert.equal(said[1].length, 2)
})

test('to try it, or to choose more of what is told, takes up none of the time in which things are said together: what happens next goes out with the next look, and what comes after that waits as ever', async () => {
  const said = []
  const { known, parts, add, happens, group, li } = telling(async (_, lines) => { said.push(lines().length) })
  group(li, { merged: true })
  const sub = () => known.sub(`group of ${li}`)
  for (const number of ['1000000001', '1000000002', '1000000003']) add(number, [li])
  await parts.tryIt(sub())
  assert.deepEqual([said, sub().lastCount], [[1], 0])
  happens('1000000003')
  known.passOver(sub().id, []) // as when they choose more
  for (const number of ['1000000001', '1000000002']) happens(number)
  pass(MINUTE)
  await until(() => said.length === 2)
  assert.equal(said[1], 2)
  await sleep(30) // that it was told is written down

  happens('1000000003')
  await parts.tryIt(sub())
  pass(3 * MINUTE)
  await sleep(30)
  assert.equal(said.length, 3, 'a try does not hurry it either')
  pass(2 * MINUTE)
  await until(() => said.length === 4)
})

test('what was saved up for the morning before goes out at any hour now', async () => {
  const said = []
  const { parts, add, happens, group, li } = telling(async (_, lines) => { said.push(...lines()) })
  // As a server of before has it for all that were set up there.
  group(li, { quiet: true })
  add('1000000001', [li])
  // To eleven in the evening by the clock of Beijing.
  const hour = new Date(now() + 8 * 3_600_000).getUTCHours()
  pass(((23 - hour + 24) % 24) * 60 * MINUTE)
  await sleep(10) // the look that was due by that is over
  happens('1000000001')
  parts.look()
  await until(() => said.length === 1)
})

/** Changes that all wait for the one group of 小李. */
function manyFor(count, toGroup) {
  const scene = telling(toGroup)
  scene.group(scene.li)
  for (let nth = 1; nth <= count; nth++) {
    const number = String(1_000_000_000 + nth)
    scene.add(number, [scene.li])
    scene.happens(number)
  }
  const id = `group of ${scene.li}`
  return { ...scene, id, sub: () => scene.known.sub(id), waits: () => scene.parts.untoldTo(scene.known.sub(id)).length }
}
const chosen = ({ known, id, sub }, { on = true, chat = 'oc_demo' }) => {
  const { what, everyones, merged, mode, onAt } = sub()
  known.editSub(id, { isOn: on, onAt, options: { what, everyones, merged, mode }, chat })
}

test('of thirty-five changes each stands in a message, twenty at a time; what is in none does not count as told (Review 10)', async () => {
  const said = []
  let isDown = false
  const scene = manyFor(35, async (_, lines) => {
    if (isDown) throw new NotSent('other', '没有发出去')
    said.push(lines().map(({ text }) => text))
    isDown = true
  })
  scene.parts.look()
  await until(() => scene.sub().failedSince)
  assert.deepEqual([said.map(({ length }) => length), scene.waits(), scene.sub().lastCount], [[20], 15, 20])
  assert.match(said[0][0], /…0001/)
  isDown = false
  await scene.parts.again(scene.sub())
  assert.deepEqual([said.map(({ length }) => length), scene.waits()], [[20, 15], 0])
  assert.equal(new Set(said.flat()).size, 35)
  scene.parts.stop()
})

test('Feishu’s own bot gets all of them as well, and once it does not answer what comes after waits, and whoever pressed hears that nobody knows (Review 10)', async () => {
  let answer = 200
  const to = await play.listen(() => answer, '{"code":0}')
  insteadOfFeishu(to.port)
  const { id } = await hookFor(play.li, FEISHU)
  await play.watch(play.li, { merged: true }, { kind: 'webhook', id })
  const numbers = Array.from({ length: 25 }, () => play.put())
  await looks()
  to.heard.length = 0
  for (const number of numbers) play.does(WANG, number, { to: '已修复' })
  await looks()
  await play.sends(6)
  assert.deepEqual(to.heard.map(({ body }) => body.content.post.zh_cn.content.length), [20, 5])
  assert.doesNotMatch(JSON.stringify(to.heard), /前面还有/)
  answer = 'hang'
  play.does(WANG, numbers[0], { to: '重新打开' })
  await looks()
  await assert.rejects(play.li.link.call('POST', `/api/feishu/project/subs/${id}/again`), refused('not_sent', /不知道收到没有/))
})

test('however much happens that is not for somebody, what is for them gets there (Review 11)', async () => {
  const said = []
  const { known, parts, add, happens, group, li } = telling(async (_, lines) => { said.push(...lines().map(({ text }) => text)) })
  group(li)
  // More than are looked at in one go, none of which 小李 sees, and then one that is theirs.
  for (let nth = 0; nth < 210; nth++) {
    const number = String(2_000_000_000 + nth)
    add(number, [])
    happens(number)
  }
  pass(1_000)
  add('1000000001', [li])
  happens('1000000001')
  assert.equal(parts.untoldTo(known.sub(`group of ${li}`)).length, 1)
  parts.look()
  await until(() => said.length === 1)
  assert.match(said[0], /…0001/)
})

test('what waits to go out goes neither to a group that was turned off nor to the one of before (Review 6)', async () => {
  for (const [change, chats] of [[{ on: false }, []], [{ chat: 'oc_other' }, ['oc_other']]]) {
    const [said, waiting] = [[], []]
    // As the bot does it: what it is to say waits behind other messages, and is asked for when it is its turn.
    const scene = manyFor(2, (target, lines) => new Promise((resolve) => { waiting.push(() => { if (lines().length > 0) said.push(target.chat); resolve() }) }))
    scene.parts.look()
    chosen(scene, change)
    waiting.shift()()
    await sleep(10)
    assert.deepEqual([said, scene.sub().lastAt, scene.sub().failedSince], [[], null, null], 'nothing went out, and nothing says that it did')
    scene.parts.look()
    await sleep(10)
    waiting.shift()?.()
    await sleep(10)
    assert.deepEqual(said, chats)
    scene.parts.stop()
  }
})

test('the bot asks what is still to be said when it is its turn, and once more right before each try (Review 6)', async () => {
  const cards = []
  let before = () => {}
  const bot = { id: 'b1', name: '小助手', isOn: true, madeBy: 'u1' }
  const outbox = {
    async say(_, { content }, { still }) {
      before()
      await still()
      cards.push(content.body.elements[0].content.split('\n').slice(1))
    }
  }
  const { tell } = createTell({ records: { bots: () => [bot], bot: () => bot, group: () => ({}) }, places: { lookAgain: async () => ({ name: '第一组', isExternal: false }) }, outbox, clientOf: () => ({}) })
  let lines = [{ text: '甲' }, { text: '乙' }]
  await tell({ chat: 'oc_demo', about: '一', by: 'u1' }, () => lines)
  // Meanwhile one of them is not to be said any more, then none.
  before = () => { lines = lines.slice(1) }
  await tell({ chat: 'oc_demo', about: '二', by: 'u1' }, () => lines)
  assert.deepEqual(cards, [['甲', '乙']])
  lines = [{ text: '甲' }, { text: '乙' }]
  before = () => { if (lines.length > 1) lines = lines.slice(1) }
  await tell({ chat: 'oc_demo', about: '三', by: 'u1' }, () => lines)
  assert.deepEqual(cards, [['甲', '乙'], ['乙']])
})

test('a line is changed only by whoever reads the name of its own iteration above it (Review 7)', async () => {
  const id = await play.watch(play.li)
  await assert.rejects(play.watch(play.li, { on: false }, { iteration: '999', id }), refused('other_iteration', /另一个迭代/))
  assert.equal((await lineOf(play.li, id)).on, true)
})

test('a bot says it to whoever set it up alone: only what is about them and was not done by themselves, and by the bot that they chose', async () => {
  const said = []
  const { known, parts, add, happens, group, li } = telling(async (target, lines) => { said.push([target, lines().map(({ text }) => text)]) })
  group(li, { bot: 'b1', what: ['new', 'reopen', 'state', 'comment'], everyones: false })
  const own = known.sub(`group of ${li}`)
  known.editSub(own.id, { isOn: true, onAt: own.onAt, options: { what: own.what, everyones: false, merged: false, mode: 'tell', bot: 'b1' }, chat: null })
  for (const number of ['1000000001', '1000000002', '1000000003']) add(number, [li])
  known.noteDefect({ ...known.defect('1000000002'), waits: [{ key: ZHOU, name: '小周' }], fixers: [{ key: ZHOU, name: '小周' }], updatedAt: now() }, { line: '1000000002', space: SPACE.key, iterations: [SPRINT], at: now(), from: null })
  happens('1000000001')
  known.addChange({ id: 'of others', number: '1000000002', line: '1000000002', iterations: [SPRINT], what: 'state', at: now(), foundAt: now(), by: { key: WANG, name: '小王' }, waits: [{ key: ZHOU, name: '小周' }] })
  known.addChange({ id: 'their own', number: '1000000003', line: '1000000003', iterations: [SPRINT], what: 'state', at: now(), foundAt: now(), by: { key: LI, name: '小李' }, waits: [{ key: LI, name: '小李' }] })
  parts.look()
  await until(() => said.length > 0)
  await sleep(30)
  const [[{ person, chat, bot }, lines], ...more] = said
  assert.deepEqual([person, chat, bot, lines, more], [li, undefined, 'b1', ['退回：…0001 缺陷 1000000001（小王 → 小李）'], []])
})

/** 小李 with a bot, as they set it up on the page; and something that happens to a defect of 小周's, which 小李 sees as well. */
function setUp(toGroup = async () => {}) {
  const scene = telling(toGroup)
  const { known, parts, add, li } = scene
  const subs = createSubs({ known, telling: parts, whyNot: () => '', groups: () => ['oc_demo', 'oc_other'].map((chat) => ({ chat, name: chat, people: 9, bot: { id: 'b1', name: '小助手' } })), forMember: () => [{ id: 'b1', name: '小助手', isKnown: true }] })
  const ofZhou = [{ key: ZHOU, name: '小周' }]
  add('1000000001', [li])
  add('1000000002', [li])
  known.noteDefect({ ...known.defect('1000000002'), waits: ofZhou, fixers: ofZhou, updatedAt: now() }, { line: '1000000002', space: SPACE.key, iterations: [SPRINT], at: now(), from: null })
  return {
    ...scene, set: (edit) => { subs.setSub({ id: li, isAdmin: false }, { ...HERE, name: '第一个迭代', link: '', kind: 'group', edit }); pass(1_000) },
    toZhou(what = 'reopen') { known.addChange({ id: `${what} ${now()}`, number: '1000000002', line: '1000000002', iterations: [SPRINT], what, at: now(), foundAt: now(), by: { key: WANG, name: '小王' }, waits: ofZhou }); pass(1_000) },
    waits: () => parts.untoldTo(known.subsOn()[0]).map(({ number, what }) => `${number.slice(-1)} ${what}`)
  }
}

test('a bot that spoke to one person alone is sent to a group: that hears all from then on, and nothing of what was before; so does another group (Codex 5 of the review of 订阅)', () => {
  const { happens, set, toZhou, waits } = setUp()
  set({ chat: null, bot: 'b1' })
  toZhou()
  happens('1000000001')
  assert.deepEqual(waits(), ['1 reopen'], 'alone they hear only what is about them')
  pass(1_000)
  set({ chat: 'oc_demo', bot: 'b1' })
  assert.deepEqual(waits(), [])
  toZhou()
  assert.deepEqual(waits(), ['2 reopen'])
  set({ chat: 'oc_other', bot: 'b1' })
  assert.deepEqual(waits(), [])
})

test('the same group is to hear of more: from now on, and what it was still to hear it hears (Codex 5 of the review of 订阅)', () => {
  const { happens, set, toZhou, waits } = setUp()
  set({ chat: 'oc_demo', bot: 'b1', everyones: false, what: ['reopen'] })
  toZhou()
  toZhou('state')
  happens('1000000001')
  pass(1_000)
  set({ everyones: true })
  assert.deepEqual(waits(), ['1 reopen'])
  set({ what: ['reopen', 'state'] })
  assert.deepEqual(waits(), ['1 reopen'])
  toZhou('state')
  assert.deepEqual(waits(), ['1 reopen', '2 state'])
})

test('a computer of before sends the last comment along, for a bot in a group to say: it is not kept; and of an iteration that nothing is subscribed to nothing is known at all', () => {
  for (const isOn of [true, false]) {
    const { known, group, li } = telling(async () => {})
    group(li, { bot: 'b1', what: ['new', 'reopen', 'state', 'comment'] })
    const { onAt, what } = known.sub(`group of ${li}`)
    known.editSub(`group of ${li}`, { isOn, onAt, options: { what, everyones: false, merged: false, mode: 'tell', bot: 'b1' }, chat: 'oc_demo' })
    const reading = createReading({ known, changed: () => {} })
    reading.begin({ id: li }, { me: { key: LI, name: '小李' }, login: 'login-1' })
    const number = '1000000001'
    const ofZhou = [{ key: ZHOU, name: '小周' }]
    const one = { number, title: '别人的', state: '待处理', isDone: false, isBack: false, severity: '', waits: ofZhou, fixers: ofZhou, reporter: null, link: '', updatedAt: now(), iterations: [SPRINT] }
    reading.takeLists({ id: li }, { login: 'login-1', lists: [{ ...HERE, isWhole: true, defects: [one] }] })
    known.beginReading(number, { lease: 'lease-1', updatedAt: one.updatedAt, until: now() + MINUTE })
    reading.takeChanges({ id: li }, { login: 'login-1', found: [{ number, lease: 'lease-1', upTo: { comments: now() }, changes: [], last: { by: { key: WANG, name: '小王' }, at: now(), text: '客户说的原话' } }] })
    assert.ok(!JSON.stringify(known.defect(number) ?? null).includes('客户说的原话'))
    assert.equal(known.defect(number) !== undefined, isOn)
  }
})

test('a comment of the very second in which it was turned on is told, though Feishu has only that second for it; of anything else the time is known (Codex 12 of the review of 订阅)', () => {
  const { known, parts, add, group, li } = telling(async () => {})
  group(li, { what: ['state', 'comment'] })
  add('1000000001', [li])
  const second = now() - (now() % 1_000)
  const { what, everyones, merged, mode } = known.sub(`group of ${li}`)
  known.editSub(`group of ${li}`, { isOn: true, onAt: second + 400, options: { what, everyones, merged, mode }, chat: 'oc_demo' })
  for (const [kind, at] of [['comment', second], ['comment', second - 1_000], ['state', second + 300], ['state', second + 500]]) known.addChange({ id: `${kind} ${at}`, number: '1000000001', line: '1000000001', iterations: [SPRINT], what: kind, at, foundAt: now(), by: { key: WANG, name: '小王' }, waits: [] })
  assert.deepEqual(parts.untoldTo(known.sub(`group of ${li}`)).map((one) => [one.what, one.at - second]), [['comment', 0], ['state', 500]])
})
