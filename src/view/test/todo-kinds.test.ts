/**
 * What is in 待办, and what is not: the owner said on 12-24 what he wants there. A colleague's session that was shared with
 * them, what an agent wrote and they have to send, and for administrators what was found at night. Whatever else once had a
 * row there is on its own page, or in Orca. The worker is a stand-in.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { AgentDraft } from '../../cli/protocol'
import type { KnowledgePage, Proposal } from '../../knowledge/protocol'
import type { InboxItem } from '../../session-circle/protocol'
import type { Status } from '../../protocol'
import { admin, bob, fail, joined, NOON, open, opening, own, sample, session, wordsIn, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const BLOCKS = ['session-circle', 'feishu', 'knowledge', 'skills']
const item = (kind: string, about: Partial<InboxItem> = {}): InboxItem => ({ id: 1, key: kind, block: 'session-circle', kind, by: bob, sessionId: 's1', at: NOON - 60_000, text: `这是 ${kind}「修登录」`, quote: '', about: {}, isNews: false, ...about })
const found = (id: number, about: Partial<Proposal> = {}): Proposal => ({ id, at: NOON, isOutdated: false, runId: 1, what: 'new', entries: [], sure: 'high', why: '碰到两次', lacks: [], places: [], when: '端口占用', do: '先停掉', good: '不报了', ...about }) as Proposal
const night = { isOn: true, at: '02:00', times: ['02:00'], sessions: 40, monthly: { dollars: 30, yuan: 100, tokens: 50 }, model: '', now: null, last: null, isFirst: false, month: { spent: 0, isOver: false }, admins: ['安'], agent: null }
const knowledge = (proposals: Proposal[]) => ({ entries: [], groups: [], proposals, version: null, repositories: [], skill: null, night }) as KnowledgePage

const todo = async (status: Status, special: Answers = {}) => {
  const now = { ...status, blocks: BLOCKS }
  page = await open({
    answers: sample({
      'panel.open': opening(now), 'team.status': now, 'sessions.list': [], 'session-circle.inbox': [], 'session-circle.passes': [], 'session-circle.left': [], 'cli.drafts.list': [], 'hands.list': { ready: [], places: {} },
      'knowledge.page': knowledge([]), 'knowledge.reading': [], ...special
    }),
    storage: { panel: { page: 'todo' } }
  })
  await page.tick(0)
}
const rows = () => [...page.root.querySelectorAll('.u-stack')].map(wordsIn)
/** The number on its tab; '' where there is none. */
const count = () => page.root.querySelector('[role=tab] .n')?.textContent ?? ''

test('60 号：a session that a colleague has shared is there, and counts; nothing else that people have to do with each other’s sessions is', async () => {
  const others = ['wish', 'words', 'pass', 'pass-due', 'pass-refused', 'pass-quiet', 'given', 'refused', 'unsent', 'remind', 'answered', 'admin'].map((kind, nth) => item(kind, { id: nth + 2 }))
  await todo(joined, { 'session-circle.inbox': [item('shared', { text: '把「修登录」共享给你', quote: '你也在做登录，一起看' }), ...others], 'session.get': session() })
  assert.deepEqual([rows().length, count()], [1, '1'], rows().join('\n'))
  assert.ok(rows()[0].includes('博') && rows()[0].includes('把「修登录」共享给你'), rows()[0])
  await page.click('打开')
  const { open: opened, page: shown } = page.panel.store.get()
  assert.deepEqual([opened, shown, page.root.querySelector('.pane.right .u-title .title')?.textContent], ['s1', 'todo', '修登录'], '61 号：beside 待办, and not on another page')
  assert.ok(page.root.querySelector('.left .u-stack')?.classList.contains('cur'), 'its row is marked')
  await page.click('关闭')
  assert.deepEqual([page.panel.store.get().open, page.panel.store.get().page], [null, 'todo'])
})

test('60 号：one’s own session that waits, defects, and what waits in 技能 are not', async () => {
  const waiting = own({ id: 'w', title: '等着的', state: 'waiting', isAt: { workspaceId: 'w1', terminalId: 't1' }, workspaceId: 'w1' })
  await todo(admin, {
    'sessions.waiting': { sessions: [waiting], unsaid: [] }, 'computers.sessions': [waiting],
    'feishu.project.account': { is: 'in' }, 'feishu.project.todo': { defects: [{ space: 's', number: '5010000001', title: '付不了款', severity: '致命', isBack: true, state: '重新打开', reporter: 'x', updatedAt: NOON, since: NOON, days: 1, last: null }], asked: [], closed: [], stuck: [], failed: [], people: {}, rest: 3 }
  })
  assert.deepEqual([rows(), count()], [[], ''])
  assert.ok(page.shows('现在没有等你的事') && !page.shows('张缺陷等你') && !page.shows('告诉你一声'), page.text())
})

