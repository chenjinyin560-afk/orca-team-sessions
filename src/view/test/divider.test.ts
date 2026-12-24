/** The line between the lists and the open session: how far it goes, that it is told of once, and that it stays where it was put. */
import { afterEach, assert, test } from 'orca/testing'
import { open, sample, settle, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const line = () => page.root.querySelector<HTMLElement>('.divider')!
const panes = () => page.root.querySelector<HTMLElement>('.panes')!
const width = () => page.panel.store.get().listWidth
/** A page that is not drawn has no widths: a panel of 1000, and lists as wide as they were made. */
const measure = () => {
  panes().getBoundingClientRect = () => ({ width: 1_000 }) as DOMRect
  page.root.querySelector('.left')!.getBoundingClientRect = () => ({ width: Number.parseFloat(panes().style.getPropertyValue('--p-lists')) || 372 }) as DOMRect
}
const pointer = async (what: string, clientX: number, target: EventTarget = page.root.ownerDocument, buttons = 1) => {
  const { PointerEvent } = page.root.ownerDocument.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  target.dispatchEvent(new PointerEvent(what, { bubbles: true, cancelable: true, pointerId: 1, clientX, buttons }))
  await settle()
}

test('dragged, it follows the pointer until neither side can be narrower, and where it was let go is there again after a restart', async () => {
  page = await open({ answers: sample() })
  assert.equal(line(), null, 'with no session open there is nothing beside the lists')
  await page.click('[data-key="s1"]')
  measure()
  let told = 0
  page.panel.store.watch(() => { told++ })
  await pointer('pointerdown', 372, line())
  await pointer('pointermove', 450)
  assert.equal(panes().style.getPropertyValue('--p-lists'), '450px')
  await pointer('pointermove', 20)
  assert.equal(panes().style.getPropertyValue('--p-lists'), '240px')
  await pointer('pointermove', 990)
  assert.equal(panes().style.getPropertyValue('--p-lists'), '680px')
  await pointer('pointermove', 500)
  assert.deepEqual([told, width()], [0, null], 'the panel is not drawn anew for every step')
  await pointer('pointerup', 500)
  assert.equal(width(), 500)
  await pointer('pointermove', 600)
  assert.equal(width(), 500, 'let go is let go')
  await page.tick(500)
  const { storage } = page
  page.close()

  page = await open({ answers: sample(), storage })
  assert.deepEqual([width(), panes().style.getPropertyValue('--p-lists')], [500, '500px'])
  line().dispatchEvent(new (page.root.ownerDocument.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('dblclick', { bubbles: true }))
  await settle()
  assert.deepEqual([width(), panes().style.getPropertyValue('--p-lists')], [null, ''], 'a double click puts it back')
})

test('a pointer that was let go outside of the panel does not drag on when it comes back', async () => {
  page = await open({ answers: sample() })
  await page.click('[data-key="s1"]')
  measure()
  await pointer('pointerdown', 372, line())
  await pointer('pointermove', 400)
  await pointer('pointermove', 700, page.root.ownerDocument, 0)
  assert.equal(width(), 400)
})

test('the arrow keys move it by a fiftieth, with Shift by a tenth', async () => {
  page = await open({ answers: sample() })
  await page.click('[data-key="s1"]')
  measure()
  line().focus()
  await page.press('ArrowRight')
  assert.equal(width(), 392)
  await page.press('ArrowLeft', { shiftKey: true })
  assert.equal(width(), 292)
  await page.press('ArrowLeft', { shiftKey: true })
  assert.equal(width(), 240)
})
