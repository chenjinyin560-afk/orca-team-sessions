/**
 * Who somebody in Feishu is: how a bot is made and gets to know its maker, and how it knows everybody else. Nobody counts as
 * a member of the team before they were told so themselves, and nobody by what they are called.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { botTeam } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const MINUTE = 60_000

const page = (who, id) => who.link.call('GET', `/api/feishu/bot/one/${id}`)
const all = (who) => who.link.call('GET', '/api/feishu/bot/all')
const about = async (who, id) => (await all(who)).bots.find((one) => one.id === id)
/** What stands in the private chat of somebody with a bot. */
const privately = (app, person) => play.feishu.messagesIn(play.feishu.privateChat(app, person))
const isTold = (app, person, name) => privately(app, person).some((said) => said.includes(`已经连到 Orca 里的 ${name}`))

/** Somebody makes a bot in their panel, and `by` presses for it in Feishu. @returns its id, and the app that Feishu made */
async function made(maker, by) {
  const { id } = await maker.link.call('POST', '/api/feishu/bot/new')
  const { link } = (await play.soon(async () => (await page(maker, id)).setup?.link))
  const app = play.feishu.agree(link, by)
  await play.soon(async () => (await page(maker, id)).step === 'hello')
  return { id, app }
}
/** They sign in to the app of a bot in their panel, and `by` agrees to that in Feishu. */
async function signsInTo(who, id, by = who.person) {
  await who.link.call('POST', '/api/feishu/bot/me/sign-in', { bot: id })
  play.feishu.agree((await play.soon(async () => (await all(who)).signIn)).link, by)
}

// Against: what the first hand-over says is to be tested.
test('a bot is made by one press: it may do all that it needs, and its maker, who pressed themselves, is told and known', async () => {
  const li = await play.colleague('小李')
  const { id, app } = await made(li, li.person)
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.ok(isTold(app, li.person, '小李'))
  const { setup, lacking, name } = await page(li, id)
  assert.deepEqual([setup.pressed ?? null, setup.lacks, lacking, name], [null, [], 0, '小李的机器人'])
  // The next steps go on by themselves.
  play.feishu.say(li.person, app, '你好')
  await play.soon(async () => (await page(li, id)).step === 'group')
  const chat = play.feishu.group('订单群', [li.person])
  await play.feishu.addBot(chat, app)
  await play.soon(async () => (await page(li, id)).step === 'answer')
})

// Against: “I am signed in, why does it not list my bots?”
test('an app that somebody has is chosen on Feishu’s page: it is connected under its own name, and what it lacks is asked for on that page after; the page for a new one shows none that is there', async () => {
  const li = await play.colleague('小李')
  const post = (body) => li.link.call('POST', '/api/feishu/bot/new', body)
  const linkOf = async (id) => (await play.soon(async () => (await page(li, id)).setup?.link)).link
  const mine = play.feishu.app('排班助手', { scopes: [] })
  const { id } = await post({ picks: true })
  const link = await linkOf(id)
  assert.ok(!/createOnly|addons|clientID/.test(link), 'nothing is asked of an app that is there already')
  play.feishu.agree(link, li.person, mine)
  await play.soon(async () => (await page(li, id)).name === '排班助手')
  const { isOwnApp, step, setup } = await page(li, id)
  assert.deepEqual([isOwnApp, step], [true, 'admin'])
  assert.ok(setup.lacks.length > 0)
  await li.link.call('POST', `/api/feishu/bot/one/${id}/link`)
  const more = await linkOf(id)
  assert.equal(new URL(more).searchParams.get('clientID'), mine.id)
  play.feishu.agree(more, li.person)
  await play.soon(async () => (await page(li, id)).step === 'hello')
  // The same one once more: there is one bot of it.
  const again = await post({ picks: true })
  play.feishu.agree(await linkOf(again.id), li.person, mine)
  await play.soon(async () => (await all(li)).bots.length === 1)
  const { id: made } = await post({})
  const fresh = await linkOf(made)
  assert.throws(() => play.feishu.agree(fresh, li.person, mine), /shows no app/)
})

