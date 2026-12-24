/** Sessions that answer in a group and are not shared: they stay on their owner's computer, and the team server knows only which one it is. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { botTeam, FOR_NOBODY } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
/** 小李 has a session that is only on their computer, and a group. */
async function group(how) {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const bot = await play.bot(li)
  return { li, wang, bot, chat: await bot.group('订单群', [li, wang]), orders: await li.session('订单', { isHere: true, ...how }) }
}
const shared = async (who) => (await who.link.call('GET', '/api/sessions')).length

// Against: a session of 9,314 parts had to be shared first, which took so long that it seemed to be stuck; and then all of the team could read it.
test('a session that is on nobody’s server is connected to a group and answers there: nothing of it is shared, and it stays its owner’s alone', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await bot.connects(chat, orders)
  assert.equal(await bot.answered(bot.asks(wang, chat, '怎么退款')), '「订单」答：怎么退款')
  assert.deepEqual([orders.heard, orders.copies.length, await shared(li), await shared(wang)], [[], 1, 0, 0])
  const [mine, theirs] = [(await bot.place(chat)).answerer, (await bot.place(chat, wang)).answerer]
  assert.deepEqual([mine.title, mine.here, mine.isAway], ['订单', orders.sourceId, false])
  assert.deepEqual([theirs.isHidden, theirs.title, theirs.here, theirs.owner], [true, '', undefined, '小李'], 'whoever is not its owner reads that there is one, and not which')
  const [choice] = await li.link.call('GET', '/api/feishu/bot/choices')
  assert.deepEqual([choice.here, choice.answersIn.name], [orders.sourceId, '订单群'])
})

test('the computer that it is on is off: whoever asks hears so, as with any other', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await bot.connects(chat, orders)
  li.computerGoes()
  await play.soon(async () => (await bot.place(chat)).answerer.isAway)
  const asked = bot.asks(wang, chat, '电脑关着')
  await play.soon(() => bot.says(asked).some((said) => said.includes('小李 的电脑没连上')))
  assert.equal(orders.copies.length, 0)
})

test('it goes to another group as any other does, and leaves the one before', async () => {
  const { li, wang, bot, chat, orders } = await group()
  const other = await bot.group('另一个群', [li, wang])
  await bot.connects(chat, orders)
  await bot.connects(other, orders)
  assert.deepEqual([(await bot.place(chat)).answerer, (await bot.place(other)).answerer.title], [null, '订单'])
})

test('where people write into the session itself, the server has to have it, and says so before anything is done: for a group that may have it do something, for an agent without a copy that only looks, and for a private chat', async () => {
  const { li, bot, chat, orders } = await group()
  const gemini = await li.session('报表', { isHere: true, agent: 'gemini' })
  await assert.rejects(bot.connects(chat, orders, { hands: true }), refused('share_first'))
  await assert.rejects(bot.connects(chat, gemini), refused('share_first'))
  await assert.rejects(bot.privately(li, orders), refused('share_first'))
  assert.equal((await bot.place(chat)).answerer, null)
  await bot.connects(chat, orders)
  await assert.rejects(li.link.call('PATCH', `/api/feishu/bot/places/${(await bot.place(chat)).id}`, { hands: true }), refused('share_first'))
})

// Against: 1 and 3 of the audit of the functions.
test('its owner’s private chat gets a session that nobody else may open, and nobody else can then; in a group that may have it do something the team can, not when that fails, and not any more once it is taken back', async () => {
  const { li, wang, bot, chat, orders } = await group({ access: FOR_NOBODY, isHere: false })
  const isOpen = () => wang.link.call('GET', `/api/sessions/${orders.id}`).then(() => true, () => false)
  await bot.privately(li, orders)
  assert.equal(await bot.answered(bot.asks(li, null, '私聊问的')), '「订单」答：私聊问的')
  assert.equal(await isOpen(), false)
  const { undo } = await bot.connects(chat, orders, { hands: true })
  assert.equal(await isOpen(), true)
  await li.link.call('POST', `/api/feishu/bot/undo/${undo}`)
  assert.equal(await isOpen(), false)
  await play.feishu.enter(chat, play.feishu.person('外面的人', { company: 'tenant-there' }))
  await assert.rejects(bot.connects(chat, orders, { hands: true }), refused('external'))
  assert.equal(await isOpen(), false)
})

test('it is shared later, for another reason: it goes on answering there as the same one, with what was asked before', async () => {
  const { li, wang, bot, chat, orders } = await group({ access: FOR_NOBODY })
  await bot.connects(chat, orders)
  const first = bot.asks(wang, chat, '第一句')
  await bot.answered(first)
  await orders.upload()
  await play.soon(async () => (await bot.place(chat)).answerer.key === orders.id)
  await bot.answered(bot.asks(wang, chat, '第二句', { thread: bot.answerTo(first).thread }))
  assert.deepEqual(orders.copies.at(-1).recent.map(({ words }) => words), ['第一句'])
  assert.equal((await bot.place(chat)).answerer.here, undefined)
  await assert.rejects(wang.link.call('GET', `/api/sessions/${orders.id}`), 'and it is for nobody else still')
})

test('it is shared with others than before, and nobody at last: a group that only reads what a copy answers is answered all the same', async () => {
  const { wang, bot, chat, orders } = await group({ isHere: false })
  await bot.connects(chat, orders)
  await orders.share({ visibility: 'people' })
  assert.equal(await bot.answered(bot.asks(wang, chat, '收回以后问的')), '「订单」答：收回以后问的')
})

test('before it is connected, its owner alone hears whether a copy of it can look things up; nobody knows while the computer is off', async () => {
  const { li, wang, orders } = await group()
  const reach = (who, host = li.hostId) => who.link.call('POST', '/api/feishu/bot/reach', { local: { host, session: orders.sourceId, title: '订单' } })
  orders.reads = false
  assert.deepEqual(await reach(li), { reads: false })
  await assert.rejects(reach(wang), refused('forbidden'))
  li.computerGoes()
  await play.soon(async () => (await reach(li)).reads === null)
})

test('nobody can connect a session of somebody else’s computer', async () => {
  const { li, wang, bot, chat, orders } = await group()
  await assert.rejects(bot.ties(chat, { local: { host: li.hostId, session: orders.sourceId, title: '订单' } }, wang), refused('forbidden'))
})

test('somebody from outside the team is answered from it as well, by a copy', async () => {
  const { li, bot, orders } = await group()
  const guest = play.feishu.person('小陈')
  const asked = bot.asks(guest, null, '我是新来的')
  await bot.lets(li, asked, 'always', orders)
  assert.equal(await bot.answered(asked), '「订单」答：我是新来的')
  assert.equal(await bot.answered(bot.asks(guest, null, '再问一句')), '「订单」答：再问一句')
  assert.deepEqual([orders.heard, await shared(li)], [[], 0])
})
