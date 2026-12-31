/**
 * Between a question and its answer a lot can change. What may not be answered there any more is not: it says so once, with
 * nothing of the session in it, and what was on its way already is held back at the last moment.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { pass } from '../clock.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const TEN_MINUTES = 10 * 60_000

async function group({ hands = true, style, reply } = {}) {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  const chat = await bot.group('订单群', [li, wang], { session: orders, hands, ...(style && { style }), ...(reply && { reply }) })
  return { li, wang, orders, bot, chat, stranger: play.feishu.person('外面的人', { company: 'tenant-there' }) }
}
const inChat = (chat, words) => play.feishu.messagesIn(chat).filter((said) => said.includes(words)).length
const isReply = ({ method, path, body }) => method === 'POST' && /\/reply$/.test(path) && body.content.includes('答：')

/** What happens in the middle, and what is said about it where it was asked. That its owner shares the session then, or stops sharing it, is nothing of that kind: see feishu-bot-just-shared.test.mjs. */
const CHANGES = {
  '断开': [async ({ li, bot, chat }) => li.link.call('DELETE', `/api/feishu/bot/places/${(await bot.place(chat)).id}/tie`), '已经不由刚才那个会话来答了'],
  '换成另一个会话': [async ({ li, bot, chat }) => bot.connects(chat, await li.session('退款'), { by: li, hands: true }), '已经不由刚才那个会话来答了'],
  '停一下机器人': [({ li, bot }) => li.link.call('PATCH', `/api/feishu/bot/one/${bot.id}`, { isOn: false }), '停下了']
}

for (const [what, [change, says]] of Object.entries(CHANGES)) {
  // Against: 4, 5 and 6 of the first review.
  test(`${what}, while one question is at work and another one waits behind it: neither is answered, and the group hears so once, with nothing of the session`, async () => {
    const all = await group()
    const { wang, bot, chat, orders } = all
    orders.holds()
    const [one, two] = [bot.asks(wang, chat, '第一句'), bot.asks(wang, chat, '第二句')]
    await play.soon(() => orders.heard.length === 1 && bot.says(two).length > 0)
    const before = play.feishu.messagesIn(chat).length
    await change(all)
    await play.soon(() => bot.says(one).some((said) => said.includes(says)) || bot.says(two).some((said) => said.includes(says)))
    orders.goesOn()
    await play.never(() => bot.answers(one).length + bot.answers(two).length > 0)
    assert.equal(orders.heard.length, 1, 'the one that waited never got into the session')
    assert.ok(!play.feishu.messagesIn(chat).slice(before).some((said) => said.includes('订单')), 'nothing names the session')
    assert.equal(play.feishu.messagesIn(chat).slice(before).filter((said) => said.includes(says)).length, 1, 'one sentence for both')
  })

  // Against: 2 of the last review.
  test(`${what}, while the answer stands in line behind another message: it is held back`, async () => {
    const all = await group({ hands: false })
    const { wang, bot, chat } = all
    // Something else that the bot says there is on its way, and the answer waits behind that.
    const before = play.feishu.hold(({ method, path }) => method === 'POST' && /\/reply$/.test(path))
    const first = bot.asks(wang, chat, '在前面的')
    await before.reached
    const second = bot.asks(wang, chat, '在后面的')
    await play.soon(async () => (await bot.page()).log.find(({ words }) => words === '在后面的')?.how === 'unsent')
    await change(all)
    before.release()
    await play.soon(() => bot.says(second).length > 0)
    await play.never(() => bot.answers(second).length > 0)
    assert.ok(bot.answers(first).length <= 1)
  })
}

// Against: 2 of the last review.
test('Feishu is too busy for the answer, and before it is tried again somebody else answers there: it does not go out the second time either', async () => {
  const { li, wang, bot, chat } = await group({ hands: false })
  play.feishu.refuseNext(isReply, { code: 99991400, message: 'request trigger frequency limit', wait: 1 })
  const asked = bot.asks(wang, chat, '限流的那句')
  await play.soon(() => play.feishu.asked.some(isReply))
  await li.link.call('DELETE', `/api/feishu/bot/places/${(await bot.place(chat)).id}/tie`)
  await play.never(() => bot.answers(asked).length > 0, 60)
})

