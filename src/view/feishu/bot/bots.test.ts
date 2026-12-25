/**
 * The bots in the panel, by what a person sees and presses there. The first ones are against what somebody asked on the first
 * day: why are not all of my bots here?
 * Against: Codex 1, 2, 3 and 8 of the first review of the bots, 1 of the last one, 4 of the review of the manuals; the square
 * that a phone cannot read, and the second one that has to come by itself.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Bot } from '../../../feishu/bot/protocol'
import { agentOf } from '../../../agents'
import { ann, bob, NOON, type Page } from '../../test/kit'
import { acts, all, answerer, asked, beside, bot, choice, choices, entry, isNow, openBot, openFeishu, painted, place, toggle } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})
const LINK = { link: 'https://open.example.com/page?user_code=ONE', until: NOON + 600_000 }
const HANDS = '群里能叫它动手'
const one = (about: Partial<Bot>) => ({ 'feishu.bot.one': bot(about) })
const dialog = () => page.root.querySelector('[role=dialog]')?.textContent?.replace(/\s+/g, ' ') ?? ''

// ----- which bots there are, and one more -----

const NONE = { 'feishu.bot.all': all({ bots: [] }) }
/** The row of one of Orca's own Bots. */
const rowOf = (name: string) => [...page.root.querySelectorAll('.feishu-add')].find((row) => row.textContent!.includes(name))!

test('nobody has connected a bot yet: the page says which bots it lists and why others are not there, and offers two ways side by side', async () => {
  page = await openFeishu(NONE)
  await page.click('机器人')
  assert.ok(page.shows('登录飞书是为了看迭代、认出你是谁，列不出你建过的机器人。要看你建过的，点下面“接一个已有的”，在飞书的页面里选。'))
  const ways = [...page.root.querySelectorAll('.feishu-ways-in > button')].map((way) => way.textContent)
  assert.deepEqual(ways, ['建一个新的用飞书扫一次码，一分钟就好', '接一个已有的在飞书的页面里，从你自己的应用里选一个'])
  await page.click('建一个新的')
  assert.deepEqual(acts(page), [{ do: 'new' }])
})

