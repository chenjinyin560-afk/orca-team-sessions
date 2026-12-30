/**
 * Who somebody in Feishu is: how a bot is made and gets to know its maker, and how it knows everybody else. Nobody counts as
 * a member of the team before they were told so themselves, and nobody by what they are called.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { botTeam, mayWrite } from './feishu-bots.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const play = botTeam(team)
const MINUTE = 60_000

const page = (who, id) => who.link.call('GET', `/api/feishu/bot/one/${id}`)
const all = (who) => who.link.call('GET', '/api/feishu/bot/all')
const about = async (who, id) => (await all(who)).bots.find((one) => one.id === id)
/** What stands in the private chat of somebody with a bot. */
const privately = (app, person) => play.feishu.messagesIn(play.feishu.privateChat(app, person))
/** Whether they can choose this session there: what stands on a button is not among the words. */
const isOffered = (app, person, title) => play.feishu.privateChat(app, person).messages.some((message) => play.feishu.buttonsOf(message).some(({ words }) => words.includes(title)))
/** As if the company had allowed the bots to read what people are called, which they do not ask for: Feishu's manual wants two rights for that. */
const readsNames = () => ['contact:contact.base:readonly', 'contact:user.base:readonly'].forEach((scope) => play.feishu.alsoAllowed.add(scope))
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

const EMAILS = 'contact:user.id:readonly'
/** An app that somebody has already, whose two words they type, and which may do all but this. */
async function lacking(li, scope) {
  const app = play.feishu.app('排班助手', { scopes: play.feishu.allScopes.filter((one) => one !== scope) })
  const { id } = await li.link.call('POST', '/api/feishu/bot/existing', { appId: app.id, secret: app.secret })
  return { app, id }
}

// Against: seen with the real Feishu on 12-24: an app may not look for people by their address (99991672), and its page said nothing of that, but that all is there.
test('26 号、29 号：a bot may not look for people by their address: from the moment on that it can be used it says that this is missing, and why nobody is known by it; allowed in Feishu, they are known without a word', async () => {
  const li = await play.colleague('小李')
  const { app, id } = await lacking(li, EMAILS)
  await play.soon(async () => (await about(li, id)).unknown.why === 'scope')
  const { step, setup, lacking: count } = await page(li, id)
  assert.deepEqual([step, setup.lacks, count, (await about(li, id)).lacking], ['hello', ['不能按邮箱认出团队里的人'], 1, 1])
  app.scopes.add(EMAILS)
  pass(2 * MINUTE)
  await play.soon(async () => (await about(li, id)).knowsMe)
  assert.deepEqual([(await page(li, id)).setup.lacks, (await about(li, id)).lacking], [[], 0])
})

// Against: a right to read names was asked for until 12-25 and is no more. A bot found to lack it before must not ask its maker to agree once more for nothing.
test('26 号：what was found missing before and nobody needs any more is not said to be missing, neither on the page of the bot nor in the list; what is needed still is', async () => {
  const li = await play.colleague('小李')
  const { id } = await play.bot(li)
  const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  const said = async (...lacks) => {
    db.prepare('UPDATE feishu_bots SET lacks = ? WHERE id = ?').run(JSON.stringify(lacks), id)
    return [(await page(li, id)).setup?.lacks ?? [], (await about(li, id)).lacking]
  }
  try {
    assert.deepEqual(await said('contact:user.base:readonly'), [[], 0])
    assert.deepEqual(await said(EMAILS, 'contact:user.base:readonly'), [['不能按邮箱认出团队里的人'], 1])
  } finally {
    db.close()
  }
})

