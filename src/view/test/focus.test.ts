/** Where the keyboard is, and that its keys work from there: Escape wherever the focus is, and the ways between the search box, the list and a session. */
import { afterEach, assert, test } from 'orca/testing'
import type { Filter } from '../../protocol'
import { joined, open, opening, sample, session, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const three = () => sample({ 'panel.open': opening(joined, teamView({ sessions: ['a', 'b', 'c'].map((id) => session({ id, title: `会话 ${id}` })) })), 'workspaces.list': [] })
const focused = () => page.root.ownerDocument.activeElement as HTMLElement | null
const box = () => page.find('搜索') as HTMLInputElement
/** As panel.css does it in a narrow panel: a session that is open lies in the place of the lists. */
const beNarrow = () => {
  const lists = page.root.querySelector('.left')!
  lists.getClientRects = () => (page.panel.store.get().open ? [] : [{}]) as unknown as DOMRectList
}

test('in a narrow panel the box has the focus once a session is open, and Escape comes back also after the focus was lost to the page', async () => {
  page = await open({ answers: three() })
  beNarrow()
  page.find('[data-key="b"]')!.focus()
  await page.press('Enter')
  assert.equal(focused(), page.find('发话'), 'who opens a session can write into it at once: the row it was opened with is hidden')
  focused()!.blur() // as when a button that has the focus cannot be pressed any more
  assert.equal(await page.press('Escape'), true)
  assert.deepEqual([page.panel.store.get().open, focused()?.dataset.key], [null, 'b'])
  assert.equal(await page.press('Escape'), false, 'nothing is open any more: the key is not ours')
})

test('where the lists stay in sight, the box has the focus as well; Escape leads back to the row, and the arrow keys go on from it', async () => {
  page = await open({ answers: three() })
  page.find('[data-key="a"]')!.focus()
  await page.press('Enter')
  assert.equal(focused(), page.find('发话'))
  assert.equal(await page.press('Escape'), true, 'an empty box is nothing to leave first')
  assert.equal(focused()?.dataset.key, 'a')
  await page.press('ArrowDown')
  assert.equal(focused()?.dataset.key, 'b')
})

test('Escape in the search box empties it, and only the next one closes the session beside it', async () => {
  page = await open({ answers: three() })
  await page.click('[data-key="a"]')
  await page.type('搜索', '登录')
  await page.key('搜索')
  box().focus()
  await page.press('Escape')
  assert.deepEqual([box().value, (page.last('panel.open') as { filter: Filter }).filter, page.panel.store.get().open], ['', { limit: 40 }, 'a'])
  await page.press('Escape')
  assert.equal(page.panel.store.get().open, null)
})

test('down from the search box leads to the first row, and up from there back into the box', async () => {
  page = await open({ answers: three() })
  box().focus()
  await page.press('ArrowDown')
  assert.equal(focused()?.dataset.key, 'a')
  await page.press('ArrowUp')
  assert.equal(focused(), box())
})

test('Ctrl+F leads to the search box with its words selected; from inside the session to finding in the conversation, and under a dialog nowhere', async () => {
  page = await open({ answers: three() })
  await page.type('搜索', '登录')
  assert.equal(await page.press('f', { ctrlKey: true }), true)
  assert.deepEqual([focused(), box().selectionStart, box().selectionEnd], [box(), 0, 2])
  box().blur()
  await page.click('[data-key="a"]')
  await page.click('接管')
  assert.equal(await page.press('f', { ctrlKey: true }), false)
  await page.click('取消')
  const inSession = page.root.querySelector<HTMLElement>('.right button')!
  inSession.focus()
  assert.deepEqual([await page.press('f', { ctrlKey: true }), focused()], [true, page.find('在对话里找')], 'finding something in a conversation is for the conversation')
})

test('a press on the session that is open already changes nothing: it is not read anew, and its reader stays where they were', async () => {
  page = await open({ answers: three() })
  await page.click('[data-key="a"]')
  const [asked, opened] = [page.asked.length, page.panel.store.get().opened]
  await page.click('[data-key="a"]')
  await page.click('[data-key="a"]')
  assert.deepEqual([page.asked.length, page.panel.store.get().opened === opened], [asked, true])
})
