/**
 * What of 飞书项目 stands in 待办, and what goes from there into a session: this person looks at it first, with who else reads it.
 * Against: Codex 6 and 12 of the first review of 飞书项目, and Codex 1 and 8 of the last one (what may be in a session already is not begun once more by itself),
 * Codex 2 (a session that is shared), and what was dealt with that does not go away.
 */
import { afterEach, assert, test } from 'orca/testing'
import { aboutDefect, type Change, type News } from '../../../feishu/project/protocol'
import type { Ready } from '../../../hand-to-session'
import { CLAUDE } from '../../../agents'
import { NOON, open, own, type Page } from '../../test/kit'
import { all, answers, defectPage, HERE, inTeam, LI, ONE, openDefect, openFeishu, openIteration, place, todo, TWO, WANG } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const change = (about: Partial<Change> = {}): Change => ({ id: 'change-1', number: ONE, title: '第三方登录报错', what: 'reopen', at: NOON - 60_000, by: WANG, from: '已修复', to: '重新打开', waits: [LI], isDone: false, isMine: true, link: '', ...about })
const news = (about: Partial<News> = {}): News => ({ change: change(), subId: 'sub-1', ...HERE, mode: 'fix', session: place('s1', '修登录'), isUnsure: false, ...about })
const READY: Ready = {
  id: 'box-1', at: NOON, about: aboutDefect(ONE), title: '…0001 第三方登录报错', words: '先查原因，查清就修。', along: [{ kind: 'defect', id: `${HERE.space}/${ONE}`, name: '…0001 正文' }], state: 'ready',
  goes: { to: 'place', place: { agent: CLAUDE, title: '修登录', session: { workspaceId: 'w1', agent: 'claude', sessionId: 's1' }, hostId: 'h1' } }
}
const HANDING = { about: READY.about, title: READY.title, words: READY.words, along: READY.along }
const rows = () => [...page.root.querySelectorAll('.item.need')].map((one) => (one.textContent ?? '').replace(/\s+/g, ' '))

test('what may be in a session already, says so, and goes there again only by a press', async () => {
  page = await openFeishu({ 'feishu.project.news': [news({ isUnsure: true })], 'feishu.project.takeNews': HANDING, 'hands.hand': READY })
  await page.click('待办')
  assert.ok(rows()[0].includes('退回了：…0001 第三方登录报错') && rows()[0].includes('可能已经送进「修登录」了：送到一半断了。先去看一眼'))
  assert.equal(all(page, 'takeNews').length, 0)
  await page.click('在这里修')
  assert.deepEqual(all(page, 'takeNews'), [{ subId: 'sub-1', changeId: 'change-1', doIt: true }])
  assert.deepEqual([page.last('hands.hand'), page.count('hands.send')], [HANDING, 0], 'it is in the box, and nothing was sent')
  assert.ok(page.shows('还没发，看一眼再发'))
})

test('what this person has dealt with is gone at once, and stays when it could not be said', async () => {
  page = await openFeishu({ 'feishu.project.news': [news(), news({ change: change({ id: 'change-2', number: TWO, what: 'comment' }) })], 'feishu.project.takeNews': null })
  await page.click('待办')
  assert.equal(rows().length, 2)
  const known = () => page.click('.item.need .btn:not(.pri)')
  await known()
  assert.deepEqual([rows().length, all(page, 'takeNews')[0].doIt], [1, false])
  page.answers['feishu.project.takeNews'] = { ok: false, kind: 'unreachable', text: '连不上团队服务器' }
  await known()
  assert.deepEqual([rows().length, page.shows('连不上团队服务器')], [1, true])
})

test('somebody spoke to this person in a comment: a press leads to that defect, and it is dealt with then', async () => {
  page = await openFeishu({ 'feishu.project.todo': todo({ asked: [{ change: change({ what: 'comment' }), space: HERE.space }] }), 'feishu.project.takeNews': null })
  await page.click('待办')
  assert.ok(rows()[0].includes('在 …0001 的评论里 @ 了你'))
  await page.click('去看')
  assert.deepEqual([all(page, 'defect').at(-1), all(page, 'takeNews')], [{ space: HERE.space, number: ONE }, [{ subId: 'asked', changeId: 'change-1', doIt: false }]])
})

test('from 待办 one gets straight to the defects of an iteration that stand still, though nobody has been on that page yet', async () => {
  page = await open({ answers: answers({ 'feishu.project.todo': todo({ stuck: [{ ...HERE, name: '第一个迭代', count: 2, waits: ['小李'] }] }) }) })
  await page.click('待办')
  assert.ok(rows()[0].includes('第一个迭代 有 2 张单停了一天以上') && rows()[0].includes('在等 小李'))
  await page.click('去提醒')
  assert.ok(page.find('全部的迭代') && page.shows('没有停住的') && !page.find('登录飞书'), page.text())
  await page.click('看全部')
  assert.ok(page.shows('第三方登录报错'))
})

test('a team server that has no 飞书, or has it turned off: there is no page for it, and nothing of it is asked for', async () => {
  page = await open({ answers: answers({}, { ...inTeam(), blocks: [] }) })
  assert.ok(!page.find('飞书') && page.find('会话'))
  assert.equal(page.asked.filter(([name]) => name.startsWith('feishu.')).length, 0)
})

test('before a defect goes into a session that others can open, the box says how many of them will read it (Codex 2)', async () => {
  const inBox = async (visibility: 'team' | 'private') => {
    page = await openFeishu({ 'feishu.project.handing': HANDING, 'hands.hand': READY, 'computers.sessions': [own({ id: 's1', title: '修登录', visibility, sharedId: visibility === 'team' ? 'server-1' : null })] })
    await openIteration(page)
    await openDefect(page)
    await page.click('.right .btn.pri')
    await page.tick(0)
    assert.deepEqual([all(page, 'handing'), page.count('hands.send')], [[{ space: HERE.space, number: ONE }], 0])
    assert.ok(page.shows('还没发，看一眼再发'))
  }
  await inBox('private')
  assert.ok(!page.shows('他们也会看到这张单的内容'))
  page.close()
  await inBox('team')
  assert.ok(page.shows('这个会话共享给了全团队 2 个人，他们也会看到这张单的内容。'), page.text())
})

test('a defect that one of their sessions has is gone on with there; one that is in the box still leads to that', async () => {
  page = await openFeishu({ 'feishu.project.defect': defectPage(ONE, { handed: { boxId: null } }), 'hands.show': null })
  await openIteration(page)
  await openDefect(page)
  await page.click('.right .btn.pri')
  assert.deepEqual([page.last('hands.show'), page.count('hands.hand')], [{ about: aboutDefect(ONE) }, 0])
  page.answers['feishu.project.defect'] = defectPage(ONE, { handed: { boxId: 'box-1' } })
  await page.post({ what: 'page', page: 'feishu', about: 'defects' })
  assert.ok(page.shows('框里备好了，还没发') && page.find('.right .btn.pri')!.textContent === '去发')
})
