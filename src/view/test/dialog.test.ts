/** What every dialog does the same way: how it closes, where the keyboard is while it is open, and where it is afterwards. */
import { afterEach, assert, test } from 'orca/testing'
import type { Job } from '../../protocol'
import { fail, focusElsewhere, held, joined, open, opening, own, sample, session, settle, teamView, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const answers = () => sample({ 'panel.open': opening(joined, teamView({ sessions: [session()] })), 'computers.sessions': [own({ ownId: 'here own', onlyOn: 'h1' })], 'workspaces.list': [] })
/** The page of this person's own session, with the button that opens the dialog about sharing it. */
const onOwnPage = async (given: Answers = answers()) => {
  page = await open({ answers: given, storage: { panel: { tab: 'mine' } } })
  await page.click('.left [data-key]')
}
/** 关闭 in the head of the dialog: the page under it has one as well. */
const CLOSE = '[role=dialog] button'
const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
const focused = () => page.root.ownerDocument.activeElement as HTMLElement | null
/** A key pressed where the focus is; when a button that was pressed can be pressed no longer, that is the page itself. */
const key = async (target: Element, name: string, shiftKey = false) => {
  const { KeyboardEvent } = page.root.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof globalThis.KeyboardEvent }
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }))
  await settle()
}

/** As a mouse does it: pressed at one place and let go of at another, that is a click on what both of them are in. */
const press = async (from: string, clicked = from) => {
  const { PointerEvent } = page.root.ownerDocument.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  page.find(from)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  await page.click(clicked)
}

test('a press beside a dialog closes it, unless something was chosen in it; 取消 closes it all the same', async () => {
  await onOwnPage()
  await page.click('共享')
  assert.equal(dialog()?.getAttribute('aria-modal'), 'true')
  await press('.dlg .db')
  assert.ok(dialog(), 'a press in it is not one beside it')
  await press('.dlg .db', '.mask')
  assert.ok(Boolean(dialog()), 'nor is one that began in it, as when words are marked and let go of outside')
  await press('.mask')
  assert.equal(Boolean(dialog()), false)

  await page.click('共享')
  await page.click('全团队')
  await press('.mask')
  assert.ok(dialog() && page.shows('不保存就关掉？'), 'what was chosen is not lost to a press that missed')
  await page.click('接着选')
  assert.ok(!page.shows('不保存就关掉？') && page.find('全团队')!.classList.contains('on'), page.text())
  await page.click('取消')
  assert.equal(Boolean(dialog()), false)
})

test('before what was chosen is lost it is asked: Enter stays, a second Escape goes on choosing, and only a press on what says so closes', async () => {
  await onOwnPage()
  await page.click('共享')
  await page.press('Escape')
  assert.equal(dialog(), null, 'with nothing chosen there is nothing to ask')
  const opener = page.find('共享')!
  opener.focus()
  await page.click('共享')
  await page.click('全团队')
  const chosen = page.find('全团队')!
  chosen.focus()
  await page.press('Escape')
  assert.deepEqual([dialog() !== null, page.find('取消'), focused()?.textContent], [true, null, '接着选'])
  await page.press('Escape')
  assert.ok(dialog() && page.find('取消') && focused() === chosen, 'back at the form, where they were')
  await page.click(CLOSE)
  await page.click('不保存，关掉')
  assert.deepEqual([dialog(), focused()], [null, opener], 'and once it is closed, where it was opened')
})

