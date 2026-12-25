/** The panel, the worker and the program on this computer together, while the team server is there and says nothing: see opening-first.test.ts. */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { openFlow, until, type Flow } from './flow'

let flow: Flow
beforeEach(async () => { flow = await openFlow() })
afterEach(async () => {
  assert.deepEqual(flow.page.errors, [])
  flow.treat(null)
  await flow.close()
})

test('with a server that does not answer, the sessions of this computer are on screen within a second of opening the panel', async () => {
  const { page } = flow
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', '安')
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.root.querySelector('[role=tab]'), page)
  await page.click('我的')
  await until(() => page.shows('修登录') && (page.storage.panel as { tab?: string } | undefined)?.tab === 'mine', page)

  flow.treat(() => 'hang')
  const began = performance.now()
  const again = await flow.reopen()
  await until(() => again.shows('修登录'), again)
  const took = performance.now() - began
  assert.ok(took < 1_000, `it took ${Math.round(took)} ms`)
  assert.equal(again.shows('正在打开'), false)
})
