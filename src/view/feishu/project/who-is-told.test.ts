/**
 * 有变化时，告诉谁, in the panel: nothing goes to anybody before this person has pressed for it, and whoever reads it is said first.
 * Against, in the first review of 飞书项目: Codex 2 and 3 (who reads a session that is shared), 8 (an address), 15 (no
 * bot); in Gemini's: 13 (nobody knows whether it arrived), 15 (one that is off); in the last one: Codex 4 (nobody can say who reads it).
 */
import { afterEach, assert, test } from 'orca/testing'
import { NOON, fail, held, type Page } from '../../test/kit'
import { all, beside, defects, entry, field, inTeam, openFeishu, openTold, painted, place, sub, told } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const ADDRESS = 'https://hooks.example.com/team/abc'
const SHARED = '这个会话共享给了 3 个人，单子送进去，他们也会看到单子的内容。'
const NOT_KNOWN = '没查到这个会话共享给了谁，先只能提醒你，不能自动送进去。'
const switchOf = (title: string) => page.root.querySelector<HTMLButtonElement>(`.right [role=switch][aria-label*="${title}"]`)
async function flip(title: string): Promise<void> {
  switchOf(title)!.click()
  await page.tick(0)
}
const edits = () => all(page, 'setSub').map(({ edit }) => edit)

test('it is read once when it is opened, and once more each time that something has happened', async () => {
  page = await openFeishu({ 'feishu.project.sessions': [place('s1', '修登录')] })
  await openTold(page)
  assert.deepEqual(['told', 'sessions', 'readers'].map((what) => all(page, what).length), [1, 1, 1])
  await page.post({ what: 'page', page: 'feishu', about: 'news' })
  assert.deepEqual(['told', 'sessions', 'readers'].map((what) => all(page, what).length), [2, 1, 1])
})

// ----- an address -----

test('an address that is pasted hears nothing until this person presses for it, and then it is the one that they see (Codex 8)', async () => {
  const trying = held<unknown>()
  page = await openFeishu({ 'feishu.project.addHook': () => trying.answer })
  await openTold(page)
  await flip('一个网址')
  for (const typed of ['h', 'https://hooks.example.com/te', ADDRESS]) await page.type('网址', typed)
  await page.tick(5_000)
  assert.ok(beside(page).includes('收到的人都会看到单号、标题和谁在处理'))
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
  assert.ok(beside(page).includes('没收到：这个地址在公司里面') && !page.find('加进名单'))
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
  assert.ok(beside(page).includes('说了 2 件事，飞书没有回话，不知道到了没有，去群里看一眼'))
})

test('one that is off can be deleted by whoever set it up, and by nobody else (Gemini 15)', async () => {
  const off = (isMine: boolean) => told([sub('webhook', { id: 'sub-7', on: false, isMine, address: 'hooks.example.com/…abc' })])
  page = await openFeishu({ 'feishu.project.told': off(true), 'feishu.project.removeSub': told() })
  await openTold(page)
  await page.click('删掉')
  assert.deepEqual(all(page, 'removeSub'), [{ id: 'sub-7' }])
  assert.ok(!page.shows('hooks.example.com'), 'it is gone from the page as soon as the worker says so')
  page.close()
  page = await openFeishu({ 'feishu.project.told': off(false) })
  await openTold(page)
  assert.ok(page.shows('hooks.example.com') && !page.find('删掉') && switchOf('hooks.example.com')!.disabled)
})

// ----- a group -----

test('a group is not offered where the team has no bot that could say anything there; one that was set up before stays (Codex 15)', async () => {
  page = await openFeishu({ 'feishu.project.defects': defects({ group: 'oc_demo' }) })
  await openTold(page)
  assert.ok(switchOf('我的会话') && !switchOf('飞书群'))
  page.answers['feishu.project.told'] = told([sub('group', { chat: 'oc_demo' })])
  await page.post({ what: 'page', page: 'feishu', about: 'news' })
  assert.ok(switchOf('飞书群'))
  page.answers['feishu.project.told'] = told([], { groups: [{ chat: 'oc_demo', name: '测试群' }] })
  await page.post({ what: 'page', page: 'feishu', about: 'news' })
  assert.ok(beside(page).includes('群里的人都会看到单号、标题和谁在处理'), 'before it is on')
})

// ----- one of their sessions -----

test('with how many others the session is shared stands there before it is on; it is asked for the one that is chosen (Codex 2 and 3)', async () => {
  page = await openFeishu({ 'feishu.project.sessions': [place('s1', '修登录')], 'feishu.project.readers': 3, 'feishu.project.setSub': ({ edit }: { edit: object }) => told([sub('session', { session: place('s1', '修登录'), ...edit })]) })
  await openTold(page)
  assert.deepEqual(all(page, 'readers'), [{ agent: 'claude', sessionId: 's1' }])
  assert.ok(beside(page).includes(SHARED))
  await page.click('换一个')
  assert.equal(entry(page, '直接开始修')!.disabled, false, 'that is theirs to decide, now that they know')
  entry(page, '直接开始修')!.click()
  await page.tick(0)
  assert.deepEqual(edits(), [{ on: true, mode: 'fix', session: place('s1', '修登录') }])
})

test('while nobody can say who reads it, nothing goes in there by itself: only being told of it can be chosen (Codex 4 of the last review)', async () => {
  const asking = held<unknown>()
  page = await openFeishu({ 'feishu.project.sessions': [place('s1', '修登录')], 'feishu.project.readers': () => asking.answer, 'feishu.project.setSub': told() })
  await openTold(page)
  const offered = async () => {
    await page.click('换一个')
    const now = ['只提醒我', '排进会话', '直接开始修'].map((words) => entry(page, words)!.disabled)
    await page.click('换一个')
    return now
  }
  assert.deepEqual(await offered(), [false, true, true], 'not known yet')
  asking.release(fail('unreachable', '连不上团队服务器'))
  await painted(page)
  assert.ok(beside(page).includes(NOT_KNOWN))
  assert.deepEqual(await offered(), [false, true, true])
  await flip('我的会话')
  assert.deepEqual(edits(), [{ on: true, session: place('s1', '修登录'), mode: 'tell' }])
})

test('another session of which it is not known goes on with only being told, whatever was chosen for the one before', async () => {
  const before = sub('session', { session: place('s1', '修登录'), mode: 'fix' })
  page = await openFeishu({ 'feishu.project.told': told([before]), 'feishu.project.sessions': [place('s1', '修登录'), { ...place('s2', '修导出'), readers: 2 }, place('s3', '看日志')], 'feishu.project.setSub': told([before]) })
  await openTold(page)
  await page.click('换一个')
  assert.ok(entry(page, '换成「修导出」')!.textContent!.includes('共享给 2 人'))
  entry(page, '换成「修导出」')!.click()
  await page.tick(0)
  await page.click('换一个')
  entry(page, '换成「看日志」')!.click()
  await page.tick(0)
  assert.deepEqual(edits().map(({ session, mode }) => [session.sessionId, mode]), [['s2', undefined], ['s3', 'tell']])
})
