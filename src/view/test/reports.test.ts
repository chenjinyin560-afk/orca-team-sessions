/** What the panel tells of itself when something goes wrong in it: also when nothing is left of what it drew. */
import { afterEach, assert, test } from 'orca/testing'
import type { OrcaFrameApi } from 'orca/frame'
import type { Noted } from '../../reports/protocol'
import { createReports } from '../reports'
import { held, joined, open, opening, sample, settle, testClock, type Page } from './kit'

let page: Page | undefined
afterEach(() => {
  page?.close()
  page = undefined
})
const windowOf = ({ root }: Page) => root.ownerDocument.defaultView as unknown as Window & { ErrorEvent: typeof ErrorEvent; Event: typeof Event }

/** The panel's side alone, with a worker that does as the test says. */
function alone(take: (noted: Noted) => unknown = () => null) {
  const clock = testClock()
  const taken: Noted[] = []
  const request = async (_name: string, noted: Noted) => {
    const answer = await take(noted)
    taken.push(noted)
    return answer
  }
  return { clock, taken, reports: createReports({ plugin: { request } } as unknown as Pick<OrcaFrameApi, 'plugin'>, clock) }
}

test('an error that nobody caught is told of, also when the page is empty, with what was done before it', async () => {
  page = await open({ answers: sample() })
  await page.click('待办')
  page.root.innerHTML = ''
  const window = windowOf(page)
  window.dispatchEvent(new window.ErrorEvent('error', { error: new TypeError('x is not a function'), message: 'x is not a function' }))
  await settle()
  const [noted] = page.noted
  assert.equal(page.noted.length, 1)
  assert.deepEqual([noted.code, noted.level, noted.text], ['panel.uncaught', 'error', 'TypeError: x is not a function'])
  assert.match(noted.stack!, /reports\.test/)
  const done = noted.trail!.map(({ what }) => what)
  assert.ok(done.includes('panel.ask panel.open') && done.some((what) => what === 'panel.page todo'), done.join(', '))
  page.errors.length = 0
})

test('a promise that nobody waits for is told of', async () => {
  page = await open({ answers: sample() })
  const window = windowOf(page)
  window.dispatchEvent(Object.assign(new window.Event('unhandledrejection'), { reason: new Error('no') }))
  await settle()
  assert.deepEqual(page.noted.map(({ code, text }) => [code, text]), [['panel.uncaught', '没有人接的 Promise：Error: no']])
})

test('what Chromium says while it measures is no error', async () => {
  page = await open({ answers: sample() })
  const window = windowOf(page)
  window.dispatchEvent(new window.ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' }))
  await settle()
  assert.deepEqual(page.noted, [])
  page.errors.length = 0
})

test('nothing is told of while all goes well', async () => {
  page = await open({ answers: sample() })
  await page.click('待办')
  await page.tick(60_000)
  assert.deepEqual(page.noted, [])
})

test('a request that takes longer than ten seconds is told of by its name, without what was asked for', async () => {
  const { clock, taken, reports } = alone()
  reports.asked('session.page', 10_000, true)
  reports.asked('session.page', 12_345, false)
  await settle()
  assert.deepEqual(taken, [{ code: 'panel.slow', level: 'warn', text: 'session.page 等了很久，没有成', at: clock.now(), ms: 12_345 }])
})

test('it is told of when the panel shows nothing for more than two seconds', async () => {
  const clock = testClock()
  const late = held<unknown>()
  const opens = open({ answers: sample({ 'panel.open': () => late.answer, 'team.status': () => late.answer.then(() => joined) }), clock })
  await settle()
  await clock.tick(3_000)
  late.release(opening())
  page = await opens
  assert.deepEqual(page.noted.map(({ code, ms }) => [code, ms]), [['panel.slow', 3_000]])
})

test('the same error over and over is told of once, and then how often it came', async () => {
  const { clock, taken, reports } = alone()
  for (let time = 0; time < 500; time++) reports.note('panel.draw', new Error('again'))
  await settle()
  assert.equal(taken.length, 1)
  await clock.tick(10_000)
  assert.deepEqual(taken.map(({ times }) => times), [undefined, 499])
  await clock.tick(60_000)
  assert.equal(taken.length, 2)
})

test('while the worker does not answer, what went wrong is kept and told of later, once', async () => {
  let isThere = false
  const { clock, taken, reports } = alone(() => {
    if (!isThere) throw Object.assign(new Error('the plugin is restarting'), { code: 'unavailable' })
  })
  reports.note('panel.draw', new Error('one'))
  reports.note('panel.draw', new Error('two'))
  await settle()
  assert.equal(taken.length, 0)
  isThere = true
  await clock.tick(30_000)
  assert.deepEqual(taken.map(({ text }) => text), ['Error: one', 'Error: two'])
  await clock.tick(120_000)
  assert.equal(taken.length, 2)
})

test('whatever was thrown, telling of it throws nothing', async () => {
  const { taken, reports } = alone()
  const odd = [undefined, null, 7, 'words', {}, Object.create(null), new Proxy({}, { get() { throw new Error('do not look') } }), Symbol('s')]
  for (const thrown of odd) reports.note('panel.uncaught', thrown)
  await settle()
  assert.ok(taken.length >= 4)
})