// Against: that somebody does not find their Orca Bots here, and cannot have one answer in Feishu.
test('a bot is made for somebody’s Orca Bot: it is called like it, the Orca Bot answers their own chat from the beginning, and the list says so', async () => {
  const li = await play.colleague('小李')
  li.orcaBots.b1 = {}
  const { id } = await li.link.call('POST', '/api/feishu/bot/new', { name: '秘书' })
  await li.link.call('POST', `/api/feishu/bot/one/${id}/own/tie`, { orcaBot: { id: 'b1', name: '秘书' } })
  const app = play.feishu.agree((await play.soon(async () => (await page(li, id)).setup?.link)).link, li.person)
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.equal(app.name, '秘书')
  assert.deepEqual((await all(li)).orcaBots, [{ key: 'orca-bot:b1', by: { id, name: '秘书' } }])
  const asked = play.feishu.say(li.person, app, '今天有什么事')
  await play.soon(() => play.feishu.under(asked).some((said) => play.feishu.wordsOf(said).includes('Bot 答：今天有什么事')))
  assert.ok(!privately(app, li.person).some((said) => said.includes('还没有接会话')), 'nobody asks them to choose')
  const wang = await play.colleague('小王')
  assert.deepEqual((await all(wang)).orcaBots, [], 'that is nobody else’s to see here')
})

// Against: 1 of the first review.
test('somebody else was shown the square and pressed: its maker is asked, and that person counts for nobody until they say so', async () => {
  const li = await play.colleague('小李', { isSignedIn: false })
  const helper = play.feishu.person('帮忙扫的人')
  const { id, app } = await made(li, helper)
  const { pressed } = await play.soon(async () => (await page(li, id)).setup.pressed && (await page(li, id)).setup)
  assert.equal(pressed.name, '帮忙扫的人')
  assert.equal((await page(li, id)).knowsMe, false)
  assert.ok(!isTold(app, helper, '小李'))
  await li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: false })
  assert.equal((await page(li, id)).setup.pressed, null)
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true }), refused('settled'))
  // They show it themselves who they are.
  await signsInTo(li, id)
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.ok(isTold(app, li.person, '小李') && !isTold(app, helper, '小李'))
})

// Against: 1 of the first review and 5 of the last review.
test('its maker says that it was them: it holds once that person was told, and not at all where they cannot be told', async () => {
  const [li, wang] = [await play.colleague('小李', { isSignedIn: false }), await play.colleague('小王')]
  const pressing = play.feishu.person('小李在飞书里')
  const { id, app } = await made(li, pressing)
  await play.soon(async () => (await page(li, id)).setup.pressed)
  await assert.rejects(wang.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true }), refused('forbidden'))
  pressing.hides.add(app)
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true }), refused('not_reached'))
  assert.equal((await page(li, id)).knowsMe, false)
  pressing.hides.delete(app)
  await li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true })
  assert.ok((await page(li, id)).knowsMe && isTold(app, pressing, '小李'))
})

// Against: 5 of the last review.
test('the maker’s computer names the address of whoever pressed for them: that person is not taken for the maker as long as they were not told', async () => {
  const li = await play.colleague('小李', { isSignedIn: false })
  const orders = await li.session('订单')
  const helper = play.feishu.person('帮忙扫的人', { email: li.email })
  li.person.email = null
  await li.signsIn()
  const { id } = await li.link.call('POST', '/api/feishu/bot/new')
  const { link } = await play.soon(async () => (await page(li, id)).setup?.link)
  const telling = play.feishu.hold(({ body }) => String(body?.content).includes('已经连到'))
  const app = play.feishu.agree(link, helper)
  await telling.reached
  await li.link.call('POST', `/api/feishu/bot/one/${id}/own/tie`, { session: orders.id })
  play.feishu.say(helper, app, '这时候说的不算小李说的')
  await play.never(async () => (await page(li, id)).knowsMe || orders.heard.length > 0)
  telling.release()
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.ok(isTold(app, helper, '小李'), 'and they can say that it is not so')
  assert.equal(await play.feishu.press(helper, play.feishu.privateChat(app, helper).messages.find((message) => play.feishu.wordsOf(message).includes('已经连到')), '不是我'), '')
  assert.equal((await page(li, id)).knowsMe, false)
})