// Against: “I am signed in, why does it not list my bots?”
test('an app that somebody has is chosen on Feishu’s page: it says so, and that it must not be connected anywhere else', async () => {
  page = await openFeishu({ ...NONE, 'feishu.bot.act': { id: 'b1' }, ...one({ isOwnApp: true, knowsMe: false, step: 'confirm', setup: { step: 'confirm', link: { ...LINK, isForMore: false } } }) })
  await page.click('机器人')
  await page.click('接一个已有的')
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

test('the Bots of Orca’s own stand there as well: one that is to answer in Feishu gets a bot that is called like it, and answers in this person’s own chat from the beginning', async () => {
  page = await openFeishu({ ...NONE, 'feishu.bot.orcaBots': { bots: [{ id: 'o1', name: '秘书', isPaused: false }], why: '' }, 'feishu.bot.act': ({ do: what }: { do: string }) => (what === 'new' ? { id: 'b1' } : {}) })
  await page.click('机器人')
  assert.ok(page.shows('Orca 里的 Bot 和飞书机器人是两样东西'))
  await page.click('让它在飞书里答')
  assert.deepEqual(acts(page), [{ do: 'new', name: '秘书' }, { do: 'tie', own: 'b1', who: { orcaBot: { id: 'o1', name: '秘书' } } }])
  assert.deepEqual(page.last('feishu.bot.one'), { id: 'b1' }, 'and the steps to it are open')
})

test('one of them answers in Feishu already, and one is paused: neither is offered a second time, and it says how it stands', async () => {
  page = await openFeishu({
    'feishu.bot.all': all({ orcaBots: [{ key: 'orca-bot:o1', by: { id: 'b1', name: '小助手' } }] }),
    'feishu.bot.orcaBots': { bots: [{ id: 'o1', name: '秘书', isPaused: false }, { id: 'o2', name: '巡视', isPaused: true }], why: '' }
  })
  await page.click('机器人')
  assert.ok(rowOf('秘书').textContent!.includes('用「小助手」在飞书里答') && rowOf('巡视').textContent!.includes('在 Orca 里停着'))
  assert.equal(page.find('让它在飞书里答'), null)
  await page.click('去看')
  assert.deepEqual(page.last('feishu.bot.one'), { id: 'b1' })
})

test('this Orca cannot say which Bots it has: it says why, and can be asked once more', async () => {
  page = await openFeishu({ ...NONE, 'feishu.bot.orcaBots': { bots: null, why: '这个版本的 Orca 还不能从外面和它的 Bot 说话，要更新 Orca' } })
  await page.click('机器人')
  assert.ok(page.shows('要更新 Orca'))
  page.answers['feishu.bot.orcaBots'] = { bots: [{ id: 'o1', name: '秘书', isPaused: false }], why: '' }
  await page.click('再问一次')
  assert.ok(rowOf('秘书'))
})

test('a bot that was made for one of Orca’s: in its first group the same one is proposed', async () => {
  const own = place({ id: 'p1', kind: 'own', name: '', who: { ...ann, isMe: true }, answerer: answerer({ key: 'orca-bot:o1', kind: 'bot', title: '秘书', onlyAnswers: 'asked' }) })
  page = await openBot({
    ...one({ step: 'group', setup: { step: 'group', pressed: null, lacks: [] }, groups: [place({ answerer: null })], people: [own] }), 'feishu.bot.all': all({}, { step: 'group' }),
    'feishu.bot.choices': choices([choice()], [{ id: 'o1', name: '秘书' }])
  })
  await page.click('接到 订单群')
  assert.deepEqual(acts(page).at(-1), { do: 'tie', place: 'g1', who: { orcaBot: { id: 'o1', name: '秘书' } }, hands: false, asksFirst: false })
})

// ----- who may do what in a group -----

test('only the owner of the answering session can turn on that a group may have something done; everybody else who may change the place can turn it off', async () => {
  const theirs = answerer({ owner: bob.name, ownerId: bob.id, isMine: false })
  page = await openBot(one({ groups: [place({ mayHands: false, answerer: theirs })] }))
  await page.click('订单群')
  assert.equal(toggle(page, HANDS), null)
  assert.ok(beside(page).includes(`要开的话，只有 ${bob.name} 能开`))
  await isNow(page, one({ groups: [place({ mayHands: false, hands: true, answerer: theirs })] }))
  toggle(page, HANDS)!.click()
  await page.tick(0)
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', hands: false })
})

test('a new session for a group: it is said that it can act, there is no choice that it only answers, and that is what the server is told', async () => {
  page = await openBot(one({ groups: [place({ answerer: null })] }))
  await page.click('选一个会话')
  entry(page, '新开一个')!.click()
  await page.tick(0)
  await painted(page)
  assert.ok(dialog().includes('新开的会话是能动手的') && !dialog().includes('只回答，不动代码'))
  await page.click('[role=dialog] .btn.pri')
  assert.deepEqual(acts(page)[0], { do: 'beginIn', workspace: 'w1' })
  assert.deepEqual(acts(page).at(-1), { do: 'tie', place: 'g1', who: { session: 'new' }, hands: true, asksFirst: false })
})

test('as long as nobody knows whether people from outside are in a group, nothing can be connected there, and it says so', async () => {
  page = await openBot(one({ groups: [place({ answerer: null, isExternal: null })] }))
  assert.ok(beside(page).includes('正在问飞书，群里有没有公司外面的人'))
  const group = [...page.root.querySelectorAll('.feishu-place')].find((row) => row.textContent!.includes('订单群'))!
  assert.equal(group.querySelector('.feishu-split'), null)
  await isNow(page, one({ groups: [place({ answerer: null, isExternal: true })] }))
  assert.ok(beside(page).includes('有公司外面的人，先不能接'))
})

test('another session is to answer one question of a group whose people write into it: one that not all of the team may see is connected to the group first, where that is said; then the question goes to it', async () => {
  const secret = choice({ key: 's2', title: '只有我能看的', isForTeam: false })
  page = await openBot({ ...one({ groups: [place({ hands: true })], log: [asked({ how: 'failed', why: '没有送到', answer: null, mayBegin: true })] }), 'feishu.bot.choices': choices([choice(), secret]) })
  await page.click('换一个会话来答')
  entry(page, '只有我能看的')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [], 'nothing was sent yet')
  assert.ok(!dialog().includes('全团队能看') && dialog().includes('刚才没送到的那一句，接上以后就送给它'), 'as long as it only answers, it stays with this person')
  await page.click('也能叫它动手')
  assert.ok(dialog().includes('他们说的话会进这个会话，所以它会变成全团队能看'))
  await page.click('换成它')
  assert.deepEqual(acts(page), [{ do: 'tie', place: 'g1', who: { session: 's2' }, hands: true, asksFirst: false }, { do: 'again', ask: 'a1', isTied: true }])
})

test('another session is to answer one question where a copy does: it goes there at once, whoever may see that session', async () => {
  page = await openBot({ ...one({ log: [asked({ how: 'failed', why: '没有送到', answer: null })] }), 'feishu.bot.choices': choices([choice(), choice({ key: 's3', title: '只有我能看的', isForTeam: false })]) })
  await page.click('换一个会话来答')
  entry(page, '只有我能看的')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [{ do: 'again', ask: 'a1', who: { session: 's3' } }])
})

