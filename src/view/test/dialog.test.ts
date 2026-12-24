/** What every dialog does the same way: how it closes, where the keyboard is while it is open, and where it is afterwards. */
import { afterEach, assert, test } from 'orca/testing'
import { focusElsewhere, joined, open, opening, own, sample, session, settle, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const answers = () => sample({ 'panel.open': opening(joined, teamView({ sessions: [session()] })), 'computers.sessions': [own()], 'workspaces.list': [] })
const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
const focused = () => page.root.ownerDocument.activeElement as HTMLElement | null
/** A key pressed where the focus is; when a button that was pressed can be pressed no longer, that is the page itself. */
const key = async (target: Element, name: string, shiftKey = false) => {
  const { KeyboardEvent } = page.root.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof globalThis.KeyboardEvent }
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }))
  await settle()
}

test('a press beside a dialog closes it, unless something was chosen in it; 取消 closes it all the same', async () => {
  page = await open({ answers: answers(), storage: { panel: { tab: 'mine' } } })
  await page.click('共享')
  assert.equal(dialog()?.getAttribute('aria-modal'), 'true')
  await page.click('.dlg .db')
  assert.ok(dialog(), 'a press in it is not one beside it')
  await page.click('.mask')
  assert.equal(Boolean(dialog()), false)

  await page.click('共享')
  await page.click('全团队')
  await page.click('.mask')
  assert.ok(dialog(), 'what was chosen is not lost to a press that missed')
  await page.click('取消')
  assert.equal(Boolean(dialog()), false)
})

test('Escape closes a dialog and nothing under it, also when the focus is on the page; the focus is back on the button that opened it', async () => {
  page = await open({ answers: answers() })
  await page.click('[data-key="s1"]')
  const opener = page.find('复制会话')!
  opener.focus()
  await page.click('复制会话')
  assert.ok(dialog()?.contains(focused()), 'the focus is in the dialog')
  focused()?.blur()
  await key(page.root.ownerDocument.body, 'Escape')
  assert.deepEqual([Boolean(dialog()), page.panel.store.get().open, focusElsewhere(page, opener)], [false, 's1', ''])

  await page.click('复制会话')
  await key(focused()!, 'Escape')
  assert.deepEqual([Boolean(dialog()), page.panel.store.get().open, focusElsewhere(page, opener)], [false, 's1', ''], 'pressed in the dialog, it closes no more than that')
})

test('Tab goes round in a dialog, and not on to what lies under it', async () => {
  page = await open({ answers: answers(), storage: { panel: { tab: 'mine' } } })
  await page.click('共享')
  const controls = [...dialog()!.querySelectorAll<HTMLElement>('button:not([disabled]), select')]
  const [first, last] = [controls[0], controls.at(-1)!]
  assert.deepEqual([first.textContent, last.textContent, focusElsewhere(page, first)], ['关闭', '取消', ''])
  last.focus()
  await key(last, 'Tab')
  assert.equal(focusElsewhere(page, first), '')
  await key(first, 'Tab', true)
  assert.equal(focusElsewhere(page, last), '')
  focused()?.blur()
  await key(page.root.ownerDocument.body, 'Tab')
  assert.equal(focusElsewhere(page, first), '', 'from the page, it comes back into the dialog')
})