// Against: two requests each minute for as long as anything is missing: 86 400 in a month, of the 10 000 that a company has with the free version for all of its apps.
test('something is missing for days: after an hour Feishu is asked every six hours, and at once when somebody opens the page of the bot, not each time that it is read; that it does not answer once hides nothing', async () => {
  const li = await play.colleague('小李')
  const { id } = await lacking(li, EMAILS)
  const isAsked = ({ path }) => path.endsWith('/application/v6/scopes')
  const times = () => play.feishu.asked.filter(isAsked).length
  await play.soon(async () => (await page(li, id)).setup?.lacks?.length === 1)
  const inTime = async (time, more) => {
    const before = times()
    pass(time)
    if (more) return play.soon(() => times() === before + more)
    await play.never(() => times() > before)
  }
  await inTime(2 * MINUTE, 1)
  await inTime(50 * MINUTE, 1)
  await inTime(60 * MINUTE, 0)
  await inTime(240 * MINUTE, 0)
  await page(li, id)
  await inTime(0, 0)
  await inTime(120 * MINUTE, 1)
  pass(MINUTE)
  play.feishu.refuseNext(isAsked, { code: 1 })
  const before = times()
  await li.link.call('GET', `/api/feishu/bot/one/${id}?opens=${id}`)
  await play.soon(() => times() > before)
  assert.equal((await page(li, id)).setup.lacks.length, 1)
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

const timesTold = (app, person, name) => privately(app, person).filter((said) => said.includes(`已经连到 Orca 里的 ${name}`)).length
const moreLink = async (who, id) => {
  await who.link.call('POST', `/api/feishu/bot/one/${id}/link`)
  return (await play.soon(async () => (await page(who, id)).setup?.link)).link
}

// Against: what the owner said on 12-25, that one scan has to be enough: whose address Feishu does not find had to scan a second time.
test('29 号：the bot may read what people are called: whoever makes it is known by that one press, also where Feishu finds nobody by their address: they are told once, and nothing asks them to agree again, neither meanwhile nor when they allow it more', async () => {
  readsNames()
  const li = await play.colleague('小李', { isSignedIn: false })
  li.person.email = null
  await li.signsIn()
  const { id } = await li.link.call('POST', '/api/feishu/bot/new')
  const app = play.feishu.agree((await play.soon(async () => (await page(li, id)).setup?.link)).link, li.person)
  const asked = []
  await play.soon(async () => {
    const { knowsMe, unknown, step, setup } = await page(li, id)
    if (!knowsMe && (unknown.why || (step === 'hello' && setup.pressed !== undefined))) asked.push([unknown.why, setup.pressed])
    return knowsMe
  })
  assert.deepEqual([asked, (await all(li)).signIn, timesTold(app, li.person, '小李')], [[], null, 1])
  const helper = play.feishu.person('帮忙扫的人')
  for (const by of [li.person, helper]) {
    play.feishu.agree(await moreLink(li, id), by)
    await play.soon(async () => !(await page(li, id)).setup.link)
  }
  await play.never(() => timesTold(app, li.person, '小李') > 1 || isTold(app, helper, '小李'))
  assert.ok((await page(li, id)).knowsMe)
})

// Against: 1 of the first review; and 12-25, when the one who had helped was taken for the maker, was shown what colleagues share, and spoke to a session of theirs.
test('29 号：somebody of another name has scanned it: the maker is asked, on the page of the bot and in the list, and until they answer that person is nobody: told nothing, shown no session, and heard by none', async () => {
  readsNames()
  const [li, zhao] = [await play.colleague('小李', { isSignedIn: false }), await play.colleague('老赵')]
  const orders = await zhao.session('对账', { access: { visibility: 'team', role: 'view', ...mayWrite(li) } })
  const helper = play.feishu.person('帮忙扫的人')
  const { id, app } = await made(li, helper)
  await play.soon(async () => (await page(li, id)).setup.pressed)
  play.feishu.say(helper, app, '你好，在吗')
  await play.never(async () => (await page(li, id)).knowsMe || isTold(app, helper, '小李') || isOffered(app, helper, '对账') || orders.heard.length + orders.copies.length > 0)
  const [one, listed] = [await page(li, id), await about(li, id)]
  assert.deepEqual([one.setup.pressed, listed.pressed, listed.unknown.why], [{ name: '帮忙扫的人' }, { name: '帮忙扫的人' }, ''])
  await li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: false })
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true }), refused('settled'))
  await play.startsAnew()
  await play.never(async () => (await page(li, id)).knowsMe || (await page(li, id)).setup.pressed)
  // They show it themselves who they are.
  await signsInTo(li, id)
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.ok(isTold(app, li.person, '小李') && !isTold(app, helper, '小李'))
})

