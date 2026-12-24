/**
 * Who may ask whose agent what: the owner's yes in its three kinds, groups in which it only answers, people from outside the
 * team, new sessions, Orca Bots, and what becomes of a question that cannot be brought just now.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { botTeam, FOR_NOBODY, mayWrite } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const HOUR = 3_600_000

/** 小李 has a session that 小王 may write into, and 小周 may only look at. */
async function group({ hands = false, asksFirst, agent } = {}) {
  const [li, wang, zhou] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const orders = await li.session('订单', { agent, access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  return { li, wang, zhou, orders, bot, chat: await bot.group('订单群', [li, wang, zhou], { session: orders, hands, asksFirst }) }
}
const says = (bot, asked, words) => play.soon(() => bot.says(asked).some((said) => said.includes(words)))
const look = (who, place, what) => who.link.call('PATCH', `/api/feishu/bot/places/${place.id}`, what)
/** What stands in the private chat of somebody with the bot, as its messages. */
const cards = (bot, who) => play.feishu.privateChat(bot.app, who.person ?? who).messages

// ----- everybody in the group -----

// Against: “why do I have to say yes? I have connected it there, it is to answer”, of whoever used the first version.
test('a session is connected to a group and only answers: everybody there gets an answer at once, and nobody is asked anything', async () => {
  const { li, zhou, bot, chat, orders } = await group()
  const guest = play.feishu.person('小陈')
  chat.people.add(guest)
  const asked = [bot.asks(zhou, chat, '没被同意过的人问'), bot.asks(guest, chat, '机器人不认识的人问')]
  assert.deepEqual(await Promise.all(asked.map(bot.answered)), ['「订单」答：没被同意过的人问', '「订单」答：机器人不认识的人问'])
  assert.deepEqual([(await bot.page(li)).waiting, (await li.link.call('GET', '/api/session-circle/inbox')).filter(({ kind }) => kind === 'bot.asks')], [[], []])
  assert.ok(!cards(bot, li).some((message) => play.feishu.wordsOf(message).includes('想问你的 AI')))
  assert.equal(orders.heard.length, 0)
})

// Against: the same; and that somebody else says on whose account everybody asks.
test('its owner wants to be asked first after all, and then not any more: what waited for a yes is answered; nobody but them can say that everybody may ask', async () => {
  const [li, wang, zhou] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const orders = await wang.session('订单')
  const bot = await play.bot(li)
  const chat = await bot.group('订单群', [li, wang, zhou], { session: orders, by: wang })
  const place = await bot.place(chat)
  await look(li, place, { asksFirst: true })
  const asked = bot.asks(zhou, chat, '要等点头的')
  await says(bot, asked, '已经请他点头了')
  await assert.rejects(look(li, place, { asksFirst: false }), refused('forbidden'))
  await look(wang, place, { asksFirst: false })
  assert.equal(await bot.answered(asked), '「订单」答：要等点头的')
  assert.deepEqual((await bot.page(wang)).waiting, [])
  // Somebody else ends that the group has it do something: that is no word of the owner that everybody may ask.
  await look(wang, place, { hands: true })
  await look(li, place, { hands: false })
  assert.equal((await bot.place(chat)).asksFirst, true)
})

// ----- the owner's yes -----

// Against: what the first hand-over says is to be tested.
test('the owner wants to be asked first, and somebody whom they have not let in asks in a group: the owner is asked, in the panel and in Feishu; once is for that one, always for all that come', async () => {
  const { li, zhou, bot, chat, orders } = await group({ asksFirst: true })
  const one = bot.asks(zhou, chat, '第一句')
  await says(bot, one, '已经请他点头了')
  assert.ok((await li.link.call('GET', '/api/session-circle/inbox')).some(({ text }) => text.includes('小周 在 订单群')))
  await bot.lets(li, one, 'once')
  assert.equal(await bot.answered(one), '「订单」答：第一句')
  const two = bot.asks(zhou, chat, '第二句')
  await says(bot, two, '已经请他点头了')
  const card = await play.soon(() => cards(bot, li).find((message) => play.feishu.wordsOf(message).includes('“第二句”')))
  assert.match(await play.feishu.press(li.person, card, '让「订单」答他'), /以后 小周 都能直接问/)
  assert.equal(await bot.answered(two), '「订单」答：第二句')
  assert.equal(await bot.answered(bot.asks(zhou, chat, '第三句')), '「订单」答：第三句')
  assert.equal(orders.heard.length, 0, 'what only answers never gets into the session')
})

// Against: what the first hand-over says is to be tested.
test('the owner says no, or nothing for a day: whoever asked hears it, and nothing is answered', async () => {
  const { li, zhou, bot, chat } = await group({ asksFirst: true })
  const [one, two] = [bot.asks(zhou, chat, '不想答的'), bot.asks(zhou, chat, '没人理的')]
  await bot.lets(li, one, 'no')
  await says(bot, one, '小李 说这个先不答')
  await says(bot, two, '已经请他点头了')
  pass(25 * HOUR)
  await says(bot, two, '一天都没有点头')
  assert.deepEqual([...bot.answers(one), ...bot.answers(two)], [])
})

// Against: what the first hand-over says is to be tested.
test('only the owner says yes: not whoever made the bot, not another colleague, and not somebody who presses on a card that was passed on', async () => {
  const [li, wang, zhou] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const orders = await wang.session('订单')
  const bot = await play.bot(li)
  const chat = await bot.group('订单群', [li, wang, zhou], { session: orders, by: wang, asksFirst: true })
  const asked = bot.asks(zhou, chat, '谁能点头')
  const { id } = await play.soon(async () => (await bot.page(wang)).waiting[0])
  for (const who of [li, zhou]) await assert.rejects(who.link.call('POST', `/api/feishu/bot/asks/${id}/decide`, { how: 'once' }), refused('forbidden'))
  const card = await play.soon(() => cards(bot, wang).find((message) => play.feishu.wordsOf(message).includes('谁能点头')))
  assert.match(await play.feishu.press(zhou.person, card, '只答这一次'), /只有会话的主人/)
  assert.deepEqual(bot.answers(asked), [])
})

// Against: that a yes where it only answers is none for doing something.
test('a yes in a group where the agent only answers lets nobody have it do something once that is turned on: the owner is asked again', async () => {
  const { li, zhou, bot, chat, orders } = await group({ asksFirst: true })
  const one = bot.asks(zhou, chat, '只回答的时候')
  await bot.lets(li, one, 'always')
  await bot.answered(one)
  await look(li, await bot.place(chat), { hands: true })
  const two = bot.asks(zhou, chat, '能动手的时候')
  await says(bot, two, '已经请他点头了')
  assert.equal(orders.heard.length, 0)
  await bot.lets(li, two, 'always')
  assert.equal(await bot.answered(two), '「订单」答：能动手的时候')
  assert.equal(orders.heard.length, 1)
})

// ----- where it only answers -----

// Against: what the first hand-over says is to be tested.
test('a group in which it only answers: a copy that can only look answers, and the session gets nothing; what asks for a change is told so at once', async () => {
  const { wang, bot, chat, orders } = await group()
  assert.equal(await bot.answered(bot.asks(wang, chat, '第一句')), '「订单」答：第一句')
  assert.equal(await bot.answered(bot.asks(wang, chat, '第二句')), '「订单」答：第二句')
  assert.deepEqual([orders.heard, orders.copies.length], [[], 2])
  await says(bot, bot.asks(wang, chat, '帮我改掉这个接口'), '只回答，不动代码')
  await play.never(() => orders.copies.length > 2, 10)
})

// Against: “the copy did not answer”, with nothing of why, not even for the owner.
test('a copy gives no answer: the group reads what it is, and the owner of the session alone the very words, and what to do', async () => {
  const { li, wang, bot, chat, orders } = await group()
  orders.copyFails = { code: 'signed_out', message: '主人电脑上的 claude 没有登录，或者登录过期了', detail: 'claude 说：Not logged in\n登录好再送。' }
  const asked = bot.asks(wang, chat, '答不成的')
  await says(bot, asked, '没有答成：小李 电脑上的 claude 没有登录')
  assert.ok(!play.feishu.messagesIn(chat).some((words) => words.includes('Not logged in')))
  const logged = async (who) => (await bot.page(who)).log.find(({ words }) => words === '答不成的')
  assert.deepEqual([(await logged(li)).detail, (await logged(wang)).detail], ['claude 说：Not logged in\n登录好再送。', undefined])
  orders.copyFails = null
  await li.link.call('POST', `/api/feishu/bot/asks/${(await logged(li)).id}/again`, {})
  assert.equal(await bot.answered(asked), '「订单」答：答不成的')
  assert.equal((await logged(li)).detail, undefined)
})

// Against: somebody asked in a group, and saw nothing for four minutes.
test('an answer takes long: after twenty seconds a card says what it is at, the answer takes its place, and whoever asked is called', async () => {
  const { wang, bot, chat, orders } = await group()
  orders.holds()
  const [first, second] = [bot.asks(wang, chat, '要想很久的'), bot.asks(wang, chat, '后面一句')]
  await play.soon(() => orders.copies.length === 2)
  await play.never(() => bot.says(first).length > 0, 10)
  pass(21_000)
  await says(bot, first, '正在看这个会话，比较长')
  await says(bot, second, '正在看这个会话，比较长')
  orders.goesOn()
  assert.equal(await bot.answered(first), '「订单」答：要想很久的')
  await says(bot, first, '答完了')
  assert.deepEqual([bot.says(first).filter((words) => words.includes('正在看')), bot.answers(first).length], [[], 1])
  const quick = bot.asks(wang, chat, '很快的')
  await bot.answered(quick)
  assert.equal(bot.says(quick).length, 1, 'nothing but the answer')
})

// Against: “others speak with my session directly: why does that have to go through me?”
test('somebody quotes an answer and says that it is wrong, or asks about a ticket by its number: the session hears it like anything else and answers, and its owner is told nothing', async () => {
  const { li, wang, bot, chat, orders } = await group()
  const asked = bot.asks(wang, chat, '接口超时是几秒')
  await bot.answered(asked)
  const wrong = bot.asks(wang, chat, '不对，应该是 30 秒', { quotes: bot.answerTo(asked) })
  assert.equal(await bot.answered(wrong), '「订单」答：不对，应该是 30 秒')
  const { text, recent } = orders.copies.at(-1)
  assert.ok(text.startsWith('不对，应该是 30 秒') && text.includes('「订单」答：接口超时是几秒'), 'with the answer that it is about')
  assert.ok(recent.some(({ words }) => words === '接口超时是几秒') || bot.answerTo(asked).thread !== undefined)
  assert.equal(await bot.answered(bot.asks(wang, chat, '#0001 能测了吗')), '「订单」答：#0001 能测了吗')
  const { asking, wrong: told } = await li.link.call('GET', '/api/feishu/bot/todo')
  assert.deepEqual([asking, told, (await li.link.call('GET', '/api/session-circle/inbox')).filter(({ kind }) => /^bot/.test(kind) && kind !== 'bot.ready')], [[], [], []])
  assert.ok(!cards(bot, li).some((message) => /说不对|不对，应该是/.test(play.feishu.wordsOf(message))))
})

// Against: that a copy does not know what its topic is about.
test('the next question in a topic: its copy hears what was asked and answered there before, and nothing of other topics', async () => {
  const { wang, bot, chat, orders } = await group()
  const [one, elsewhere] = [bot.asks(wang, chat, '话题里的第一句'), bot.asks(wang, chat, '别的话题')]
  await Promise.all([bot.answered(one), bot.answered(elsewhere)])
  const { thread } = bot.answerTo(one)
  await bot.answered(bot.asks(wang, chat, '话题里的第二句', { thread }))
  await bot.answered(bot.asks(wang, chat, '话题里的第三句', { thread }))
  assert.deepEqual(orders.copies.at(-1).recent.map(({ who, words }) => [who, words]), [['小王', '话题里的第一句'], ['小王', '话题里的第二句']])
})

// Against: what the first hand-over says is to be tested.
test('Codex is answered by a copy as well; any other agent is only asked not to do anything, in the session itself', async () => {
  const codex = await group({ agent: 'codex' })
  assert.equal(await codex.bot.answered(codex.bot.asks(codex.wang, codex.chat, '问 Codex')), '「订单」答：问 Codex')
  assert.equal(codex.orders.heard.length, 0)
  const gemini = await codex.li.session('报表', { agent: 'gemini', access: { visibility: 'team', role: 'view', ...mayWrite(codex.wang) } })
  await codex.bot.connects(codex.chat, gemini, { by: codex.li })
  assert.equal(await codex.bot.answered(codex.bot.asks(codex.wang, codex.chat, '问别的')), '「报表」答：问别的')
  assert.match(gemini.heard[0], /只回答，不要改文件/)
})

// Against: 2 of the first review.
test('only the owner of the answering session lets a group have it do something; whoever made the bot and administrators can only take that back', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const orders = await wang.session('订单')
  const bot = await play.bot(li)
  const chat = await bot.group('订单群', [li, wang], { session: orders, by: wang })
  const place = await bot.place(chat)
  assert.deepEqual([place.may, place.mayHands, (await bot.place(chat, wang)).mayHands], [true, false, true])
  await assert.rejects(look(li, place, { hands: true }), refused('forbidden'))
  await look(wang, place, { hands: true })
  await look(li, place, { hands: false })
  assert.equal((await bot.place(chat)).hands, false)
})

// Against: 3 of the first review.
test('nobody can choose a new session for a group in which it is only to answer, in no way that there is', async () => {
  const { li, wang, zhou, bot, chat } = await group({ asksFirst: true })
  await assert.rejects(bot.ties(chat, { session: 'new' }, li), refused('only_answers'))
  await says(bot, bot.asks(li, chat, '/new 从头来'), '新开的会话保证不了这一点')
  const asked = bot.asks(zhou, chat, '点头的时候换成新开的')
  const { id } = await play.soon(async () => (await bot.page(li)).waiting[0])
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/asks/${id}/decide`, { how: 'once', session: 'new' }), refused('only_answers'))
  await bot.ties(chat, { session: 'new', hands: true }, li)
  await assert.rejects(look(li, await bot.place(chat), { hands: false }), refused('only_answers'))
  assert.deepEqual([li.begun, wang.begun, bot.answers(asked)], [[], [], []])
})

// ----- a session that is closed -----

const NOT_ADDED = '文件夹没有加到'

// Against: somebody wrote to a closed session of their own in their private chat, whose folder is not in their Orca, and it was refused.
test('its owner writes in their private chat to a closed session whose folder is not in their Orca: it is added, they are told so once, and it answers', async () => {
  const { li, bot, orders } = await group()
  await bot.privately(li, orders)
  await orders.closes('pay')
  const one = bot.asks(li, null, '接着做')
  assert.equal(await bot.answered(one), '「订单」答：接着做')
  await bot.answered(bot.asks(li, null, '再接着'))
  assert.equal(cards(bot, li).filter((message) => play.feishu.wordsOf(message).includes('已把文件夹「pay」加到 Orca')).length, 1)
})

// Against: that a folder gets into somebody's Orca by what others say, or where others read along.
test('nothing is added to their Orca for a colleague, for what they say in a group, or for what a colleague said and they send once more', async () => {
  const { li, wang, bot, chat, orders } = await group({ hands: true })
  await orders.closes('pay')
  const inGroup = bot.asks(li, chat, '主人在群里说的')
  await says(bot, inGroup, NOT_ADDED)
  await bot.privately(wang, orders)
  const others = bot.asks(wang, null, '同事私聊说的')
  await says(bot, others, `${NOT_ADDED} 小李 的 Orca 里`)
  const { id } = await play.soon(async () => (await bot.page(li)).log.find(({ words, how }) => words === '同事私聊说的' && how === 'failed'))
  await li.link.call('POST', `/api/feishu/bot/asks/${id}/again`, {})
  assert.match((await bot.page(li)).log.find((one) => one.id === id).why, new RegExp(NOT_ADDED))
  assert.deepEqual([orders.lacksFolder, orders.heard], ['pay', []])
})

// ----- new sessions -----

// Against: 11 of the first review.
test('/new with a question behind it: that question goes into the new session, and so does the next one', async () => {
  const { li, wang, bot, orders } = await group()
  await bot.privately(li, orders)
  assert.equal(await bot.answered(bot.asks(li, null, '/new 新的第一句')), '「小李 问的」答：新的第一句')
  assert.equal(await bot.answered(bot.asks(li, null, '新的第二句')), '「小李 问的」答：新的第二句')
  assert.deepEqual([orders.heard, li.begun.length, wang.begun], [[], 1, []])
})

// Against: that one question of two begins a second session.
test('two people ask right after a group was connected to a session that is still to be begun: one is begun, and both are answered there', async () => {
  const { li, wang, bot, chat } = await group({ hands: true })
  await bot.ties(chat, { session: 'new', hands: true }, li)
  const [one, two] = [bot.asks(li, chat, '第一个问的'), bot.asks(li, chat, '第二个问的')]
  assert.deepEqual([await bot.answered(one), await bot.answered(two)], ['「订单群 问的」答：第一个问的', '「订单群 问的」答：第二个问的'])
  assert.equal(li.begun.length, 1)
  await says(bot, bot.asks(wang, chat, '没被同意的人'), '已经请他点头了')
})

// Against: 13 of the first review.
test('its owner has Orca open on two computers: one question begins one session, however the first one ends', async () => {
  const { li, bot, chat } = await group({ hands: true })
  const second = await play.alsoOpen(li)
  await bot.ties(chat, { session: 'new', hands: true }, li)
  // The newest connection is asked first; there the agent is started, and then something goes wrong.
  second.beginsBadly = { isBegun: true, message: '新会话开了，但没能传到团队服务器' }
  const asked = bot.asks(li, chat, '在两台上')
  await says(bot, asked, '没能传到团队服务器')
  assert.deepEqual([second.begun.length, li.begun.length], [1, 0])
  // Where it has surely not begun, the other one does it.
  second.beginsBadly = { message: '主人的 Orca 没有开成新会话' }
  assert.equal(await bot.answered(bot.asks(li, chat, '再来一次')), '「订单群 问的」答：再来一次')
  assert.deepEqual([second.begun.length, li.begun.length], [1, 1])
})

// ----- people from outside the team -----

// Against: that what people from outside write gets into a session.
test('somebody from outside the team writes to the bot: its owner chooses a session, and a copy of it answers; the session gets nothing, and its owner reads all of it in the panel', async () => {
  const { li, wang, bot, orders } = await group()
  const outsider = play.feishu.person('客户')
  const one = bot.asks(outsider, null, '你好，请帮我改一下接口')
  await says(bot, one, '已经请他点头了')
  const card = await play.soon(() => cards(bot, li).find((message) => play.feishu.wordsOf(message).includes('请帮我改一下接口')))
  assert.deepEqual(play.feishu.buttonsOf(card).map(({ words }) => words), ['让「订单」答他', '不理'])
  assert.match(play.feishu.wordsOf(card), /只能看的来答，他问的不进会话/)
  await play.feishu.press(li.person, card, '让「订单」答他')
  assert.equal(await bot.answered(one), '「订单」答：你好，请帮我改一下接口')
  const two = bot.asks(outsider, null, '接着问')
  assert.equal(await bot.answered(two), '「订单」答：接着问')
  assert.deepEqual([orders.heard, orders.copies.length], [[], 2])
  assert.ok(bot.says(one).some((said) => said.includes('你问的和答的，小李 和这个团队的管理员看得到')))
  const place = (await bot.page(li)).people.find(({ who }) => who.id === null)
  const read = await li.link.call('GET', `/api/feishu/bot/places/${place.id}/asks`)
  assert.deepEqual(read.map(({ words, answer }) => [words, answer]), [['接着问', '「订单」答：接着问'], ['你好，请帮我改一下接口', '「订单」答：你好，请帮我改一下接口']])
  assert.deepEqual(await wang.link.call('GET', `/api/feishu/bot/places/${place.id}/asks`), [], 'nobody else')
})

// Against: that what people from outside write gets into a session.
test('for somebody outside the team nothing can be chosen that cannot be kept to looking: it says why', async () => {
  const { li, bot } = await group()
  const gemini = await li.session('报表', { agent: 'gemini' })
  const outsider = play.feishu.person('客户')
  bot.asks(outsider, null, '在吗')
  const { id } = await play.soon(async () => (await bot.page(li)).waiting[0])
  for (const [chosen, why] of [[{ session: 'new' }, /新开的会话能动手/], [{ orcaBot: { id: 'b1', name: '秘书' } }, /Orca Bot 能动手/], [{ session: gemini.id }, /Gemini 没有只能看、不能改的打开方式/]]) {
    await assert.rejects(li.link.call('POST', `/api/feishu/bot/asks/${id}/decide`, { how: 'always', ...chosen }), refused('only_answers', why))
  }
  await assert.rejects(li.link.call('PATCH', `/api/feishu/bot/one/${bot.id}`, { others: gemini.id }), refused('only_answers'))
  assert.deepEqual([li.begun, gemini.heard], [[], []])
})

// Against: that what people from outside write gets into a session.
test('the bot answers whoever comes from outside without asking, or not at all, as its maker has set it', async () => {
  const { li, bot, orders } = await group()
  const outsider = play.feishu.person('客户')
  await li.link.call('PATCH', `/api/feishu/bot/one/${bot.id}`, { others: 'no' })
  await says(bot, bot.asks(outsider, null, '在吗'), '我只答团队里的人')
  await li.link.call('PATCH', `/api/feishu/bot/one/${bot.id}`, { others: orders.id })
  assert.equal(await bot.answered(bot.asks(outsider, null, '现在呢')), '「订单」答：现在呢')
  assert.equal(orders.heard.length, 0)
})

// ----- who answers where -----

// Against: what the first hand-over says is to be tested.
test('a session is connected to another group, where somebody else answers by now: it leaves the one, takes the place in the other, and taking it back puts all as it was', async () => {
  const { li, wang, bot, chat, orders } = await group()
  const login = await li.session('登录', { access: FOR_NOBODY })
  const other = await bot.group('登录群', [li, wang], { session: login })
  const { undo } = await bot.connects(other, orders, { by: li })
  assert.deepEqual([(await bot.place(chat)).answerer, (await bot.place(other)).answerer.title], [null, '订单'])
  await li.link.call('POST', `/api/feishu/bot/undo/${undo}`)
  assert.deepEqual([(await bot.place(chat)).answerer.title, (await bot.place(other)).answerer.title], ['订单', '登录'])
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/undo/${undo}`), refused('too_late'))
})

