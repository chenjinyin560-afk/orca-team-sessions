/** 消息: a list of groups, and what was said in the one that is pressed. Against: “the list of groups is just the list of groups; press one and see its messages”. */
import { afterEach, assert, test } from 'orca/testing'
import { ann, bob, NOON, type Page } from '../../test/kit'
import { acts, all, answerer, asked, beside, chat, choice, choices, choose, entry, isNow, openChat, openFeishu, painted } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})
const MINUTE = 60_000
const last = (words: string, minutes: number, how: 'ok' | 'failed' | 'off' | 'left' = 'ok') => ({ at: NOON - minutes * MINUTE, name: bob.name, words, how })
const rows = () => [...page.root.querySelectorAll('.left .u-row')].map(({ textContent }) => textContent!.replace(/\s+/g, ' ').trim())
const CHATS = [
  chat({ last: last('怎么退款', 60) }), chat({ id: 'g2', name: '退款群', last: last('导出慢', 5, 'failed'), unseen: 2 }),
  chat({ id: 'p1', kind: 'own', name: '', people: 0, who: { ...bob, isMe: false }, last: last('登录页改了吗', 30) }), chat({ id: 'g3', name: '周报群', last: null })
]

test('27 号：one line for each group and private chat, the last spoken in first, with the last words, when, and how many are new; and no word of what became of them', async () => {
  page = await openFeishu({ 'feishu.bot.all': all({ chats: CHATS }) })
  const [first, second, third, fourth] = rows()
  assert.equal(rows().length, 4)
  assert.ok(first!.includes('退款群') && first!.includes(`${bob.name}：导出慢`) && first!.endsWith('2'))
  assert.ok(second!.includes(bob.name) && second!.includes('登录页改了吗') && !second!.includes('：'))
  assert.ok(third!.includes('订单群') && third!.includes(`${bob.name}：怎么退款`))
  assert.ok(fourth!.includes('周报群') && fourth!.includes('还没有消息'))
  for (const word of ['已回答', '等你同意', '待处理', '未读', '批准', '全部消息']) assert.ok(!page.shows(word), word)
  assert.equal(page.root.querySelectorAll('.feishu-wrong').length, 1, 'only where somebody got no answer')
  assert.ok(!page.shows('小助手'), 'which bot is only said where there are several')
})

test('27 号：a group is pressed: its messages stand there from the oldest to the newest, each answer under its question, and it is not new any more', async () => {
  page = await openChat({ 'feishu.bot.all': all({ chats: [chat({ unseen: 2, follows: true })] }), 'feishu.bot.asked': [asked({ id: 'a2', at: NOON - MINUTE, words: '后问的', answer: '后答的' }), asked({ id: 'a1', at: NOON - 9 * MINUTE, words: '先问的', answer: '先答的' })] })
  assert.deepEqual(page.last('feishu.bot.asked'), { place: 'g1' })
  const said = beside(page)
  const at = ['先问的', '先答的', '后问的', '后答的'].map((words) => said.indexOf(words))
  assert.deepEqual(at, at.toSorted((one, other) => one - other))
  assert.ok(at.every((one) => one >= 0) && said.includes('5 人') && said.includes('由「订单」回答（跟着机器人）'))
  assert.deepEqual(acts(page), [{ do: 'seen', place: 'g1', until: NOON - MINUTE }])
  for (const word of ['已回答', '答完了', '批准', '同意']) assert.ok(!said.includes(word), word)
})

test('what went wrong stands under the question, with what can be done about it: it is sent once more, or a session is chosen right there', async () => {
  page = await openChat({ 'feishu.bot.asked': [asked({ how: 'failed', why: '小李 的 claude 2 分钟里试了 9 次，连不上它的服务器，停下了', detail: '多半是代理没开', answer: null })] })
  assert.ok(beside(page).includes('没答成：小李 的 claude 2 分钟里试了 9 次，连不上它的服务器，停下了') && beside(page).includes('多半是代理没开'))
  await page.click('重新发送')
  assert.deepEqual(acts(page), [{ do: 'again', ask: 'a1', isTied: true }])
  await isNow(page, { 'feishu.bot.all': all({ chats: [chat({ answerer: null })] }), 'feishu.bot.choices': choices([choice({ key: 's3', title: '报表' })]), 'feishu.bot.asked': [asked({ how: 'left', why: '这个群还没有接会话', answer: null, answerer: null })] })
  assert.ok(beside(page).includes('这个群还没有绑定会话'))
  await choose(page)
  entry(page, '报表')!.click()
  await page.tick(0)
  assert.deepEqual(acts(page).at(-1), { do: 'tie', place: 'g1', who: { session: 's3' }, hands: false })
})

