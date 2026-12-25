/**
 * Who may ask whose agent what: groups in which it only answers, people from outside the
 * team, new sessions, Orca Bots, and what becomes of a question that cannot be brought just now.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const HOUR = 3_600_000

/** 小李 has a session that 小王 may write into, and 小周 may only look at. */
async function group({ hands = false, agent } = {}) {
  const [li, wang, zhou] = [await play.colleague('小李'), await play.colleague('小王'), await play.colleague('小周')]
  const orders = await li.session('订单', { agent, access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  const bot = await play.bot(li)
  return { li, wang, zhou, orders, bot, chat: await bot.group('订单群', [li, wang, zhou], { session: orders, hands }) }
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

// ----- where it only answers -----

// Against: what the first hand-over says is to be tested.
test('a group in which it only answers: a copy that can only look answers, and the session gets nothing, also of what asks for a change', async () => {
  const { wang, bot, chat, orders } = await group()
  assert.equal(await bot.answered(bot.asks(wang, chat, '第一句')), '「订单」答：第一句')
  assert.equal(await bot.answered(bot.asks(wang, chat, '第二句')), '「订单」答：第二句')
  assert.deepEqual([orders.heard, orders.copies.length], [[], 2])
  assert.equal(await bot.answered(bot.asks(wang, chat, '帮我改掉这个接口')), '「订单」答：帮我改掉这个接口')
  assert.deepEqual(orders.heard, [])
})

// Against: “the copy did not answer”, with nothing of why, not even for the owner.
test('a copy gives no answer: the group reads what it is, and the owner of the session alone the very words, and what to do', async () => {
  const { li, wang, bot, chat, orders } = await group()
  orders.copyFails = { code: 'signed_out', message: '主人电脑上的 claude 没有登录，或者登录过期了', detail: 'claude 说：Not logged in\n登录好再送。' }
  const asked = bot.asks(wang, chat, '答不成的')
  await says(bot, asked, '没有答成：小李 电脑上的 claude 没有登录')
  assert.ok(!play.feishu.messagesIn(chat).some((words) => words.includes('Not logged in')))
  const logged = async () => (await bot.page()).log.find(({ words }) => words === '答不成的')
  assert.equal((await logged()).detail, 'claude 说：Not logged in\n登录好再送。')
  orders.copyFails = null
  await li.link.call('POST', `/api/feishu/bot/asks/${(await logged()).id}/again`, {})
  assert.equal(await bot.answered(asked), '「订单」答：答不成的')
  assert.equal((await logged()).detail, undefined)
})

// Against: somebody asked in a group, and saw nothing for four minutes.
test('an answer takes long: after twenty seconds a card says what it is at, the answer takes its place, and whoever asked is called', async () => {
  const { wang, bot, chat, orders } = await group()
  orders.holds()
  const [first, second] = [bot.asks(wang, chat, '要想很久的'), bot.asks(wang, chat, '后面一句')]
  await play.soon(() => orders.copies.length === 2)
  await play.never(() => bot.says(first).length > 0, 10)
  pass(21_000)
  await says(bot, first, '可能这个会话比较长，也可能连不上模型')
  await says(bot, second, '可能这个会话比较长，也可能连不上模型')
  orders.goesOn()
  assert.equal(await bot.answered(first), '「订单」答：要想很久的')
  await says(bot, first, '答完了')
  assert.deepEqual([bot.says(first).filter((words) => words.includes('还没有答出来')), bot.answers(first).length], [[], 1])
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

// Against: “the button says what it may do, and it is only asked not to”.
test('Codex is answered by a copy as well; any other agent answers its owner and those whom they have named, whose words go into the session itself, and nobody else', async () => {
  const codex = await group({ agent: 'codex' })
  assert.equal(await codex.bot.answered(codex.bot.asks(codex.wang, codex.chat, '问 Codex')), '「订单」答：问 Codex')
  assert.equal(codex.orders.heard.length, 0)
  const { li, wang, zhou, bot, chat } = codex
  const gemini = await li.session('报表', { agent: 'gemini', access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  await bot.connects(chat, gemini)
  assert.equal(await bot.answered(bot.asks(li, chat, '主人问的')), '「报表」答：主人问的')
  await says(bot, bot.asks(wang, chat, '没被点名的人'), '我现在只答主人允许的人')
  const { id } = await bot.place(chat)
  const people = await li.link.call('GET', `/api/feishu/bot/places/${id}/people`)
  await look(li, { id }, { actor: { ...people.find(({ name }) => name === '小周'), isNamed: true } })
  assert.equal(await bot.answered(bot.asks(zhou, chat, '被点名的人')), '「报表」答：被点名的人')
  assert.deepEqual(gemini.heard, ['【小李】主人问的', '【小周（飞书）】被点名的人'])
})

// Against: 3 of the first review.
test('nobody can choose a new session for a group in which it is only to answer, in no way that there is', async () => {
  const { li, wang, bot, chat } = await group()
  await assert.rejects(bot.ties(chat, { session: 'new' }, li), refused('only_answers'))
  await says(bot, bot.asks(li, chat, '/new 从头来'), '新开的会话保证不了这一点')
  await bot.ties(chat, { session: 'new', hands: true }, li)
  await assert.rejects(look(li, await bot.place(chat), { hands: false }), refused('only_answers'))
  assert.deepEqual([li.begun, wang.begun], [[], []])
})

// ----- a session that is closed -----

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

// Against: somebody else wrote, and read that its owner has to open it in Orca first (91, items 2 and 9).
test('9 号：whoever writes in a group to a closed session whose folder is not in its owner’s Orca is answered, and its owner has nothing to do; which folder was added is not said where others read along', async () => {
  const { li, wang, bot, chat, orders } = await group({ hands: true })
  for (const [who, words] of [[wang, '同事在群里说的'], [li, '主人在群里说的']]) {
    await orders.closes('pay')
    const asked = bot.asks(who, chat, words)
    assert.equal(await bot.answered(asked), `「订单」答：${words}`)
    assert.deepEqual([orders.lacksFolder, bot.says(asked).filter((said) => said.includes('pay'))], ['', []])
  }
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
  const { li, wang, bot, chat } = await group()
  await bot.ties(chat, { session: 'new', hands: true }, li)
  const [one, two] = [bot.asks(li, chat, '第一个问的'), bot.asks(li, chat, '第二个问的')]
  assert.deepEqual([await bot.answered(one), await bot.answered(two)], ['「订单群 问的」答：第一个问的', '「订单群 问的」答：第二个问的'])
  assert.equal(li.begun.length, 1)
  assert.equal(await bot.answered(bot.asks(wang, chat, '没被点名的人')), '「订单群 问的」答：没被点名的人')
  assert.deepEqual([li.sessions.at(-1).copies.length, (await li.link.call('GET', '/api/sessions')).map(({ title }) => title)], [1, ['订单']], 'by a copy; and the new one is on nobody’s server')
})

// Against: 13 of the first review.
test('its owner has Orca open on two computers: one question begins one session, however the first one ends', async () => {
  const { li, bot, chat } = await group()
  const second = await play.alsoOpen(li)
  await bot.ties(chat, { session: 'new', hands: true }, li)
  // The newest connection is asked first; there the agent is started, and then something goes wrong.
  second.beginsBadly = { isBegun: true, message: '主人的 Orca 开了新会话，但没认出是哪一个' }
  const asked = bot.asks(li, chat, '在两台上')
  await says(bot, asked, '没认出是哪一个')
  assert.deepEqual([second.begun.length, li.begun.length], [1, 0])
  // Where it has surely not begun, the other one does it.
  second.beginsBadly = { message: '主人的 Orca 没有开成新会话' }
  assert.equal(await bot.answered(bot.asks(li, chat, '再来一次')), '「订单群 问的」答：再来一次')
  assert.deepEqual([second.begun.length, li.begun.length], [1, 1])
})

// Against: 14 of the audit of the functions.
test('its owner begins a new one in a topic of their private chat: only that topic is of the new one, and whatever else they say goes where it went', async () => {
  const { li, bot, orders } = await group()
  await bot.privately(li, orders)
  const first = bot.asks(li, null, '话题的第一句')
  await bot.answered(first)
  const thread = 'omt_topic'
  assert.equal(await bot.answered(bot.asks(li, null, '新会话 话题里从头问', { thread })), '「小李 问的」答：话题里从头问')
  assert.equal(await bot.answered(bot.asks(li, null, '话题里接着', { thread })), '「小李 问的」答：话题里接着')
  assert.equal(await bot.answered(bot.asks(li, null, '话题外面')), '「订单」答：话题外面')
  assert.equal(li.begun.length, 1)
})

// Against: 25 of the audit; and that only those that were shared could be chosen.
test('换会话 lists all of their own, a few at a time, also those that nobody else has; the one that is chosen answers', async () => {
  const { li, bot, orders } = await group()
  await bot.privately(li, orders)
  for (const nth of [1, 2, 3, 4, 5, 6]) await li.session(`只在本机的${nth}`, { isHere: true })
  const asked = bot.asks(li, null, '换会话')
  const offered = () => play.feishu.under(asked).flatMap(play.feishu.buttonsOf).map(({ words }) => words)
  await play.soon(() => offered().length > 0)
  assert.deepEqual(offered(), [...[6, 5, 4, 3, 2].map((nth) => `只在本机的${nth}　停着`), '再看几个', '+ 新开一个'])
  await bot.presses(li, asked, '再看几个')
  await play.soon(() => offered().includes('只在本机的1　停着'))
  assert.deepEqual(offered(), ['只在本机的1　停着', '订单　现在这个', '+ 新开一个'])
  await bot.presses(li, asked, '只在本机的1　停着')
  assert.equal(await bot.answered(bot.asks(li, null, '换了以后')), '「只在本机的1」答：换了以后')
  assert.equal((await li.link.call('GET', '/api/sessions')).length, 1)
})

// ----- people from outside the team -----

// Against: that what people from outside write gets into a session.
test('somebody from outside the team writes to the bot: a copy answers, the session gets nothing, and its owner reads all of it in the panel', async () => {
  const { li, wang, bot, orders } = await group()
  await bot.binds(orders)
  const outsider = play.feishu.person('客户')
  const one = bot.asks(outsider, null, '你好，请帮我改一下接口')
  assert.equal(await bot.answered(one), '「订单」答：你好，请帮我改一下接口')
  assert.equal(await bot.answered(bot.asks(outsider, null, '接着问')), '「订单」答：接着问')
  assert.deepEqual([orders.heard, orders.copies.length], [[], 2])
  assert.ok(bot.says(one).some((said) => said.includes('你问的和答的，小李 看得到')))
  const place = (await bot.page(li)).people.find(({ who }) => who.id === null)
  const read = await li.link.call('GET', `/api/feishu/bot/places/${place.id}/asks`)
  assert.deepEqual(read.map(({ words, answer }) => [words, answer]), [['接着问', '「订单」答：接着问'], ['你好，请帮我改一下接口', '「订单」答：你好，请帮我改一下接口']])
  await assert.rejects(wang.link.call('GET', `/api/feishu/bot/places/${place.id}/asks`), refused('not_found'))
})

// ----- who answers where -----

// Against: what the first hand-over says is to be tested.
test('a session is connected to another group, where somebody else answers by now: it answers in both, and taking it back puts all as it was', async () => {
  const { li, wang, bot, chat, orders } = await group()
  const login = await li.session('登录')
  const other = await bot.group('登录群', [li, wang], { session: login })
  const { undo } = await bot.connects(other, orders, { by: li })
  assert.deepEqual([(await bot.place(chat)).answerer.title, (await bot.place(other)).answerer.title], ['订单', '订单'])
  await li.link.call('POST', `/api/feishu/bot/undo/${undo}`)
  assert.deepEqual([(await bot.place(chat)).answerer.title, (await bot.place(other)).answerer.title], ['订单', '登录'])
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/undo/${undo}`), refused('too_late'))
})

// ----- not now -----

// Against: that words come into a session hours later, when nobody expects them any more.
test('the computer is off: it says so at once and brings nothing later by itself; whoever asked sends it once more, and the answer takes the place of that', async () => {
  const { li, wang, zhou, bot, chat } = await group()
  li.computerGoes()
  await play.soon(async () => !(await li.link.call('GET', '/api/hosts')).some(({ online }) => online))
  const [one, two] = [bot.asks(wang, chat, '不再发的'), bot.asks(wang, chat, '重新发送的')]
  for (const asked of [one, two]) await says(bot, asked, '小李 的电脑没连上')
  await li.computerComes()
  await play.never(() => bot.answers(one).length + bot.answers(two).length > 0)
  assert.match(await bot.presses(zhou, two, '重新发送'), /只有问的人能按/)
  await bot.presses(wang, two, '重新发送')
  assert.equal(await bot.answered(two), '「订单」答：重新发送的')
  assert.ok(!bot.says(two).some((said) => /正在送|没连上/.test(said)))
  assert.deepEqual(bot.answers(one), [])
})

// Against: that a question waits for ever behind one that takes hours.
test('a question waits behind others for two hours: it is said that it did not get in, and it can be sent once more', async () => {
  const { li, bot, chat, orders } = await group({ hands: true })
  orders.holds()
  const [one, two] = [bot.asks(li, chat, '要做很久的'), bot.asks(li, chat, '排在后面的')]
  await says(bot, two, '前面还有 1 句在等')
  pass(2 * HOUR + 60_000)
  await says(bot, two, '排了两个小时')
  orders.goesOn()
  await bot.answered(one)
  await bot.presses(li, two, '重新发送')
  assert.equal(await bot.answered(two), '「订单」答：排在后面的')
})

// Against: 7 of the first review and 1 of the last review.
test('several wait in one private chat: they go in one after the other, and the last one can be taken to a session of one’s own; in a group nobody is offered that', async () => {
  const { li, wang, bot, chat, orders } = await group({ hands: true })
  await bot.privately(li, orders)
  orders.holds()
  const [one, two, three] = ['一', '二', '三'].map((words) => bot.asks(li, null, `排队的第${words}句`))
  await says(bot, three, '前面还有 2 句在等')
  await bot.presses(li, three, '另开一个会话马上问')
  assert.equal(await bot.answered(three), '「小李 问的」答：排队的第三句')
  assert.deepEqual([wang.begun.length, li.begun.length, bot.answers(one), bot.answers(two)], [0, 1, [], []])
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