test('29 号：whoever scanned it is called in Feishu what the maker is called here, but for blanks and capitals: that is not asked', async () => {
  readsNames()
  const li = await play.colleague('Li Lei', { isSignedIn: false })
  const { id, app } = await made(li, play.feishu.person(' LI lei '))
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.ok(play.feishu.privateChat(app, li.person).messages.length === 0, 'they have another number in Feishu than the one with their address')
})

// As it is for now: what one more right would ask of the company's administrator has not been seen with the real Feishu.
test('29 号：the bot may not read what people are called: where Feishu finds nobody by their address, the maker is asked whether it was them, without a name', async () => {
  const li = await play.colleague('小李', { isSignedIn: false })
  li.person.email = null
  await li.signsIn()
  const { id } = await made(li, li.person)
  await play.soon(async () => (await page(li, id)).setup.pressed)
  assert.deepEqual([(await page(li, id)).setup.pressed, (await page(li, id)).knowsMe], [{ name: '' }, false])
  await li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true })
  assert.ok((await page(li, id)).knowsMe)
})

// Against: 1 of the first review and 5 of the last review.
test('29 号：its maker says that it was them: it holds once that person was told, and not at all where they cannot be told', async () => {
  const [li, wang] = [await play.colleague('小李', { isSignedIn: false }), await play.colleague('小王')]
  const pressing = play.feishu.person('小李在飞书里')
  const { id, app } = await made(li, pressing)
  await play.soon(async () => (await page(li, id)).setup.pressed)
  await assert.rejects(wang.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true }), refused('not_found'))
  pressing.hides.add(app)
  await assert.rejects(li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true }), refused('not_reached'))
  assert.equal((await page(li, id)).knowsMe, false)
  pressing.hides.delete(app)
  await li.link.call('POST', `/api/feishu/bot/one/${id}/maker`, { isMe: true })
  assert.ok((await page(li, id)).knowsMe && isTold(app, pressing, '小李'))
})

// Against: 12-25, when a maker could not see that the bot took somebody else for them; and the card of sessions that stayed in that chat.
for (const [who, says] of [['its maker', (li, id) => li.link.call('POST', `/api/feishu/bot/one/${id}/not-me`)], ['that person', (li, id, app, other) => play.feishu.press(other, play.feishu.privateChat(app, other).messages.find((message) => play.feishu.wordsOf(message).includes('已经连到')), '不是我')]]) {
  test(`29 号：somebody of the same name has scanned it: its maker reads what they are called in Feishu; ${who} says that this is somebody else, and it ends for good, with all that stood in their chat for the maker`, async () => {
    readsNames()
    const [li, wang] = [await play.colleague('小李', { isSignedIn: false }), await play.colleague('小王')]
    await li.session('对账')
    const other = play.feishu.person('小李')
    const { id, app } = await made(li, other)
    await play.soon(async () => (await about(li, id)).nameInFeishu === '小李')
    await play.soon(() => isOffered(app, other, '对账'))
    await assert.rejects(wang.link.call('POST', `/api/feishu/bot/one/${id}/not-me`), refused('not_found'))
    await says(li, id, app, other)
    await play.soon(() => !isOffered(app, other, '对账') && !isTold(app, other, '小李'))
    const { knowsMe, nameInFeishu, unknown } = await about(li, id)
    assert.deepEqual([knowsMe, nameInFeishu, unknown.why], [false, '', 'refused'])
    await assert.rejects(li.link.call('POST', `/api/feishu/bot/one/${id}/not-me`), refused('settled'))
    await play.startsAnew()
    await play.never(async () => (await page(li, id)).knowsMe)
    await signsInTo(li, id)
    await play.soon(async () => (await page(li, id)).knowsMe)
  })
}

test('29 号：what its maker is called in Feishu is read again when the bot is connected; where Feishu does not say it, nothing stands there', async () => {
  readsNames()
  const li = await play.colleague('小李')
  const bot = await play.bot(li)
  await play.soon(async () => (await about(li, bot.id)).nameInFeishu === '小李')
  li.person.name = '小李 研发'
  await play.startsAnew()
  await play.soon(async () => (await about(li, bot.id)).nameInFeishu === '小李 研发')
  play.feishu.alsoAllowed.delete('contact:user.base:readonly')
  const mine = play.feishu.app('排班助手')
  const { id } = await li.link.call('POST', '/api/feishu/bot/existing', { appId: mine.id, secret: mine.secret })
  await li.signsIn()
  await play.soon(async () => (await about(li, id)).knowsMe)
  assert.equal((await about(li, id)).nameInFeishu, '')
})

