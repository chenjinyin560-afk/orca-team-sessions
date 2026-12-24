/** The team's list under someone's hand: rows that do not move away from the pointer, and groups that are folded away and stay so. */
import { afterEach, assert, test } from 'orca/testing'
import type { Session } from '../../protocol'
import { joined, NOON, open, opening, sample, session, settle, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const rows = () => [...page.root.querySelectorAll<HTMLElement>('.left [data-key]')].map((row) => row.dataset.key)
const heads = () => [...page.root.querySelectorAll('.group')].map((head) => head.textContent)
/** As a browser tells it: what the pointer is over now, or that it left the panel. */
const point = async (what: string, target: Element = page.root) => {
  const { PointerEvent } = page.root.ownerDocument.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  target.dispatchEvent(new PointerEvent(what, { bubbles: true }))
  await settle()
}
const list = (sessions: Session[]) => opening(joined, teamView({ sessions, active: sessions.filter(({ state }) => state !== 'idle') }))
const minutesAgo = (minutes: number) => NOON - minutes * 60_000

test('with the pointer over the list no row moves when it is read anew, though its words change; once the pointer is gone each is where it belongs', async () => {
  const answers = sample({ 'panel.open': list([session({ id: 'a', updatedAt: minutesAgo(1) }), session({ id: 'b', updatedAt: minutesAgo(2) }), session({ id: 'c', updatedAt: minutesAgo(3) })]) })
  page = await open({ answers })
  await point('pointerover', page.root.querySelector('[data-key="b"]')!)
  answers['panel.open'] = list([session({ id: 'c', title: '在跑', state: 'working' }), session({ id: 'new' }), session({ id: 'b' }), session({ id: 'a' })])
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.deepEqual(rows(), ['new', 'a', 'b', 'c'])
  assert.ok(page.root.querySelector('[data-key="c"] .spin') && page.shows('在跑'), 'what is said of each is what is so now')

  await point('pointerdown', page.root.querySelector('[data-key="b"]')!)
  await point('pointerout')
  assert.deepEqual(rows(), ['new', 'a', 'b', 'c'], 'pressing on something in it is being at it, too')
  await point('pointerup')
  assert.deepEqual(rows(), ['c', 'new', 'b', 'a'])
})

test('of many that run the same six are shown, whichever of them said something last', async () => {
  const running = Array.from({ length: 8 }, (_, nth) => session({ id: `r${nth}`, title: `运行 ${nth}`, state: 'working' }))
  const answers = sample({ 'panel.open': list(running) })
  page = await open({ answers })
  const first = rows()
  answers['panel.open'] = list(running.toReversed())
  await page.post({ what: 'items', sessionId: 'r7' })
  await page.tick(3_000)
  assert.deepEqual(rows(), first)
  await page.click('还有 2 个正在运行')
  assert.equal(rows().length, 8)
  await page.click('只看前 6 个')
  assert.deepEqual(rows(), first, 'and what was unfolded folds again')
})

test('a press on the head of a group folds it away, the head says how many are in it, and it is still folded after the panel was closed', async () => {
  const answers = sample({ 'panel.open': list([session({ id: 'w', state: 'waiting' }), session({ id: 't', updatedAt: minutesAgo(1) }), session({ id: 'u', updatedAt: minutesAgo(2) })]) })
  page = await open({ answers })
  assert.deepEqual([heads(), rows()], [['等人确认1', '今天2'], ['w', 't', 'u']])
  const today = page.find('今天')!
  assert.equal(today.getAttribute('aria-expanded'), 'true')
  await page.click('今天')
  assert.deepEqual([heads(), rows(), page.find('今天')!.getAttribute('aria-expanded')], [['等人确认1', '今天2'], ['w'], 'false'])
  await page.tick(500)
  const { storage } = page
  page.close()

  page = await open({ answers, storage })
  assert.deepEqual(rows(), ['w'])
  await page.click('今天')
  assert.deepEqual(rows(), ['w', 't', 'u'])
})

test('from the head of a group the arrow keys lead to the rows next to it', async () => {
  page = await open({ answers: sample({ 'panel.open': list([session({ id: 'w', state: 'waiting' }), session({ id: 't', updatedAt: minutesAgo(1) })]) }) })
  const focused = () => (page.root.ownerDocument.activeElement as HTMLElement).dataset.key
  page.find('今天')!.focus()
  await page.press('ArrowDown')
  assert.equal(focused(), 't')
  page.find('今天')!.focus()
  await page.press('ArrowUp')
  assert.equal(focused(), 'w')
})

test('the head of a group stays on top of the list while the group goes by', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../panel.css', import.meta.url), 'utf8')
  assert.match(css, /\.group \{ position: sticky; top: 0;[^}]*height: 32px;/)
  page = await open({ answers: sample() })
  const head = page.root.querySelector('.group')!
  assert.equal(head.parentElement, page.root.querySelector('[data-key="s1"]')!.parentElement, 'beside its rows, with nothing around them: only so does the next head take its place')
})