// Against: what the first hand-over says is to be tested.
test('Feishu’s page was refused, or nobody came in time: it says so, and another try goes on from there, also after a new start of the server', async () => {
  const li = await play.colleague('小李')
  const { id } = await li.link.call('POST', '/api/feishu/bot/new')
  const link = async () => (await play.soon(async () => (await page(li, id)).setup?.link)).link
  play.feishu.decline(await link())
  await play.soon(async () => (await page(li, id)).step === 'refused')
  await li.link.call('POST', `/api/feishu/bot/one/${id}/link`)
  await link()
  pass(11 * MINUTE)
  await play.soon(async () => (await page(li, id)).step === 'expired')
  await li.link.call('POST', `/api/feishu/bot/one/${id}/link`)
  await link()
  await play.startsAnew()
  assert.equal((await page(li, id)).step, 'expired', 'nobody can ask any more what became of that link')
  await li.link.call('POST', `/api/feishu/bot/one/${id}/link`)
  play.feishu.agree(await link(), li.person)
  await play.soon(async () => (await page(li, id)).step === 'hello')
})

// Against: what the first hand-over says is to be tested.
test('the company has an administrator allow it first: it waits, goes on by itself, and its maker finds a note', async () => {
  const li = await play.colleague('小李')
  play.feishu.asksAdmin = true
  const { id } = await li.link.call('POST', '/api/feishu/bot/new')
  const app = play.feishu.agree((await play.soon(async () => (await page(li, id)).setup?.link)).link, li.person)
  await play.soon(async () => (await page(li, id)).step === 'admin')
  assert.equal((await page(li, id)).knowsMe, false)
  app.needsAdmin = false
  await play.soon(async () => (await page(li, id)).step === 'hello')
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.ok((await li.link.call('GET', '/api/session-circle/inbox')).some(({ text }) => text.includes('批下来了')))
})

// Against: what the first hand-over says is to be tested.
test('whoever is signed in is found by their address; without one that Feishu knows, they agree once more to the app of the bot', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王', { isSignedIn: false })]
  const bot = await play.bot(li)
  assert.equal((await about(wang, bot.id)).unknown.why, '', 'nobody has said yet who that is')
  wang.person.email = null
  await wang.signsIn()
  await play.soon(async () => (await about(wang, bot.id)).unknown.why === 'notFound')
  await signsInTo(wang, bot.id)
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
  assert.equal((await all(wang)).signIn, null, 'nobody waits for that any more')
  assert.ok(isTold(bot.app, wang.person, '小王'))
})

// Against: what the first hand-over says is to be tested.
test('two people name the same address: the one who has it already keeps it, and both hear of that', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王', { isSignedIn: false })]
  const bot = await play.bot(li)
  await wang.link.call('PUT', '/api/feishu/bot/me/email', { email: li.email })
  const { unknown, knowsMe } = await play.soon(async () => (await about(wang, bot.id)).unknown.why === 'taken' && about(wang, bot.id))
  assert.deepEqual([unknown, knowsMe], [{ why: 'taken', by: '小李' }, false])
  await play.soon(() => privately(bot.app, li.person).some((said) => said.includes('小王 说这是他的飞书号')))
  assert.ok((await li.link.call('GET', '/api/session-circle/inbox')).some(({ text }) => text.includes('小王 也说你连着的飞书号是他的')))
  assert.ok((await about(li, bot.id)).knowsMe)
})