// ----- everybody in the group -----

test('a session that only answers is connected to a group: it says that everybody there can ask, on this person’s account, and to be asked first is one small choice', async () => {
  page = await openBot({ ...one({ groups: [place({ answerer: null })] }) })
  await page.click('接上')
  assert.ok(dialog().includes('群里每个人都能问，直接答，用你的额度。改成先问我'))
  await page.click('也能叫它动手')
  assert.ok(dialog().includes('能动手，所以你没同意过的人来问，先问你一声') && !dialog().includes('改成先问我'))
  await page.click('只回答，不动代码')
  await page.click('[role=dialog] input[type=checkbox]')
  await page.click('[role=dialog] .btn.pri')
  assert.deepEqual(acts(page), [{ do: 'tie', place: 'g1', who: { session: 's1' }, hands: false, asksFirst: true }])
})

test('the line of a group says who is answered at once, and why not where the agent can do something', async () => {
  page = await openBot()
  await page.click('[aria-expanded="false"].feishu-place')
  assert.ok(beside(page).includes('现在群里每个人都能问，直接答，用你的额度'))
  toggle(page, '没同意过的人先问主人')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page).at(-1), { do: 'look', place: 'g1', asksFirst: true })
  await isNow(page, one({ groups: [place({ hands: true })] }))
  assert.ok(beside(page).includes('能动手，所以不会直接答他们'))
  assert.equal(toggle(page, '没同意过的人先问主人')!.getAttribute('aria-checked'), 'true')
})

// Against: “I changed to another session, and it took so long that it seemed to be stuck”.
test('a session that is only on this computer is connected to a group: it stays there and only which one it is goes out; to have it do something, it is said that it is shared first', async () => {
  const here = choice({ key: 'own', here: 'own', title: '只在这里的', isForTeam: false, isLocal: true })
  page = await openBot({ ...one({ groups: [place({ answerer: null })] }), 'feishu.bot.choices': choices([here]) })
  await page.click('接上')
  assert.ok(dialog().includes('会话留在你这台电脑上，不上传，只有回答从这里回到群里') && !dialog().includes('共享'))
  await page.click('[role=dialog] .btn.pri')
  assert.deepEqual(acts(page), [{ do: 'tie', place: 'g1', who: { local: 'own' }, hands: false, asksFirst: false }])
  await isNow(page, one({ groups: [place({ answerer: answerer({ key: 'here:x', here: 'own', title: '只在这里的', isForTeam: false }) })] }))
  await page.click('[aria-expanded="false"].feishu-place')
  Object.assign(page.answers, { 'feishu.bot.choices': choices([{ ...here, key: 'here:x' }]) })
  await page.click('[aria-expanded="true"].feishu-place')
  await page.click('[aria-expanded="false"].feishu-place')
  toggle(page, HANDS)!.click()
  await page.tick(0)
  assert.ok(dialog().includes('接上的时候会先共享出去'))
  await page.click('[role=dialog] .btn.pri')
  assert.deepEqual(acts(page).at(-1), { do: 'tie', place: 'g1', who: { local: 'own' }, hands: true, asksFirst: false })
})

// Against: on Windows a copy of Codex reads no file, which nobody would know who connects one.
test('a copy can look nothing up on the computer of that session: it is said before it is connected, and not where the agent may do something', async () => {
  page = await openBot({ ...one({ groups: [place({ answerer: null })] }), 'feishu.bot.choices': choices([choice({ agent: agentOf('codex'), onlyAnswers: 'sandbox' })]), 'feishu.bot.reach': { reads: false } })
  await page.click('接上')
  await painted(page)
  assert.ok(dialog().includes('在这台电脑上，它只照会话里说过的来答，不去翻文件。'))
  await page.click('也能叫它动手')
  assert.ok(!dialog().includes('不去翻文件'))
})

// ----- the menu of those who can answer -----

