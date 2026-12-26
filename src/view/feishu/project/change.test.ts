/**
 * 改状态、处理人、优先级 in the panel: what this person saw goes along, so that nobody writes over somebody who was faster;
 * and what Feishu refuses, leads to whoever can do it.
 * Against: Codex 11 and Gemini 10 of the reviews of 飞书项目 (two at once), Gemini 8 (Feishu says no), round two (处理人 and 优先级), and a change that ends on another defect than it began on; 9 of the review of what it does.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Choices, Moves } from '../../../feishu/project/protocol'
import { fail, held, type Page } from '../../test/kit'
import { all, beside, field, LI, openDefect, openFeishu, painted, TWO, WANG, ZHOU } from './testing'

const MOVES: Moves = { from: { key: 'started', name: '待处理' }, moves: [{ id: 'm1', to: { key: 'fixed', name: '已修复' } }, { id: 'm2', to: { key: 'delay', name: '延期' } }] }
const REASON = { key: 'reason', name: '延期原因', isRole: false, isNeeded: true, kind: 'text' }
const PRIORITY: Choices = { what: 'priority', name: '优先级', now: [{ id: 'b', name: 'P1' }], options: [{ id: 'a', name: 'P0' }, { id: 'b', name: 'P1' }], isPerson: false }
const FIXER: Choices = { what: 'fixer', name: '经办人', now: [{ id: LI.key, name: LI.name }], options: [], isPerson: true }

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

async function onDefect(special = {}): Promise<void> {
  page = await openFeishu({ 'feishu.project.moves': MOVES, 'feishu.project.asks': ({ to }: { to: string }) => (to === 'delay' ? [REASON] : []), 'feishu.project.choices': ({ what }: Choices) => (what === 'fixer' ? FIXER : PRIORITY), ...special })
  await openDefect(page)
}
const onState = () => page.click('.right .feishu-statebtn')
async function onField(name: string, to: string): Promise<void> {
  await page.click(`改${name}`)
  await painted(page)
  // The list beside it can be narrowed down by 处理人 as well.
  await page.click(`.right [aria-label^="${name}："]`)
  await page.click(`.pick-one[title="${to}"]`)
}
const steps = () => (page.root.querySelector('.feishu-pop')?.textContent ?? '').replace(/\s+/g, ' ')

// ----- its status -----

test('one press changes the status, from what this person saw; what a status wants to know is asked for before', async () => {
  await onDefect({ 'feishu.project.move': ({ move }: { move: Moves['moves'][0] }) => ({ outcome: 'moved', to: move.to.name, waits: [WANG] }) })
  await onState()
  await page.click('已修复')
  assert.ok(page.shows('改成了 已修复，现在等 小王。') && steps() === '')
  await onState()
  await page.click('延期')
  assert.ok((page.find('改成 延期') as HTMLButtonElement).disabled && all(page, 'move').length === 1)
  await page.type('延期原因', '等接口')
  await page.click('改成 延期')
  assert.deepEqual(all(page, 'move').map(({ from, move, filled }) => [from, move.id, filled]), [['started', 'm1', []], ['started', 'm2', [{ key: 'reason', isRole: false, kind: 'text', value: '等接口' }]]])
})

test('somebody was faster: who, and what it is now, and then Feishu is asked anew where it can go', async () => {
  await onDefect({ 'feishu.project.move': { outcome: 'raced', by: WANG, at: null, to: '已关闭' } })
  await onState()
  await page.click('已修复')
  assert.ok(steps().includes('没有改：小王 刚刚已经改成了 已关闭。'))
  await page.click('看现在能改成哪几个')
  assert.deepEqual([all(page, 'moves').length, all(page, 'move').length], [2, 1])
})

test('Feishu says no: whose turn it is, and a comment to them is written for this person to send (Gemini 8)', async () => {
  await onDefect({ 'feishu.project.move': { outcome: 'refused', why: '你没有权限修改这个工作项', waits: [WANG] } })
  await onState()
  await page.click('已修复')
  assert.ok(steps().includes('没有改：飞书没让你改。') && steps().includes('这张单现在该 小王 动手') && steps().includes('飞书说：你没有权限修改这个工作项'))
  await page.click('在评论里请他改')
  assert.equal(field(page, '写评论')!.value, '@小王 麻烦改成 已修复')
  await page.tick(600)
  assert.deepEqual([all(page, 'keepUnsent')[0].unsent.mentions, all(page, 'say').length], [[WANG], 0])
})

test('nobody knows whether it was changed: that is said, and what leads on is a look at how it is, not the same once more', async () => {
  await onDefect({ 'feishu.project.move': fail('unsure', '飞书没有回话') })
  await onState()
  await page.click('已修复')
  assert.ok(steps().includes('不知道改了没有。') && !page.find('再试一次'))
  await page.click('看现在是什么')
  assert.deepEqual([all(page, 'moves').length, all(page, 'move').length], [2, 1])
})

test('another defect is opened while it goes on: what became of it is said on top, and nothing of it stands on the other one', async () => {
  const moving = held<unknown>()
  await onDefect({ 'feishu.project.move': () => moving.answer })
  await onState()
  await page.click('已修复')
  await openDefect(page, TWO)
  moving.release(fail('refused', '飞书没让你改'))
  await page.tick(0)
  assert.ok(page.shows('状态没有改成 已修复：飞书没让你改'))
  assert.equal(steps(), '')
})

test('only half of it was done, or somebody was faster, after another defect was opened: that is said on top, with which one it is (Review 9)', async () => {
  for (const [how, said] of [
    [{ outcome: 'half', why: '你没有权限修改这个工作项', waits: [WANG] }, '…0001 的状态没有改成 已修复：填的写进去了，飞书没让你改，它说：你没有权限修改这个工作项'],
    [{ outcome: 'raced', by: WANG, at: null, to: '已关闭' }, '…0001 的状态没有改成 已修复：小王 刚刚已经改成了 已关闭'],
    [fail('unsure', '没等到飞书的回答'), '不知道 …0001 的状态改成 已修复 没有：没等到飞书的回答']
  ] as const) {
    const moving = held<unknown>()
    await onDefect({ 'feishu.project.move': () => moving.answer })
    await onState()
    await page.click('已修复')
    await openDefect(page, TWO)
    moving.release(how)
    await page.tick(0)
    assert.ok(page.shows(said), said)
    if (!said.startsWith('不知道')) page.close()
  }
})

test('what looks like a password in what a status wants is written only once this person says that it is none (Review 9)', async () => {
  await onDefect({ 'feishu.project.move': ({ move, asIs }: { move: Moves['moves'][0]; asIs: boolean }) => (asIs ? { outcome: 'moved', to: move.to.name, waits: [] } : fail('password', '填的里面像是有密码')) })
  await onState()
  await page.click('延期')
  await page.type('延期原因', '等 key=abc')
  await page.click('改成 延期')
  assert.ok(steps().includes('填的里面像是有密码') && field(page, '延期原因')!.value === '等 key=abc', 'what was typed is there still')
  await page.click('不是密码，照原样改')
  assert.deepEqual(all(page, 'move').map(({ asIs, filled }) => [asIs, filled[0].value]), [[false, '等 key=abc'], [true, '等 key=abc']])
  assert.ok(page.shows('改成了 延期。'))
})

// ----- who repairs it, and how soon it is wanted -----

test('what this person saw goes along with what it is to be, and it is said whose turn it is then', async () => {
  await onDefect({ 'feishu.project.change': { outcome: 'changed', now: '小王', waits: [WANG] } })
  await onField('处理人', '小王')
  await page.click('改成 小王')
  assert.deepEqual(all(page, 'change').map(({ what, from, to }) => [what, from, to]), [['fixer', ['li'], ['wang']]])
  assert.ok(page.shows('处理人改成了 小王，现在等 小王。'))
})

test('two at once: nothing is written over what somebody else has just chosen, and this person is asked again with that before them', async () => {
  await onDefect({ 'feishu.project.change': { outcome: 'raced', by: ZHOU, at: null, now: '小周' } })
  await onField('处理人', '小王')
  await page.click('改成 小王')
  assert.ok(beside(page).includes('没有改：小周 刚刚改成了 小周。'))
  page.answers['feishu.project.choices'] = { ...FIXER, now: [{ id: ZHOU.key, name: ZHOU.name }] }
  await page.click('再改')
  assert.ok(page.find('[aria-label="处理人：小周"]'))
  assert.equal(all(page, 'change').length, 1)
})

test('Feishu does not let them: a comment to whoever can is written, and nothing is sent', async () => {
  await onDefect({ 'feishu.project.change': { outcome: 'refused', why: '没有权限', waits: [WANG] } })
  await onField('优先级', 'P0')
  await page.click('改成 P0')
  assert.ok(beside(page).includes('没有改：飞书没让你改。'))
  await page.click('在评论里请他改')
  assert.deepEqual([field(page, '写评论')!.value, all(page, 'say').length], ['@小王 麻烦把优先级改成 P0', 0])
})

test('whoever repairs it is 处理人 wherever the page says so, whatever the space calls that; only a comment, which is read in Feishu, has the name from there', async () => {
  await onDefect({ 'feishu.project.change': { outcome: 'refused', why: '没有权限', waits: [WANG] } })
  await onField('处理人', '小王')
  assert.ok(beside(page).includes('飞书会通知新的处理人。') && !beside(page).includes(FIXER.name), beside(page))
  await page.click('改成 小王')
  await page.click('在评论里请他改')
  assert.equal(field(page, '写评论')!.value, '@小王 麻烦把经办人改成 小王')
  page.answers['feishu.project.change'] = { outcome: 'refused', why: '没有权限', waits: [] }
  await onField('处理人', '小王')
  await page.click('改成 小王')
  assert.ok(beside(page).includes('请空间管理员看一下谁能改处理人（飞书里叫“经办人”）。'), beside(page))
})
