/**
 * Something of 飞书项目 cannot be read: that is said in its own place, and nothing else waits for it or is hidden by it; only
 * where nothing at all can be read, one line says so. What is known of why stands behind a press.
 * Against: items 89 and 90, 小李's own computer on 2026-12-25, where the names could not be read and so no comment was there.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Failure } from '../../../protocol'
import { fail, wordsIn, type Page } from '../../test/kit'
import { all, answers, beside, choose, comment, defects, entry, isNow, LI, openDefect, openFeishu, painted, said, signedIn, sub, told, WANG } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const ODD: Failure = { ...fail('odd_answer', '看不懂飞书项目的回答'), detail: { at: Date.parse('2026-12-24T11:02:03Z'), lines: [['在读', '迭代或缺陷的列表（workitem query）'], ['错误代号', '没有，它正常结束了'], ['它的回答', '是 JSON，里面没有 data']] } }
const CUT = fail('no_feishu', '连不上飞书项目')
const lines = () => [...page.root.querySelectorAll<HTMLElement>('.feishu-not-read')]
const line = () => (lines()[0] ? wordsIn(lines()[0]) : '')
const missed = () => [...page.root.querySelectorAll('.feishu-missed')].map(wordsIn)
/** Something at the worker is new: what is on screen is read again. */
const news = () => page.post({ what: 'page', page: 'feishu', about: 'defects' })

test('90 号：a list is not read three times: that stands there once, in its place, over what was read before, and no line is over the page', async () => {
  page = await openFeishu()
  page.answers['feishu.project.defects'] = ODD
  for (let time = 0; time < 3; time++) await news()
  assert.equal(all(page, 'defects').length, 4)
  assert.deepEqual([missed(), lines().length], [['没读到新的缺陷。 重试 详情'], 0])
  assert.ok(page.shows('第三方登录报错') && page.root.querySelectorAll('.toast, .note.danger, .u-problem').length === 0, page.text())
  page.answers['feishu.project.defects'] = defects()
  await page.click('重试')
  assert.deepEqual(missed(), [])
})

test('why it was stands behind a press, as the worker says it, and nothing of it is a guess', async () => {
  page = await openFeishu({ 'feishu.project.iterations': ODD })
  assert.ok(missed()[0] === '没读到迭代。 重试 详情' && !page.shows('没有，它正常结束了'), page.text())
  await page.click('详情')
  assert.ok(page.shows('在读 迭代或缺陷的列表（workitem query）') && page.shows('它的回答 是 JSON，里面没有 data') && page.shows(new Date(ODD.detail!.at).toLocaleString('zh-CN')), page.text())
  assert.ok(!page.shows('更新了'))
  await page.click('收起详情')
  assert.ok(!page.shows('workitem query'))
})

test('89 号：what whoever wrote the comments is called cannot be read: the comments are there all the same, one sentence says it, and everything can be changed; the names come when they can be read', async () => {
  page = await openFeishu({ 'feishu.project.comments': said({ ...comment(WANG, '还是报错'), by: { key: WANG.key, name: '' } }), 'feishu.project.names': ODD })
  await openDefect(page)
  assert.ok(beside(page).includes('还是报错') && beside(page).includes('名字还没读到') && !page.find('回复'), beside(page))
  assert.deepEqual([missed(), lines().length], [['没读到写评论的人叫什么。 重试 详情'], 0])
  assert.ok([page.find('[title="改状态"]'), page.find('改备注'), page.find('补一段')].every((one) => one && !(one as HTMLButtonElement).disabled))
  page.answers['feishu.project.names'] = { [WANG.key]: WANG.name }
  await page.click('.feishu-missed .link')
  assert.ok(beside(page).includes('小王') && missed().length === 0 && page.find('回复'), beside(page))
})

test('90 号：the chat of the iteration and who is at work cannot be read: the list and the defect are there, and each says it in its own place', async () => {
  page = await openFeishu({ 'feishu.project.group': CUT, 'feishu.project.work': { work: [], isCut: true } })
  assert.ok(page.shows('第三方登录报错') && page.shows('没读到同事谁在修') && missed().length + lines().length === 0, page.text())
  await openDefect(page)
  assert.ok(beside(page).includes('点了登录没有反应'))
  await page.click('.right [aria-label="更多操作"]')
  page.answers['feishu.project.group'] = 'oc_1'
  entry(page, '没读到这个迭代的飞书群')!.click()
  await page.tick(0)
  await page.click('.right [aria-label="更多操作"]')
  assert.ok(entry(page, '进群 · 这个迭代的飞书群'))
})

/** From now on nothing of Feishu is reached. */
function isCutOff(): void {
  page.answers['feishu.project.account'] = { is: 'unreachable', failure: CUT }
  for (const part of ['iterations', 'defects', 'defect', 'comments']) page.answers[`feishu.project.${part}`] = CUT
}

test('90 号：nothing of Feishu is reached: one line says so over the lists, and the places are silent; it can be closed, and that it works again is said once', async () => {
  page = await openFeishu()
  await openDefect(page)
  isCutOff()
  await news()
  await news()
  assert.ok(/^连不上飞书，下面是 .* 读到的，现在改不了。 重试 详情$/.test(line()), line())
  assert.deepEqual([page.root.querySelectorAll('.left .feishu-not-read').length, missed()], [1, []])
  assert.ok(page.shows('第三方登录报错') && beside(page).includes('点了登录没有反应') && (page.find('[title="改状态"]') as HTMLButtonElement).disabled)
  Object.assign(page.answers, answers())
  await page.click('.left .feishu-not-read .link')
  assert.equal(line(), '连上飞书了，已经读到新的。')
  await page.tick(4_100)
  assert.equal(lines().length, 0)
  assert.ok(!(page.find('[title="改状态"]') as HTMLButtonElement).disabled)
})

