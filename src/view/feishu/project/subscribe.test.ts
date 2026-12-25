/**
 * 订阅 of an iteration in the panel: nothing goes to anybody before this person has pressed for it, and it says how it is now.
 * Against, in the first review of 飞书项目: Codex 2 and 3 (who reads a session that is shared), 8 (an address), 15 (no
 * bot); in Gemini's: 13 (nobody knows whether it arrived), 15 (one that is off); in the last one: Codex 4 (nobody can say who reads it);
 * in the review of what it does: 7 (an answer that belongs to another iteration).
 */
import { afterEach, assert, test } from 'orca/testing'
import { held, NOON, type Page } from '../../test/kit'
import type { Sub } from '../../../feishu/project/protocol'
import { all, field, HERE, inTeam, ONE, openFeishu, openTold, painted, place, sub, subscribed, told, TWO } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const ADDRESS = 'https://hooks.example.com/team/abc'
const switchOf = (title: string) => page.root.querySelector<HTMLButtonElement>(`.feishu-subscribed [role=switch][aria-label*="${title}"]`)
async function flip(title: string): Promise<void> {
  switchOf(title)!.click()
  await page.tick(0)
}
const edits = () => all(page, 'setSub').map(({ edit }) => edit)

test('it is read once when it is opened, and once more each time that something has happened', async () => {
  page = await openFeishu({ 'feishu.project.sessions': [place('s1', '修登录')] })
  await openTold(page)
  assert.deepEqual(['told', 'sessions'].map((what) => all(page, what).length), [1, 1])
  await page.post({ what: 'page', page: 'feishu', about: 'news' })
  assert.deepEqual(['told', 'sessions'].map((what) => all(page, what).length), [2, 1])
})

// ----- an address -----

test('an address that is pasted hears nothing until this person presses for it, and then it is the one that they see (Codex 8)', async () => {
  const trying = held<unknown>()
  page = await openFeishu({ 'feishu.project.addHook': () => trying.answer })
  await openTold(page)
  await flip('一个网址')
  for (const typed of ['h', 'https://hooks.example.com/te', ADDRESS]) await page.type('网址', typed)
  await page.tick(5_000)
  assert.ok(subscribed(page).includes('收到的人都会看到单号、标题和谁在处理'))
  assert.equal(all(page, 'addHook').length, 0)
  await page.click('试发一条并打开')
  assert.deepEqual([field(page, '网址')!.disabled, (page.find('试发一条并打开') as HTMLButtonElement).disabled], [true, true], 'it stays the one that is tried')
  trying.release({ taken: true, id: 'sub-1' })
  await page.tick(0)
  assert.deepEqual(all(page, 'addHook'), [{ space: 'space', iteration: '101', name: '第一个迭代', address: ADDRESS }])
  assert.ok(page.shows('收到了。以后有变化就发到那里。'))
})

test('an address that did not take it is not on: its key is asked for, and what is inside only an administrator lets through', async () => {
  let said: object = { taken: false, why: 'sign', text: '', host: '' }
  const answers = { 'feishu.project.addHook': () => said }
  page = await openFeishu(answers)
  await openTold(page)
  await flip('一个网址')
  await page.type('网址', ADDRESS)
  await page.click('试发一条并打开')
  await page.type('签名密钥', 'made-up-key')
  said = { taken: false, why: 'inner', text: '这个地址在公司里面', host: 'hooks.example.com' }
  await page.click('再试')
  assert.equal(all(page, 'addHook')[1].key, 'made-up-key')
  assert.ok(subscribed(page).includes('没收到：这个地址在公司里面') && !page.find('加进名单'))
  page.close()

  page = await openFeishu(answers, { status: inTeam(true) })
  await openTold(page)
  await flip('一个网址')
  await page.type('网址', ADDRESS)
  await page.click('试发一条并打开')
  assert.equal(all(page, 'addHook')[0].allow, undefined, 'nobody has said yet that it may')
  await page.click('把 hooks.example.com 加进名单，再试')
  assert.equal(all(page, 'addHook')[1].allow, true)
})