test('60 号：what was found at night is one row for an administrator, and for a member it is none', async () => {
  const proposals = [found(1), found(2)]
  await todo(admin, { 'knowledge.page': knowledge(proposals) })
  assert.deepEqual([rows().length, count()], [1, '1'], rows().join('\n'))
  assert.ok(rows()[0].includes('整理出 2 处新知识') && page.find('看差别'), rows()[0])
  page.close()
  await todo(joined, { 'knowledge.page': knowledge(proposals) })
  assert.deepEqual(rows(), [])
})

test('words that were got ready for a session and did not go in are on top of 会话, until they are sent or thrown away', async () => {
  const ready = { id: 'r1', about: 'first today', title: '今天要做的', words: '今天有什么要我做的？', at: NOON, state: 'failed', why: '聊天没开起来', along: [], goes: { to: 'new', start: { agent: { kind: 'claude', name: 'Claude' }, way: 'chat', setup: {}, workspace: { id: 'w1', name: 'web / main' } } } }
  await todo(joined, { 'hands.list': { ready: [ready], places: {} }, 'hands.drop': null })
  assert.deepEqual(rows(), [])
  await page.click('会话')
  assert.ok(page.shows('框里的话没送到：今天要做的'), page.text())
  await page.click('去看看')
  assert.ok(page.root.querySelector('textarea[aria-label="发话"]') && !page.shows('框里的话没送到'), page.text())
})

test('61 号：待办 is the last tab, with every page there as well', async () => {
  await todo(admin)
  assert.deepEqual([...page.root.querySelectorAll('[role=tab]')].map(({ textContent }) => textContent), ['会话', '飞书', '知识', '技能', '待办'])
})

const draft = (about: Partial<AgentDraft> = {}): AgentDraft => ({
  id: 1, seal: 'a', kind: 'say', about: '', state: 'waiting', at: NOON - 60_000, title: '发到研发群的通知', to: '研发群', text: '登录页改好了，可以测了。', facts: [], effects: [], files: [], who: '安的 Claude',
  agent: { kind: 'claude', name: 'Claude' }, sourceIds: [], session: null, isUrgent: false, press: '发到群里', less: '', ...about
})

// Against: two groups whose names begin alike were cut to the same words, and one press sent it to the wrong one.
test('61 号：where a draft goes is read whole before it is sent from its row; a name too long for that is looked at first', async () => {
  const [near, far] = ['支付项目每日构建和发布通知群（测试环境）', '支付项目每日构建和发布通知群（正式环境）']
  await todo(joined, { 'cli.drafts.list': [draft({ to: near }), draft({ id: 2, to: far }), draft({ id: 3, to: '很长的群名'.repeat(40) })] })
  assert.deepEqual([...page.root.querySelectorAll('.u-whole')].map((one) => one.textContent), [near, far].map((to) => `发到${to}：“登录页改好了，可以测了。”`))
  assert.ok(rows()[2].includes('先看一眼') && !rows()[2].includes('发到群里'), rows()[2])
})

test('61 号：a draft is sent from its row where all of it can be read there; a longer one is looked at first, and either can be thrown away', async () => {
  await todo(joined, { 'cli.drafts.list': [draft(), draft({ id: 2, title: '周报', text: '一\n二\n三' }), draft({ id: 3, title: '没发成的', state: 'failed', why: '连不上飞书' })], 'cli.drafts.drop': null, 'cli.drafts.send': fail('unreachable', '连不上飞书') })
  assert.deepEqual(rows().map((row) => /(发到群里|先看一眼|去看一眼)$/.exec(row.replace(/ 更多操作$/, ''))?.[1]), ['发到群里', '先看一眼', '去看一眼'], rows().join('\n'))
  assert.ok(rows()[0].includes('发到研发群：“登录页改好了，可以测了。”') && !rows()[0].includes('安的 Claude · 发到') && rows()[1].includes('安的 Claude · 发到研发群') && !rows()[1].includes('二') && rows()[2].includes('没有发出去：连不上飞书'), rows().join('\n'))
  await page.tick(2_000) // until it rests no longer
  await page.click('发到群里')
  assert.deepEqual(page.last('cli.drafts.send'), { id: 1, seal: 'a', text: '登录页改好了，可以测了。', less: false, effects: [] })
  await page.click('先看一眼')
  assert.ok(page.root.querySelector('.right textarea[aria-label="要发的话"]') && page.root.querySelector('.u-stack.cur'), 'beside 待办, where it is marked')
  await page.click('.u-stack:nth-child(1) [aria-haspopup=menu]')
  await page.click('不要了')
  assert.deepEqual(page.last('cli.drafts.drop'), { id: 1, seal: 'a' })
})

test('what a kind has is not known: that is said, with why, and never that there is nothing', async () => {
  // Guards: function review of 12-24, 待办和加入 12.
  await todo(joined, { 'session-circle.inbox': fail('unreachable', '连不上团队服务器') })
  assert.ok(page.shows('没读到“同事共享给你”') && page.shows('连不上团队服务器') && !page.shows('现在没有等你的事'), page.text())
  page.answers['session-circle.inbox'] = []
  await page.click('重新读取')
  assert.ok(!page.shows('没读到') && page.shows('现在没有等你的事'), page.text())
})
