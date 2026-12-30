/**
 * A defect that stays open while others go on with it in Feishu: what stands on the page is how it is now, and goes once
 * this person may not see it any more.
 * And what a list does not have is said, and how to get there all the same.
 * Against: 15 and 23 of the review of what 飞书项目 does.
 */
import { afterEach, assert, test } from 'orca/testing'
import { fail, NOON, type Page } from '../../test/kit'
import { all, beside, comment, defectPage, defects, field, HERE, ONE, openDefect, openFeishu, said, WANG } from './testing'

const LOOK_AGAIN = 30_000
let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})
async function onDefect(special = {}): Promise<void> {
  page = await openFeishu(special)
  await openDefect(page)
}

test('somebody changes its status and its text in Feishu: that stands there soon, and what this person is writing stays', async () => {
  await onDefect()
  await page.type('写评论', '我看一下')
  page.answers['feishu.project.defect'] = defectPage(ONE, { state: { key: 'fixed', name: '已修复' }, waits: [WANG], note: '改好了，换个账号试' })
  page.answers['feishu.project.comments'] = said(comment(WANG, '可以测了'))
  await page.tick(LOOK_AGAIN)
  for (const words of ['已修复', '改好了，换个账号试', '可以测了']) assert.ok(beside(page).includes(words), words)
  assert.equal(field(page, '写评论')!.value, '我看一下')
})

test('this person may not see it any more: nothing of what was read before stays there', async () => {
  await onDefect()
  assert.ok(beside(page).includes('点了登录没有反应'))
  for (const part of ['defect', 'comments']) page.answers[`feishu.project.${part}`] = fail('no_defect', '没读到这张单')
  await page.tick(LOOK_AGAIN)
  assert.ok(beside(page).includes('没读到这张单') && !beside(page).includes('点了登录没有反应'))
})

test('Feishu is not reached for a while: what was read last stays, and it is looked at once more later', async () => {
  await onDefect()
  page.answers['feishu.project.defect'] = fail('no_feishu', '连不上飞书项目')
  await page.tick(LOOK_AGAIN)
  assert.ok(beside(page).includes('点了登录没有反应'))
  const asked = all(page, 'defect').length
  await page.tick(LOOK_AGAIN)
  assert.equal(all(page, 'defect').length, asked + 1)
})

test('an old one is not found in an iteration with more than are listed: it is said among how many was looked, and by its whole number it opens (Review 23)', async () => {
  const old = '4000000009'
  page = await openFeishu({ 'feishu.project.defects': defects({ more: true }), 'feishu.project.defect': defectPage(ONE, { number: old, title: '去年的那张' }) })
  await page.type('搜缺陷', '去年的')
  assert.ok(page.shows('没有找到“去年的”') && page.shows('只在最近改动的 2 张里找过') && !page.find('打开 去年的'))
  await page.type('搜缺陷', old)
  await page.click(`打开 ${old}`)
  assert.deepEqual([all(page, 'defect').at(-1), beside(page).includes('去年的那张')], [{ space: HERE.space, number: old, isAlone: true }, true])
})

test('a space that was not read is named over the others, and changes of which there are too many say so (Review 23)', async () => {
  const space = { key: 'space', name: '演示空间', simple: 'demo' }
  const iteration = { space: 'space', id: HERE.iteration, name: '第一个迭代', state: '进行中', isDone: false, doneOn: '', open: 2, mine: 2, total: null, link: '' }
  page = await openFeishu({
    'feishu.project.iterations': { spaces: [space, { ...space, key: 'other', name: '另一个空间' }], me: { key: 'li', name: '小李' }, at: 1, iterations: [iteration], failed: [{ space: { ...space, key: 'other', name: '另一个空间' }, why: '没有权限' }] },
    'feishu.project.history': { lines: [{ at: 1, by: WANG, text: '新建' }], more: true }
  })
  assert.ok(page.shows('没读到「另一个空间」：没有权限。') && page.shows('第一个迭代'))
  await openDefect(page)
  await page.click('.right [aria-label="更多操作"]')
  await page.click('看改动记录')
  assert.ok(beside(page).includes('改动太多，最近的没有列全'))
})

test('an iteration that never had a defect is not said to have closed them all; where the space does not count them, only that none is open', async () => {
  const iterations = [[3, 5], [0, 5], [0, 0], [0, null]].map(([open, total], index) => ({ space: HERE.space, id: String(101 + index), name: `迭代 ${index}`, state: '', isDone: false, doneOn: '', open, mine: 0, total, link: '' }))
  page = await openFeishu({ 'feishu.project.iterations': { spaces: [{ key: HERE.space, name: '演示空间', simple: 'demo' }], me: { key: 'li', name: '小李' }, at: NOON, iterations } })
  await page.click('[aria-label^="迭代："]')
  const rows = [...page.root.querySelectorAll('.pick-one')].map((one) => (one.textContent ?? '').replace(/\s+/g, ' ').trim())
  for (const [index, words] of ['3 张没关', '都关了', '还没有缺陷', '没有没关的'].entries()) assert.ok(rows[index].includes(`迭代 ${index}`) && rows[index].includes(words), rows.join(' | '))
})

// Guards beta.6: what a colleague had just written came up to 28 seconds after 刷新 was pressed, once the page looked by itself.
test('42 号：小王 has just written a comment, and 小李 has the defect open and presses 刷新: the defect and the comment are read right then, and what 小李 is writing stays', async () => {
  await onDefect()
  await page.type('写评论', '我看一下')
  page.answers['feishu.project.defect'] = defectPage(ONE, { state: { key: 'fixed', name: '已修复' } })
  page.answers['feishu.project.comments'] = said(comment(WANG, '刚写的'))
  await page.click('刷新')
  assert.ok(beside(page).includes('已修复') && beside(page).includes('刚写的'), beside(page))
  assert.equal(field(page, '写评论')!.value, '我看一下')
  const asked = all(page, 'comments').length
  await page.click('关闭')
  await page.click('刷新')
  assert.equal(all(page, 'comments').length, asked, 'one that is not open any more is not read')
})