/** One line of the menu that is open: its name, and what stands behind it. */
const lines = () => [...page.root.querySelectorAll('.feishu-pop .feishu-one')].map((line) => [...line.children].map(({ textContent }) => textContent))
const FAILED = one({ log: [asked({ how: 'failed', why: '没有送到', answer: null })] })

test('the menu of the sessions is a list of lines, wherever it hangs: each with its name, the mark of its agent, where it works and when something was said in it', async () => {
  page = await openBot({ ...FAILED, 'feishu.bot.choices': choices([choice({ title: '修订单退款：一个很长很长很长的名字', at: NOON - 300_000 }), choice({ key: 's3', title: '报表', project: 'shop', agent: agentOf('codex'), at: NOON - 7_200_000 })]) })
  for (const button of ['换一个会话来答', '其他人私聊它时']) {
    await page.click(button)
    const menu = page.root.querySelector('.feishu-pop')!
    assert.equal(menu.matches('.left, .right'), false, 'else it is taken for a half of the panel, which has its columns side by side, or is not drawn at all')
    assert.deepEqual(lines(), [['修订单退款：一个很长很长很长的名字', 'web · 5 分钟前'], ['报表', 'shop · 2 小时前']])
    assert.equal(menu.querySelectorAll('.feishu-one svg').length, 2)
    await page.click(button)
  }
})

test('there are more than eight: they can be searched by name and by project, and Enter takes the first', async () => {
  const many = Array.from({ length: 9 }, (_, nth) => choice({ key: `s${nth}`, title: `会话 ${nth}`, project: nth === 7 ? 'shop' : 'web' }))
  page = await openBot({ ...FAILED, 'feishu.bot.choices': choices(many) })
  await page.click('换一个会话来答')
  assert.equal(lines().length, 9)
  await page.type('在这些里搜', 'SHOP')
  assert.deepEqual(lines(), [['会话 7', 'shop']])
  await page.type('在这些里搜', '没有这个')
  assert.ok(lines().length === 0 && page.shows('没有找到'))
  await page.type('在这些里搜', '会话 3')
  await page.key('在这些里搜')
  assert.deepEqual(acts(page), [{ do: 'again', ask: 'a1', who: { session: 's3' } }])
})

// ----- a new session -----

const where = () => page.root.querySelector<HTMLSelectElement>('[role=dialog] select[aria-label=开在哪个工作区]')

// Against: “没有开成新会话：先选一个工作区”, in Feishu, after a new one was chosen here.
test('a new session is to answer in one’s own chat: it is asked in which workspace it begins, the one of last time first, and that is kept', async () => {
  page = await openBot()
  await page.click('选一个会话') // the group has one already: it is that of 我的私聊
  entry(page, '新开一个')!.click()
  await painted(page)
  assert.equal(where()!.value, 'w1')
  where()!.value = 'w2'
  where()!.dispatchEvent(new (page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('change', { bubbles: true }))
  await page.tick(0)
  await page.click('就开在这里')
  assert.deepEqual(acts(page), [{ do: 'beginIn', workspace: 'w2' }, { do: 'beginIn', workspace: 'w2' }, { do: 'tie', own: 'b1', who: { session: 'new' } }])
  assert.equal(dialog(), '')
})

test('Orca has nothing open where it could begin: it says so, and nothing can be connected', async () => {
  page = await openBot({ ...one({ groups: [place({ answerer: null })] }), 'feishu.bot.beginIn': { workspaces: [], workspaceId: null } })
  await page.click('选一个会话')
  entry(page, '新开一个')!.click()
  await painted(page)
  assert.ok(dialog().includes('先在 Orca 里打开一个文件夹'))
  assert.equal(page.root.querySelector<HTMLButtonElement>('[role=dialog] .btn.pri')!.disabled, true)
})

// ----- people from outside the team -----

const outsider = place({ id: 'p1', kind: 'own', name: '客户', people: 0, link: null, who: { id: null, name: '客户', isMe: false } })

test('somebody from outside the team waits for a yes: only sessions that can be kept to looking can be chosen, and of the others it says why not', async () => {
  const gemini = choice({ key: 's4', title: '报表', agent: agentOf('gemini'), onlyAnswers: 'asked' })
  page = await openBot({ ...one({ waiting: [{ ...asked({ id: 'w1', place: 'p1', where: '私聊', isGroup: false, who: { id: null, name: '客户' }, how: 'no', answer: null, answerer: null, mayBegin: true }), may: true, whom: '安' }] }), 'feishu.bot.choices': choices([choice(), gemini], [{ id: 'o1', name: '秘书' }]) })
  await page.click('选一个会话来答他')
  assert.deepEqual([entry(page, '订单')!.disabled, entry(page, '报表')!.disabled, entry(page, '秘书')!.disabled, entry(page, '新开一个')!.disabled], [false, true, true, true])
  assert.match(entry(page, '报表')!.title, /没有只能看、不能改的打开方式/)
  entry(page, '订单')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page).at(-1), { do: 'decide', ask: 'w1', how: 'always', who: { session: 's1' } })
})