test('where nobody knows whether it arrived, that is said, and not that it did (Gemini 13)', async () => {
  page = await openFeishu({ 'feishu.project.told': told([sub('group', { chat: 'oc_demo', last: { at: NOON - 60_000, count: 2, isUnsure: true } })], { groups: [{ chat: 'oc_demo', name: '测试群' }] }) })
  await openTold(page)
  assert.ok(subscribed(page).includes('说了 2 件事，飞书没有回话，不知道到了没有，去群里看一眼'))
})

test('one that is off can be deleted (Gemini 15)', async () => {
  page = await openFeishu({ 'feishu.project.told': told([sub('webhook', { id: 'sub-7', on: false, address: 'hooks.example.com/…abc' })]), 'feishu.project.removeSub': told() })
  await openTold(page)
  await page.click('删掉')
  assert.deepEqual(all(page, 'removeSub'), [{ id: 'sub-7' }])
  assert.ok(!page.shows('hooks.example.com'), 'it is gone from the page as soon as the worker says so')
})

test('what comes back late of one iteration does not stand under the name of another (Review 7)', async () => {
  const hook = (id: string, about = {}) => sub('webhook', { id, address: `hooks.example.com/…${id}`, ...about })
  const late: Record<string, ReturnType<typeof held<unknown>>> = { setSub: held(), removeSub: held(), sendAgain: held() }
  const failed = { since: NOON, why: '对方回了 500', missed: 1 }
  for (const [act, about, press] of [['setSub', {}, () => flip('hooks.example.com')], ['removeSub', { on: false }, () => page.click('删掉')], ['sendAgain', { failed }, () => page.click('现在再发')]] as const) {
    const iterations = ['101', '102'].map((id) => ({ space: 'space', id, name: `迭代 ${id}`, state: '进行中', isDone: false, doneOn: '', open: 2, mine: 2, total: null, link: '' }))
    page = await openFeishu({
      'feishu.project.iterations': { spaces: [{ key: 'space', name: '演示空间', simple: 'demo' }], me: { key: 'li', name: '小李' }, at: NOON, iterations },
      'feishu.project.told': ({ iteration }: { iteration: string }) => told([hook(`of-${iteration}`, about)]), [`feishu.project.${act}`]: () => late[act].answer
    })
    await openTold(page)
    await press()
    await page.click('全部的迭代')
    await page.click('[data-key="iteration 102"]')
    await page.click('.feishu-subline')
    await painted(page)
    assert.ok(page.shows('迭代 102') && subscribed(page).includes('…of-102'), act)
    late[act].release(act === 'sendAgain' ? null : told([hook('of-101', { on: false })]))
    await page.tick(0)
    assert.ok(subscribed(page).includes('…of-102') && !subscribed(page).includes('…of-101'), act)
    if (act !== 'sendAgain') page.close()
  }
})

test('whoever gets our messages can tell that they are from us by a key, which whoever set it up copies; of a group of Feishu’s there is none (Review 22)', async () => {
  const hook = (isFeishu: boolean) => told([sub('webhook', { address: 'hooks.example.com/…abc', isFeishu, last: { at: NOON, count: 1 } })])
  page = await openFeishu({ 'feishu.project.told': hook(false), 'feishu.project.lastSent': { at: NOON, text: '{}' }, 'feishu.project.signKey': 'whsec_made-up' })
  await openTold(page)
  await page.click('看一眼')
  await page.click('复制密钥')
  assert.deepEqual(all(page, 'signKey'), [{ id: 'sub-1' }])
  page.close()
  page = await openFeishu({ 'feishu.project.told': hook(true), 'feishu.project.lastSent': { at: NOON, text: '{}' } })
  await openTold(page)
  await page.click('看一眼')
  assert.ok(!page.find('复制密钥'))
})

// ----- a group -----

const [HELPER, STRANGER] = [{ id: 'b1', name: '小助手', isKnown: true }, { id: 'b2', name: '测试机器人', isKnown: false }]
const GROUPS = [{ chat: 'oc_demo', name: '测试群', people: 6, bot: { id: 'b1', name: '小助手' } }, { chat: 'oc_other', name: '发布群', people: 9, bot: { id: 'b2', name: '测试机器人' } }]
const byBot = (about: Partial<Sub> = {}) => told([sub('group', { bot: 'b1', chat: null, everyones: false, ...about })], { groups: GROUPS, bots: [HELPER, STRANGER] })