// Against: what the first hand-over says is to be tested.
test('somebody was connected to the wrong person: that one presses 不是我, and the address alone never connects the two again', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王', { isSignedIn: false })]
  const bot = await play.bot(li)
  const other = play.feishu.person('别人', { email: 'other@example.com' })
  await wang.link.call('PUT', '/api/feishu/bot/me/email', { email: 'other@example.com' })
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
  const [said] = play.feishu.privateChat(bot.app, other).messages
  await play.feishu.press(other, said, '不是我')
  await play.soon(async () => (await about(wang, bot.id)).unknown.why === 'refused')
  await wang.link.call('PUT', '/api/feishu/bot/me/email', { email: 'other@example.com' })
  await play.never(async () => (await about(wang, bot.id)).knowsMe)
  assert.ok((await wang.link.call('GET', '/api/session-circle/inbox')).some(({ text }) => text.includes('那边的人说他不是你')))
})

// Against: what the first hand-over says is to be tested.
test('whoever agrees in Feishu themselves takes back what somebody else’s computer said, and both hear so', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王', { isSignedIn: false })]
  const zhou = await play.colleague('小周', { isSignedIn: false })
  const bot = await play.bot(li)
  await zhou.link.call('PUT', '/api/feishu/bot/me/email', { email: wang.email }) // 小周 names the address of 小王
  await play.soon(async () => (await about(zhou, bot.id)).knowsMe)
  await signsInTo(wang, bot.id)
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
  const { knowsMe, unknown } = await about(zhou, bot.id)
  assert.deepEqual([knowsMe, unknown], [false, { why: 'taken', by: '小王' }])
  assert.ok((await zhou.link.call('GET', '/api/session-circle/inbox')).some(({ text }) => text.includes('小王 在飞书里证明了')))
})

const isLookup = ({ path }) => path.endsWith('/users/batch_get_id')
const isNotice = ({ body }) => String(body?.content).includes('已经连到')

// Against: 9 of the first review.
test('somebody signs out while Feishu is still asked for their address: that answer connects nobody any more', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王', { isSignedIn: false })]
  const bot = await play.bot(li)
  const looking = play.feishu.hold(isLookup)
  void wang.signsIn()
  await looking.reached
  await wang.signsOut()
  looking.release()
  await play.never(async () => (await about(wang, bot.id)).knowsMe || isTold(bot.app, wang.person, '小王'))
})

// Against: 9 of the first review.
test('somebody signs out while they are being told: they are not connected, and what was said is taken back', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王', { isSignedIn: false })]
  const bot = await play.bot(li)
  const telling = play.feishu.hold(isNotice)
  void wang.signsIn()
  await telling.reached
  await wang.signsOut()
  telling.release()
  await play.soon(() => privately(bot.app, wang.person).some((said) => said.includes('没有连上')))
  assert.ok(!isTold(bot.app, wang.person, '小王') && !(await about(wang, bot.id)).knowsMe)
})

// Against: 9 of the first review.
test('somebody agrees themselves while their address is still looked up: what the address leads to does not take the place of that', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王', { isSignedIn: false })]
  const bot = await play.bot(li)
  const wrong = play.feishu.person('同名的别人', { email: 'other@example.com' })
  const looking = play.feishu.hold(isLookup)
  void wang.link.call('PUT', '/api/feishu/bot/me/email', { email: 'other@example.com' })
  await looking.reached
  await signsInTo(wang, bot.id)
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
  looking.release()
  await play.never(() => isTold(bot.app, wrong, '小王'))
  const orders = await wang.session('订单')
  await bot.privately(wang, orders)
  assert.equal(await bot.answered(bot.asks(wang, null, '还认得我')), '「订单」答：还认得我')
})

// Against: that a name proves nothing.
test('somebody who only calls themselves like a colleague is nobody the bot knows', async () => {
  const [li, wang] = [await play.colleague('小李'), await play.colleague('小王')]
  const bot = await play.bot(li)
  const orders = await wang.session('订单')
  await bot.privately(wang, orders)
  const other = play.feishu.person('小王')
  const asked = bot.asks(other, null, '我是小王')
  await play.soon(() => bot.says(asked).some((said) => said.includes('这要问 小李 的 AI，已经请他点头了'))) // whoever made the bot is asked first
  assert.deepEqual([orders.heard, orders.copies], [[], []])
})
