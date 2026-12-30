/** What was read the last time is on screen while it is read anew, and nobody gives or takes a right by it. */
import { afterEach, assert, test } from 'orca/testing'
import type { Opening } from '../../protocol'
import { notSo } from '../still-so'
import { lastReadBy, open, opening, sample, session, teamView, testClock, type Page } from './kit'

let page: Page | null = null
afterEach(() => {
  page?.close()
  page = null
})

test('the panel is closed and opened again: the team’s list is there before the server has said anything, and what is new takes its place', async () => {
  const [storage, lastRead] = [{ panel: { tab: 'team' } }, lastReadBy()]
  page = await open({ answers: sample(), storage, lastRead })
  assert.ok(page.shows('修登录'), page.text())
  page.close()

  let answer!: (value: Opening) => void
  const clock = testClock()
  const opened = open({ answers: sample({ 'panel.open': () => new Promise<Opening>((resolve) => { answer = resolve }) }), storage, lastRead, clock })
  for (let gone = 0; gone < 1_000; gone += 50) await clock.tick(50)
  page = await opened
  assert.ok(page.shows('修登录') && !page.shows('正在读取'), page.text())
  answer(opening(undefined, teamView({ sessions: [session({ id: 's2', title: '修支付' })] })))
  await page.tick(0)
  assert.ok(page.shows('修支付') && !page.shows('修登录'), page.text())
  assert.deepEqual(page.errors, [])
})

// Against: after a start of Orca the list of one's own sessions stayed empty until all of their files were read, where the server had said by then which computers there are.
test('the panel is opened again, and the server says at once which computers there are: one’s own sessions of the last time are there while their files are read', async () => {
  const [storage, lastRead] = [{ panel: { tab: 'mine' } }, lastReadBy()]
  page = await open({ answers: sample(), storage, lastRead })
  const own = page.root.querySelector('.left .item')?.textContent
  assert.ok(own, page.text())
  page.close()
  const clock = testClock()
  const read = sample()['computers.sessions']
  const opened = open({ answers: sample({ 'computers.sessions': () => clock.wait(3_000).then(() => read) }), storage, lastRead, clock })
  for (let gone = 0; gone < 1_000; gone += 50) await clock.tick(50)
  const shown = document.querySelector('.left .item')?.textContent
  await clock.tick(5_000)
  page = await opened
  assert.equal(shown, own, page.text())
})

test('what is decided by what was read the last time is done only where that is so still', async () => {
  let shown: { isLast?: boolean; what: unknown } = { isLast: true, what: { isAdmin: false } }
  const seen = () => shown
  const pressed = async (now: typeof shown) => {
    shown = { isLast: true, what: { isAdmin: false } }
    return (await notSo(seen, async () => { shown = now }))?.kind ?? null
  }
  assert.deepEqual([await pressed({ what: { isAdmin: false } }), await pressed({ what: { isAdmin: true } }), await pressed({ isLast: true, what: { isAdmin: false } })], [null, 'refused', 'unreachable'])
})
