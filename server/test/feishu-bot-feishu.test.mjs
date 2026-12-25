/**
 * What comes to stand in Feishu, and what Feishu puts in the way: the ways to answer, answers that are too large, limits, a
 * connection that breaks, answers that get lost, passwords, and what somebody says in their own name.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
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

// ----- the ways to answer -----

for (const style of ['plain', 'steps', 'stream']) {
  for (const reply of ['thread', 'quote']) {
    // Against: what the first hand-over says is to be tested.
    test(`an answer of the kind ${style}, as a ${reply}: one message under the question, that Feishu takes, with whose agent it is over it`, async () => {
      const { wang, bot, chat } = await group({ hands: true, style, reply })
      const asked = bot.asks(wang, chat, '怎么回都行')
      await bot.answered(asked)
      await play.soon(() => bot.says(asked).some((said) => said.includes('AI 答的'))) // where the text grows, that line comes once all of it is there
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
  pass(6 * 3_600_000 + 60_000) // it is looked at every six hours
  await play.soon(async () => (await bot.page()).lacking === 1)
  assert.match((await bot.page()).setup.lacks.join(), /流式卡片用不了/)
})

// Against: a request for each piece of an answer, of those that a company has for all of its apps in a month.
test('the agent says fourteen things one after the other within five seconds: the card in the group is changed once in that time, and what it said last stands there while it is still at work', async () => {
  const { wang, orders, bot, chat } = await group({ hands: true, style: 'stream' })
  orders.holds()
  const asked = bot.asks(wang, chat, '一段一段说')
  await play.soon(() => bot.says(asked).some((said) => said.includes('正在')))
  const changes = () => play.feishu.asked.filter(({ method, path }) => method === 'PUT' && path.endsWith('/content')).length
  await orders.saysMore('第 1 段。')
  await play.soon(() => changes() === 1)
  const began = Date.now()
  for (let nth = 2; nth <= 14; nth++) {
    await orders.saysMore(`第 ${nth} 段。`)
    await sleep(250)
  }
  assert.equal(changes(), 1, `${Date.now() - began} ms later`)
  await play.soon(() => bot.says(asked).some((said) => said.includes('第 14 段。')))
  assert.equal(changes(), 2, 'all that came meanwhile at once')
  orders.goesOn()
  assert.equal(await bot.answered(asked), '「订单」答：一段一段说')
})

// As Feishu's manual says it: such a card grows for ten minutes, and takes no more of that kind then. It can still become another one.
test('an answer that grows takes longer than Feishu lets a card grow: it stops where it was, and the answer stands there in the end, once', async () => {
  const { wang, orders, bot, chat } = await group({ hands: true, style: 'stream' })
  orders.holds()
  const asked = bot.asks(wang, chat, '要做十几分钟的')
  await play.soon(() => bot.says(asked).some((said) => said.includes('正在')))
  pass(11 * 60_000)
  orders.goesOn()
  assert.equal(await bot.answered(asked), '「订单」答：要做十几分钟的')
  await play.never(() => bot.answers(asked).length > 1)
})

// Against: a word of a colleague's in a group, which Feishu gives only to a bot that may read all that is said there; this one does not ask for that.
test('somebody quotes a colleague in a group: whoever answers is told that these words cannot be read, and guesses nothing; in their own chat with the bot they are read, and so is what the bot said itself', async () => {
  const { wang, li, orders, bot, chat } = await group()
  const said = play.feishu.say(li.person, chat, '退款要当天到账')
  await bot.answered(bot.asks(wang, chat, '这句对吗', { quotes: said }))
  assert.match(orders.copies.at(-1).text, /原话读不到/)
  assert.ok(!orders.copies.at(-1).text.includes('退款要当天到账'))
  const first = bot.asks(wang, chat, '超时是多少')
  await bot.answered(first)
  await bot.answered(bot.asks(wang, chat, '这么短吗', { quotes: bot.answerTo(first) }))
  assert.match(orders.copies.at(-1).text, /引用你的回答：“「订单」答：超时是多少/)
  await bot.privately(li, orders)
  const alone = bot.asks(li, null, '周五发版')
  await bot.answered(alone)
  await bot.answered(bot.asks(li, null, '改到几号', { quotes: alone }))
  assert.match([...orders.heard, ...orders.copies.map(({ text }) => text)].find((text) => text.includes('改到几号')), /引用了这一句：“周五发版”/)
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

// Against: “飞书一直连不上”, where the free version of Feishu had no request left for the company.
for (const isSoon of [true, false]) {
  test(`the company has used up what it may ask of Feishu this month: the owner of the bot reads that, and that its answer did not get there for it; Feishu is left alone for an hour, and ${isSoon ? 'once it takes something again the answer stands there' : 'after two hours it is not tried any more'}`, async () => {
    const { li, wang, bot, chat } = await group()
    const isCounted = ({ path }) => path.startsWith('/open-apis/') && !/^\/open-apis\/(auth|contact)\//.test(path)
    play.feishu.refuseNext(isCounted, { code: 99991403, message: "This month's API call quota has been exceeded", times: 1_000 })
    const asked = bot.asks(wang, chat, '次数用完的时候')
    const USED_UP = '这个月公司飞书应用的调用次数用完了，下个月 1 号恢复，或者请管理员升级飞书版本。'
    const last = async () => (await bot.page(li)).log[0]
    await play.soon(async () => (await bot.page(li)).state.usedUp === USED_UP && (await last())?.how === 'unsent' && (await last()).why === USED_UP)
    const times = () => play.feishu.asked.filter(isCounted).length
    const before = times()
    await play.never(() => times() > before)
    if (isSoon) {
      play.feishu.forgetRules()
      pass(61 * 60_000)
      assert.equal(await bot.answered(asked), '「订单」答：次数用完的时候')
      await play.soon(async () => !('usedUp' in (await bot.page(li)).state) && (await last()).why === '')
    } else {
      pass(121 * 60_000)
      await play.soon(async () => (await last()).how === 'failed')
      assert.equal((await last()).why, `答了，没有发出去：${USED_UP}`)
      play.feishu.forgetRules()
    }
  })
}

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
