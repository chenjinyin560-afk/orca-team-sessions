/**
 * What is in 待办, and what is not: the owner said on 12-24 what he wants there. A colleague's session that was shared with
 * them, what an agent wrote and they have to send, and for administrators what was found at night. Whatever else once had a
 * row there is on its own page, or in Orca. The worker is a stand-in.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { KnowledgePage, Proposal } from '../../knowledge/protocol'
import type { InboxItem } from '../../session-circle/protocol'
import type { Status } from '../../protocol'
import { admin, bob, joined, NOON, open, opening, own, sample, session, wordsIn, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const BLOCKS = ['session-circle', 'feishu', 'knowledge', 'skills']
const item = (kind: string, about: Partial<InboxItem> = {}): InboxItem => ({ id: 1, key: kind, block: 'session-circle', kind, by: bob, sessionId: 's1', at: NOON - 60_000, text: `这是 ${kind}「修登录」`, quote: '', about: {}, isNews: false, ...about })
const found = (id: number, about: Partial<Proposal> = {}): Proposal => ({ id, isOwn: false, by: null, at: NOON, isOutdated: false, runId: 1, what: 'new', entries: [], sure: 'high', why: '碰到两次', places: [], people: 1, when: '端口占用', do: '先停掉', good: '不报了', doubts: [], ...about }) as Proposal
const night = { isOn: true, at: '02:00', times: ['02:00'], sessions: 40, monthly: { dollars: 30, tokens: 50 }, model: '', now: null, last: null, isFirst: false, month: { spent: 0, isOver: false }, admins: ['安'], agent: null }
const knowledge = (proposals: Proposal[]) => ({ entries: [], proposals, roots: [], version: null, ideas: [], kinds: [], repositories: [], skill: null, night }) as KnowledgePage

const todo = async (status: Status, special: Answers = {}) => {
  const now = { ...status, blocks: BLOCKS }
  page = await open({
    answers: sample({
      'panel.open': opening(now), 'team.status': now, 'sessions.list': [], 'session-circle.inbox': [], 'session-circle.passes': [], 'session-circle.left': [], 'cli.drafts.list': [], 'hands.list': { ready: [], places: {} },
      'accounts.short': [], 'knowledge.page': knowledge([]), 'knowledge.reading': [], ...special
    }),
    storage: { panel: { page: 'todo' } }
  })
  await page.tick(0)
}
const rows = () => [...page.root.querySelectorAll('.item.need')].map(wordsIn)
/** The number on its tab; '' where there is none. */
const count = () => page.root.querySelector('[role=tab] .n')?.textContent ?? ''

test('a session that a colleague has shared is there, and counts; nothing else that people have to do with each other’s sessions is', async () => {
  const others = ['wish', 'words', 'pass', 'pass-due', 'pass-refused', 'pass-quiet', 'given', 'refused', 'unsent', 'remind', 'answered', 'admin'].map((kind, nth) => item(kind, { id: nth + 2 }))
  await todo(joined, { 'session-circle.inbox': [item('shared', { text: '把「修登录」共享给你', quote: '你也在做登录，一起看' }), ...others], 'session.get': session() })
  assert.deepEqual([rows().length, count()], [1, '1'], rows().join('\n'))
  assert.ok(rows()[0].includes('博') && rows()[0].includes('把「修登录」共享给你') && rows()[0].includes('一起看'), rows()[0])
  await page.click('打开')
  assert.equal(page.panel.store.get().open !== null, true)
})

test('one’s own session that waits, an account that is nearly used up, defects, and what waits in 技能 are not', async () => {
  const waiting = own({ id: 'w', title: '等着的', state: 'waiting', isAt: { workspaceId: 'w1', terminalId: 't1' }, workspaceId: 'w1' })
  await todo(admin, {
    'sessions.waiting': { sessions: [waiting], unsaid: [] }, 'computers.sessions': [waiting],
    'accounts.short': [{ id: 'a', agent: { kind: 'claude', name: 'Claude' }, accountId: null, name: '', of: '', left: 3, span: 'hours', endsAt: null, backAt: null, sessions: [waiting], unsure: 0, others: [], follows: true }],
    'feishu.project.account': { is: 'in' }, 'feishu.project.todo': { defects: [{ space: 's', number: '5010000001', title: '付不了款', severity: '致命', isBack: true, state: '重新打开', reporter: 'x', updatedAt: NOON, since: NOON, days: 1, last: null }], asked: [], closed: [], stuck: [], failed: [], people: {}, rest: 3 }
  })
  assert.deepEqual([rows(), count()], [[], ''])
  assert.ok(page.shows('现在没有等你的事') && !page.shows('张缺陷等你') && !page.shows('告诉你一声'), page.text())
})

test('what was found at night is one row for an administrator; for a member it is none, nor is what members propose', async () => {
  const proposals = [found(1), found(2), found(3, { by: bob }), found(4, { isOwn: true, by: bob })]
  await todo(admin, { 'knowledge.page': knowledge(proposals) })
  assert.deepEqual([rows().length, count()], [1, '1'], rows().join('\n'))
  assert.ok(rows()[0].includes('整理出 2 处知识，等你发布') && page.find('看差别'), rows()[0])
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