test('the computer is off, an answer is on its way, one is not in Feishu yet: each says what it is', async () => {
  page = await openChat({ 'feishu.bot.asked': [asked({ id: 'a3', how: 'unsent', words: '三' }), asked({ id: 'a2', how: 'going', words: '二', answer: null }), asked({ id: 'a1', how: 'off', words: '一', answer: null })] })
  assert.ok(beside(page).includes('没送进去：你的电脑没连上') && beside(page).includes('正在回答…') && beside(page).includes('还没发到飞书，连上了自己会发。'))
})

test('an answer is not in Feishu, as the company may ask no more there this month: that is said, and not that Feishu cannot be reached', async () => {
  page = await openChat({ 'feishu.bot.asked': [asked({ how: 'unsent', why: '这个月公司飞书应用的调用次数用完了。' })] })
  assert.ok(beside(page).includes('还没发到飞书。这个月公司飞书应用的调用次数用完了。') && !beside(page).includes('连上了自己会发'))
})

test('a long answer is folded to its first words, and is read whole with one press', async () => {
  page = await openChat({ 'feishu.bot.asked': [asked({ answer: `第一段\n\n${'很长。'.repeat(80)}\n\n最后一段` })] })
  await page.click('展开全文')
  assert.ok(page.find('收起') && page.root.querySelectorAll('.feishu-answer p').length >= 3)
})

test('groups and people are looked for by name; there are several bots, and then it is said which one a group is with', async () => {
  const other = { ...all().bots[0]!, id: 'b2', name: '测试助手' }
  page = await openFeishu({ 'feishu.bot.all': all({ bots: [all().bots[0]!, other], chats: [...CHATS, chat({ id: 'g9', name: '测试群', bot: 'b2' })] }) })
  assert.ok(rows().find((row) => row.includes('测试群'))!.includes('测试助手'))
  await page.type('搜群和人', '退款')
  assert.deepEqual(rows().map((row) => row.includes('退款群')), [true])
  await page.type('搜群和人', '没有这个')
  assert.ok(rows().length === 0 && page.shows('没有找到'))
})

test('there is no bot yet, or none that is in a group: it says what is to be done; and a server from before this has no 消息 at all', async () => {
  page = await openFeishu({ 'feishu.bot.all': all({ bots: [], chats: [] }) })
  await page.click('去接一个机器人')
  assert.ok(page.shows('建一个机器人'))
  page.close()
  page = await openFeishu({ 'feishu.bot.all': all({ chats: [] }) })
  assert.ok(page.shows('还没有群和私聊') && page.shows('搜「小助手」加进去'))
  await isNow(page, { 'feishu.bot.all': all({ chats: undefined }) })
  assert.equal(page.find('消息'), null)
  assert.ok(page.find('机器人'))
})

test('from a group to what holds there and back: 群设置 is on 机器人, where that group is marked', async () => {
  page = await openChat()
  await page.click('群设置')
  await painted(page)
  assert.ok(beside(page).includes('在飞书里怎么显示') && beside(page).includes('权限'))
  assert.ok(page.root.querySelector('.left .u-row.cur')!.textContent!.includes('订单群'))
})

test('a colleague’s private chat with a session that this person may not open: that there is one, and not which', async () => {
  const hidden = answerer({ key: '', title: '', project: '', owner: ann.name, isMine: false, isHidden: true })
  page = await openChat({ 'feishu.bot.all': all({ chats: [chat({ id: 'p1', kind: 'own', name: '', people: 0, who: { ...bob, isMe: false }, answerer: hidden })] }), 'feishu.bot.asked': [asked({ place: 'p1', isGroup: false })] }, 'p1')
  assert.ok(beside(page).includes(`由${ann.name} 自己的会话回答`))
})