test('a bot is chosen, and it speaks to this person alone; from there one press leads to a group, and who reads it there is said', async () => {
  page = await openFeishu({ 'feishu.project.told': told([], { groups: GROUPS, bots: [HELPER, STRANGER] }), 'feishu.project.setSub': ({ edit }: { edit: Partial<Sub> }) => byBot({ ...edit, everyones: edit.chat !== null }) })
  await openTold(page)
  assert.ok(subscribed(page).includes('选一个机器人，它把变化发到你和它的私聊，或者一个群') && !switchOf('一个机器人'))
  await page.click('[aria-label^="哪个机器人："]')
  await page.click('.pick-one[title="小助手"]')
  assert.deepEqual(edits(), [{ on: true, bot: 'b1', chat: null }])
  assert.ok(subscribed(page).includes('关于我的缺陷 → 和「小助手」的私聊') && !subscribed(page).includes('群里的人都会看到'))
  await page.click('[aria-label^="发到哪："]')
  assert.deepEqual([...page.root.querySelectorAll('.pick-one')].map((one) => one.getAttribute('title')), ['我和它的私聊', '飞书群「测试群」'], 'only the groups that this bot is in')
  await page.click('.pick-one[title="飞书群「测试群」"]')
  assert.deepEqual(edits().at(-1), { on: true, bot: 'b1', chat: 'oc_demo' })
  assert.ok(subscribed(page).includes('这个迭代的变化 → 飞书群「测试群」') && subscribed(page).includes('群里的人都会看到单号、标题和谁在处理'))
})

test('a bot that does not know them can only speak in a group: nothing is set before that was chosen, and why is said', async () => {
  page = await openFeishu({ 'feishu.project.told': told([], { groups: GROUPS, bots: [HELPER, STRANGER] }), 'feishu.project.setSub': byBot({ bot: 'b2', chat: 'oc_other' }) })
  await openTold(page)
  await page.click('[aria-label^="哪个机器人："]')
  await page.click('.pick-one[title="测试机器人"]')
  assert.equal(edits().length, 0)
  await page.click('[aria-label^="发到哪："]')
  const alone = page.find('.pick-one[title="我和它的私聊"]')!
  assert.ok(alone.getAttribute('aria-disabled') === 'true' && alone.textContent!.includes('它还认不出你'))
  await page.click('.pick-one[title="飞书群「发布群」"]')
  assert.deepEqual(edits(), [{ on: true, bot: 'b2', chat: 'oc_other' }])
})

test('they have no bot: the way to make one stands there', async () => {
  page = await openFeishu({ 'feishu.project.told': told([], { groups: null }) })
  await openTold(page)
  assert.ok(subscribed(page).includes('你还没有机器人。') && page.find('去建一个'))
})

// ----- one of their sessions -----

const SESSIONS = [place('s1', '修登录', { project: 'web', usedAt: NOON - 3_600_000 }), { ...place('s2', '修导出', { readers: 2, computer: 'WSL' }), follows: '第二个迭代' }, place('s3', '看日志', { readers: undefined })]
/** As the server answers it: what was set is so from then on. */
const taking = (before: Partial<Sub> = {}) => ({ edit }: { edit: object }) => told([sub('session', { session: place('s1', '修登录'), ...before, ...edit })])
async function pick(title: string): Promise<void> {
  await page.click('[aria-label^="发进哪个会话："]')
  await page.click(`.pick-one[title="${title}"]`)
}

