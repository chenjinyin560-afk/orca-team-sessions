/** Without a mouse: the rows of a list can be reached and walked with the arrow keys, Enter opens, and Escape goes back to where one was. */
import { afterEach, assert, test } from 'orca/testing'
import { focusElsewhere, joined, open, opening, sample, session, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const three = () => sample({ 'panel.open': opening(joined, teamView({ sessions: ['a', 'b', 'c'].map((id) => session({ id, title: `会话 ${id}` })) })) })
const focused = () => (page.root.ownerDocument.activeElement as HTMLElement | null)?.getAttribute('data-key') ?? null

test('the arrow keys go from row to row, Enter opens the row, and Escape comes back with the row in focus', async () => {
  page = await open({ answers: three() })
  const rows = [...page.root.querySelectorAll<HTMLElement>('[data-key]')]
  assert.deepEqual(rows.map((row) => [row.getAttribute('role'), row.getAttribute('tabindex')]), [['button', '0'], ['button', '0'], ['button', '0']], 'Tab reaches each of them')
  rows[0].focus()
  await page.key('[data-key="a"]', 'ArrowDown')
  assert.equal(focused(), 'b')
  await page.key('[data-key="b"]', 'ArrowDown')
  await page.key('[data-key="c"]', 'ArrowDown')
  assert.equal(focused(), 'c', 'the last one stays')
  await page.key('[data-key="c"]', 'ArrowUp')
  assert.equal(focused(), 'b')
  await page.key('[data-key="b"]', 'Enter')
  assert.equal(page.panel.store.get().open, 'b')
  await page.key('.app', 'Escape')
  assert.deepEqual([page.panel.store.get().open, focused()], [null, 'b'])
})

test('Escape closes a session also where it took the place of the list, and with that of the row that had the focus', async () => {
  page = await open({ answers: three() })
  const row = page.root.querySelector<HTMLElement>('[data-key="a"]')!
  row.focus()
  row.getClientRects = () => [] as unknown as DOMRectList // out of sight: this page has no layout
  await page.click('[data-key="a"]')
  assert.equal(page.root.ownerDocument.activeElement, page.root.querySelector('.app'))
  const wide = page.root.querySelector<HTMLElement>('[data-key="b"]')!
  await page.key('.app', 'Escape')
  wide.focus()
  await page.click('[data-key="b"]')
  assert.equal(focused(), 'b', 'beside the list the row keeps it')
})

test('Escape closes what is on top first: the dialog, then the session, then the settings', async () => {
  page = await open({ answers: three() })
  await page.click('[data-key="a"]')
  await page.click('全部 3 人')
  assert.ok(page.root.querySelector('[role=dialog]'))
  await page.key('.app', 'Escape')
  assert.deepEqual([page.root.querySelectorAll('[role=dialog]').length, page.panel.store.get().open], [0, 'a'])
  await page.key('.app', 'Escape')
  assert.equal(page.panel.store.get().open, null)
  await page.click('设置')
  await page.key('.app', 'Escape')
  assert.equal(page.panel.store.get().inSettings, false)
  await page.key('.app', 'Escape')
  assert.ok(page.shows('会话 a'), 'nothing more to close, and nothing happens')
  assert.equal(page.root.querySelector('.app')?.getAttribute('tabindex'), '-1', 'a press on an empty place leaves the focus in the panel, and so Escape')
})

test('a dialog takes the focus, and gives it back to what opened it', async () => {
  page = await open({ answers: three() })
  const opener = page.find('全部 3 人')!
  opener.focus()
  await page.click('全部 3 人')
  assert.equal(page.root.ownerDocument.activeElement?.textContent, '关闭')
  await page.click('关闭')
  assert.equal(focusElsewhere(page, opener), '')
})

test('Enter while a word is being put together from pinyin is not a search', async () => {
  page = await open({ answers: three() })
  await page.type('搜索', 'denglu')
  const before = page.count('panel.open')
  page.find('搜索')!.dispatchEvent(Object.assign(new (page.root.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: 'Enter', bubbles: true }), { isComposing: true }))
  await page.tick(0)
  assert.equal(page.count('panel.open'), before)
  await page.key('搜索')
  assert.equal(page.count('panel.open'), before + 1)
})