test('90 号：Feishu can be reached again while a defect is open: nothing has to be pressed for the new ones, of the list as well', async () => {
  page = await openFeishu()
  await openDefect(page)
  isCutOff()
  await news()
  await page.tick(30_000)
  assert.ok(line().startsWith('连不上飞书'))
  Object.assign(page.answers, answers({ 'feishu.project.defects': defects({ defects: defects().defects.slice(0, 1) }) }))
  await page.tick(30_000)
  assert.deepEqual([line().startsWith('连不上飞书'), missed(), page.shows('导出的表格是空的')], [false, [], false])
})

test('once it was closed it does not come back by itself, but the next time that Feishu is not reached; whoever tries again themselves sees it again', async () => {
  page = await openFeishu()
  isCutOff()
  await news()
  await page.click('关闭')
  await news()
  await news()
  assert.equal(lines().length, 0)
  Object.assign(page.answers, answers())
  await news()
  await page.tick(0)
  assert.equal(lines().length, 0, 'whoever closed it is not told that it is over')
  isCutOff()
  await news()
  assert.ok(line().startsWith('连不上飞书'), page.text())
})

test('it is cut off before anything was read: there is one line, and one way to try again also after it was closed', async () => {
  page = await openFeishu({ 'feishu.project.account': { is: 'unreachable', failure: CUT }, 'feishu.project.iterations': CUT })
  assert.ok(line().startsWith('连不上飞书。') && page.shows('还没有读到迭代。'), page.text())
  await page.click('关闭')
  Object.assign(page.answers, answers())
  await page.click('重试')
  assert.ok(page.shows('第三方登录报错') && line() === '连上飞书了，已经读到新的。', page.text())
})

test('what is read of a defect fails, and of that alone: it says so on the defect, the list stays as it is, and one press reads that again', async () => {
  page = await openFeishu({ 'feishu.project.comments': ODD })
  await openDefect(page)
  assert.deepEqual([missed(), page.root.querySelectorAll('.left .feishu-missed').length], [['没读到评论。 重试 详情'], 0])
  const before = [all(page, 'defect').length, all(page, 'comments').length]
  page.answers['feishu.project.comments'] = said(comment(LI, '好了'))
  await page.click('.right .feishu-missed .link')
  assert.deepEqual([all(page, 'defect').length, all(page, 'comments').length], [before[0], before[1] + 1])
  assert.ok(beside(page).includes('好了') && missed().length === 0)
})

test('what is only about one thing stays there: that somebody may not see a defect is not said of all of 飞书项目', async () => {
  page = await openFeishu({ 'feishu.project.iterations': fail('refused', '「演示空间」里没有迭代') })
  assert.ok(lines().length === 0 && page.shows('「演示空间」里没有迭代'))
})

test('nobody can say whether they are signed in still: on 账号 as on 项目 it is the same line, with the way to try again', async () => {
  page = await openFeishu()
  await isNow(page, { is: 'unreachable', failure: ODD })
  assert.ok(line().startsWith('飞书现在读不出来，下面是') && line().includes('现在改不了。'), line())
  await page.click('账号')
  assert.ok(lines().length === 1 && page.shows('还没有读到登录还在不在。') && !page.find('登录飞书'))
  page.answers['feishu.project.account'] = signedIn()
  await page.click('重试')
  assert.equal(line(), '')
})

test('something is pressed three times and does not work: on top it is said once, and something else beside it', async () => {
  const session = { workspaceId: 'w1', agent: 'claude', sessionId: 's1', title: '修登录', hostId: 'h1', agentName: 'Claude' }
  page = await openFeishu({ 'feishu.project.told': told([sub('session', { session })]), 'feishu.project.sessions': [session], 'feishu.project.setSub': fail('failed', '没有存上') })
  const then = '收到以后：直接开始修，修完停下等我看'
  await painted(page)
  for (let time = 0; time < 3; time++) await choose(page, '做什么', then)
  assert.equal(all(page, 'setSub').length, 3)
  const said = () => [...page.root.querySelectorAll('.toast .grow')].map(({ textContent }) => textContent)
  assert.deepEqual(said(), ['没有存上'])
  page.answers['feishu.project.setSub'] = fail('failed', '迭代已经结束了')
  await choose(page, '做什么', then)
  assert.deepEqual(said(), ['没有存上', '迭代已经结束了'])
})

test('89 号：the tool on this computer is too old: the page says that and which one it is, and one press fetches a new one; that they were signed in is not asked for again', async () => {
  page = await openFeishu({ 'feishu.project.account': { is: 'none', old: '1.0.9' }, 'feishu.project.getTool': { is: 'getting' } })
  assert.ok(page.shows('飞书项目的工具要换新') && page.shows('现在的是 meegle 1.0.9') && page.shows('大约 30 MB') && page.shows('你装的那份不动') && page.shows('登录还在的，不用再登录') && !page.shows('登录飞书'), page.text())
  await page.click('换成新的')
  assert.deepEqual([all(page, 'getTool').length, all(page, 'signIn').length], [1, 0])
  assert.ok(page.shows('正在下载飞书项目的官方命令行工具'), page.text())
  await isNow(page, { is: 'none', old: '1.0.9', why: '连不上 registry.npmjs.org；连不上 registry.npmmirror.com' })
  assert.ok(page.shows('没有装上： 连不上 registry.npmjs.org') && page.shows('npm install -g @lark-project/meegle@latest') && page.find('换成新的'), page.text())
  await isNow(page, signedIn())
  assert.ok(page.shows('第三方登录报错'), page.text())
})