test('what somebody from outside asked and was answered stands with their private chat, in full, for the owner of the session', async () => {
  const long = `第一段\n\n${'很长。'.repeat(200)}最后一句`
  page = await openBot({ ...one({ people: [outsider] }), 'feishu.bot.asked': [asked({ place: 'p1', isGroup: false, words: '客户问的', answer: long })] })
  await page.click('客户')
  await painted(page)
  assert.deepEqual(page.last('feishu.bot.asked'), { place: 'p1' })
  assert.ok(beside(page).includes('他问的不进会话') && beside(page).includes('客户问的') && beside(page).includes('最后一句'))
  assert.equal(page.find('看他问了什么'), null, 'the session has nothing of it')
})

test('a colleague’s private chat with a session that this person may not open: that there is one, and not which', async () => {
  const hidden = answerer({ key: '', title: '', project: '', owner: bob.name, ownerId: bob.id, isMine: false, isHidden: true })
  page = await openBot(one({ people: [place({ id: 'p2', kind: 'own', name: '', may: false, who: { ...bob, isMe: false }, answerer: hidden })] }))
  assert.ok(beside(page).includes(`${bob.name} 自己的会话`))
  await page.click(`${bob.name} 自己的会话`)
  assert.equal(page.find('看他问了什么'), null)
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
  assert.ok(page.find('和它私聊') && page.find('接到 订单群') && !page.find('打开私聊'))
  await page.click('跟它说话没有回')
  await page.click('去看')
  assert.deepEqual(page.links, [BY_HAND[0].link])
  // Somebody answers in a group already: what is left is to ask it there.
  await isNow(page, known({ groups: [place()] }))
  assert.ok(beside(page).includes('已经能用了') && page.find('去群里 @ 它'), beside(page))
  assert.deepEqual(acts(page), [], 'no second square comes by itself')
})

test('29 号：it is asked in 账号 as well, with the name of the bot, and no second square comes by itself meanwhile; without a name that is said', async () => {
  const asking = (name: string) => ({ 'feishu.bot.all': all({}, { step: 'hello', knowsMe: false, pressed: { name } }) })
  page = await openFeishu(asking('小赵'))
  await page.click('账号')
  await painted(page)
  assert.ok(page.shows('建机器人「小助手」时，在飞书里点同意的是 小赵，是你吗？') && page.shows('点“是我”就好，不用再扫') && !page.shows('还差一步'), page.text())
  assert.deepEqual(acts(page), [])
  await isNow(page, asking(''))
  assert.ok(page.shows('在飞书里点同意的那个人，是你吗？'), page.text())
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

test('their number belongs to somebody else already: that is said as something wrong, and no square comes by itself', async () => {
  page = await openFeishu({ 'feishu.bot.all': all({}, { knowsMe: false, unknown: { why: 'taken', by: bob.name } }) })
  await page.click('账号')
  await painted(page)
  assert.ok(page.root.querySelector('.note.warn')!.textContent!.includes(`已经连到 Orca 里的 ${bob.name}`))
  assert.deepEqual(acts(page), [])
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

test('to be told of all sessions that wait is turned on by oneself, beside what goes to Feishu then', async () => {
  page = await openFeishu()
  await page.click('机器人')
  const label = '别的会话等我批准时，也在飞书里告诉我'
  assert.equal(toggle(page, label)!.getAttribute('aria-checked'), 'false')
  assert.ok(page.shows('会话的标题，和它要执行的命令'))
  toggle(page, label)!.click()
  await page.tick(0)
  assert.deepEqual(acts(page), [{ do: 'tellsAll', isOn: true }])
})

test('an answer that Feishu does not have yet is not called answered', async () => {
  page = await openBot(one({ log: [asked({ how: 'unsent' })] }))
  assert.ok(beside(page).includes('答了，正在发到飞书；连不上的话，连上就发'))
})
