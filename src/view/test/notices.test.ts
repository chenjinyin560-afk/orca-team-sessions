/** What stands on top: how long, and where it leads to. */
import { afterEach, assert, test } from 'orca/testing'
import type { Job, Work } from '../../protocol'
import { fail, joined, open, opening, own, sample, session, settle, teamView, type Page } from './kit'
import { chooseIn } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const job = (work: Work, about: Partial<Job> = {}): Job => ({ id: 'j', about: 'x', work, startedAt: 1, endedAt: 2, state: 'done', result: null, ...about })
const failed = { state: 'failed' as const, result: undefined, failure: fail('failed', '没有做成') }
const say: Work = { kind: 'say', title: '修登录', id: 's1', text: '先用分页', messageId: 'm' }
const share: Work = { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } }
const connect: Work = { kind: 'connect', title: '开发机', place: 'ssh:box' }
const withJobs = (...jobs: Job[]) => sample({ 'panel.open': opening(joined, teamView({ sessions: [session(), session({ id: 'other', title: '别的' })] }), jobs), 'computers.sessions': [own()] })
/** What was asked to be put away: without a word more, it was read, and stays with the worker until its author has decided. */
const dismissed = () => page.asked.filter(([name]) => name === 'jobs.dismiss').map(([, what]) => what)
const notices = () => page.root.querySelectorAll('.toast').length
const point = async (what: 'pointerenter' | 'pointerleave') => {
  const { PointerEvent } = page.root.ownerDocument.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  page.root.querySelector('.passing')!.dispatchEvent(new PointerEvent(what))
  await settle()
}

test('the time of what went well stands still while the pointer is over it, and goes on from there', async () => {
  page = await open({ answers: withJobs(job(connect)) })
  await page.tick(6_000)
  await point('pointerenter')
  await page.tick(60_000)
  assert.equal(notices(), 1)
  await point('pointerleave')
  await page.tick(1_900)
  assert.equal(notices(), 1, 'it had two seconds left')
  await page.tick(200)
  assert.equal(notices(), 0)
})

test('a message that was not sent leads to its session, where its words stand and it says why, until its author has decided about it', async () => {
  page = await open({ answers: withJobs(job(say, failed)), storage: { panel: { tab: 'team', open: 'other' } } })
  const words = () => page.root.querySelector('.right')?.textContent ?? ''
  await page.click('去看看')
  assert.deepEqual([page.panel.store.get().open, notices(), dismissed()], ['s1', 0, [{ id: 'j' }]], 'to have gone there decides nothing')
  assert.ok(words().includes('先用分页') && words().includes('没送到：没有做成'), page.text())
  await page.click('删除')
  assert.deepEqual([page.last('jobs.dismiss'), words().includes('先用分页')], [{ id: 'j', takenBack: true }, false])
})

test('to close the notice about a message that was not sent does not take its words away; where its session can be opened no more, a notice has them until it is closed as well', async () => {
  page = await open({ answers: withJobs(job(say, failed)), storage: { panel: { tab: 'team', open: 'other' } } })
  await page.click('[title="知道了"]')
  assert.deepEqual([notices(), dismissed()], [0, [{ id: 'j' }]])
  page.answers['session.get'] = null
  await page.click('[data-key="s1"]')
  assert.equal(page.root.querySelector('.toast .grow')?.textContent, '「修登录」已经看不到了：博 可能不再共享给你，也可能从服务器删掉了。你没送到的话：“先用分页”复制')
  assert.deepEqual(dismissed(), [{ id: 'j' }], 'to have seen it there decides nothing either')
  await page.click('[title="知道了"]')
  assert.deepEqual([notices(), page.last('jobs.dismiss')], [0, { id: 'j', takenBack: true }])
})

test('that a folder was added to Orca for what one wrote is told, wherever one is by then', async () => {
  page = await open({ answers: withJobs(job(say, { result: { outcome: 'sent', why: '', told: '已把文件夹 pay 加到 Orca' } })), storage: { panel: { tab: 'team', open: 'other' } } })
  assert.ok(page.shows('已把文件夹 pay 加到 Orca，「修登录」在那里接着聊。'), page.text())
})

test('that a message is one with what its session’s owner was typing is told, and stays until it is read', async () => {
  const why = '这句话已经送进去了，不过当时 博 正在打字，两边的字连成了一句。看一眼对话，意思不对的话再说一句'
  for (const outcome of ['sent', 'repeated'] as const) {
    page = await open({ answers: withJobs(job(say, { result: { outcome, why } })) })
    await page.tick(60_000)
    assert.deepEqual([...page.root.querySelectorAll('.toast .grow')].map((one) => one.textContent), [`「修登录」：${why}。`])
    page.close()
  }
  page = await open({ answers: withJobs() })
})

test('what was shared leads to it, what was connected to its sessions, and what did not work to where it is tried again', async () => {
  page = await open({ answers: withJobs(job(share, { result: { id: 'srv', removed: 0, changed: 0 } })) })
  await page.click('去看看')
  assert.deepEqual([page.panel.store.get().open, page.last('jobs.dismiss')], ['ann/own', { id: 'j' }])
  page.close()

  const box = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
  page = await open({ answers: { ...withJobs(job(connect)), 'computers.list': [{ place: 'local', hostId: 'h1', name: '笔记本（这台）', online: true }, box] } })
  await page.click('去看看')
  assert.deepEqual([page.panel.store.get().tab, page.last('computers.allSessions')], ['mine', { hostId: 'h2' }])
  page.close()

  page = await open({ answers: { ...withJobs(job(connect, failed)), 'jobs.start': job(connect, { id: 'again', state: 'running' }) } })
  await page.click('再试一次')
  assert.deepEqual([page.last('jobs.start'), page.last('jobs.dismiss'), notices()], [connect, { id: 'j' }, 0])
  page.close()

  const takeOver: Work = { kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w1' }
  page = await open({ answers: { ...withJobs(job(takeOver, failed)), 'workspaces.list': [] } })
  await page.click('再试一次')
  assert.deepEqual([page.panel.store.get().dialog, page.count('jobs.dismiss')], [{ kind: 'takeOver', key: 's1' }, 0], 'the dialog says why it failed: the job is kept for it')
})

test('a notice leads nowhere where there is nothing to go to, and not away from under a dialog', async () => {
  page = await open({ answers: withJobs(job(say, failed), job({ kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w1' }, { id: 'k', result: { warnings: [] } })) })
  assert.equal(page.root.querySelectorAll('.lead').length, 1, 'the copy is open in Orca already')
  await chooseIn(page, '[data-key="s1"]', '接管')
  assert.equal((page.find('去看看') as HTMLButtonElement).disabled, true)
  await page.click('[title="知道了"]')
  assert.equal(notices(), 1, 'it can be taken away all the same')
})
