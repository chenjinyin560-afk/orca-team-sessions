/** Whole flows through the panel while something is broken: the real worker and a real team server, and a connection between them that fails. */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { openFlow, until, type Flow } from './flow'

let flow: Flow
beforeEach(async () => {
  flow = await openFlow()
})
afterEach(async () => {
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

test('while the panel stands on the list the server goes away: the list stays and it says so on top; once it is back, that is gone and the list is new', async () => {
  const { page } = flow
  const bob = await flow.colleague('博')
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const share = async (title: string) => {
    const { id } = await bob.call('POST', '/api/sessions', { hostId, sourceId: title, title, project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
    await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '先跑测试' }] }] })
  }
  await share('断开前的')
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', '安')
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.find('团队'), page)
  await page.click('团队')
  await until(() => page.shows('断开前的'), page)
  await until(async () => (await (flow.worker.request as (name: string) => Promise<{ value: { online: boolean } }>)('team.status')).value.online)

  flow.away()
  await until(() => page.shows('连不上团队服务器，正在重试。'), page)
  assert.ok(page.shows('断开前的') && page.shows('看到的可能不是最新的。'), page.text())
  await page.click('我的')
  await page.click('团队')
  await until(() => page.shows('团队的会话没更新到'), page)
  assert.ok(page.shows('断开前的'), 'the list from before stays, also when reading it anew fails')

  await share('断开时共享的') // colleagues go on meanwhile
  flow.back()
  await until(() => page.shows('断开时共享的'), page)
  await until(() => !page.shows('连不上团队服务器') && !page.shows('没更新到'), page)
  assert.ok(page.shows('断开前的'), page.text())
})
