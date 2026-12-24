/** What takes long: its button says that it goes on and nothing else is held up, and what became of it is told, also after the panel was closed. */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer, Job, Work } from '../../protocol'
import { fail, joined, open, opening, own, sample, teamView, thisComputer, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const away: Computer = { place: 'ssh:box', hostId: null, name: '开发机', online: false }
const other: Computer = { place: 'ssh:other', hostId: null, name: '另一台', online: false }
let jobs: Job[]
let begun = 0
/** A worker that begins what it is asked to and goes on with it until the test ends it. */
const working = (special: Record<string, unknown> = {}) => {
  jobs = []
  begun = 0
  return sample({
    'computers.list': [thisComputer, away, other],
    'panel.open': () => opening(joined, teamView(), jobs),
    'jobs.start': (work: Work) => {
      const about = work.kind === 'connect' ? work.place : 'x'
      const going = jobs.find((job) => job.state === 'running' && job.about === about)
      if (going) return going
      const job: Job = { id: `j${++begun}`, about, work, startedAt: 1, state: 'running' }
      jobs = [...jobs.filter((one) => one.about !== about), job]
      return job
    },
    'jobs.list': () => jobs,
    'jobs.dismiss': ({ id }: { id: string }) => {
      jobs = jobs.filter((job) => job.id !== id)
      return null
    },
    ...special
  })
}
const end = async (id: string, how: Partial<Job>) => {
  jobs = jobs.map((job) => (job.id === id ? { ...job, state: 'done', endedAt: 2, result: null, ...how } : job))
  await page.post({ what: 'jobs' })
}

test('connecting a computer says that it goes on in its button only; everything else can be pressed meanwhile', async () => {
  page = await open({ answers: working(), storage: { panel: { tab: 'mine', ownView: { place: 'ssh:box' } } } })
  await page.click('连接')
  assert.deepEqual(page.last('jobs.start'), { kind: 'connect', title: '开发机', place: 'ssh:box' })
  const button = page.find('正在连接…') as HTMLButtonElement
  assert.equal(button.disabled, true)
  await page.click('另一台（未连接）')
  assert.equal((page.find('连接') as HTMLButtonElement).disabled, false, 'another computer is not held up by it')
  await page.click('连接')
  assert.equal(page.count('jobs.start'), 2)
  await page.click('同事的')
  assert.ok(page.shows('修登录'))
  await page.click('[data-key="s1"]')
  assert.ok(page.root.querySelector('.right')?.textContent?.includes('修登录'), 'and so can sessions be opened')
})

test('pressed twice, it is begun once', async () => {
  page = await open({ answers: working(), storage: { panel: { tab: 'mine', ownView: { place: 'ssh:box' } } } })
  const button = page.find('连接') as HTMLButtonElement
  button.click()
  button.click()
  await page.tick(0)
  assert.equal(jobs.length, 1)
  assert.equal((page.find('正在连接…') as HTMLButtonElement).disabled, true)
})

test('when it is done while this person is elsewhere, it says on top which computer it was, and they stay where they are', async () => {
  page = await open({ answers: working(), storage: { panel: { tab: 'mine', ownView: { place: 'ssh:box' } } } })
  await page.click('连接')
  await page.click('同事的')
  await end('j1', {})
  assert.ok(page.shows('「开发机」已连接。') && page.shows('修登录'), page.text())
  assert.equal(page.panel.store.get().tab, 'team')
})

test('when it fails while this person is elsewhere, it says on top which computer and why; where its button is, it says so there', async () => {
  page = await open({ answers: working(), storage: { panel: { tab: 'mine', ownView: { place: 'ssh:box' } } } })
  await page.click('连接')
  await page.click('同事的')
  await end('j1', { state: 'failed', result: undefined, failure: fail('failed', '没有连上，原因在刚打开的终端里') })
  assert.equal(page.root.querySelector('.toast.danger span')?.textContent, '「开发机」没有连上：没有连上，原因在刚打开的终端里')

  await page.click('知道了')
  await page.click('我的')
  await page.click('连接')
  await end('j2', { state: 'failed', result: undefined, failure: fail('failed', '在你的 Orca 里，要连接的那台电脑没有打开的工作区。先打开它的一个工作区，再试一次') })
  assert.equal(page.root.querySelectorAll('.toast').length, 0, 'not on top as well')
  assert.ok(page.shows('没有连上：在你的 Orca 里，要连接的那台电脑没有打开的工作区。先打开它的一个工作区，再试一次') && page.find('连接'), page.text())
  await page.click('同事的')
  await page.click('我的')
  assert.ok(page.shows('没有连上：在你的 Orca 里，要连接的那台电脑没有打开的工作区'), 'it stays there whatever is done elsewhere')
  await page.click('知道了')
  assert.deepEqual([page.shows('没有连上'), page.last('jobs.dismiss')], [false, { id: 'j2' }])
})

test('once connected, the computer’s sessions are listed', async () => {
  const answers = working({ 'computers.sessions': [own({ title: '开发机上的' })] })
  page = await open({ answers, storage: { panel: { tab: 'mine', ownView: { place: 'ssh:box' } } } })
  await page.click('连接')
  answers['computers.list'] = [thisComputer, { ...away, hostId: 'h2', online: true }, other]
  await end('j1', {})
  assert.ok(page.shows('开发机上的') && page.shows('「开发机」已连接。'), page.text())
})

test('the panel was closed while something went on: opened again, it shows that it still goes on, or what became of it', async () => {
  const going: Job = { id: 'j1', about: 'ssh:box', work: { kind: 'connect', title: '开发机', place: 'ssh:box' }, startedAt: 1, state: 'running' }
  const uploading: Job = { id: 'j2', about: 'h1/own', work: { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } }, startedAt: 1, state: 'running' }
  page = await open({ answers: sample({ 'computers.list': [thisComputer, away], 'panel.open': opening(joined, teamView(), [going, uploading]) }), storage: { panel: { tab: 'mine' } } })
  assert.equal((page.find('正在上传…') as HTMLButtonElement).disabled, true, 'the session that is being uploaded says so')
  await page.click('开发机（未连接）')
  assert.equal((page.find('正在连接…') as HTMLButtonElement).disabled, true)
  page.close()

  const done: Job = { ...uploading, state: 'done', endedAt: 2, result: { id: 's2', removed: 0, changed: 0 } }
  const failed: Job = { ...going, state: 'failed', endedAt: 2, failure: fail('unsure', 'Orca 在中途关掉了，不知道这件事做完没有') }
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView(), [done, failed]) }) })
  assert.deepEqual([...page.root.querySelectorAll('.toast')].map((one) => [one.className.trim(), one.querySelector('span')?.textContent]), [['toast warn', '「开发机」没有连上：Orca 在中途关掉了，不知道这件事做完没有'], ['toast', '已共享「我的会话」。']])
})

test('when the worker cannot begin it, it says why and names what it was about', async () => {
  page = await open({ answers: working({ 'jobs.start': fail('not_joined', '还没有加入团队') }), storage: { panel: { tab: 'mine', ownView: { place: 'ssh:box' } } } })
  await page.click('连接')
  assert.equal(page.root.querySelector('.toast.danger span')?.textContent, '「开发机」：还没有加入团队')
  assert.equal((page.find('连接') as HTMLButtonElement).disabled, false)
})