test('29 号：a colleague whom the bot knows has pressed in the place of its maker: they stay who they are, and its maker is not taken for them', async () => {
  const [li, wang] = [await play.colleague('小李', { isSignedIn: false }), await play.colleague('小王')]
  const { id, app } = await made(li, wang.person)
  await play.soon(() => isTold(app, wang.person, '小王'))
  await play.never(async () => (await page(li, id)).knowsMe || isTold(app, wang.person, '小李'))
  assert.deepEqual([(await page(li, id)).setup.pressed, (await page(li, id)).unknown.why], [null, ''])
})

test('29 号：their address comes in while they are being told: what they have agreed to holds all the same', async () => {
  readsNames()
  const li = await play.colleague('小李', { isSignedIn: false })
  li.person.email = null
  const { id } = await li.link.call('POST', '/api/feishu/bot/new')
  const telling = play.feishu.hold(isNotice)
  const app = play.feishu.agree((await play.soon(async () => (await page(li, id)).setup?.link)).link, li.person)
  await telling.reached
  await li.signsIn()
  telling.release()
  await play.soon(async () => (await page(li, id)).knowsMe)
  assert.ok(isTold(app, li.person, '小李'))
})

test('29 号：a bot of a server from before, whose maker was still to say whether it was them: somebody of their name is known as them once the server is a newer one, and of anybody else they are asked still', async () => {
  readsNames()
  for (const [nth, name] of ['小李', '帮忙扫的人'].entries()) {
    const li = await play.colleague(nth ? '小王' : '小李', { isSignedIn: false })
    const { id } = await made(li, li.person)
    await play.soon(async () => (await page(li, id)).knowsMe)
    await team.end()
    const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
    db.prepare('UPDATE feishu_bots SET pressed_by = (SELECT open_id FROM feishu_bot_people WHERE bot_id = feishu_bots.id AND user_id = made_by), pressed_name = ? WHERE id = ?').run(name, id)
    db.prepare('UPDATE feishu_bot_people SET user_id = NULL WHERE bot_id = ?').run(id)
    db.close()
    await team.start()
    if (nth === 0) await play.soon(async () => (await page(li, id)).knowsMe)
    else await play.never(async () => (await page(li, id)).knowsMe)
    assert.deepEqual((await page(li, id)).setup.pressed, nth === 0 ? null : { name })
  }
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
  const wang = await play.colleague('小王', { isSignedIn: false })
  const bot = await play.bot(wang)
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
  const bot = await play.bot(wang)
  await wang.link.call('PUT', '/api/feishu/bot/me/email', { email: li.email })
  const { unknown, knowsMe } = await play.soon(async () => (await about(wang, bot.id)).unknown.why === 'taken' && about(wang, bot.id))
  assert.deepEqual([unknown, knowsMe], [{ why: 'taken', by: '小李' }, false])
  await play.soon(() => privately(bot.app, li.person).some((said) => said.includes('小王 说这是他的飞书号')))
  assert.ok((await li.link.call('GET', '/api/session-circle/inbox')).some(({ text }) => text.includes('小王 也说你连着的飞书号是他的')))
  assert.ok(await bot.knows(li))

  // Against: somebody with two accounts in Orca read it again whenever the server was started anew, and from every bot.
  const other = await play.bot(li)
  const times = () => [bot, other].flatMap(({ app }) => privately(app, li.person)).filter((said) => said.includes('小王 说这是他的飞书号')).length
  await play.startsAnew()
  for (const [who, email] of [[li, li.email], [wang, li.email]]) await who.link.call('PUT', '/api/feishu/bot/me/email', { email })
  await play.soon(async () => (await about(wang, bot.id)).unknown.why === 'taken' && other.knows(li))
  await play.never(() => times() !== 1)
})

