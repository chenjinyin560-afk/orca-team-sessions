/**
 * 飞书项目 cannot be read: one line says so, however often and for however many parts of the page; it can be closed, and what
 * is known of why stands behind a press.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Failure } from '../../../protocol'
import { fail, type Page } from '../../test/kit'
import { all, comment, defects, isNow, LI, openDefect, openFeishu, openIteration, painted, signedIn, sub, told } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const ODD: Failure = { ...fail('odd_answer', '看不懂飞书项目的回答'), detail: { at: Date.parse('2026-12-24T11:02:03Z'), lines: [['在读', '迭代或缺陷的列表（workitem query）'], ['错误代号', '没有，它正常结束了'], ['它的回答', '是 JSON，里面没有 data']] } }
const lines = () => [...page.root.querySelectorAll<HTMLElement>('.feishu-not-read')]
const line = () => (lines()[0]?.textContent ?? '').replace(/\s+/g, ' ').trim()
/** Something at the worker is new: what is on screen is read again. */
const news = () => page.post({ what: 'page', page: 'feishu', about: 'defects' })

test('three times it is not read: the same line stands there once, over what was read before, and nothing else says it', async () => {
  page = await openFeishu()
  await openIteration(page)
  page.answers['feishu.project.defects'] = ODD
  for (let time = 0; time < 3; time++) await news()
  assert.equal(all(page, 'defects').length, 4)
  assert.equal(lines().length, 1)
  assert.ok(/^飞书项目数据读取失败 ?没读到缺陷。下面是 .* 读到的。 ?重试 ?查看详情$/.test(line()), line())
  assert.ok(page.shows('第三方登录报错') && !page.shows('没更新到') && page.root.querySelectorAll('.toast').length === 0)
})

test('why it was stands behind a press, as the worker says it, and nothing of it is a guess', async () => {
  page = await openFeishu({ 'feishu.project.iterations': ODD })
  assert.ok(page.shows('还没有读到迭代。') && !page.shows('没有，它正常结束了'))
  await page.click('查看详情')
  assert.ok(page.shows('在读 迭代或缺陷的列表（workitem query）') && page.shows('它的回答 是 JSON，里面没有 data') && page.shows(new Date(ODD.detail!.at).toLocaleString('zh-CN')), page.text())
  assert.ok(!page.shows('更新了'))
  await page.click('收起详情')
  assert.ok(!page.shows('workitem query'))
})

test('once it was closed it does not come back by itself; whoever tries again themselves sees it again, and that it works again is said', async () => {
  page = await openFeishu({ 'feishu.project.iterations': ODD })
  await page.click('关闭')
  assert.equal(lines().length, 0)
  await news()
  await news()
  assert.equal(lines().length, 0)
  await page.click('重试')
  assert.ok(line().startsWith('飞书项目数据读取失败'))
  page.answers['feishu.project.iterations'] = { spaces: [], me: LI, at: 1, iterations: [] }
  await page.click('重试')
  assert.equal(line(), '读到了，已恢复。')
  await page.tick(4_100)
  assert.equal(lines().length, 0)
})

test('a line that was closed is there again the next time that it is not read, after it was read once', async () => {
  page = await openFeishu()
  await openIteration(page)
  page.answers['feishu.project.defects'] = ODD
  await news()
  await page.click('关闭')
  page.answers['feishu.project.defects'] = defects()
  await news()
  assert.equal(lines().length, 0, 'whoever closed it is not told that it is over')
  page.answers['feishu.project.defects'] = ODD
  await news()
  assert.equal(lines().length, 1)
})

test('a defect and what was said on it could not be read: the same line names both, and one press reads both again', async () => {
  page = await openFeishu()
  await openIteration(page)
  page.answers['feishu.project.defect'] = ODD
  page.answers['feishu.project.comments'] = fail('no_feishu', '连不上飞书项目')
  await openDefect(page)
  assert.ok(lines().every((one) => (one.textContent ?? '').includes('没读到这张单、评论。')), line())
  const before = [all(page, 'defect').length, all(page, 'comments').length]
  page.answers['feishu.project.comments'] = { comments: [comment(LI, '好了')], more: false }
  await page.click('.right .feishu-not-read .link')
  assert.deepEqual([all(page, 'defect').length, all(page, 'comments').length], [before[0] + 1, before[1] + 1])
  assert.ok(line().includes('没读到这张单。'), line())
})

test('what is only about one thing stays there: that somebody may not see a defect is not said of all of 飞书项目', async () => {
  page = await openFeishu({ 'feishu.project.iterations': fail('refused', '「演示空间」里没有迭代') })
  assert.ok(lines().length === 0 && page.shows('「演示空间」里没有迭代'))
})

test('nobody can say whether they are signed in still: on 账号 as on 迭代 it is the same line, with the way to try again', async () => {
  page = await openFeishu()
  await isNow(page, { is: 'unreachable', failure: ODD })
  assert.ok(line().includes('没读到登录状态。') && line().includes('现在改不了。'), line())
  await page.click('账号')
  assert.ok(lines().length === 1 && page.shows('还没有读到登录还在不在。') && !page.find('登录飞书'))
  page.answers['feishu.project.account'] = signedIn()
  await page.click('重试')
  assert.equal(line(), '')
})

test('something is pressed three times and does not work: on top it is said once, and something else beside it', async () => {
  const session = { workspaceId: 'w1', agent: 'claude', sessionId: 's1', title: '修登录', hostId: 'h1', agentName: 'Claude' }
  page = await openFeishu({ 'feishu.project.told': told([sub('session', { session })]), 'feishu.project.sessions': [session], 'feishu.project.setSub': fail('failed', '没有存上') })
  await openIteration(page)
  await page.click('.feishu-subline')
  await painted(page)
  for (let time = 0; time < 3; time++) await page.click('直接开始修')
  assert.equal(all(page, 'setSub').length, 3)
  const said = () => [...page.root.querySelectorAll('.toast .grow')].map(({ textContent }) => textContent)
  assert.deepEqual(said(), ['没有存上'])
  page.answers['feishu.project.setSub'] = fail('failed', '迭代已经结束了')
  await page.click('直接开始修')
  assert.deepEqual(said(), ['没有存上', '迭代已经结束了'])
})
