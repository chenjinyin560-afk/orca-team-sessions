/** A bot whose maker has chosen once who answers for it: in every group, and in everybody's private chat with it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const says = (bot, asked, words) => play.soon(() => bot.says(asked).some((said) => said.includes(words)))

/** 小李 has a bot that answers from a session of theirs, which is only on their computer. */
async function bound(how) {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { isHere: true, ...how })
  const bot = await play.bot(li)
  await bot.binds(orders)
  return { li, wang, orders, bot }
}

// Against: “anybody can bind a bot of theirs to any session on their computer”, where each group had to be connected one by one.
test('it is chosen once: every group that the bot is in or comes into is answered by it, says so when it comes, and is a line that follows the bot', async () => {
  const { li, wang, orders, bot } = await bound()
  const [first, second] = [await bot.group('订单群', [li, wang]), await bot.group('退款群', [li, wang])]
  assert.deepEqual(await Promise.all([bot.answered(bot.asks(wang, first, '第一个群')), bot.answered(bot.asks(wang, second, '第二个群'))]), ['「订单」答：第一个群', '「订单」答：第二个群'])
  await play.soon(() => play.feishu.messagesIn(second).some((said) => said.includes('@我 就能问')))
  const { follows, answerer, hands } = await bot.place(first)
  assert.deepEqual([follows, answerer.here, hands, orders.heard], [true, orders.sourceId, false, []])
  assert.equal((await wang.link.call('GET', '/api/sessions')).length, 0, 'nobody else can open the session for that')
})

// Against: “whoever writes to your bot in private had to be let in for that already: it can answer them”.
test('whoever writes to it in private is answered, in the team or not, and nobody is asked; each of them is answered with what they asked themselves alone', async () => {
  const { li, wang, orders, bot } = await bound()
  const guest = play.feishu.person('小陈')
  assert.equal(await bot.answered(bot.asks(wang, null, '小王问的')), '「订单」答：小王问的')
  assert.equal(await bot.answered(bot.asks(guest, null, '小陈问的')), '「订单」答：小陈问的')
  await bot.answered(bot.asks(guest, null, '小陈再问'))
  assert.deepEqual(orders.copies.at(-1).recent.map(({ words }) => words), ['小陈问的'], 'nothing of what somebody else asked')
  assert.deepEqual([(await bot.page(li)).waiting, orders.heard], [[], []])
})

test('one group and the private chat of one person get another session: these alone, whatever is chosen for the bot after; and they can follow it again', async () => {
  const { li, wang, bot } = await bound()
  const [group, other] = [await bot.group('订单群', [li, wang]), await bot.group('退款群', [li, wang])]
  await bot.answered(bot.asks(wang, null, '你好'))
  const refunds = await li.session('退款', { isHere: true })
  await bot.connects(group, refunds)
  await bot.privately(wang, refunds)
  const his = (await bot.page(li)).people.find(({ who }) => who.name === '小王')
  await bot.binds(await li.session('搜索', { isHere: true }))
  assert.deepEqual([await bot.answered(bot.asks(wang, group, '群里')), await bot.answered(bot.asks(wang, null, '私聊')), await bot.answered(bot.asks(wang, other, '别的群'))], ['「退款」答：群里', '「退款」答：私聊', '「搜索」答：别的群'])
  await li.link.call('DELETE', `/api/feishu/bot/places/${his.id}/tie`)
  assert.equal(await bot.answered(bot.asks(wang, null, '又跟着')), '「搜索」答：又跟着')
})

// Against: that what was said there stays behind when nobody answers there any more.
test('its maker disconnects one group, and then the whole bot: what was asked and answered there goes with it, and only there; not as long as that can be taken back', async () => {
  const { li, wang, bot } = await bound()
  const [group, other] = [await bot.group('订单群', [li, wang]), await bot.group('退款群', [li, wang])]
  await bot.connects(group, await li.session('退款', { isHere: true }))
  for (const [chat, words] of [[group, '单独接的'], [other, '跟着的']]) await bot.answered(bot.asks(wang, chat, words))
  const log = async () => (await bot.page()).log.map(({ words }) => words)
  const { id } = await bot.place(group)
  await li.link.call('DELETE', `/api/feishu/bot/places/${id}/tie`)
  assert.equal((await log()).length, 2, 'the bot answers there still')
  const { undo } = await li.link.call('DELETE', `/api/feishu/bot/one/${bot.id}/bound`)
  pass(9 * 60_000)
  await play.never(async () => (await log()).length < 2, 5)
  await li.link.call('POST', `/api/feishu/bot/undo/${undo}`)
  pass(20 * 60_000)
  await play.never(async () => (await log()).length < 2, 5)
  await li.link.call('DELETE', `/api/feishu/bot/one/${bot.id}/bound`)
  pass(11 * 60_000)
  await play.soon(async () => (await log()).length === 0)
})

test('another session is chosen while a question is worked on: that one is not answered by the old one any more, and says so', async () => {
  const { li, wang, orders, bot } = await bound()
  const group = await bot.group('订单群', [li, wang])
  orders.holds()
  const asked = bot.asks(wang, group, '换之前问的')
  await play.soon(() => orders.copies.length === 1)
  await bot.binds(await li.session('搜索', { isHere: true }))
  orders.goesOn()
  await says(bot, asked, '已经不由刚才那个会话来答了')
  await play.never(() => bot.answers(asked).length > 0, 10)
})