// ----- who sees what in the panel -----

// Against: 8 of the first review.
test('a colleague’s private chat answers from a session that nobody else may open: whoever made the bot sees that there is one, and neither its name nor its project', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const secret = await wang.session('谈薪水', { access: FOR_NOBODY })
  const bot = await play.bot(li)
  await bot.privately(wang, secret)
  await bot.answered(bot.asks(wang, null, '只有我能看的'))
  const { people, log } = await bot.page(li)
  const place = people.find(({ who }) => who.name === '小王')
  assert.deepEqual([place.answerer.isHidden, place.answerer.title, place.answerer.key, place.answerer.project, place.answerer.owner], [true, '', '', '', '小王'])
  assert.ok(!JSON.stringify([people, (await li.link.call('GET', '/api/feishu/bot/all'))]).includes('谈薪水'))
  // An administrator reads the questions, as the README says, and not which session that was.
  assert.equal(log.find(({ words }) => words === '只有我能看的').answerer, null)
  assert.equal((await bot.page(wang)).people[0].answerer.title, '谈薪水')
})

// ----- not now -----

// Against: what the first hand-over says is to be tested.
test('the computer is off: it says so at once and brings nothing later by itself; asked for that, it is brought once the computer is there', async () => {
  const { li, wang, bot, orders } = await group()
  await bot.privately(wang, orders)
  li.computerGoes()
  await play.soon(async () => !(await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  const one = bot.asks(wang, null, '不用再送的')
  await says(bot, one, '小李 的电脑没连上')
  await li.computerComes()
  await play.never(() => bot.answers(one).length > 0)
  li.computerGoes()
  await play.soon(async () => !(await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  const later = bot.asks(wang, null, '等上线再送的')
  await says(bot, later, '小李 的电脑没连上')
  await bot.presses(wang, later, '等他上线再送')
  await li.computerComes()
  assert.equal(await bot.answered(later), '「订单」答：等上线再送的')
})

// Against: what the first hand-over says is to be tested.
test('a question that waited for more than two hours is not brought by itself any more: somebody has to want it still', async () => {
  const { li, wang, bot, orders } = await group()
  await bot.privately(wang, orders)
  li.computerGoes()
  await play.soon(async () => !(await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  const asked = bot.asks(wang, null, '放太久的')
  await says(bot, asked, '小李 的电脑没连上')
  await bot.presses(wang, asked, '等他上线再送')
  pass(2 * HOUR + 60_000)
  await says(bot, asked, '没有自己送进去')
  await li.computerComes()
  await play.never(() => orders.heard.length > 0)
  await bot.presses(wang, asked, '现在送')
  assert.equal(await bot.answered(asked), '「订单」答：放太久的')
})

// Against: 7 of the first review and 1 of the last review.
test('several wait in one private chat: they go in one after the other, and the last one can be taken to a session of one’s own; in a group nobody is offered that', async () => {
  const { li, wang, bot, chat, orders } = await group({ hands: true })
  await bot.privately(wang, orders)
  orders.holds()
  const [one, two, three] = ['一', '二', '三'].map((words) => bot.asks(wang, null, `排队的第${words}句`))
  await says(bot, three, '前面还有 2 句在等')
  await bot.presses(wang, three, '另开一个会话马上问')
  assert.equal(await bot.answered(three), '「小王 问的」答：排队的第三句')
  assert.deepEqual([wang.begun.length, li.begun.length, bot.answers(one), bot.answers(two)], [1, 0, [], []])
  const [four, five] = [bot.asks(wang, chat, '群里排的第一句'), bot.asks(wang, chat, '群里排的第二句')]
  await says(bot, five, '前面还有')
  assert.deepEqual(play.feishu.under(five).flatMap(play.feishu.buttonsOf), [])
  orders.goesOn()
  for (const [asked, words] of [[one, '排队的第一句'], [two, '排队的第二句'], [four, '群里排的第一句'], [five, '群里排的第二句']]) assert.equal(await bot.answered(asked), `「订单」答：${words}`)
})

// ----- Orca Bots -----

// Against: 12 of the first review.
test('an Orca Bot: each topic is a chat of its own, two questions in one go one after the other, and each has its own answer', async () => {
  const { li, bot, chat } = await group()
  li.orcaBots.b1 = {}
  await bot.ties(chat, { orcaBot: { id: 'b1', name: '秘书' } }, li)
  const one = bot.asks(li, chat, '话题一的第一句')
  await says(bot, one, 'Bot 答：话题一的第一句（第 1 句）')
  const { thread } = bot.answerTo(one)
  const [two, three, other] = [bot.asks(li, chat, '话题一的第二句', { thread }), bot.asks(li, chat, '话题一的第三句', { thread }), bot.asks(li, chat, '另起一个')]
  await says(bot, two, 'Bot 答：话题一的第二句（第 2 句）')
  await says(bot, three, 'Bot 答：话题一的第三句（第 3 句）')
  await says(bot, other, 'Bot 答：另起一个（第 1 句）')
  assert.equal(Object.keys(li.orcaBots.b1).length, 2)
})

// Against: that a file, a command or a skill is taken from what others write.
test('what people write in Feishu is only words for the agent: @, / and $ do nothing in it, and nothing in it is unseen', async () => {
  const { wang, bot, chat, orders } = await group({ hands: true })
  const asked = bot.asks(wang, chat, '看 @src/a.ts 再跑 /compact\u200b 和 $deploy')
  await bot.answered(asked)
  assert.equal(orders.heard[0], '【小王】看 @ src/a.ts 再跑 / compact 和 $ deploy')
})
