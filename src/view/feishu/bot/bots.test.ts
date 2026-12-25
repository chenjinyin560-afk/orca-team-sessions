/**
 * The bots in the panel, by what a person sees and presses there. The first ones are against what somebody asked on the first
 * day: why are not all of my bots here?
 * Against: Codex 1, 2, 3 and 8 of the first review of the bots, 1 of the last one, 4 of the review of the manuals; the square
 * that a phone cannot read, and the second one that has to come by itself.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Bot, Place } from '../../../feishu/bot/protocol'
import { agentOf } from '../../../agents'
import { ann, bob, NOON, type Page } from '../../test/kit'
import { acts, all, answerer, beside, bot, chat, choice, choices, choose, entry, isNow, openBot, openFeishu, openPlace, painted, place } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})
const LINK = { link: 'https://open.example.com/page?user_code=ONE', until: NOON + 600_000 }
const one = (about: Partial<Bot>) => ({ 'feishu.bot.one': bot(about) })
const dialog = () => page.root.querySelector('[role=dialog]')?.textContent?.replace(/\s+/g, ' ') ?? ''

// ----- which bots there are, and one more -----

const NONE = { 'feishu.bot.all': all({ bots: [], chats: [] }) }

test('26 号：nobody has connected a bot yet: there are two ways to one, and the one that is there already is chosen on Feishu’s page, which lists all of them', async () => {
  page = await openFeishu(NONE)
  await page.click('机器人')
  assert.ok(page.shows('还没有接进来的机器人'))
  assert.deepEqual([...page.root.querySelectorAll('.feishu-ones .u-row')].map(({ textContent }) => textContent), ['建一个机器人用飞书扫一次码，一分钟就好', '接一个已有的机器人你建过的应用都列在飞书那一页里，选一个就接上'])
  await page.click('建一个机器人')
  assert.deepEqual(acts(page), [{ do: 'new' }])
})

// Against: “I am signed in, why does it not list my bots?”
test('an app that somebody has is chosen on Feishu’s page: it says so, and that it must not be connected anywhere else', async () => {
  page = await openFeishu({ ...NONE, 'feishu.bot.act': { id: 'b1' }, ...one({ isOwnApp: true, knowsMe: false, step: 'confirm', setup: { step: 'confirm', link: { ...LINK, isForMore: false } } }) })
  await page.click('机器人')
  await page.click('接一个已有的机器人')
  assert.deepEqual(acts(page), [{ do: 'new', picks: true }])
  assert.ok(beside(page).includes('在飞书的页面里选一个你已有的应用') && beside(page).includes('先在那边断开，不然消息会被分走'))
})

test('an app that somebody has: it says where its two words stand, opens that very page, and says that it can be connected in one place only', async () => {
  page = await openFeishu(NONE)
  await page.click('机器人')
  await page.click('自己填 App ID 和 App Secret')
  assert.ok(dialog().includes('凭证与基础信息') && dialog().includes('一个应用只能连一处') && dialog().includes('先在那边断开'))
  await page.click('打开开发者后台')
  await page.type('#feishu-app-id', 'cli_a1b2c3d4e5f6')
  await page.click('打开这个应用的那一页')
  assert.deepEqual(page.links, ['https://open.feishu.cn/app', 'https://open.feishu.cn/app/cli_a1b2c3d4e5f6/baseinfo'])
})

// ----- a bot with what it is in -----

test('each bot stands there with the groups and private chats that it is in: who answers there, and what people get; one that nobody answers in says so', async () => {
  const chats = [chat({ follows: true }), chat({ id: 'g2', name: '退款群', people: 4, answerer: null }), chat({ id: 'p1', kind: 'own', name: '', people: 0, who: { ...bob, isMe: false }, canAct: true, answerer: answerer({ title: '退款' }) })]
  page = await openFeishu({ 'feishu.bot.all': all({ chats }) })
  await page.click('机器人')
  const rows = [...page.root.querySelectorAll('.feishu-one-bot .u-row')].map(({ textContent }) => textContent!.replace(/\s+/g, ' '))
  assert.ok(rows[0]!.includes('小助手') && rows[0]!.includes('在 3 个群和私聊里') && rows[0]!.includes('已连接'))
  assert.ok(rows[1]!.includes('订单群') && rows[1]!.includes('5 人') && rows[1]!.includes('只回答 · 跟着机器人 · 订单'))
  assert.ok(rows[2]!.includes('退款群') && rows[2]!.includes('还没选会话'))
  assert.ok(rows[3]!.includes(`和${bob.name}的私聊`) && rows[3]!.includes('能动手 · 退款'))
})

// ----- who answers -----

// Against: “anybody can bind a bot of theirs to any session on their own computer”, and only once.
test('23 号：its maker chooses once which session answers for the bot, one that is only on this computer as well; it holds at once, can be taken back, and the groups follow it', async () => {
  const here = choice({ key: 'own', here: 'own', title: '还没共享的', project: 'web', isForTeam: false, isLocal: true })
  page = await openBot({ ...one({ bound: null, groups: [place({ answerer: null })] }), 'feishu.bot.choices': choices([here, choice({ key: 's3', title: '报表', project: 'shop' })]), 'feishu.bot.act': { undo: 'u1' } })
  assert.ok(beside(page).includes('由哪个会话回答') && beside(page).includes('选一个会话') && beside(page).includes('还没选会话'))
  await choose(page)
  assert.deepEqual([...page.root.querySelectorAll('.pick-title')].map(({ textContent }) => textContent), ['web', 'shop'])
  entry(page, '还没共享的')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [{ do: 'bind', bot: 'b1', who: { local: 'own' } }])
  assert.equal(page.root.querySelector('[role=dialog]'), null, 'nothing is asked after that')
  const bound = answerer({ key: 'here:x', here: 'own', title: '还没共享的', isForTeam: false })
  await isNow(page, one({ bound, groups: [place({ answerer: bound, follows: true }), place({ id: 'g2', name: '退款群', answerer: answerer({ title: '退款' }) })] }))
  assert.ok(beside(page).includes('会话留在你电脑上，只有回答发到飞书。'))
  assert.deepEqual([...page.root.querySelectorAll('.feishu-place')].map(({ textContent }) => textContent!.replace(/\s+/g, ' ')), ['订单群 5 人跟着机器人只回答', '退款群 5 人退款只回答'])
  await page.click('撤销')
  assert.deepEqual(acts(page).at(-1), { do: 'undo', undo: 'u1' })
})

test('24 号：one group gets another session, or follows the bot again: only that one, and at once', async () => {
  const [bound, other] = [answerer({ key: 's1' }), choice({ key: 's3', title: '报表' })]
  page = await openPlace({ ...one({ bound, groups: [place({ answerer: bound, follows: true })] }), 'feishu.bot.all': all({ chats: [chat({ follows: true })] }, { bound }), 'feishu.bot.choices': choices([choice(), other]) })
  await choose(page)
  assert.equal(page.root.querySelector('.pick-one[aria-selected=true]')!.textContent!.includes('跟着机器人'), true)
  entry(page, '报表')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [{ do: 'tie', place: 'g1', who: { session: 's3' }, hands: false }])
  await isNow(page, one({ bound, groups: [place({ answerer: answerer({ key: 's3', title: '报表' }) })] }))
  await choose(page)
  entry(page, '跟着机器人')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page).at(-1), { do: 'untie', place: 'g1' })
})

test('one of Orca’s own Bots can answer as well; where this Orca cannot say which there are, it says why', async () => {
  page = await openBot({ ...one({ bound: null }), 'feishu.bot.choices': choices([choice()], [{ id: 'o1', name: '秘书' }]) })
  await choose(page)
  entry(page, '秘书')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [{ do: 'bind', bot: 'b1', who: { orcaBot: { id: 'o1', name: '秘书' } } }])
  page.answers['feishu.bot.choices'] = { ...choices(), bots: null, whyNoBots: '要更新 Orca' }
  page.close()
  page = await openBot({ ...one({ bound: null }), 'feishu.bot.choices': { ...choices(), bots: null, whyNoBots: '要更新 Orca' } })
  await choose(page)
  assert.ok(entry(page, '现在选不了')!.textContent!.includes('要更新 Orca'))
})

test('an agent that cannot be kept to answering is chosen for the bot: it is said who can ask it then; and a server from before this shows nothing of it', async () => {
  page = await openBot(one({ bound: answerer({ onlyAnswers: 'asked', agent: agentOf('gemini') }) }))
  assert.ok(beside(page).includes('这种 AI 关不掉动手的能力，所以只答你和你点名的人') && beside(page).includes('你和你点名的人问它，话直接进这个会话') && !beside(page).includes('都能问它'))
  await isNow(page, one({ bound: undefined }))
  assert.ok(!beside(page).includes('由哪个会话回答'))
})

// Against: it was only said once it was chosen; and for somebody outside the team it could not be chosen at all.
test('25 号：such an agent can be chosen like any other, also for somebody outside the team: in the list it says whom it will answer, and so does what comes of it; where its owner alone asks, that is nothing to say', async () => {
  const offered = { 'feishu.bot.choices': choices([choice({ key: 's3', title: '报表' }), choice({ key: 's9', title: '调研', agent: agentOf('gemini'), onlyAnswers: 'asked' })], [{ id: 'o1', name: '秘书' }]) }
  const says = () => ['报表', '调研', '秘书'].map((name) => entry(page, name)!.textContent!.includes('只答你和你点名的人'))
  const alone = (who: { id: string | null; name: string; isMe: boolean }) => {
    const his = { id: 'p1', kind: 'own' as const, name: '', people: 0, link: null, follows: true, who }
    return openPlace({ ...one({ groups: [], people: [place(his)], bound: answerer() }), 'feishu.bot.all': all({ chats: [chat(his)] }), ...offered }, 'p1')
  }
  page = await openBot({ ...one({ bound: null }), ...offered })
  await choose(page)
  assert.deepEqual(says(), [false, true, true])
  entry(page, '调研')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [{ do: 'bind', bot: 'b1', who: { session: 's9' } }])
  assert.ok(page.shows('以后都由「调研」来答，只答你和你点名的人。单独选了会话的地方不变。'))
  page.close()

  page = await alone({ id: null, name: '小陈', isMe: false })
  await choose(page)
  assert.deepEqual(says(), [false, true, true])
  entry(page, '调研')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [{ do: 'tie', place: 'p1', who: { session: 's9' }, hands: false }])
  assert.ok(page.shows('小陈 私聊它，现在由「调研」来答，只答你和你点名的人。'))
  page.close()

  page = await alone({ ...ann, isMe: true })
  await choose(page)
  assert.deepEqual(says(), [false, false, false])
})

// Against: a private chat of somebody whom it does not answer said “只答点名的人”, and one’s own “只回答”, where all that one says goes into the session.
test('25 号：the list says of each private chat what that one person gets, and of one’s own that it can do something', async () => {
  const [gemini, claude] = [answerer({ onlyAnswers: 'asked', agent: agentOf('gemini') }), answerer()]
  const own = (id: string, name: string, about: Partial<Place>) => place({ id, kind: 'own', name: '', people: 0, link: null, who: { id, name, isMe: false }, ...about })
  page = await openBot(one({ bound: gemini, groups: [place({ answerer: gemini })], people: [own('p1', '小陈', { answerer: gemini }), own('p2', '小周', { answerer: gemini, canAct: true }), own('p3', '小王', { answerer: claude }), own('p4', ann.name, { answerer: claude, who: { ...ann, isMe: true } })] }))
  assert.deepEqual([...page.root.querySelectorAll('.feishu-place .noshrink')].map(({ textContent }) => textContent), ['只答点名的人', '不答他', '能动手', '只回答', '能动手'])
})

// Against: to answer in a group a session was opened to the whole team, and nobody said so afterwards.
test('22 号：a session that the whole team can open says so where it answers, with the way to end that; one that only its owner can open says nothing', async () => {
  page = await openBot(one({ bound: answerer(), groups: [] }))
  assert.ok(beside(page).includes('这个会话现在全团队能看。在飞书里答，不用共享它。改回来'))
  await isNow(page, one({ bound: answerer({ isForTeam: false }), groups: [] }))
  assert.ok(!beside(page).includes('全团队能看'))
})

// Against: on Windows a copy of Codex reads no file, which nobody would know who connects one.
test('a copy can look nothing up on the computer of that session: that is said', async () => {
  page = await openBot({ ...one({ bound: answerer({ agent: agentOf('codex'), onlyAnswers: 'sandbox' }) }), 'feishu.bot.reach': { reads: false } })
  await painted(page)
  assert.ok(beside(page).includes('在这台电脑上，它只照会话里说过的来答，不去翻文件。'))
})

// ----- a new session -----

// Against: “没有开成新会话：先选一个工作区”, in Feishu, after a new one was chosen here.
test('a new session is to answer in a group: it is asked in the same place in which workspace it begins, and that it can act is said there', async () => {
  page = await openPlace(one({ groups: [place({ answerer: null })] }))
  await choose(page)
  await page.click('新开一个会话…')
  await painted(page)
  assert.ok(page.shows('新开的会话能动手，所以在群里只答你和你点名的人。'))
  entry(page, 'shop')!.click()
  await page.tick(0)
  await painted(page)
  assert.deepEqual(acts(page), [{ do: 'beginIn', workspace: 'w2' }, { do: 'tie', place: 'g1', who: { session: 'new' }, hands: true }])
})

test('Orca has nothing open where it could begin: it says so, and nothing can be chosen', async () => {
  page = await openPlace({ ...one({ groups: [place({ answerer: null })] }), 'feishu.bot.beginIn': { workspaces: [], workspaceId: null } })
  await choose(page)
  await page.click('新开一个会话…')
  await painted(page)
  assert.ok(page.shows('先在 Orca 里打开一个文件夹'))
  assert.equal(page.root.querySelectorAll('.pick-one').length, 0)
})

// ----- what it may do -----

const PEOPLE = [{ openId: 'ou_me', name: '安', isNamed: false }, { openId: 'ou_bob', name: '博', isNamed: false }, { openId: 'ou_cai', name: '蔡', isNamed: true }]

// Against: “I can control in each group whether the bot only answers, or can write and change code”.
test('24 号：its owner lets a group have the bot do something, and names who: each press holds at once', async () => {
  const group = place({ canAct: false, actAll: false, mine: 'ou_me' })
  page = await openPlace({ ...one({ groups: [group] }), 'feishu.bot.people': PEOPLE })
  assert.equal(page.root.querySelector('[aria-label=权限] [aria-checked=true]')!.textContent!.startsWith('只回答'), true)
  assert.ok(!beside(page).includes('谁能叫它动手'))
  await page.click('能动手')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', canAct: true })
  await isNow(page, one({ groups: [{ ...group, canAct: true }] }))
  await painted(page)
  const names = [...page.root.querySelectorAll('.feishu-indent label')].map(({ textContent }) => textContent)
  assert.deepEqual(names, ['博', '蔡'], 'without its owner, who always can')
  await page.click('.feishu-indent label:first-child input')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', actor: { openId: 'ou_bob', name: '博', isNamed: true } })
  await page.click('群里所有人')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', canAct: true, actAll: true })
})

test('25 号：in a private chat it is changed for that one person', async () => {
  const his = { id: 'p1', kind: 'own' as const, name: '', people: 0, link: null, canAct: false, follows: true, who: { ...bob, isMe: false } }
  page = await openPlace({ ...one({ groups: [], people: [place(his)], bound: answerer() }), 'feishu.bot.all': all({ chats: [chat(his)] }) }, 'p1')
  assert.ok(beside(page).includes('这里改的会话和权限只对他的私聊有效') && !beside(page).includes('谁能叫它动手'))
  await page.click('能动手')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'p1', canAct: true })
})

// Against: somebody was removed from the team, and a person whom its owner had named got nothing but answers from then on, without the owner knowing of it.
test('86 号：beside whom its owner has named stands who is not named any more since somebody was removed; each is named again by a press of its own, and it is gone once it was read', async () => {
  const [bo, cai] = [{ openId: 'ou_bob', name: '博' }, { openId: 'ou_cai', name: '蔡' }]
  const group = (people: { openId: string; name: string }[], about: Partial<Place> = {}) => one({ groups: [place({ canAct: true, mine: 'ou_me', unnamed: { removed: ['丹'], people }, ...about })] })
  page = await openPlace({ ...group([bo, cai]), 'feishu.bot.people': PEOPLE })
  assert.ok(beside(page).includes('移除 丹 时，认不出是谁的 2 个人的点名也去掉了：博、蔡。要的话重新点。'))
  await page.click('重新点 蔡')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', actor: { ...cai, isNamed: true } })
  await isNow(page, group([bo]))
  await page.click('重新点')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', actor: { ...bo, isNamed: true } })
  await page.click('关掉')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', isUnnamedRead: true })
  await isNow(page, group([bo], { actAll: true }))
  assert.ok(!beside(page).includes('移除 丹'), 'everybody may')
  await isNow(page, one({ groups: [place({ canAct: true })] }))
  assert.ok(!beside(page).includes('移除'))
})

test('86 号：of a private chat it says the same', async () => {
  const his = { id: 'p1', kind: 'own' as const, name: '', people: 0, link: null, canAct: false, follows: true, who: { id: null, name: '蔡', isMe: false } }
  page = await openPlace({ ...one({ groups: [], people: [place({ ...his, unnamed: { removed: ['丹'], people: [{ openId: 'ou_cai', name: '' }] } })], bound: answerer() }), 'feishu.bot.all': all({ chats: [chat(his)] }) }, 'p1')
  assert.ok(beside(page).includes('移除 丹 时，认不出他是谁，他的“能动手”也关掉了。要的话重新开。'))
  await page.click('重新开')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'p1', canAct: true })
})

// Against: “the button says what it may do, and it is only asked not to”.
test('of an agent that cannot be kept to answering it is never said that it only answers, but whom it answers: its owner, and those whom they name, each of whom can be taken back', async () => {
  const group = place({ mine: 'ou_me', answerer: answerer({ onlyAnswers: 'asked', agent: agentOf('gemini') }) })
  page = await openPlace({ ...one({ groups: [group] }), 'feishu.bot.people': PEOPLE })
  await painted(page)
  assert.ok(beside(page).includes('谁能问它') && beside(page).includes('只答你和你点名的人') && !beside(page).includes('只回答'))
  await page.click('.feishu-indent label:last-child input')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', actor: { openId: 'ou_cai', name: '蔡', isNamed: false } })
})

// Against: “the owner of the bot decides that”.
test('people from other companies are in a group: that is said for as long as it answers there, and its owner says whether it does; where nobody knows, that is said', async () => {
  page = await openPlace(one({ bound: answerer(), groups: [place({ isExternal: true, waitsForOk: true, follows: true })] }))
  assert.ok(beside(page).includes('这个群里有公司外面的人，他们也看得到回答，所以还没有在这里答。'))
  await page.click('仍然接')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', outsideOk: true })
  await isNow(page, one({ groups: [place({ isExternal: true, waitsForOk: false })] }))
  await page.click('不在这里答')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', outsideOk: false })
  await isNow(page, one({ groups: [place({ isExternal: null })] }))
  assert.ok(beside(page).includes('没查到这个群里有没有公司外面的人'))
})

test('the company may ask no more of Feishu this month: the page of the bot says so and its row as well, also where nothing else is wrong', async () => {
  const state = { is: 'online' as const, why: '', usedUp: '这个月公司飞书应用的调用次数用完了，下个月 1 号恢复，或者请管理员升级飞书版本。' }
  page = await openBot({ ...one({ state }), 'feishu.bot.all': all({}, { state }) })
  assert.ok(beside(page).includes(`现在发不到飞书。${state.usedUp}`) && page.shows('飞书次数用完了') && !page.shows('已连接'), page.text())
})

// ----- what stands over its answers -----

// Against: everybody in a group read what the session is called, and its owner did not know that.
test('22 号：the name of a session stands over the answers in a group once its owner puts it there, beside which it says who reads it; of one that is not shared nobody can', async () => {
  const group = place({ head: '' })
  page = await openPlace(one({ groups: [group] }))
  await page.click('消息头样式')
  const shown = () => page.root.querySelector('.feishu-look b')!.textContent
  assert.ok(shown() === '安 的 AI' && !dialog().includes('群里每个人都看得到这个名字'))
  assert.ok(dialog().includes('最费飞书的调用次数，免费版别用'))
  await page.click('+ 会话名')
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', head: '{会话名}' })
  assert.ok(shown() === '安 的 AI · 订单' && dialog().includes('群里每个人都看得到这个名字'))
  await isNow(page, one({ groups: [{ ...group, head: '{会话名}', answerer: answerer({ here: 'file-1' }) }] }))
  assert.ok(shown() === '安 的 AI' && dialog().includes('这个会话没有共享，团队服务器不知道它叫什么，所以还是只写“安 的 AI”。') && !dialog().includes('群里每个人'))
})

test('22 号：in private it says that this one person reads the name, and nothing of that in the chat of its owner', async () => {
  const chatOf = (who: Place['who']) => ({ id: 'p1', kind: 'own' as const, name: '', people: 0, link: null, canAct: false, follows: true, who })
  for (const [who, isSaid] of [[{ ...bob, isMe: false }, true], [{ ...ann, isMe: true }, false]] as const) {
    page = await openPlace({ ...one({ groups: [], people: [place({ ...chatOf(who), head: '{会话名}' })], bound: answerer() }), 'feishu.bot.all': all({ chats: [chat(chatOf(who))] }) }, 'p1')
    await page.click('消息头样式')
    assert.equal(dialog().includes('他看得到这个名字。'), isSaid)
    if (isSaid) page.close()
  }
})

// ----- who somebody is -----

test('29 号：somebody of another name has pressed for the bot: its maker is asked whether that was them, one press answers it, and with no they are given a square of their own', async () => {
  page = await openBot({ ...one({ step: 'hello', knowsMe: false, setup: { step: 'hello', pressed: { name: '帮忙扫的人' }, lacks: [] } }), 'feishu.bot.all': all({}, { step: 'hello', knowsMe: false }) })
  assert.ok(beside(page).includes('在飞书里点同意的是 帮忙扫的人，是你吗？'))
  await page.click('不是我')
  assert.deepEqual(acts(page), [{ do: 'maker', bot: 'b1', isMe: false }, { do: 'signIn', bot: 'b1' }])
})

const BY_HAND = [{ what: '事件和回调都用“长连接”接收', link: 'https://open.feishu.cn/app/cli_1/event' }]

test('26 号、29 号：a bot that knows its maker can be used: it says so at once, and what is left is the way into a group; the private chat is there for whoever wants it', async () => {
  const known = (about = {}) => ({ ...one({ step: 'hello', isOwnApp: true, setup: { step: 'hello', pressed: null, lacks: [], byHand: BY_HAND }, groups: [place({ answerer: null })], ...about }), 'feishu.bot.all': all({}, { step: 'hello' }) })
  page = await openBot(known())
  assert.ok(beside(page).includes('已经能用了') && !page.shows('还差几步') && !page.shows('在飞书里跟它说一句'), beside(page))
  assert.ok(page.find('和它私聊') && !page.find('打开私聊') && beside(page).includes('进群了，还没有会话在那里答') && beside(page).includes('在“由哪个会话回答”里选一个，它就在群里答了'), beside(page))
  await page.click('跟它说话没有回')
  await page.click('去看')
  assert.deepEqual(page.links, [BY_HAND[0].link])
  // Somebody answers in a group already: what is left is to ask it there.
  await isNow(page, known({ groups: [place()] }))
  assert.ok(beside(page).includes('已经能用了') && page.find('去群里 @ 它'), beside(page))
  assert.deepEqual(acts(page), [], 'no second square comes by itself')
})

// Against: an app that may not look for people by their address: “能查的都齐了”, “建好了，授权了” and “已连接”, and nothing of what is missing until somebody had asked it in a group.
test('26 号：something is missing that a bot can do without: its page and its row say so from the moment on that it can be used, with one press for it; and where Feishu has not said what it may do, it is not said that all is there', async () => {
  const lacks = ['不能按邮箱认出团队里的人']
  const missing = (about: Partial<Bot>) => ({ ...one({ step: 'hello', setup: { step: 'hello', pressed: null, lacks, byHand: [] }, ...about }), 'feishu.bot.all': all({}, { step: 'hello', lacking: 1, ...about }) })
  page = await openBot(missing({}))
  assert.ok(beside(page).includes('已经能用了') && beside(page).includes(`少了 1 项权限。现在${lacks[0]}`) && page.shows('要补一次授权'), page.text())
  await page.click('补一次授权')
  assert.deepEqual(acts(page), [{ do: 'link', bot: 'b1' }])
  await isNow(page, missing({ knowsMe: false }))
  assert.ok(beside(page).includes('建好了，还少 1 项权限') && beside(page).includes('少了 1 项权限。现在') && !beside(page).includes('授权了'), beside(page))
  await isNow(page, missing({ knowsMe: false, isOwnApp: true }))
  assert.ok(beside(page).includes('能用了，还少 1 项权限') && !beside(page).includes('能查的都齐了') && !beside(page).includes('少了 1 项权限'), beside(page))
  await isNow(page, missing({ knowsMe: false, isOwnApp: true, setup: { step: 'hello', pressed: null, byHand: [] } }))
  assert.ok(beside(page).includes('权限齐不齐，没有查到') && !beside(page).includes('能查的都齐了'), beside(page))
})

test('29 号：whom the bot takes for this person in Feishu stands under their private chat; 不是我 ends it, and a square of their own is in the same place; without a name there is nothing', async () => {
  const known = (about = {}) => ({ ...one({ nameInFeishu: '小赵', ...about }), 'feishu.bot.all': all({}, about) })
  page = await openBot(known())
  assert.ok(page.shows('飞书里的 小赵') && page.find('不是我'), beside(page))
  await page.click('不是我')
  assert.deepEqual(acts(page), [{ do: 'notMe', bot: 'b1' }, { do: 'signIn', bot: 'b1' }])
  await isNow(page, { ...one({ knowsMe: false, nameInFeishu: '' }), 'feishu.bot.all': all({ signIn: { bot: 'b1', ...LINK, state: 'waits' } }, { knowsMe: false }) })
  assert.ok(page.root.querySelector('.right .feishu-square svg') && !page.shows('飞书里的'), beside(page))
  await isNow(page, { ...one({ knowsMe: false, nameInFeishu: '' }), 'feishu.bot.all': all({}, { knowsMe: false }) })
  await page.click('用你自己的飞书扫一次')
  assert.deepEqual(acts(page).at(-1), { do: 'signIn', bot: 'b1' }, 'nor is there no way to it once the square was called off')
  await isNow(page, known({ nameInFeishu: '' }))
  assert.ok(!page.shows('飞书里的') && !page.find('不是我') && !page.root.querySelector('.feishu-square'), beside(page))
})

test('29 号：it is asked in 账号 as well, with the name of the bot, and no second square comes by itself meanwhile; without a name that is said', async () => {
  const asking = (name: string) => ({ 'feishu.bot.all': all({}, { step: 'hello', knowsMe: false, pressed: { name } }) })
  page = await openFeishu(asking('小赵'))
  await page.click('账号')
  await painted(page)
  assert.ok(page.shows('建机器人「小助手」时，在飞书里点同意的是 小赵，是你吗？') && page.shows('点“是我”，不用再扫') && !page.shows('我们不知道点的是谁') && !page.shows('还差一步'), page.text())
  assert.deepEqual(acts(page), [])
  await isNow(page, asking(''))
  assert.ok(page.shows('在飞书里点同意的，是你自己吗？') && page.shows('我们不知道点的是谁') && page.shows('点“不是我”，这里会出一个新的码，用你自己的飞书再扫一次'), page.text())
  await page.click('是我')
  assert.deepEqual(acts(page), [{ do: 'maker', bot: 'b1', isMe: true }])
})

test('29 号：an app was chosen in Feishu a moment ago: until it knows whoever chose it, or they have said whether it was them, no second square is there; one whose two words were typed has it at once', async () => {
  const own = (pressed: { name: string } | null | undefined) => ({ ...one({ step: 'hello', isOwnApp: true, knowsMe: false, setup: { step: 'hello', lacks: [], byHand: BY_HAND, ...(pressed !== undefined && { pressed }) } }), 'feishu.bot.all': all({}, { step: 'hello', knowsMe: false }) })
  page = await openBot(own(undefined))
  for (const pressed of [undefined, { name: '小赵' }]) {
    await isNow(page, own(pressed))
    await painted(page)
    assert.deepEqual([acts(page), page.find('扫码')], [[], null])
  }
  await isNow(page, own(null))
  await painted(page)
  assert.deepEqual(acts(page), [{ do: 'signIn', bot: 'b1' }])
})

test('signed in, and the address was not enough: the second square comes by itself in the same place, says that one step is left, and does not come back once it was called off', async () => {
  page = await openFeishu({ 'feishu.bot.all': all({}, { knowsMe: false, unknown: { why: 'notFound', by: '' } }) })
  await page.click('账号')
  await painted(page)
  assert.deepEqual(acts(page), [{ do: 'signIn', bot: 'b1' }])
  await isNow(page, { 'feishu.bot.all': all({ signIn: { bot: 'b1', ...LINK, state: 'waits' } }, { knowsMe: false, unknown: { why: 'notFound', by: '' } }) })
  assert.ok(page.shows('还差一步：让机器人认得出你') && page.root.querySelector('.feishu-square svg'))
  assert.ok(!page.shows('登录失败') && !page.root.querySelector('.note.warn'))
  await page.click('取消')
  await isNow(page, { 'feishu.bot.all': all({}, { knowsMe: false, unknown: { why: 'notFound', by: '' } }) })
  await painted(page)
  assert.deepEqual(acts(page).map((act) => act.do), ['signIn', 'stopSignIn'])
  await page.click('再同意一次')
  assert.equal(acts(page).at(-1).do, 'signIn')
})

// Against: “去‘账号’登录飞书”, for somebody who had been signed in there all morning.
test('29 号：a bot does not know them though they are signed in: the list has them scan the square of that bot, and not sign in; whoever is not signed in is sent to 账号 as before', async () => {
  page = await openFeishu({ 'feishu.bot.all': all({}, { knowsMe: false, unknown: { why: 'refused', by: '' } }), ...one({ knowsMe: false }) })
  await page.click('机器人')
  assert.ok(!page.shows('登录飞书'), page.text())
  await page.click('用你自己的飞书扫一次「小助手」的码')
  assert.deepEqual(acts(page), [{ do: 'signIn', bot: 'b1' }])
  assert.ok(beside(page).includes('小助手'))
  page.close()
  page = await openFeishu({ 'feishu.bot.all': all({}, { knowsMe: false, unknown: { why: '', by: '' } }) })
  await page.click('机器人')
  await page.click('去“账号”登录飞书')
  assert.deepEqual(acts(page), [])
})

test('their number belongs to somebody else already: that is said as something wrong, and no square comes by itself', async () => {
  page = await openFeishu({ 'feishu.bot.all': all({}, { knowsMe: false, unknown: { why: 'taken', by: bob.name } }) })
  await page.click('账号')
  await painted(page)
  assert.ok(page.root.querySelector('.note.warn')!.textContent!.includes(`已经连到 Orca 里的 ${bob.name}`))
  assert.deepEqual(acts(page), [])
})

// Against: the list said that somebody of the same name is known at once, which Feishu does not let the bot find out: they were asked, after they had read that.
test('29 号：before anybody agrees, the list of rights says how they are known: by their address, and by a question where that is not found; nothing of names', async () => {
  page = await openBot({ ...one({ step: 'confirm', knowsMe: false, setup: { step: 'confirm', link: { ...LINK, isForMore: false } } }), 'feishu.bot.all': all({}, { step: 'confirm', knowsMe: false }) })
  if (!page.shows('按邮箱查一个人在不在公司里')) await page.click('它会要哪几项权限')
  assert.ok(page.shows('你的邮箱对不上的，建好以后问一句是不是你') && page.shows('只能按邮箱查一个人的编号，别的看不到'), page.text())
  assert.ok(!page.shows('名字一样') && !page.shows('点同意的人叫什么') && !page.shows('看一个人的名字'), page.text())
})

test('a square is one that a phone can read: three points for each of its dots, and none at all for a link that needs too many', async () => {
  const making = (link: string) => ({ ...one({ step: 'confirm', knowsMe: false, setup: { step: 'confirm', link: { link, until: NOON + 600_000, isForMore: false } } }), 'feishu.bot.all': all({}, { step: 'confirm', knowsMe: false }) })
  page = await openBot(making(`https://open.example.com/page?${'a'.repeat(480)}`))
  const square = page.root.querySelector('.feishu-square svg')!
  const [wide, dots] = [Number(square.getAttribute('width')), Number(square.getAttribute('viewBox')!.split(' ')[2])]
  assert.ok(wide / dots >= 3 && wide <= 300)
  await isNow(page, making(`https://open.example.com/page?${'a'.repeat(1_200)}`))
  assert.equal(page.root.querySelector('.feishu-square'), null)
  assert.ok(page.find('在浏览器中打开') && page.find('复制链接'))
})

// ----- agents that wait -----

// Against: “no”, asked whether all of his sessions that wait for him are told of in Feishu.
test('28 号：nothing is there to be told in Feishu of sessions that wait', async () => {
  page = await openFeishu()
  await page.click('机器人')
  assert.ok(!page.shows('批准') && !page.shows('同意'))
})
