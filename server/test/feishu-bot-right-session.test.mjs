/**
 * What matters most: each question goes into the session that answers there, and each answer comes back under its own
 * question, out of that session, and nowhere else. Whatever happens meanwhile.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)

/** 小李 has two sessions, each answering in a group of its own. 小王 asks in one, 小周 in the other one, and 小赵 in private, where 订单 answers as well. */
async function twoGroups({ hands = false } = {}) {
  const [li, wang, zhou, zhao] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周'), await play.colleague('小赵')]
  const access = { visibility: 'team', role: 'view', ...mayWrite(wang, zhou, zhao) }
  const [orders, login] = [await li.session('订单', { access }), await li.session('登录', { access })]
  const bot = await play.bot(li)
  const [first, second] = [await bot.group('订单群', [li, wang], { session: orders, hands }), await bot.group('登录群', [li, zhou], { session: login, hands })]
  await bot.privately(zhao, orders) // whom a copy answers, whatever the group may do
  return { li, wang, zhou, zhao, orders, login, bot, first, second }
}

/** Everybody asks three things, one right after the other, all at the same time. @returns what was asked, with where the answer has to be from */
function allAsk({ bot, wang, zhou, zhao, first, second }) {
  return [1, 2, 3].flatMap((nth) => [
    { asked: bot.asks(wang, first, `小王问的第 ${nth} 句`), from: '订单', words: `小王问的第 ${nth} 句` },
    { asked: bot.asks(zhou, second, `小周问的第 ${nth} 句`), from: '登录', words: `小周问的第 ${nth} 句` },
    { asked: bot.asks(zhao, null, `小赵问的第 ${nth} 句`), from: '订单', words: `小赵问的第 ${nth} 句` }
  ])
}

/** Each has its own answer under it, once; and nothing of anybody else's stands in that chat. */
async function eachHasItsOwn(bot, all) {
  for (const { asked, from, words } of all) assert.equal(await bot.answered(asked), `「${from}」答：${words}`)
  for (const { asked, from, words } of all) {
    assert.deepEqual(bot.answers(asked), [`「${from}」答：${words}`], 'once, however long one waits')
    const others = all.filter((other) => other.asked.chat !== asked.chat).map((other) => other.words)
    for (const other of others) assert.ok(!play.feishu.messagesIn(asked.chat).some((said) => said.includes(other)), `${other} was asked somewhere else`)
  }
}

for (const [how, hands] of [['only answers', false], ['may do something', true]]) {
  // Against: that messages go into the right session; 7 of the first review.
  test(`two groups, two sessions, three people who ask three things each in the same minute, where the agent ${how}: every answer is under its own question, and from the right session`, async () => {
    const all = await twoGroups({ hands })
    await eachHasItsOwn(all.bot, allAsk(all))
    const told = (session) => session.heard.map((words) => words.replace(/^【[^】]*】/, '').split('\n')[0]).toSorted()
    // Whoever asks in private is answered by a copy in both, of which the session notices nothing.
    if (hands) assert.deepEqual([told(all.login), told(all.orders), all.orders.copies.length], [['小周问的第 1 句', '小周问的第 2 句', '小周问的第 3 句'], ['小王问的第 1 句', '小王问的第 2 句', '小王问的第 3 句'], 3])
    else assert.deepEqual([told(all.login), told(all.orders), all.login.copies.length, all.orders.copies.length], [[], [], 3, 6])
  })
}

// Against: 7 of the first review.
test('three questions of three people in one group, at once: one after the other goes into the session, and each has its own answer', async () => {
  const { li, wang, zhou, bot, first, orders } = await twoGroups({ hands: true })
  first.people.add(zhou.person)
  const all = [[li, '主人问的'], [wang, '小王问的'], [zhou, '小周问的']].map(([who, words]) => ({ asked: bot.asks(who, first, words), from: '订单', words }))
  await eachHasItsOwn(bot, all)
  assert.equal(orders.cards.length, 0)
  assert.equal(orders.heard.length, 3, 'never two of them at the same time in its queue')
})

// Against: 4 of the first review.
test('another session is connected in the middle: what was asked of the one before is not answered there any more, it says so once, and the next question goes to the new one', async () => {
  const { li, wang, bot, first, orders } = await twoGroups({ hands: true })
  const other = await li.session('退款')
  orders.holds()
  const [one, two] = [bot.asks(wang, first, '换以前的第一句'), bot.asks(wang, first, '换以前的第二句')]
  await play.soon(() => orders.heard.length === 1)
  await bot.connects(first, other, { by: li, hands: true })
  await play.soon(() => play.feishu.messagesIn(first).some((said) => said.includes('已经不由刚才那个会话来答了')))
  orders.goesOn()
  const three = bot.asks(wang, first, '换以后的')
  assert.equal(await bot.answered(three), '「退款」答：换以后的')
  await play.never(() => bot.answers(one).length + bot.answers(two).length > 0)
  assert.equal(play.feishu.messagesIn(first).filter((said) => said.includes('已经不由刚才那个会话来答了')).length, 1, 'said once for both')
  assert.ok(!play.feishu.messagesIn(first).some((said) => said.includes('「订单」答')), 'nothing of what the first one answered got there')
})