test('a dialog opens at the first thing to choose, once there is one; with nothing to choose at the button that does it; never at 关闭', async () => {
  const late = held<object[]>()
  await onOwnPage({ ...answers(), 'workspaces.list': late.answer })
  await page.click('共享')
  assert.ok(focused()?.textContent?.startsWith('全团队'))
  await page.press('Escape')

  await page.click('团队')
  await page.click('[data-key="s1"]')
  await page.click('接管')
  assert.equal(focused(), dialog(), 'what there is to choose from is being read')
  late.release([{ id: 'w1', name: 'main', project: 'web', branch: 'main', computer: '笔记本（这台）', ready: true }])
  await settle()
  assert.equal(focused()?.getAttribute('aria-label'), '用哪个 AI 工具', 'there is only one workspace, and more than one agent')
  await page.press('Escape')
  page.close()

  page = await open({ answers: sample({ 'panel.open': opening({ ...joined, connects: false }), 'workspaces.list': [] }) })
  await page.click('[data-key="s1"]')
  await page.click('接管')
  assert.equal(focused()?.textContent, '连接这台电脑', 'there is nothing to choose: Enter does it')
})

test('stopping to share begins at the way back, as it cannot be undone', async () => {
  const mine = session({ id: 'srv', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own', visibility: 'team' })
  await onOwnPage(sample({ 'computers.sessions': [own({ sharedId: 'srv', visibility: 'team' })], 'session.get': { ...mine, grants: [], visits: [] } }))
  await page.click('共享设置')
  await page.click('停止共享')
  assert.equal(focused()?.textContent, '返回')
})

test('the button that only closes says so while what was begun goes on', async () => {
  const running: Job = { id: 'j', about: 'h1/own', work: { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'edit' }] } }, startedAt: 1, state: 'running' }
  await onOwnPage({ ...answers(), 'jobs.start': running })
  await page.click('共享')
  await page.click('只给这几个人')
  await page.click('.share-one')
  assert.ok(page.find('取消'))
  await page.click('.df .pri')
  assert.deepEqual([page.find('取消'), page.find('关掉，后台接着做') !== null], [null, true], page.text())
  await page.press('Escape')
  assert.equal(dialog(), null, 'nothing is lost: it is on its way')

  // It did not get there: the form opens with what was chosen, to be pressed once more.
  page.answers['jobs.list'] = [{ ...running, state: 'failed', endedAt: 2, failure: fail('unreachable', '连不上服务器') }]
  await page.post({ what: 'jobs' })
  await page.click('再试一次')
  assert.deepEqual([page.shows('连不上服务器'), page.root.querySelector('.share-one[aria-checked=true]')?.textContent?.includes('博'), (page.root.querySelector('.df .pri') as HTMLButtonElement).disabled], [true, true, false], page.text())
})

test('Escape closes a dialog and nothing under it, also when the focus is on the page; the focus is back on the button that opened it', async () => {
  page = await open({ answers: answers() })
  await page.click('[data-key="s1"]')
  const opener = page.find('接管')!
  opener.focus()
  await page.click('接管')
  assert.ok(dialog()?.contains(focused()), 'the focus is in the dialog')
  focused()?.blur()
  await key(page.root.ownerDocument.body, 'Escape')
  assert.deepEqual([Boolean(dialog()), page.panel.store.get().open, focusElsewhere(page, opener)], [false, 's1', ''])

  await page.click('接管')
  await key(focused()!, 'Escape')
  assert.deepEqual([Boolean(dialog()), page.panel.store.get().open, focusElsewhere(page, opener)], [false, 's1', ''], 'pressed in the dialog, it closes no more than that')
})

test('Tab goes round in a dialog, and not on to what lies under it', async () => {
  await onOwnPage()
  await page.click('共享')
  const controls = [...dialog()!.querySelectorAll<HTMLElement>('button:not([disabled]), select')]
  const [first, last] = [controls[0], controls.at(-1)!]
  assert.deepEqual([first.getAttribute('aria-label'), last.textContent], ['关闭', '取消'])
  last.focus()
  await key(last, 'Tab')
  assert.equal(focusElsewhere(page, first), '')
  await key(first, 'Tab', true)
  assert.equal(focusElsewhere(page, last), '')
  focused()?.blur()
  await key(page.root.ownerDocument.body, 'Tab')
  assert.equal(focusElsewhere(page, first), '', 'from the page, it comes back into the dialog')
})
