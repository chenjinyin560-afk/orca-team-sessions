/** What is open on the right stays with the page that it was opened on, and in a narrow panel the tabs lead back to the list. */
import { afterEach, assert, test } from 'orca/testing'
import { answers, defectPage, HERE, inTeam, ONE, openDefect, openIteration } from '../feishu/project/testing'
import type { Beside } from '../shell/page'
import { open, opening, own, session, teamView, wordsIn, type Page } from './kit'

/** As a row of 待办 leads to it: no iteration is chosen for that. */
const DEFECT: Beside = { page: 'feishu', kind: 'defect', id: `${HERE.space}/${ONE}` }

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const right = () => { const pane = page.root.querySelector('.panes > .right, .panes > .unchosen'); return pane ? wordsIn(pane) : '' }
const isOpen = () => page.root.querySelector('.panes > .right') !== null
/** As in a panel with room for one side: what is open lies over the lists. */
const isNarrow = () => { page.root.querySelector('.left')!.getClientRects = () => (isOpen() ? [] : [{}]) as unknown as DOMRectList }

async function opens(): Promise<void> {
  const status = inTeam()
  const team = teamView({ sessions: [session(), session({ id: 's2', title: '改报表' })] })
  page = await open({ answers: answers({ 'panel.open': opening(status, team), 'session.get': ({ id }: { id: string }) => team.sessions.find((one) => one.id === id), 'computers.sessions': [own()] }, status) })
}

test('a session is there again after a look at another page, and so is what was open on that one', async () => {
  await opens()
  assert.equal(right(), '选一个会话')
  await page.click('[data-key="s1"]')
  assert.match(right(), /修登录/)
  await page.click('飞书')
  assert.deepEqual([right(), page.panel.store.get().open], ['选一个迭代或一张缺陷', null], 'nothing of a session beside the iterations')
  await openIteration(page)
  await openDefect(page, ONE)
  assert.ok(right().includes(defectPage(ONE).title), right())

  await page.click('会话')
  assert.match(right(), /修登录/)
  await page.click('飞书')
  assert.ok(right().includes(defectPage(ONE).title), right())
  await page.click('待办')
  assert.equal(isOpen(), false)
  await page.click('会话')
  assert.match(right(), /修登录/, 'a page with nothing open in between takes nothing away')
})

test('what was closed is not there again', async () => {
  await opens()
  await page.click('[data-key="s1"]')
  await page.click('飞书')
  await page.click('会话')
  await page.click('关闭')
  await page.click('飞书')
  await page.click('会话')
  assert.equal(right(), '选一个会话')
})

test('each part of a page that its switch leads to has a right side of its own; the two lists of 会话 have one', async () => {
  await opens()
  await page.click('[data-key="s1"]')
  await page.click('我的')
  assert.match(right(), /修登录/)
  await page.click('飞书')
  page.panel.acts.openBeside(DEFECT)
  await page.tick(0)
  assert.ok(right().includes(defectPage(ONE).title), right())
  await page.click('机器人')
  assert.equal(right(), '选一个机器人')
  await page.click('迭代')
  assert.ok(right().includes(defectPage(ONE).title), right())
})

test('what 待办 leads to is opened on its page, in the place of what was open there, and closing it leads back', async () => {
  await opens()
  await page.click('[data-key="s2"]')
  await page.click('待办')
  page.panel.acts.openSession('s1')
  await page.tick(0)
  assert.deepEqual([page.panel.store.get().page, page.panel.store.get().open], ['sessions', 's1'])
  await page.click('关闭')
  assert.equal(page.panel.store.get().page, 'todo')

  page.panel.acts.openBeside(DEFECT)
  await page.tick(0)
  assert.equal(page.panel.store.get().page, 'feishu')
  page.panel.acts.closeBeside()
  await page.tick(0)
  assert.equal(page.panel.store.get().page, 'todo')
  await page.click('会话')
  assert.equal(right(), '选一个会话')

  // From one that 待办 led to, on to something of another page: that is where one is then.
  await page.click('待办')
  page.panel.acts.openSession('s1')
  await page.tick(0)
  page.panel.acts.openBeside(DEFECT)
  await page.tick(0)
  assert.ok(right().includes(defectPage(ONE).title), right())
  page.panel.acts.closeBeside()
  await page.tick(0)
  assert.deepEqual([page.panel.store.get().page, right()], ['feishu', '选一个迭代或一张缺陷'])
})

test('in a narrow panel the tabs stay above what is open, and a press on the one that is on leads back to its list', async () => {
  await opens()
  await page.click('[data-key="s1"]')
  isNarrow()
  assert.ok(page.root.querySelector('.framed > .top [role=tab]'), 'over both sides')
  await page.click('会话')
  assert.deepEqual([isOpen(), page.panel.store.get().page], [false, 'sessions'])
  await page.click('飞书')
  await openIteration(page)
  await openDefect(page, ONE)
  await page.click('飞书')
  assert.deepEqual([isOpen(), page.panel.store.get().page], [false, 'feishu'])
})

test('after a restart the page that was on screen has what was open on it', async () => {
  await opens()
  await page.click('[data-key="s1"]')
  await page.tick(600)
  const { storage, answers: said } = page
  page.close()
  page = await open({ answers: said, storage })
  assert.match(right(), /修登录/)
  await page.click('飞书')
  assert.equal(isOpen(), false)
  await page.click('会话')
  assert.match(right(), /修登录/)
})
