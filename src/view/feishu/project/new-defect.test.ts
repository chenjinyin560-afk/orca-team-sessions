/**
 * 开一张缺陷单, and signing in, in the panel: this person reads all that goes out in their name, and agrees to a login themselves.
 * Against: Gemini 9 of the reviews of 飞书项目 (what
 * looks like a password), Gemini 10 (nobody knows whether it is there), and the login in two steps; 17 and 24 of the review of what it does.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Draft } from '../../../feishu/project/protocol'
import { NOON, fail, held, type Page } from '../../test/kit'
import { all, beside, choose, field, HERE, isNow, LI, openFeishu, painted, signedIn, TWO, WANG } from './testing'

const DRAFT: Draft = {
  space: HERE.space, title: '', note: '', iteration: HERE.iteration, iterations: [{ id: HERE.iteration, name: '第一个迭代' }], severity: 'c', severities: [{ id: 'a', name: '致命' }, { id: 'c', name: '一般' }],
  fixer: null, people: [LI, WANG], asks: [{ key: 'env', name: '环境', isRole: false, isNeeded: true, kind: 'text' }], me: LI
}
const MADE = { space: HERE.space, number: TWO, title: '导出的表格是空的', link: '', waits: [WANG] }

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})
async function onNew(special = {}): Promise<void> {
  page = await openFeishu({ 'feishu.project.draft': DRAFT, 'feishu.project.create': MADE, ...special })
  await page.click('新建')
  await painted(page)
}
const isOff = () => (page.find('.feishu-new .btn.pri') as HTMLButtonElement).disabled

test('what is still missing is said, nothing goes out before, and the defect is open once it was made', async () => {
  await onNew()
  await page.type('标题', '导出的表格是空的')
  assert.ok(isOff() && page.shows('还差：谁来修'))
  await choose(page, '谁来修', '小王')
  assert.ok(isOff() && page.shows('还差：环境'))
  await page.type('环境', '测试环境')
  assert.ok(page.shows('以你的名义开到飞书，会通知 小王'))
  await page.click('开单')
  assert.deepEqual(all(page, 'create'), [{
    space: HERE.space, title: '导出的表格是空的', note: '', iteration: HERE.iteration, severity: 'c', fixer: WANG, asIs: false, filled: [{ key: 'env', isRole: false, kind: 'text', value: '测试环境' }]
  }])
  assert.ok(!page.find('.feishu-new') && beside(page).includes('导出的表格是空的'))
})

test('nobody knows whether it is there, or something in it looks like a password: all that was written stays, and this person says what is next', async () => {
  await onNew({ 'feishu.project.create': fail('unsure', '飞书没有回话') })
  await page.type('标题', '导出的表格是空的')
  await page.type('备注', '口令是 made-up-1')
  await choose(page, '谁来修', '小李（我）')
  await page.type('环境', '测试环境')
  await page.click('开单')
  assert.ok(page.shows('不知道开了没有。') && !page.shows('没有开成。') && field(page, '备注')!.value === '口令是 made-up-1')
  page.answers['feishu.project.create'] = ({ asIs }: { asIs: boolean }) => (asIs ? MADE : fail('password', '里面像是有密码'))
  await page.click('开单')
  assert.ok(page.shows('没有开成。'))
  await page.click('不是密码，照原样开')
  assert.deepEqual(all(page, 'create').map(({ asIs }) => asIs), [false, false, true])
})

test('what was typed is there again after the card, or the panel, was closed; once the defect is made it is gone (Review 19)', async () => {
  const typed = () => [field(page, '标题')?.value, field(page, '备注')?.value]
  const draft = ({ title = '', note = '【步骤】' }: { title?: string; note?: string }) => ({ ...DRAFT, title, note, fixer: LI, asks: [] })
  await onNew({ 'feishu.project.draft': draft })
  await page.type('标题', '导出的表格是空的')
  await page.click('收起')
  const { unsent, login, ...ref } = all(page, 'keepUnsent').at(-1)
  assert.deepEqual([ref, login, unsent.text, unsent.addition], [{ space: HERE.space, number: `new ${HERE.iteration}` }, 'login-1', '导出的表格是空的', ''], 'what this person did not write is not kept')
  page.close()

  await onNew({ 'feishu.project.draft': draft, 'feishu.project.unsent': ({ number }: { number: string }) => (number.startsWith('new') ? { ...unsent, addition: '点两次导出' } : null) })
  assert.deepEqual(typed(), ['导出的表格是空的', '点两次导出'])
  await page.click('开单')
  await page.tick(600)
  assert.deepEqual([all(page, 'create')[0].note, all(page, 'keepUnsent').at(-1).unsent], ['点两次导出', { ...unsent, text: '', addition: '' }])
})

test('a space that wants another iteration chosen gets one of those that go on (Review 17)', async () => {
  const other = { id: '102', name: '第二个迭代' }
  await onNew({ 'feishu.project.draft': { ...DRAFT, fixer: LI, iterations: [...DRAFT.iterations, other], asks: [{ key: 'planned', name: '关联迭代', isRole: false, isNeeded: true, kind: 'iteration' }] } })
  await page.type('标题', '导出的表格是空的')
  assert.ok(isOff() && page.shows('还差：关联迭代'))
  await choose(page, '关联迭代', other.name)
  await page.click('开单')
  assert.deepEqual(all(page, 'create').map(({ filled }) => filled), [[{ key: 'planned', isRole: false, kind: 'iteration', value: '102' }]])
})

test('two people are called the same: nobody is chosen before this person has said which (Review 24)', async () => {
  const [first, second] = [{ key: 'zhang-1', name: '张伟', about: 'wei.zhang@example.com' }, { key: 'zhang-2', name: '张伟', about: 'zhangwei2@example.com' }]
  await onNew({ 'feishu.project.draft': { ...DRAFT, asks: [] }, 'feishu.project.people': [first, second] })
  await page.type('标题', '导出的表格是空的')
  const find = async (name: string) => {
    await choose(page, '谁来修', '找别人……')
    await page.type('谁来修：姓名或邮箱', name)
    await page.click('找')
  }
  await find('张伟')
  assert.ok(isOff() && page.shows('有 2 个人叫这个名字，是哪一个？') && page.shows('还差：谁来修'))
  await page.click('张伟（zhangwei2@example.com）')
  assert.ok(!isOff() && page.shows('会通知 张伟'))
  await page.click('开单')
  assert.equal(all(page, 'create')[0].fixer.key, 'zhang-2')
  page.close()
  await onNew({ 'feishu.project.draft': { ...DRAFT, asks: [] }, 'feishu.project.people': [first] })
  await page.type('标题', '导出的表格是空的')
  await find('张伟')
  assert.ok(!isOff(), 'the only one is the one')
})

// ----- signing in -----

const ASKED = { is: 'asked', address: 'https://project.feishu.cn/device?code=ABCD-EFGH', code: 'ABCD-EFGH', until: NOON + 600_000 } as const

test('somebody agrees in Feishu, by the square, in the browser, or not at all; the page goes on by itself once they have', async () => {
  page = await openFeishu({ 'feishu.project.account': { is: 'out' }, 'feishu.project.signIn': ASKED, 'feishu.project.stopSignIn': { is: 'out' } })
  await page.click('登录飞书')
  assert.ok(page.root.querySelector('[aria-label="用飞书扫的二维码"]') && page.shows('ABCD-EFGH') && page.shows('正在等待扫码'))
  await page.click('在浏览器中打开')
  assert.deepEqual(page.links, [ASKED.address])
  await page.click('取消')
  assert.ok(page.find('登录飞书') && all(page, 'stopSignIn').length === 1)
  await page.click('登录飞书')
  await isNow(page, signedIn())
  assert.ok(page.shows('第一个迭代') && !page.shows('正在等待扫码'))
})

test('an address that is no longer good says so, and another one is a press away', async () => {
  page = await openFeishu({ 'feishu.project.account': { is: 'out' }, 'feishu.project.signIn': { ...ASKED, until: NOON - 1 } })
  await page.click('登录飞书')
  assert.ok(page.shows('过期了'))
  page.answers['feishu.project.signIn'] = ASKED
  await page.click('换一个')
  assert.ok(page.shows('正在等待扫码') && all(page, 'signIn').length === 2)
})

test('Feishu cannot be reached: what was read stays on screen and nothing can be changed, and the login is not taken for over', async () => {
  page = await openFeishu()
  const trying = held<unknown>()
  await isNow(page, { is: 'unreachable', failure: fail('no_feishu', '连不上飞书项目') })
  assert.ok(page.shows('第三方登录报错') && page.shows('现在改不了') && !page.find('登录飞书'))
  page.answers['feishu.project.account'] = () => trying.answer
  await page.click('重试')
  trying.release(signedIn())
  await page.tick(0)
  assert.ok(!page.shows('现在改不了'))
})
