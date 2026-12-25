/**
 * 90 号: what somebody saw the last time is there when they open the page, also after Orca was closed, and says when it was
 * read. What is newer takes its place by itself: nothing blinks, moves or is lost of what they are writing. Nobody else sees it.
 */
import { afterEach, assert, test } from 'orca/testing'
import { held, NOON, type Page } from '../../test/kit'
import { all, answers, beside, comment, defectPage, defects, field, HERE, isNow, ITERATIONS, LI, ONE, openDefect, openFeishu, said, signedIn, TWO, WANG } from './testing'

const HOUR = 3_600_000
const BEFORE = NOON - 2 * HOUR
let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** What is kept from two hours ago: the list, and of the first defect the page and a comment. */
const kept = () => ({
  'feishu.project.seenLists': { login: 'login-1', iterations: { ...ITERATIONS, at: BEFORE }, spaces: null, defects: defects({ at: BEFORE }) },
  'feishu.project.seenDefect': ({ number }: { number: string }) => (number === ONE ? { page: defectPage(ONE, { at: BEFORE, note: '两小时前的备注' }), comments: { ...said(comment(WANG, '两小时前说的')), at: BEFORE } } : { page: null, comments: null })
})
/** Feishu answers nothing until the test says so. */
function waits() {
  const [account, iterations, list, defect, comments] = Array.from({ length: 5 }, () => held<unknown>())
  return {
    account, iterations, list, defect, comments,
    special: {
      ...kept(), 'feishu.project.account': () => account.answer, 'feishu.project.iterations': () => iterations.answer, 'feishu.project.defects': () => list.answer,
      'feishu.project.defect': () => defect.answer, 'feishu.project.comments': () => comments.answer
    }
  }
}
/** An element that is still the same one: what was drawn anew has lost where it was, and what stood in it. */
const marked = (what: string) => { page.root.querySelector<HTMLElement>(what)!.dataset.before = 'yes' }
const isSame = (what: string) => page.root.querySelector<HTMLElement>(what)?.dataset.before === 'yes'
const row = (number: string) => `[data-key="feishu defect ${HERE.space}/${number}"]`

test('90 号：小李 opens 项目 and Feishu has not answered yet: the iteration, its defects, the defect and what was said on it are there at once, with the time; the new ones take their place, and what 小李 is writing stays', async () => {
  const feishu = waits()
  page = await openFeishu(feishu.special)
  assert.ok(page.shows('第一个迭代') && page.shows('第三方登录报错') && page.shows('导出的表格是空的'), page.text())
  assert.ok(/\d+:00 读到的，正在读新的…/.test(page.text()), page.text())
  await openDefect(page)
  assert.ok(beside(page).includes('两小时前的备注') && beside(page).includes('两小时前说的') && /\d+:00 读到的，正在读新的…/.test(beside(page)), beside(page))
  assert.deepEqual(all(page, 'account').length > 0 && !page.shows('正在读取……'), true)
  await page.type('写评论', '我看一下')
  marked('.right textarea')
  marked(row(ONE))

  feishu.account.release(signedIn())
  feishu.iterations.release(ITERATIONS)
  feishu.list.release(defects({ defects: [...defects().defects].map((one) => (one.number === ONE ? { ...one, state: '已修复' } : one)) }))
  feishu.defect.release(defectPage(ONE, { note: '刚改的备注' }))
  feishu.comments.release(said(comment(WANG, '两小时前说的'), comment(LI, '刚说的')))
  await page.tick(0)
  assert.ok(beside(page).includes('刚改的备注') && beside(page).includes('刚说的') && !beside(page).includes('两小时前的备注'), beside(page))
  assert.ok(!page.text().includes('读到的') && page.shows('刚刚看过飞书'), page.text())
  assert.deepEqual([field(page, '写评论')!.value, isSame('.right textarea'), isSame(row(ONE))], ['我看一下', true, true])
  assert.deepEqual(['iterations', 'defects', 'defect', 'comments'].map((name) => all(page, name).length), [1, 1, 1, 1], 'and nothing was asked of Feishu a second time for it')
})

test('90 号：something is written before Feishu has said who is signed in: it goes, as it does later', async () => {
  const feishu = waits()
  page = await openFeishu({ ...feishu.special, 'feishu.project.say': { outcome: 'written', told: [] } })
  await openDefect(page)
  await page.type('写评论', '我来修')
  await page.click('发表评论')
  assert.deepEqual(all(page, 'say').map(({ login, text }) => [login, text]), [['login-1', '我来修']])
})

test('90 号：somebody else is signed in by now: nothing from before stays on screen', async () => {
  const feishu = waits()
  page = await openFeishu(feishu.special)
  assert.ok(page.shows('第三方登录报错'))
  Object.assign(page.answers, answers({ 'feishu.project.account': signedIn('login-2', WANG), 'feishu.project.iterations': { ...ITERATIONS, iterations: [], me: WANG } }))
  await isNow(page, signedIn('login-2', WANG))
  assert.ok(!page.shows('第三方登录报错') && !page.shows('读到的'), page.text())
  feishu.list.release(defects())
  await page.tick(0)
  assert.ok(!page.shows('第三方登录报错'), 'also when the answer to the one before comes late')
})

test('90 号：nobody is signed in any more: what was kept goes from the screen, and the way to sign in is there', async () => {
  const feishu = waits()
  page = await openFeishu(feishu.special)
  assert.ok(page.shows('第三方登录报错'))
  feishu.account.release({ is: 'out' })
  await page.tick(0)
  assert.ok(!page.shows('第三方登录报错') && page.find('登录飞书'), page.text())
})

test('90 号：what is kept comes after what Feishu said: it does not take the place of that', async () => {
  const late = held<unknown>()
  page = await openFeishu({ 'feishu.project.seenLists': () => late.answer })
  late.release({ ...kept()['feishu.project.seenLists'], defects: defects({ at: BEFORE, defects: [] }) })
  await page.tick(0)
  assert.ok(page.shows('第三方登录报错') && page.shows('刚刚看过飞书'), page.text())
})

test('90 号：another defect is opened of which nothing is kept: its title is there from the list, and the one before does not stand in its place', async () => {
  const feishu = waits()
  page = await openFeishu(feishu.special)
  await openDefect(page)
  await openDefect(page, TWO)
  assert.ok(beside(page).includes('导出的表格是空的') && beside(page).includes('正在读取') && !beside(page).includes('两小时前'), beside(page))
})

test('90 号：who is at work and the chat take long: the list and the defect do not wait for them', async () => {
  const [work, group] = [held<unknown>(), held<unknown>()]
  page = await openFeishu({ 'feishu.project.work': () => work.answer, 'feishu.project.group': () => group.answer })
  await openDefect(page)
  assert.ok(beside(page).includes('点了登录没有反应'))
  work.release({ work: [{ number: ONE, who: { id: 'wang', name: '小王' }, isMine: false, agent: { kind: 'claude', name: 'Claude' }, at: NOON, state: 'working' }], isCut: false })
  await page.tick(0)
  assert.ok(beside(page).includes('小王') && page.root.querySelector(row(ONE))!.textContent!.includes('小王'), page.text())
})