test('a session is chosen right under the name of the iteration, among all of one’s own, shared or not; with that it is subscribed, and the agent leaves its hands off', async () => {
  page = await openFeishu({ 'feishu.project.sessions': SESSIONS, 'feishu.project.setSub': taking() })
  await openTold(page)
  assert.ok(subscribed(page).includes('选一个会话。以后这个迭代里关于我的缺陷有变化，自动发进去') && !switchOf('我的一个会话'))
  await page.click('[aria-label^="发进哪个会话："]')
  assert.deepEqual([...page.root.querySelectorAll('.pick-one')].map(({ textContent }) => (textContent ?? '').replace(/\s+/g, ' ')), ['修登录Claude · web · 1 小时前', '修导出Claude · WSL · 共享给了 2 人 · 也在听「第二个迭代」', '看日志Claude'])
  await page.click('.pick-one[title="修登录"]')
  assert.deepEqual(all(page, 'setSub'), [{ ...HERE, name: '第一个迭代', id: null, kind: 'session', edit: { on: true, session: SESSIONS[0] } }])
  assert.ok(subscribed(page).includes('关于我的缺陷 → 会话「修登录」，只告诉我'), subscribed(page))
  assert.equal(page.find('只告诉我')!.getAttribute('aria-pressed'), 'true')
})

test('what it does with it is one press, and so is turning it off; another session takes the place of the first one', async () => {
  page = await openFeishu({ 'feishu.project.sessions': SESSIONS, 'feishu.project.told': told([sub('session', { session: place('s1', '修登录') })]), 'feishu.project.setSub': taking() })
  await openTold(page)
  await page.click('直接开始修')
  assert.ok(subscribed(page).includes('会话「修登录」，直接开始修') && subscribed(page).includes('用你的额度'))
  await pick('修导出')
  assert.deepEqual(edits(), [{ mode: 'fix' }, { on: true, session: { ...place('s2', '修导出', { readers: 2, computer: 'WSL' }) } }])
  await flip('我的一个会话')
  assert.deepEqual(edits().at(-1), { on: false })
  assert.ok(subscribed(page).includes('关着。') && !page.find('直接开始修'))
})

test('who else reads what goes in there is said; of one that nobody knows it of, that (Codex 2, 3 and 4)', async () => {
  for (const [id, title, words] of [['s2', '修导出', '这个会话共享给了 2 个人。单子发进去，能看它的人也看得到单子的内容。'], ['s3', '看日志', '没查到这个会话共享给了谁。'], ['s1', '修登录', '']]) {
    page = await openFeishu({ 'feishu.project.sessions': SESSIONS, 'feishu.project.told': told([sub('session', { session: place(id, title) })]) })
    await openTold(page)
    assert.equal(subscribed(page).includes(words || '看得到单子的内容'), words !== '', subscribed(page))
    if (id !== 's1') page.close()
  }
})

test('what did not get in, or may have, stands under the session with what can be done about it', async () => {
  const notIn = [{ number: ONE, title: '第三方登录报错', isUnsure: true, why: '' }, { number: TWO, title: '导出的表格是空的', isUnsure: false, why: '终端里正在问别的' }]
  page = await openFeishu({ 'feishu.project.sessions': SESSIONS, 'feishu.project.told': told([sub('session', { session: place('s1', '修登录'), notIn })]), 'feishu.project.settle': null })
  await openTold(page)
  assert.ok(subscribed(page).includes('…0001 第三方登录报错：送到一半断了，不确定在不在会话里，去看一眼。') && subscribed(page).includes('…0002 导出的表格是空的：没送进去，过一会儿自己再试。终端里正在问别的'))
  await page.click('收到了')
  await page.click('现在再送')
  assert.deepEqual(all(page, 'settle'), [{ subId: 'sub-1', number: ONE, again: false }, { subId: 'sub-1', number: TWO, again: true }])
  page.answers['feishu.project.told'] = told([sub('session', { session: place('s1', '修登录') })])
  await page.post({ what: 'page', page: 'feishu', about: 'news' })
  assert.ok(!subscribed(page).includes('送到一半'))
})

test('it was chosen on another computer of theirs: that is said, and who brings it in', async () => {
  page = await openFeishu({ 'feishu.project.sessions': SESSIONS, 'feishu.project.told': told([sub('session')]) })
  await openTold(page)
  assert.ok(subscribed(page).includes('是在你的另一台电脑上选的，由那边的 Orca 送进去'))
})