// Against: that messages go into the right session.
test('/clear in the middle: what the session was at has no answer, and that is said; the next question goes into the session that was connected, not into the one that the chat has now', async () => {
  const { li, wang, bot, first, orders } = await twoGroups({ hands: true })
  orders.holds()
  const one = bot.asks(wang, first, '清掉以前的')
  await play.soon(() => orders.heard.length === 1)
  const fresh = await li.session('清掉以后的新会话')
  await orders.clears()
  orders.goesOn()
  await play.soon(() => bot.says(one).some((said) => said.includes('停在半路，没有答完')))
  const two = bot.asks(wang, first, '清掉以后的')
  assert.equal(await bot.answered(two), '「订单」答：清掉以后的')
  assert.deepEqual([bot.answers(one), fresh.heard], [[], []])
})

// Against: that messages go into the right session.
test('its owner speaks with the session at the same time: what they say and what they are told is not in the group', async () => {
  const { wang, bot, first, orders } = await twoGroups({ hands: true })
  orders.ownerSays('主人自己的事，第一句')
  const one = bot.asks(wang, first, '群里问的第一句')
  await play.soon(() => orders.heard.length === 2)
  orders.ownerSays('主人自己的事，第二句')
  const two = bot.asks(wang, first, '群里问的第二句')
  assert.deepEqual([await bot.answered(one), await bot.answered(two)], ['「订单」答：群里问的第一句', '「订单」答：群里问的第二句'])
  await play.never(() => play.feishu.messagesIn(first).some((said) => said.includes('主人自己的事')))
})

// Against: 7 of the first review.
test('its owner says something before the agent has answered the group: that is one answer for both, and the group does not get it', async () => {
  const { wang, bot, first, orders } = await twoGroups({ hands: true })
  orders.holds()
  const one = bot.asks(wang, first, '群里问的')
  await play.soon(() => orders.heard.length === 1)
  await orders.alsoSays('主人插的一句')
  orders.goesOn()
  await play.soon(() => bot.says(one).some((said) => said.includes('接着说了别的')))
  assert.deepEqual(bot.answers(one), [])
})

// Against: that messages go into the right session.
test('a group gets another name, and two groups have the same one: neither changes who answers where', async () => {
  const all = await twoGroups()
  await play.feishu.rename(all.second, '订单群')
  await play.soon(async () => (await all.bot.place(all.second)).name === '订单群')
  const [one, two] = [all.bot.asks(all.wang, all.first, '同名的第一个群'), all.bot.asks(all.zhou, all.second, '同名的第二个群')]
  assert.deepEqual([await all.bot.answered(one), await all.bot.answered(two)], ['「订单」答：同名的第一个群', '「登录」答：同名的第二个群'])
  await play.feishu.rename(all.first, '改过的名字')
  assert.equal(await all.bot.answered(all.bot.asks(all.wang, all.first, '改名以后')), '「订单」答：改名以后')
})

// Against: 14 of the first review.
test('Feishu tells of the same message twice, as another event: it is asked once and answered once', async () => {
  const all = await twoGroups({ hands: true })
  const [one, two] = [all.bot.asks(all.wang, all.first, '推了两遍的', { times: 2 }), all.bot.asks(all.zhao, null, '私聊也推了两遍', { times: 2 })]
  await eachHasItsOwn(all.bot, [{ asked: one, from: '订单', words: '推了两遍的' }, { asked: two, from: '订单', words: '私聊也推了两遍' }])
  await play.never(() => all.orders.heard.length > 2)
})

// Against: that messages go into the right session.
test('two bots in one group: each answers only what is asked of it, and one message to both has an answer of each', async () => {
  const { li, wang, first, bot } = await twoGroups()
  const [search, other] = [await li.session('搜索'), await play.bot(li, '另一个')]
  await play.feishu.addBot(first, other.app)
  await play.soon(async () => (await other.place(first))?.isExternal === false)
  await other.connects(first, search)
  const both = play.feishu.say(wang.person, first, '两个都叫', { calls: [bot.app, other.app] })
  const one = play.feishu.say(wang.person, first, '只叫一个', { calls: [other.app] })
  assert.deepEqual([await bot.answered(both), await other.answered(both), await other.answered(one)], ['「订单」答：@ 另一个 两个都叫', '「搜索」答：@ 小助手 两个都叫', '「搜索」答：只叫一个'], 'the name of the other one is only a word')
  await play.never(() => bot.says(one).length > 0)
})

// Against: 11 of the first review, and what the first hand-over says is to be tested.
test('its owner quotes an answer in their private chat: it leads back to the session that gave it, for that one question; what a colleague quotes goes to whoever answers them now', async () => {
  const { li, zhao, bot, orders, login } = await twoGroups()
  await bot.privately(li, orders)
  const [one, his] = [bot.asks(li, null, '先问订单'), bot.asks(zhao, null, '小赵先问订单')]
  for (const asked of [one, his]) await bot.answered(asked)
  for (const who of [li, zhao]) await bot.privately(who, login)
  assert.equal(await bot.answered(bot.asks(li, null, '换了以后问')), '「登录」答：换了以后问')
  assert.equal(await bot.answered(bot.asks(li, null, '引用订单答的那句', { quotes: bot.answerTo(one) })), '「订单」答：引用订单答的那句')
  assert.equal(await bot.answered(bot.asks(li, null, '再问一句，不引用')), '「登录」答：再问一句，不引用')
  assert.equal(await bot.answered(bot.asks(zhao, null, '小赵也引用', { quotes: bot.answerTo(his) })), '「登录」答：小赵也引用')
  assert.equal(orders.heard.length, 2)
})
