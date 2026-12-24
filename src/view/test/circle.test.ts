/**
 * What people have to do with each other's sessions, on screen: what waits for this person, an answer that they were told of,
 * a hand-over before it is given and once it came back, and the box with what somebody else said. The worker is a stand-in.
 * Behind each test stands what it guards, see server/test/circle-wishes.test.mjs.
 */
import { afterEach, assert, test } from 'orca/testing'
import { saidBy, type Ready } from '../../hand-to-session'
import type { Status, Turn } from '../../protocol'
import type { InboxItem, Pass } from '../../session-circle/protocol'
import { ann, bob, joined, NOON, open, opening, own, sample, session, type Answers, type Page } from './kit'
import { ruler, type Ruler } from './ruler'
import { pageOf, turn } from './talk'

let page: Page
let measured: Ruler | null = null
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
  measured?.putAway()
  measured = null
})

const circled: Status = { ...joined, blocks: ['session-circle'] }
const circle = (special: Answers = {}): Answers => sample({
  'panel.open': opening(circled), 'team.status': circled, 'session.get': ({ id }: { id: string }) => session({ id }),
  'session-circle.inbox': [], 'session-circle.passes': [], 'session-circle.left': [], 'session-circle.away': null,
  'session-circle.about': { wishes: [], isReminded: false, note: null }, 'hands.list': { ready: [], places: {} }, ...special
})
const item = (about: Partial<InboxItem>): InboxItem => ({ id: 1, key: 'k', block: 'session-circle', kind: 'given', by: bob, sessionId: 's1', at: NOON - 60_000, text: '交回了「修登录」', quote: '', about: {}, isNews: false, ...about })
const pass = (about: Partial<Pass> = {}): Pass => ({
  id: 'p1', sessionId: 's1', title: '修登录', from: ann, to: bob, back: ann, mine: true, mayRecall: true, words: '还差退款', goes: [], state: 'given', at: NOON - 60_000, isPoked: false, line: '退款好了', branch: '', copyId: null, ...about
})
/** What is done once the page is drawn takes a moment of its own. */
const until = async (check: () => boolean) => {
  for (let tries = 0; tries < 100 && !check(); tries++) await new Promise((resolve) => setTimeout(resolve, 10))
  await page.tick(0)
}
const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')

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

test('what came back is taken in by who gave it; who has the sessions of somebody who left only reads it', async () => {
  // Guards: circle-fix #1 (offered what only the owner can do).
  const given = (mayRecall: boolean) => circle({ 'session-circle.inbox': [item({ about: { pass: 'p1' }, quote: '退款好了' })], 'session-circle.passes': [pass({ mayRecall })] })
  page = await open({ answers: given(true) })
  await page.click('待办')
  assert.ok(page.find('收下') && page.find('知道了'), page.text())
  page.close()
  page = await open({ answers: given(false) })
  await page.click('待办')
  assert.ok(!page.find('收下') && page.find('知道了') && page.shows('退款好了'), page.text())
})

test('words that did not go in are written down in the box of their session before their row goes; of a session that is not theirs any more they can be copied', async () => {
  // Guards: gemini #9 (the row was gone, and the words were nowhere but in the memory of the panel), circle-3.
  let wereKept = false
  page = await open({ answers: circle({
    'session-circle.inbox': [item({ id: 7, kind: 'unsent', text: '这一句没有送进去', about: { text: '先别动 main' } })],
    'session-circle.away': () => {
      wereKept = JSON.stringify(page.storage).includes('先别动 main')
      return null
    }
  }) })
  await page.click('待办')
  await page.click('再发一次')
  await until(() => page.count('session-circle.away') > 0)
  assert.deepEqual([page.last('session-circle.away'), wereKept], [{ ids: [7] }, true])
  page.close()

  page = await open({ answers: circle({ 'session-circle.inbox': [item({ kind: 'unsent', sessionId: null, text: '停止了共享「修登录」，你的这句没有送进去', quote: '先别动 main' })] }) })
  await page.click('待办')
  assert.ok(page.shows('先别动 main') && page.find('复制原文') && !page.find('再发一次'), page.text())
})

test('an answer that one was told of comes into sight, however many pages back it was asked, and stays there', async () => {
  // Guards: gemini #15 (it was scrolled to, and the conversation went back to its end at once; on an older page it was not found).
  const at = (nr: number) => NOON - (1_000 - nr) * 60_000
  const turns = (from: number, to: number): Turn[] => Array.from({ length: to - from + 1 }, (_, nth) => turn(`t${to - nth}`, `第 ${to - nth} 句`, { at: at(to - nth) }))
  const long = ({ before }: { before?: number }) => {
    const last = (before ?? 46) - 1
    return pageOf(turns(Math.max(1, last - 9), last), last > 10 ? last - 9 : null)
  }
  page = await open({ answers: circle({
    'session.page': long, 'session-circle.inbox': [item({ kind: 'answered', by: null, text: '你问的，「修登录」里的 AI 答完了', quote: '都好了', about: { at: at(20) }, isNews: true })]
  }) })
  measured = ruler(page)
  await page.click('待办')
  await page.click('件告诉你一声')
  await page.click('.told .item')
  await until(() => measured!.atEdge()[0] === '第 20 句')
  assert.deepEqual(measured.atEdge(), ['第 20 句', 0])
  await page.post({ what: 'items', sessionId: 's1' })
  await page.tick(2_000)
  assert.equal(measured.atEdge()[0], '第 20 句', 'nor when more is said meanwhile')
})

// ----- 交给同事 -----

test('a session of which the .env could not be read is not opened to a colleague without the same warning as sharing has', async () => {
  // Guards: gemini #6 (交给同事 went past it).
  const shown = async (visibility: 'private' | 'people') => {
    page = await open({ answers: circle({ 'computers.sessions': [own({ sharedId: 's1', visibility, envMissing: true })], 'session.get': () => session({ title: '我的会话', mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', visibility, envMissing: true }) }) })
    await page.click('我的')
    await page.click('我的会话')
    await page.click('交给同事')
  }
  await shown('private')
  assert.ok(dialog()?.textContent?.includes('这个项目的 .env 已经读不到') && page.find('仍然交给 博'), page.text())
  page.close()
  await shown('people')
  assert.ok(!dialog()?.textContent?.includes('.env') && page.find('交给 博') && !page.find('仍然交给 博'), 'its owner has said yes to that before')
})

// ----- 备好的框 -----

test('what somebody else said stands in the box in full, under their name, and apart from this person’s own words', async () => {
  // Guards: gemini #2 (a colleague's words passed for one's own).
  const ready: Ready = {
    id: 'r1', about: 'back p1', title: '修登录', words: '博 接着做完了，交回来的结果在下面。', at: NOON, state: 'ready', along: [saidBy('博', '退款好了\n分支：fix/refund')],
    goes: { to: 'place', place: { agent: { kind: 'claude', name: 'Claude' }, title: '修登录', session: { workspaceId: null, agent: 'claude', sessionId: 'own' } } }
  }
  page = await open({ answers: circle({ 'hands.list': { ready: [ready], places: {} } }) })
  await page.click('待办')
  await page.click('去发')
  const quote = page.root.querySelector('.quote')?.textContent ?? ''
  assert.ok(quote.startsWith('博 说的') && quote.includes('退款好了\n分支：fix/refund'), quote)
  assert.equal((page.find('发话') as HTMLTextAreaElement).value, ready.words)
  assert.equal(page.root.querySelector('.tagalong'), null, 'and not as something that can be taken off')
})
