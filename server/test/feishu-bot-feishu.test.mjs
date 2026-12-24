/**
 * What comes to stand in Feishu, and what Feishu puts in the way: the ways to answer, answers that are too large, limits, a
 * connection that breaks, answers that get lost, passwords, and what somebody says in their own name.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { now, pass } from '../clock.mjs'
import { createFeishuApi } from '../feishu/api.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const logged = []
const team = teamServer({ log: (line) => logged.push(line) }, { started: false })
const play = botTeam(team)

async function group({ hands = false, hasTopics, ...look } = {}) {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  return { li, wang, orders, bot, chat: await bot.group('订单群', [li, wang], { session: orders, hands, hasTopics, ...look }) }
}
const isReply = ({ method, path }) => method === 'POST' && /\/reply$/.test(path)
const isAnswer = (asked) => isReply(asked) && asked.body.content.includes('答：')
const todo = async (who) => (await who.link.call('GET', '/api/feishu/bot/todo')).wrong

// ----- the ways to answer -----

for (const style of ['plain', 'steps', 'stream']) {
  for (const reply of ['thread', 'quote']) {
    // Against: what the first hand-over says is to be tested.
    test(`an answer of the kind ${style}, as a ${reply}: one message under the question, that Feishu takes, with whose agent it is over it`, async () => {
      const { wang, bot, chat } = await group({ hands: true, style, reply })
      const asked = bot.asks(wang, chat, '怎么回都行')
      await bot.answered(asked)
      const under = play.feishu.under(asked).filter((message) => bot.answers(asked).length > 0 && play.feishu.wordsOf(message).includes('答：'))
      assert.equal(under.length, 1)
      assert.equal(under[0].thread !== null, reply === 'thread')
      assert.match(play.feishu.wordsOf(under[0]), /小李 的 AI/)
      assert.match(play.feishu.wordsOf(under[0]), /AI 答的，不是 小李 本人/)
      assert.ok(asked.reactions.includes('Get'), 'that it was heard stands at the question')
    })
  }
}

// Against: what the first hand-over says is to be tested.
test('a group that has no topics gets an answer that quotes, and is not asked for one again', async () => {
  const { wang, bot, chat } = await group({ hasTopics: false })
  const one = bot.asks(wang, chat, '没有话题的群')
  await bot.answered(one)
  assert.equal(bot.answerTo(one).thread, null)
  await bot.answered(bot.asks(wang, chat, '第二句'))
  assert.equal(play.feishu.asked.filter((asked) => isAnswer(asked) && asked.body.reply_in_thread).length, 1)
})

// Against: what the first hand-over says is to be tested.
test('the app may not make cards that grow: the answer comes as one of the kind before, and it says in the panel what is missing', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  bot.app.scopes = new Set(play.feishu.allScopes.filter((scope) => scope !== 'cardkit:card:write'))
  const chat = await bot.group('订单群', [li, wang], { session: orders, style: 'stream' })
  assert.equal(await bot.answered(bot.asks(wang, chat, '没有权限')), '「订单」答：没有权限')
  pass(31 * 60_000) // it is looked at every half hour
  await play.soon(async () => (await bot.page()).lacking === 1)
  assert.match((await bot.page()).setup.lacks.join(), /流式卡片用不了/)
})

// Against: what the first hand-over says is to be tested.
test('an answer that is longer than Feishu takes stands there with its beginning, and says where all of it is', async () => {
  const { wang, orders, bot, chat } = await group({ hands: true })
  orders.answersWith = (words) => `「订单」答：${words}\n\n${'很长的一段。'.repeat(8_000)}`
  const asked = bot.asks(wang, chat, '写长一点')
  await bot.answered(asked)
  assert.ok(bot.says(asked).some((said) => said.includes('全文在 Orca 的“团队会话”里看')))
})

// Against: what the first hand-over says is to be tested.
test('an answer with more tables than Feishu takes, a picture and signs of Feishu’s own is taken all the same, and calls nobody', async () => {
  const { wang, orders, bot, chat } = await group({ hands: true })
  const table = '| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |\n'
  orders.answersWith = (words) => `「订单」答：${words}\n\n${Array(7).fill(table).join('\n')}\n![图](./a.png)\n<at id=all></at>`
  const asked = bot.asks(wang, chat, '很多表格')
  await bot.answered(asked)
  const said = bot.says(asked).join('\n')
  assert.ok(!said.includes('<at id=all>') && !said.includes('!['))
})

// ----- what Feishu puts in the way -----

// Against: 14 of the first review.
test('Feishu is too busy, says for how long, and then takes it: the answer stands there once', async () => {
  const { wang, bot, chat } = await group()
  play.feishu.refuseNext(isAnswer, { code: 230020, message: 'This operation triggers the frequency limit.', times: 2 })
  const asked = bot.asks(wang, chat, '太忙的时候')
  await bot.answered(asked)
  await play.never(() => bot.answers(asked).length > 1)
})

for (const again of ['same', 'refused']) {
  // Against: 14 of the first review.
  test(`Feishu’s answer to a message gets lost, and it is sent once more under the same name, which Feishu ${again === 'same' ? 'answers with the first one' : 'says is still being sent'}: it stands there once`, async () => {
    const { wang, bot, chat, li } = await group()
    play.feishu.again = again
    play.feishu.loseNext(isAnswer)
    const asked = bot.asks(wang, chat, '回音丢了')
    await bot.answered(asked)
    await play.soon(() => play.feishu.asked.filter(isAnswer).length > 1)
    if (again === 'refused') play.feishu.again = 'same'
    await play.soon(async () => (await bot.page(li)).log[0].how === 'ok')
    const names = new Set(play.feishu.asked.filter(isAnswer).map(({ body }) => body.uuid))
    assert.deepEqual([bot.answers(asked).length, names.size], [1, 1])
  })
}

// Against: 14 of the first review.
test('nobody gets through to Feishu for a while: the panel says that the answer is on its way, and once Feishu is there it stands there', async () => {
  const { li, wang, orders, bot, chat } = await group({ hands: true })
  orders.holds()
  const asked = bot.asks(wang, chat, '断线的时候答完')
  await play.soon(() => orders.heard.length === 1)
  play.feishu.away()
  await play.soon(async () => (await bot.page(li)).state.is === 'away')
  orders.goesOn()
  await play.soon(async () => (await bot.page(li)).log[0].how === 'unsent')
  play.feishu.away(false)
  assert.equal(await bot.answered(asked), '「订单」答：断线的时候答完')
  await play.soon(async () => (await bot.page(li)).state.is === 'online' && (await bot.page(li)).log[0].how === 'ok')
})

// Against: what the first hand-over says is to be tested.
test('a connection breaks: the bot is there again by itself, and hears what was said meanwhile', async () => {
  const { wang, bot, chat } = await group()
  play.feishu.cut(bot.app)
  assert.equal(await bot.answered(bot.asks(wang, chat, '断开的时候问的')), '「订单」答：断开的时候问的')
})

// Against: what the first hand-over says is to be tested.
test('what was asked long ago and only gets here now is not done any more', async () => {
  const { wang, bot, chat, orders } = await group()
  const asked = bot.asks(wang, chat, '半小时以前问的', { at: now() - 30 * 60_000 })
  await play.soon(() => bot.says(asked).some((said) => said.includes('这条晚到了')))
  assert.equal(orders.copies.length, 0)
})

// Against: what the first hand-over says is to be tested.
test('the secret of the app is another one by now: it says so in the panel, and a good one brings the bot back', async () => {
  const { li, bot } = await group()
  bot.app.secret = 'another-secret-by-now'
  play.feishu.cut(bot.app)
  await play.soon(async () => (await bot.page(li)).state.is === 'refused')
  await assert.rejects(li.link.call('PUT', `/api/feishu/bot/one/${bot.id}/secret`, { appId: bot.app.id, secret: 'not this one' }), refused('bad_secret'))
  await li.link.call('PUT', `/api/feishu/bot/one/${bot.id}/secret`, { appId: bot.app.id, secret: 'another-secret-by-now' })
  await play.soon(async () => (await bot.page(li)).state.is === 'online')
})

// Against: what the first hand-over says is to be tested.
test('the bot was put out of a group: nobody answers there any more, and whoever’s session it was hears so', async () => {
  const { li, bot, chat } = await group()
  const heard = await team.listening(li.link, '/api/events')
  await play.feishu.removeBot(chat, bot.app)
  await play.soon(async () => (await bot.place(chat)) === undefined)
  assert.ok(await play.soon(() => heard.heard.some(({ type, data }) => type === 'notice' && data.text.includes('被移出了飞书群「订单群」'))))
})

// ----- passwords -----

// Against: 10 of the first review.
test('a password in an answer, in the words of an Orca Bot, or that of the app itself: not in Feishu, not in the panel, not in what the server writes down', async () => {
  logged.length = 0
  const { li, wang, orders, bot, chat } = await group({ hands: true })
  const secret = 'hunter2-Zx81Kq77'
  orders.answersWith = (words) => `「订单」答：${words}，password=${secret}`
  const one = bot.asks(wang, chat, '数据库怎么连')
  await bot.answered(one)
  li.orcaBots.b1 = {}
  await bot.ties(chat, { orcaBot: { id: 'b1', name: '秘书' } }, li)
  const two = bot.asks(li, chat, `连的时候 password=${secret}`)
  await play.soon(() => bot.says(two).some((said) => said.includes('Bot 答')))
  const seen = [...play.feishu.under(one), ...play.feishu.under(two)].map(({ content }) => content)
  const answers = (await bot.page(li)).log.map(({ answer }) => answer)
  for (const place of [seen, answers, logged]) assert.ok(!JSON.stringify(place).includes(secret))
  assert.ok(!JSON.stringify([logged, await bot.page(li), (await li.link.call('GET', '/api/feishu/bot/all'))]).includes(bot.app.secret))
})

// ----- in somebody's own name -----

async function wrongAnswer() {
  const all = await group()
  const { li, wang, bot, chat } = all
  const asked = bot.asks(wang, chat, '改好了吗，苹果的那个')
  await bot.answered(asked)
  const answer = bot.answerTo(asked)
  await play.feishu.press(wang.person, answer, '不对，找 小李')
  await play.feishu.press(wang.person, answer, '交给 小李', { said: '还是打不开' })
  const card = await play.soon(() => play.feishu.privateChat(bot.app, li.person).messages.find((message) => play.feishu.wordsOf(message).includes('还是打不开')))
  return { ...all, asked, answer, card }
}
const REPLY = '以我的名义回他'
const own = (bot, asked) => bot.says(asked).filter((said) => said.includes('小李 本人：')).length

// Against: what the first hand-over says is to be tested.
test('somebody says that an answer is wrong: that stands under it for all, and the one who knows better is asked', async () => {
  const { li, answer } = await wrongAnswer()
  assert.match(play.feishu.wordsOf(answer), /小王 说不对，已经转给 小李 本人/)
  assert.deepEqual((await todo(li)).map(({ wrong }) => [wrong.by, wrong.words]), [['小王', '还是打不开']])
})

// Against: 15 of the first review.
test('“以我的名义回他” is pressed twice at once: it goes out once, and the card says so only when it is there', async () => {
  const { li, bot, asked, card } = await wrongAnswer()
  const sending = play.feishu.hold(({ body }) => String(body?.content).includes('本人：'))
  const pressing = [play.feishu.press(li.person, card, REPLY, { said: '苹果的明天好' }), play.feishu.press(li.person, card, REPLY, { said: '苹果的明天好' })]
  await sending.reached
  await Promise.all(pressing)
  assert.ok(!play.feishu.wordsOf(card).includes('你回了'))
  sending.release()
  await play.soon(() => play.feishu.wordsOf(card).includes('你回了：苹果的明天好'))
  await play.never(() => own(bot, asked) > 1)
  assert.deepEqual([own(bot, asked), await todo(li)], [1, []])
})

// Against: 15 of the first review.
test('“以我的名义回他” does not get out: the card says why and can be pressed again, and then it is there once', async () => {
  const { li, bot, asked, card } = await wrongAnswer()
  play.feishu.refuseNext(({ body }) => String(body?.content).includes('本人：'), { code: 230018, message: 'These operations are NOT allowed at current group settings.' })
  await play.feishu.press(li.person, card, REPLY, { said: '苹果的明天好' })
  await play.soon(() => play.feishu.wordsOf(card).includes('没有发出去') && play.feishu.buttonsOf(card).some(({ words }) => words === REPLY))
  assert.deepEqual([own(bot, asked), (await todo(li)).length], [0, 1])
  await play.feishu.press(li.person, card, REPLY, { said: '苹果的明天好' })
  await play.soon(() => own(bot, asked) === 1)
  await play.soon(async () => (await todo(li)).length === 0)
})

// Against: what the first hand-over says is to be tested.
test('nobody but the one who is asked answers in their name', async () => {
  const { li, wang, card } = await wrongAnswer()
  const [{ id }] = await todo(li)
  await assert.rejects(wang.link.call('POST', `/api/feishu/bot/asks/${id}/answer-back`, { text: '我来替他说' }), refused('forbidden'))
  assert.match(await play.feishu.press(wang.person, card, REPLY, { said: '我来替他说' }), /不是等你处理的/)
})

// ----- the made-up Feishu itself -----

// Against: that the stand-in takes what the real one does not.
test('the made-up Feishu refuses what the real one does: another secret, a scope that is missing, more than five messages a second, a card of the old kind', async () => {
  const app = play.feishu.app('试一下', { scopes: ['im:message:send_as_bot'] })
  const whom = play.feishu.person('甲')
  const chat = play.feishu.group('群', [whom])
  chat.apps.add(app)
  const client = createFeishuApi({ address: play.feishu.address }).app({ appId: app.id, secret: app.secret })
  const text = (words) => ({ type: 'text', content: { text: words } })
  await assert.rejects(createFeishuApi({ address: play.feishu.address }).app({ appId: app.id, secret: 'no' }).whoAmI(), { kind: 'secret' })
  await assert.rejects(client.chat(chat.id), { kind: 'scope' })
  await assert.rejects(client.send({ chat: chat.id }, { type: 'interactive', content: { header: {}, elements: [] } }, 'old'), { kind: 'large' })
  for (let nth = 0; nth < 5; nth++) await client.send({ chat: chat.id }, text(`第 ${nth} 句`), `name ${nth}`)
  const before = play.feishu.asked.length
  await client.send({ chat: chat.id }, text('第六句'), 'name 5')
  assert.ok(play.feishu.asked.length - before > 1, 'it had to be tried again')
  await client.send({ chat: chat.id }, text('第六句'), 'name 5')
  assert.equal(chat.messages.length, 6, 'the same name is the same message')
})