test('its maker alone says who answers in a group or in somebody’s private chat, and lets nobody else’s session answer there', async () => {
  const { li, wang, bot } = await bound()
  const group = await bot.group('订单群', [li, wang])
  await bot.answered(bot.asks(wang, null, '你好'))
  const [his, hers] = [await wang.session('小王的'), await li.session('小李的')]
  const [chat, own] = [await bot.place(group), (await bot.page(li)).people.find(({ who }) => who.id === wang.id)]
  for (const { id } of [chat, own]) {
    await assert.rejects(wang.link.call('POST', `/api/feishu/bot/places/${id}/tie`, { session: his.id }), refused('not_found'))
    await assert.rejects(li.link.call('POST', `/api/feishu/bot/places/${id}/tie`, { session: his.id }), refused('forbidden'))
    await li.link.call('POST', `/api/feishu/bot/places/${id}/tie`, { session: hers.id })
  }
  await assert.rejects(wang.link.call('POST', `/api/feishu/bot/one/${bot.id}/own/tie`, { session: his.id }), refused('not_found'))
})

test('its maker alone chooses, and a session of theirs alone; what they chose can be taken back', async () => {
  const { li, wang, orders, bot } = await bound()
  const his = await wang.session('小王的', { isHere: true })
  await assert.rejects(bot.binds(his, wang), refused('not_found'))
  await assert.rejects(li.link.call('PUT', `/api/feishu/bot/one/${bot.id}/bound`, { session: (await wang.session('小王共享的')).id }), refused('forbidden'))
  await assert.rejects(li.link.call('PUT', `/api/feishu/bot/one/${bot.id}/bound`, { session: 'new' }), refused('only_answers'))
  const { undo } = await bot.binds(await li.session('搜索', { isHere: true }))
  await li.link.call('POST', `/api/feishu/bot/undo/${undo}`)
  assert.equal((await bot.page(li)).bound.here, orders.sourceId)
  assert.deepEqual(await li.link.call('GET', '/api/feishu/bot/bound'), [{ sourceId: orders.sourceId, hostId: li.hostId, bot: { id: bot.id, name: bot.name } }])
  assert.deepEqual(await wang.link.call('GET', '/api/feishu/bot/bound'), [])
})

test('nothing keeps this kind of agent from doing more than answering: its owner is answered, everybody else is told that they are not, and the owner hears nothing of it', async () => {
  const { li, wang, orders, bot } = await bound({ agent: 'gemini' })
  await bot.answered(bot.asks(li, null, '主人问的'))
  const asked = bot.asks(wang, null, '别人问的')
  await says(bot, asked, '我现在只答主人允许的人')
  assert.deepEqual([(await bot.page(li)).waiting, orders.heard.length], [[], 1])
})

// Against: “@我 就能问” and “别人问，我只回答”, in a group in which the others got no answer.
test('25 号：nor is anything else said to its groups: they read whom it answers as it comes, and when somebody is named or taken back; and somebody outside the team can be let in, in private', async () => {
  const { li, wang, bot, orders } = await bound({ agent: 'gemini' })
  const chat = await bot.group('订单群', [li, wang])
  const hears = (words) => play.soon(() => play.feishu.messagesIn(chat).some((said) => said.includes(words)))
  const patch = ({ id }, what) => li.link.call('PATCH', `/api/feishu/bot/places/${id}`, what)
  await hears('来答。只答 小李 和他点名的人。')
  const place = await bot.place(chat)
  const his = (await li.link.call('GET', `/api/feishu/bot/places/${place.id}/people`)).find(({ name }) => name === '小王')
  await patch(place, { actor: { ...his, isNamed: true } })
  await hears('现在能问我的：小李、小王。')
  assert.equal(await bot.answered(bot.asks(wang, chat, '点了名的问')), '「订单」答：点了名的问')
  await patch(place, { actor: { ...his, isNamed: false } })
  await hears('现在能问我的：小李。')
  await says(bot, bot.asks(wang, chat, '又不能问了'), '我现在只答主人允许的人')
  assert.ok(!play.feishu.messagesIn(chat).some((said) => /就能问|我只回答/.test(said)))

  const guest = play.feishu.person('小陈')
  await says(bot, bot.asks(guest, null, '团队外的人问'), '我现在只答主人允许的人')
  const own = (await bot.page(li)).people.find(({ who }) => who.id === null)
  await patch(own, { canAct: true })
  await play.soon(() => play.feishu.messagesIn(play.feishu.privateChat(bot.app, guest)).some((said) => said.includes('现在你可以问我了')))
  assert.equal(await bot.answered(bot.asks(guest, null, '现在能问了')), '「订单」答：现在能问了')
  assert.equal(orders.heard.length, 2)
})

test('somebody else says 换会话 or 新会话 to it: that is a question like any other; and a bot without a session says so, and keeps nothing for its owner', async () => {
  const { li, wang, bot } = await bound()
  assert.equal(await bot.answered(bot.asks(wang, null, '换会话')), '「订单」答：换会话')
  assert.equal(await bot.answered(bot.asks(wang, null, '新会话 从头来')), '「订单」答：新会话 从头来')
  const bare = await play.bot(li, '还没绑的')
  const asked = bare.asks(wang, null, '有人吗')
  await says(bare, asked, '我还没有接上会话')
  assert.deepEqual((await bare.page(li)).waiting, [])
})

test('its owner writes to it in private: that goes into the session itself, where this server has it; a colleague who may write into that session elsewhere is answered by a copy', async () => {
  const { li, wang, orders, bot } = await bound({ isHere: false })
  await orders.share(mayWrite(wang))
  assert.equal(await bot.answered(bot.asks(li, null, '接着改')), '「订单」答：接着改')
  assert.equal(await bot.answered(bot.asks(wang, null, '改一下')), '「订单」答：改一下')
  assert.deepEqual([orders.heard, orders.copies.length], [['【小李】接着改'], 1])
})
