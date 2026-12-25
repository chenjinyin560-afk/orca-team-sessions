/**
 * What waits for this person at the server, on screen, and the box with what somebody else said. The worker is a stand-in.
 * Behind each test stands what it guards.
 */
import { afterEach, assert, test } from 'orca/testing'
import { saidBy, type Ready } from '../../hand-to-session'
import type { Status } from '../../protocol'
import type { InboxItem } from '../../session-circle/protocol'
import { bob, joined, NOON, open, opening, sample, session, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const circled: Status = { ...joined, blocks: ['session-circle'] }
const circle = (special: Answers = {}): Answers => sample({
  'panel.open': opening(circled), 'team.status': circled, 'session.get': ({ id }: { id: string }) => session({ id }),
  'session-circle.inbox': [], 'session-circle.away': null, 'hands.list': { ready: [], places: {} }, ...special
})
const item = (about: Partial<InboxItem>): InboxItem => ({ id: 1, key: 'k', block: 'session-circle', kind: 'shared', by: bob, sessionId: 's1', at: NOON - 60_000, text: '把「修登录」共享给你', quote: '', about: {}, isNews: false, ...about })
// ----- 待办 -----

test('待办 reads what waits for this person each time that it is read, and at once when the server turns out to have it', async () => {
  // Guards: gemini #14 (the inbox stayed empty after joining, after a broken connection, and when 刷新 was pressed).
  page = await open({ answers: circle({ 'panel.open': opening(joined), 'team.status': joined }) })
  const asked = () => page.count('session-circle.inbox')
  assert.equal(asked(), 0, 'nobody knows yet that the server has it')
  page.answers['team.status'] = circled
  await page.post({ what: 'status' })
  assert.ok(asked() > 0)
  for (const what of ['待办', '刷新']) {
    const before = asked()
    await page.click(what)
    assert.ok(asked() > before, what)
  }
})

test('a session that a colleague shared is opened from there; what a server from before tells of besides is not shown', async () => {
  page = await open({ answers: circle({ 'session-circle.inbox': [item({}), item({ id: 2, kind: 'pass', text: '把「修登录」交给你' }), item({ id: 3, kind: 'wish', text: '想在「修登录」里说一句' })] }) })
  await page.click('待办')
  assert.ok(page.shows('把「修登录」共享给你') && !page.shows('交给你') && !page.shows('说一句'), page.text())
  await page.click('打开')
  assert.deepEqual(page.last('session.get'), { id: 's1' })
})

// ----- 备好的框 -----

test('what somebody else said stands in the box in full, under their name, and apart from this person’s own words', async () => {
  // Guards: gemini #2 (a colleague's words passed for one's own).
  const ready: Ready = {
    id: 'r1', about: 'back p1', title: '修登录', words: '博 接着做完了，交回来的结果在下面。', at: NOON, state: 'ready', along: [saidBy('博', '退款好了\n分支：fix/refund')],
    goes: { to: 'place', place: { agent: { kind: 'claude', name: 'Claude' }, title: '修登录', session: { workspaceId: null, agent: 'claude', sessionId: 'own' } } }
  }
  page = await open({ answers: circle({ 'hands.list': { ready: [ready], places: {} } }) })
  await page.click('去发')
  const quote = page.root.querySelector('.quote')?.textContent ?? ''
  assert.ok(quote.startsWith('博 说的') && quote.includes('退款好了\n分支：fix/refund'), quote)
  assert.equal((page.find('发话') as HTMLTextAreaElement).value, ready.words)
  assert.equal(page.root.querySelector('.tagalong'), null, 'and not as something that can be taken off')
})