// Against: 6 of the first review.
test('a card that grows does not grow any more once the group is somebody else’s to answer', async () => {
  const { li, wang, bot, chat, orders } = await group({ style: 'stream' })
  orders.holds()
  const asked = bot.asks(wang, chat, '一段一段长出来的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('正在')))
  await bot.connects(chat, await li.session('退款'), { by: li, hands: true })
  await play.soon(() => bot.says(asked).some((said) => said.includes('这一句作废')))
  orders.goesOn()
  await play.never(() => bot.answers(asked).length > 0)
})

// Against: that a bot is of no use where Feishu does not answer; its panel says that nobody knows who is there.
test('Feishu does not say who is in a group: it is answered there all the same, and can be connected', async () => {
  const { li, wang, bot, chat, orders } = await group({ hands: false })
  play.feishu.refuseNext(({ path }) => path.endsWith(`/chats/${chat.id}`), { code: 232034, times: 1_000 })
  pass(2 * 60_000)
  assert.equal(await bot.answered(bot.asks(wang, chat, '问不到群里有谁')), '「订单」答：问不到群里有谁')
  await play.soon(async () => (await bot.place(chat)).isExternal === null)
  await bot.connects(chat, await li.session('退款'))
  assert.equal(await bot.answered(bot.asks(wang, chat, '接上以后')), '「退款」答：接上以后')
  assert.equal(orders.copies.length, 1)
})

// Against: “the owner of the bot decides that”, where a group was cut off as soon as somebody from outside came.
test('somebody from outside comes into a group where it answers: it goes on, for them as well, and says so to its owner, who can stop it there and have it go on', async () => {
  const { li, wang, bot, chat, stranger, orders } = await group({ hands: false })
  const set = async (outsideOk) => li.link.call('PATCH', `/api/feishu/bot/places/${(await bot.place(chat)).id}`, { outsideOk })
  await play.feishu.enter(chat, stranger, { isTold: false })
  pass(61_000)
  assert.deepEqual(await Promise.all([bot.asks(wang, chat, '同事问的'), bot.asks(stranger, chat, '外面的人问的')].map(bot.answered)), ['「订单」答：同事问的', '「订单」答：外面的人问的'])
  const { isExternal, waitsForOk } = await bot.place(chat)
  assert.deepEqual([isExternal, waitsForOk], [true, false])
  await set(false)
  const asked = bot.asks(wang, chat, '停了以后')
  await play.soon(() => bot.says(asked).some((said) => said.includes('要我的主人在 Orca 里点一下“仍然接”')))
  await set(true)
  assert.equal(await bot.answered(bot.asks(wang, chat, '又接上了')), '「订单」答：又接上了')
  assert.equal(orders.copies.length, 3)
})

// Against: that somebody from another company has the agent write code.
test('somebody from outside cannot be named, and is none of “everybody in the group”: a copy answers them, whatever is sent to the server', async () => {
  const { li, wang, bot, chat, stranger, orders } = await group()
  await play.feishu.enter(chat, stranger)
  assert.equal(await bot.answered(bot.asks(stranger, chat, '外面的人要改')), '「订单」答：外面的人要改')
  const { id } = await bot.place(chat)
  const people = await li.link.call('GET', `/api/feishu/bot/places/${id}/people`)
  assert.deepEqual(people.map(({ name, isOutside }) => [name, isOutside]).toSorted(), [['外面的人', true], ['小李', false], ['小王', false]].toSorted())
  await li.link.call('PATCH', `/api/feishu/bot/places/${id}`, { canAct: true, actAll: false })
  for (const one of people) await li.link.call('PATCH', `/api/feishu/bot/places/${id}`, { actor: { ...one, isNamed: true } })
  await bot.answered(bot.asks(stranger, chat, '点了名也不行'))
  assert.equal(await bot.answered(bot.asks(wang, chat, '同事可以')), '「订单」答：同事可以')
  assert.deepEqual([orders.heard, orders.copies.length], [['【小王】同事可以'], 2])
})

// Against: 5 of the first review; and that nobody asked its owner.
test('a bot that answers everywhere comes into a group with people from outside: it does not answer there before its owner says so; to connect a session to it says that as well', async () => {
  const { li, wang, bot, stranger } = await group({ hands: false })
  await bot.binds(await li.session('退款'))
  const chat = play.feishu.group('有外人的群', [li.person, wang.person, stranger])
  await play.feishu.addBot(chat, bot.app)
  await play.soon(async () => (await bot.place(chat))?.waitsForOk)
  const asked = bot.asks(wang, chat, '主人还没说')
  await play.soon(() => bot.says(asked).some((said) => said.includes('公司外面的人')))
  await play.never(() => play.feishu.messagesIn(chat).some((said) => said.includes('@我 就能问')), 10)
  await bot.connects(chat, await li.session('搜索'))
  assert.equal(await bot.answered(bot.asks(stranger, chat, '接上以后')), '「搜索」答：接上以后')
})

/** Somebody's address in Feishu is another one from now on, and leads to another person there. */
async function changesAccount(wang, bot) {
  const other = play.feishu.person('小王的另一个号', { email: 'other@example.com' })
  await wang.link.call('PUT', '/api/feishu/bot/me/email', { email: 'other@example.com' })
  await play.soon(() => play.feishu.messagesIn(play.feishu.privateChat(bot.app, other)).some((said) => said.includes('已经连到')))
}

for (const [what, change] of [['signs out', (wang) => wang.signsOut()], ['signs in with another account', changesAccount]]) {
  // Against: 3 of the last review.
  test(`somebody ${what} while their private question is worked on: the answer does not go to the chat of before`, async () => {
    const { wang, bot, orders } = await group()
    await bot.privately(wang, orders)
    orders.holds()
    const asked = bot.asks(wang, null, '私下问的')
    await play.soon(() => orders.copies.length === 1)
    await change(wang, bot)
    await play.soon(() => bot.says(asked).some((said) => said.includes('你退出了登录')))
    orders.goesOn()
    await play.never(() => bot.answers(asked).length > 0)
  })
}

// Against: 4 of the last review.
test('that a group may have something done is turned off while a question waits for its owner to go on: it is answered by a copy, and the session gets nothing', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await orders.stops()
  const asked = bot.asks(wang, chat, '把这个改一改以前问的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('他点“继续”以后才轮到')))
  await li.link.call('PATCH', `/api/feishu/bot/places/${(await bot.place(chat)).id}`, { hands: false })
  await orders.continues()
  assert.equal(await bot.answered(asked), '「订单」答：把这个改一改以前问的')
  assert.deepEqual([orders.heard, orders.copies.length], [[], 1])
})

// Against: that a question taken out of the queue is told of.
test('its owner takes a question out of the queue: whoever asked hears so within moments', async () => {
  const { wang, bot, chat, orders } = await group()
  orders.holds()
  orders.ownerSays('主人在做的事')
  const asked = bot.asks(wang, chat, '会被撤回的')
  await play.soon(() => orders.cards.length === 1)
  await play.soon(() => bot.says(asked).some((said) => said.includes('正在做别的')))
  await orders.withdraws(orders.cards[0].id)
  await play.soon(() => bot.says(asked).some((said) => said.includes('主人撤回了这句')))
  orders.goesOn()
  await play.never(() => bot.answers(asked).length > 0)
})

// Against: 7 of the last review.
test('a question went on from this server into Orca’s queue, the server starts anew, and it is answered much later: the answer still finds its way', async () => {
  const { wang, bot, chat, orders } = await group()
  await orders.stops()
  const asked = bot.asks(wang, chat, '停下以后问的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('他点“继续”以后才轮到')))
  orders.holds()
  orders.queues('主人自己先说的')
  await orders.continues()
  await play.soon(() => orders.cards.some(({ text }) => text.includes('停下以后问的')))
  await play.never(() => false, 5) // its computer says where it is a moment later
  await play.startsAnew()
  pass(3 * TEN_MINUTES)
  orders.goesOn()
  assert.equal(await bot.answered(asked), '「订单」答：停下以后问的')
})

// Against: 7 of the last review.
test('a question that waited on this server itself is gone after a new start: whoever asked hears that nobody knows, and does not wait for ever', async () => {
  const { wang, bot, chat, orders } = await group()
  await orders.stops()
  const asked = bot.asks(wang, chat, '还在服务器上等的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('他点“继续”以后才轮到')))
  await play.startsAnew()
  await play.soon(() => bot.says(asked).some((said) => said.includes('不确定送到没有')))
})

// Guards: the fourth round of exploring (12-25).
test('2 号: what 小王 asks in a group gets to the terminal right when the agent asks 小李 something, and is gone: 小王 reads that it did not get in, presses 重试, and it is answered', async () => {
  const { wang, bot, chat, orders } = await group()
  const { takes } = orders
  orders.takes = () => { throw Object.assign(new Error('Claude 没有收到这句话，多半是它正好停下来问主人'), { code: 'lost' }) }
  const asked = bot.asks(wang, chat, '正好撞上的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('没有送进去：Claude 没有收到这句话，多半是它正好停下来问 小李')))
  orders.takes = takes
  await bot.presses(wang, asked, '重试')
  assert.equal(await bot.answered(asked), '「订单」答：正好撞上的')
  assert.equal(orders.heard.length, 1)
})

test('小王 asks in a group, and the computer of 小李 cannot say whether that got into the session: 小王 reads that nobody knows, and not that it did not get there; sent once more it goes in', async () => {
  const { wang, bot, chat, orders } = await group()
  const { takes } = orders
  orders.takes = () => { throw Object.assign(new Error('打到一半断了'), { code: 'unsure' }) }
  const asked = bot.asks(wang, chat, '说不准的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('不确定送到没有。再发一次的话，要是上一句其实进去了，AI 会听到两遍。')))
  assert.ok(!bot.says(asked).some((said) => said.includes('没有送进去')), bot.says(asked).join(' | '))
  assert.equal((await bot.page()).log.find(({ words }) => words === asked.words).how, 'unsure')
  orders.takes = takes
  await bot.presses(wang, asked, '再发一次')
  assert.equal(await bot.answered(asked), '「订单」答：说不准的')
})

// Against: what the first hand-over says is to be tested.
test('the agent wants its owner to decide something: the question does not get in, and it says whom to ask', async () => {
  const { wang, bot, chat, orders } = await group()
  await orders.waitsForOwner('rm -r build')
  const asked = bot.asks(wang, chat, '正等着主人的时候问的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('在等他本人确认一步操作')))
  assert.equal(orders.heard.length, 0)
})

// Against: 1 of the last review.
test('for one question of a group its owner chooses another session of theirs: a copy answers, whoever may see it, and it stays with them', async () => {
  const { li, wang, bot, chat, orders } = await group({ hands: false })
  li.computerGoes()
  await play.soon(async () => !(await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  const asked = bot.asks(wang, chat, '电脑关着的时候问的')
  const { id } = await play.soon(async () => (await bot.page(li)).log.find(({ how, words }) => how === 'off' && words === asked.words))
  await li.computerComes()
  const own = await li.session('只有我能看的', { isHere: true })
  await li.link.call('POST', `/api/feishu/bot/asks/${id}/again`, { local: { host: li.hostId, session: own.sourceId } })
  assert.equal(await bot.answered(asked), '「只有我能看的」答：电脑关着的时候问的')
  assert.deepEqual([own.heard.length, own.copies.length], [0, 1])
  for (const who of [li, wang]) assert.ok(!(await who.link.call('GET', '/api/sessions')).some(({ title }) => title === own.title), 'and it is not on the server for that')
  assert.equal(await bot.answered(bot.asks(wang, chat, '下一句')), '「订单」答：下一句', 'whoever answers in the group stays the same')
  assert.equal(orders.copies.length, 1)
})
