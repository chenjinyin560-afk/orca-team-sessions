/**
 * 先做一件, on top of 会话 for whoever is new: what it offers by what is there, that each is done by one press, and that it is
 * gone for good once somebody has done one. The worker is a stand-in. Review: Codex, accounts, 15 (connecting this computer
 * from there did not end it, and it was offered to people who had connected long ago as if they had just done it).
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Status } from '../../protocol'
import { admin, ann, colleague, fail, joined, open, opening, own, sample, session, teamView, thisComputer, type Answers, type Page } from './kit'

let page: Page
let isOpen = false
const close = () => {
  isOpen = false
  assert.deepEqual(page.errors, [])
  page.close()
}
afterEach(close)

/** 安 opens the panel, and has never shared anything as far as the server knows. */
const begins = async (status: Status = joined, special: Answers = {}, storage: Record<string, unknown> = {}) => {
  if (isOpen) close()
  page = await open({ answers: sample({ 'panel.open': opening(status), 'team.status': status, 'sessions.list': [], ...special }), storage })
  isOpen = true
}
const card = () => page.root.querySelector('[aria-label="先做一件"]')
/** What it offers: the first with a button, the others by their names. */
const offered = () => [...card()?.querySelectorAll('.btn, .link') ?? []].map((one) => one.textContent)
const isAway = () => assert.equal(card(), null, page.text())
/** Somebody else than 安 and nobody else's sessions. */
const alone = opening(admin, teamView({ people: [colleague(ann)], sessions: [], projects: [] }))

test('it offers what there is to do: a colleague’s session to look at and one’s own to share; to an administrator who is alone, to ask somebody in', async () => {
  await begins()
  assert.deepEqual(offered(), ['去看', '把一个会话共享给同事'])
  assert.ok(page.shows('博 共享的「修登录」，点开就能跟着看。'), page.text())
  await page.click('把一个会话共享给同事')
  assert.equal(page.panel.store.get().tab, 'mine')
  await begins(admin, { 'panel.open': alone })
  assert.deepEqual(offered(), ['邀请', '把一个会话共享给同事'])
})

test('it is only on 会话, and only once it is known that somebody is new: not when the server could not say, nor for whoever has shared something from another computer', async () => {
  await begins(joined, {}, { panel: { page: 'todo' } })
  isAway()
  await page.click('会话')
  assert.ok(card())
  await begins(joined, { 'sessions.list': fail('unreachable', '连不上服务器') })
  isAway()
  await begins(joined, { 'sessions.list': [session({ id: 'long ago', mine: true, ownerId: 'ann', owner: '安' })] })
  isAway()
  assert.ok(page.asked.some(([name, input]) => name === 'sessions.list' && (input as { ownerId?: string }).ownerId === 'ann'), 'it is asked for their own')
})

test('looking at a colleague’s session is one of them: after that all of it is gone, also when the panel is opened again', async () => {
  await begins()
  await page.click('[data-key="s1"]')
  isAway()
  await page.tick(1_000) // until that is kept
  await begins(joined, {}, page.storage)
  isAway()
})

// Found by somebody who had never seen it (12-25): whoever has just joined is at 团队, and a press that led there did nothing.
test('80 号：去看 opens what a colleague shares, the one that something was done in last; where nobody shares anything, it is not offered', async () => {
  const [older, newer] = [session({ id: 's1', title: '早一点的', updatedAt: 1 }), session({ id: 's2', title: '刚动过的', updatedAt: 2 })]
  await begins(joined, { 'panel.open': opening(joined, teamView({ sessions: [older, newer] })) })
  await page.click('去看')
  assert.equal(page.panel.store.get().open, 's2')
  isAway()
  await begins(joined, { 'panel.open': opening(joined, teamView({ sessions: [] })) })
  assert.deepEqual(offered(), ['去选一个'], page.text())
})

test('不用了 puts it away', async () => {
  await begins()
  await page.click('不用了')
  isAway()
})

test('whoever has not connected this computer is taken there, and once it is connected it is over; whoever connected it long ago is not told that they are done', async () => {
  const apart: Status = { ...joined, connects: false }
  await begins(apart, { 'computers.list': [{ ...thisComputer, hostId: null, online: false }] })
  assert.deepEqual(offered(), ['去看', '连接这台电脑'])
  await page.click('连接这台电脑')
  assert.equal(page.panel.store.get().inSettings, true)
  Object.assign(page.answers, { 'team.status': joined, 'panel.open': opening(joined), 'computers.list': [thisComputer] })
  await page.post({ what: 'status' })
  page.panel.store.set({ inSettings: false })
  await page.tick(0)
  isAway()
  assert.equal(page.panel.store.get().firsts, 'over')

  await begins()
  assert.deepEqual(offered(), ['去看', '把一个会话共享给同事'], 'it is behind them, and nothing that they did from here')
})

test('one that was connected and went wrong right away is not done', async () => {
  await begins({ ...joined, connects: false }, { 'computers.list': [{ ...thisComputer, hostId: null, online: false }] })
  await page.click('连接这台电脑')
  page.answers['team.status'] = { ...joined, problem: '没能写入 desktop.json' }
  await page.post({ what: 'status' })
  page.panel.store.set({ inSettings: false })
  await page.tick(0)
  assert.ok(offered().includes('连接这台电脑'), page.text())
})

test('sharing one is another: it is over once somebody else may see it', async () => {
  await begins()
  Object.assign(page.answers, { 'computers.sessions': [own({ sharedId: 's9', visibility: 'team', role: 'view' })] })
  await page.click('把一个会话共享给同事')
  await page.click('刷新')
  isAway()
})

test('with 团队助手 on this computer, what can be said to it is offered, and one press hands that to a session', async () => {
  await begins(joined, { 'hands.hand': fail('failed', '没有工作区') })
  page.panel.store.set(({ pageStates }) => ({ pageStates: { ...pageStates, skills: { skills: { value: { team: [{ name: 'team-helper', here: 'yes' }] } } } } }))
  await page.tick(0)
  assert.equal(offered()[0], '说', page.text())
  await page.click('说')
  assert.equal((page.last('hands.hand') as { words: string }).words, '今天有什么要我做的？')
  // Guards: function review of 12-24, 待办和加入 22. It was gone though nothing had been said to anybody.
  assert.equal(offered()[0], '说', 'it did not get there, and is still to do')
  page.answers['hands.hand'] = { id: 'r1', about: 'first today', title: '今天要做的', words: '今天有什么要我做的？', at: 0, state: 'ready', along: [], goes: { to: 'new', start: { agent: { kind: 'claude', name: 'Claude' }, way: 'chat', setup: {}, workspace: { id: 'w1', name: 'web' } } } }
  await page.click('说')
  isAway()
})
