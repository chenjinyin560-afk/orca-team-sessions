/** Whole flows through the panel with the real worker and a real team server behind it: joining, the two lists, and being removed. */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { ServerLink } from '../../../host/link.mjs'
import { openFlow, SESSION, until, type Flow } from './flow'
import { wordsIn } from './kit'
import { entriesIn, rightClick } from './pointing'
import { removeMember } from '../../../server/test/removing.mjs'

let flow: Flow
beforeEach(async () => {
  flow = await openFlow()
})
afterEach(async () => {
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

/** A computer of a colleague's that stays connected, with one session the whole team may see. */
async function sharing(colleague: ServerLink, title: string, state: 'working' | 'idle' | 'closed' = 'idle') {
  const { id: hostId } = await colleague.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const stop = new AbortController()
  await new Promise<void>((resolve) => {
    void colleague.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type === 'call' && data.method === 'ping') void colleague.call('POST', `/api/calls/${data.callId}`, { value: null }).catch(() => {})
    }, stop.signal)
  })
  const { id } = await colleague.call('POST', '/api/sessions', { hostId, sourceId: title, title, project: 'web', shared: true, access: { visibility: 'team', role: 'view' } })
  await colleague.call('PUT', `/api/sessions/${id}/items`, { hostId, currentFrom: 0, items: [{ id: 'i', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '先跑测试' }] }] })
  const be = (now: string) => colleague.call('PUT', `/api/sessions/${id}/state`, { hostId, state: now })
  await be(state)
  return { id, be, leave: () => stop.abort() }
}

const joinAs = async (name: string, how: { connect: boolean } = { connect: true }) => {
  const { page } = flow
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', name)
  await page.type('#join-code', await flow.invite())
  if (!how.connect) await page.click('先不连电脑')
  await page.click('加入')
  await until(() => page.root.querySelector('[role=tab]'), page) // the server has answered, and the lists are there
  await page.click('团队') // who connects this computer begins at their own
}

test('someone joins through the panel, sees what a colleague shares, and their own sessions under 我的', async () => {
  const { page } = flow
  const bob = await flow.colleague('博')
  const shared = await sharing(bob, '博的会话', 'working')
  try {
    assert.ok(page.find('#join-link') && page.shows('它会读什么、传什么、做什么'), page.text())
    await joinAs('安')
    await until(() => page.shows('博的会话'), page)
    assert.ok(page.shows('正在运行'), page.text())
    assert.equal(page.count('panel.open') <= 4, true, `asked ${page.asked.map(([name]) => name)}`)

    // His session stops running: the list says so without a press.
    await shared.be('idle')
    await until(() => !page.shows('正在运行'), page)

    await page.click('我的')
    await until(() => page.shows('修登录'), page)
    assert.deepEqual([page.root.querySelectorAll('.left .u-group').length, page.root.querySelectorAll('.left [data-key]').length], [1, 1], 'in the place where it works')
  } finally {
    shared.leave()
  }
})

test('who joins without connecting this computer sees colleagues’ sessions, connects it from 我的, and then has their own there', async () => {
  const { page } = flow
  const shared = await sharing(await flow.colleague('博'), '博的会话')
  try {
    await joinAs('安', { connect: false })
    await until(() => page.shows('博的会话'), page)
    await page.click('我的')
    await until(() => page.shows('这台电脑还没连接'), page)
    assert.equal((await flow.boss.call('GET', '/api/overview')).find(({ name }: { name: string }) => name === '安').connected, 0, 'the server has not heard of this computer')
    // What there is to do first may have a way of that name as well, which leads to the settings.
    ;[...page.root.querySelectorAll<HTMLElement>('.left .btn.pri')].find((one) => wordsIn(one) === '连接这台电脑')!.click()
    await until(() => page.shows('修登录'), page)
    await until(() => page.shows('已连接。'), page)
    assert.equal(page.shows('还没连接'), false)
    assert.equal((await flow.boss.call('GET', '/api/overview')).find(({ name }: { name: string }) => name === '安').connected, 1)
  } finally {
    shared.leave()
  }
})

test('the panel is closed and opened again: it is where it was, and what was done meanwhile is told', async () => {
  let { page } = flow
  await joinAs('安')
  await page.click('我的')
  await until(() => page.shows('修登录'), page)
  await until(() => (page.storage.panel as { tab?: string } | undefined)?.tab === 'mine', page) // where one is, is saved a moment later
  const hostId = (await (flow.worker.request as (name: string) => Promise<{ value: { hostId: string }[] }>)('computers.list')).value[0].hostId
  page.close()
  // While the panel is closed, the worker shares the session: begun as a job, as the panel would.
  await flow.ask('jobs.start', { kind: 'share', title: '修登录', hostId, sessionId: SESSION, access: { visibility: 'team', role: 'view', grants: [] } })
  await until(async () => (await flow.boss.call('GET', '/api/sessions')).length === 1)

  page = await flow.reopen()
  await until(() => page.shows('已共享「修登录」。'), page)
  assert.ok(page.root.querySelector('[role=radio][aria-checked=true]')?.textContent === '我的', page.text())
  await rightClick(page, '.left [data-key]')
  assert.ok(entriesIn(page).includes('共享设置…'), String(entriesIn(page)))
  await page.click('知道了')
  await until(async () => (await (flow.worker.request as (name: string) => Promise<{ value: unknown[] }>)('jobs.list')).value.length === 0)
})

test('who is removed from the team while the panel is open is back where one joins, and reads why', async () => {
  const { page } = flow
  const shared = await sharing(await flow.colleague('博'), '博的会话')
  try {
    await joinAs('安')
    await until(() => page.shows('博的会话'), page)
    await page.click('[data-key]')
    const me = (await flow.boss.call('GET', '/api/users')).find(({ name }: { name: string }) => name === '安').id
    await removeMember(flow.boss, me)
    // A list that is read meanwhile says it as well, a moment before.
    await until(() => page.find('#join-name'), page)
    assert.ok(page.shows('你已经被移出这个团队。如果是误操作，请联系管理员') && !page.shows('博的会话'), page.text())
  } finally {
    shared.leave()
  }
})