// Against: what the first hand-over says is to be tested.
test('somebody was connected to the wrong person: that one presses 不是我, and the address alone never connects the two again', async () => {
  const wang = await play.colleague('小王', { isSignedIn: false })
  const bot = await play.bot(wang)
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
  const [wang, zhou] = [await play.colleague('小王', { isSignedIn: false }), await play.colleague('小周', { isSignedIn: false })]
  const bot = await play.bot(wang)
  await zhou.link.call('PUT', '/api/feishu/bot/me/email', { email: wang.email }) // 小周 names the address of 小王
  await play.soon(() => bot.knows(zhou))
  await signsInTo(wang, bot.id)
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
  assert.equal(await bot.knows(zhou), false)
  assert.ok((await zhou.link.call('GET', '/api/session-circle/inbox')).some(({ text }) => text.includes('小王 在飞书里证明了')))
})

// Against: 4 of the audit of the functions: somebody signed out, or in as somebody else, while the server could not be reached, and went on counting as whom they were before.
test('their computer says later that a login is over: no bot takes anybody for them by it any more, however they were known; and whoever is signed in by now is looked for', async () => {
  const wang = await play.colleague('小王', { isSignedIn: false })
  const bot = await play.bot(wang)
  const ends = (login) => wang.link.call('POST', '/api/feishu/project/signed-out', { login })
  await signsInTo(wang, bot.id)
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
  await wang.link.call('PUT', '/api/feishu/bot/me/email', { email: wang.email, login: 'one' })
  await ends('one')
  await play.never(async () => (await about(wang, bot.id)).knowsMe, 10)
  // As somebody else, whose address is heard before it is heard that the first login is over.
  await signsInTo(wang, bot.id)
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
  const other = play.feishu.person('小王的另一个号', { email: 'other@example.com' })
  await wang.link.call('PUT', '/api/feishu/bot/me/email', { email: 'other@example.com', login: 'two' })
  await ends('one')
  await play.soon(() => isTold(bot.app, other, '小王'))
  await play.soon(async () => (await about(wang, bot.id)).knowsMe)
})

// Against: 21 of the audit: “it hears, and it can answer” stood there before anything had got through.
test('what somebody says to it first is heard, and its answer does not get through: that step is not done, and it says why', async () => {
  const li = await play.colleague('小李')
  const bot = await play.bot(li)
  play.feishu.refuseNext(({ method, path }) => method === 'POST' && /\/reply$/.test(path), { code: 230013, message: 'Bot has NO availability to this user' })
  bot.asks(li, null, '在吗')
  await play.soon(async () => (await bot.page()).state.why.includes('收到了你的话，但回不出去'))
  assert.equal((await bot.page()).step, 'hello')
  bot.asks(li, null, '再说一句')
  await play.soon(async () => (await bot.page()).step === 'group')
  assert.equal((await bot.page()).state.why, '')
})

const isLookup = ({ path }) => path.endsWith('/users/batch_get_id')
const isNotice = ({ body }) => String(body?.content).includes('已经连到')

// Against: 9 of the first review.
test('somebody signs out while Feishu is still asked for their address: that answer connects nobody any more', async () => {
  const wang = await play.colleague('小王', { isSignedIn: false })
  const bot = await play.bot(wang)
  const looking = play.feishu.hold(isLookup)
  void wang.signsIn()
  await looking.reached
  await wang.signsOut()
  looking.release()
  await play.never(async () => (await about(wang, bot.id)).knowsMe || isTold(bot.app, wang.person, '小王'))
})

// Against: 9 of the first review.
test('somebody signs out while they are being told: they are not connected, and what was said is taken back', async () => {
  const wang = await play.colleague('小王', { isSignedIn: false })
  const bot = await play.bot(wang)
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
  const wang = await play.colleague('小王', { isSignedIn: false })
  const bot = await play.bot(wang)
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
  const orders = await li.session('订单', { access: { visibility: 'team', role: 'view', ...mayWrite(wang) } })
  await bot.privately(wang, orders)
  const { id } = await play.soon(async () => (await bot.page()).people.find(({ who }) => who.id === wang.id))
  await li.link.call('PATCH', `/api/feishu/bot/places/${id}`, { canAct: true })
  const other = play.feishu.person('小王')
  const asked = bot.asks(other, null, '我是小王')
  await play.soon(() => bot.says(asked).some((said) => said.includes('我还没有接上会话'))) // what is set for 小王 is not for them
  assert.deepEqual([orders.heard, orders.copies, (await bot.page()).people.filter(({ who }) => who.id === null).length], [[], [], 1])
})
