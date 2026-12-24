/** The frame: the two sides, what stays on top, and where one is again after the panel was closed. */
import { afterEach, assert, test } from 'orca/testing'
import type { Job, Opening } from '../../protocol'
import type { State } from '../store'
import { fail, joined, nobody, open, opening, sample, session, teamView, testClock, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const app = () => page.root.querySelector('.app')!
const ended = (about: Partial<Job>): Job => ({ id: 'j1', about: 'ssh:box', work: { kind: 'connect', title: '开发机', place: 'ssh:box' }, startedAt: 1, endedAt: 2, state: 'done', result: null, ...about })

test('has 待办 and 会话 with 同事的 and 我的, and the settings behind a gear; a session is the other side, and is closed again by the way back or the cross', async () => {
  page = await open({ answers: sample() })
  assert.deepEqual([...page.root.querySelectorAll('[role=tab]')].map((tab) => [tab.textContent, tab.getAttribute('aria-selected')]), [['会话', 'true'], ['待办', 'false']])
  assert.ok(page.find('设置'))
  assert.deepEqual([[...app().classList], page.root.querySelector('.right')], [['app'], null], 'with no session open there is only the lists')
  await page.click('[data-key="s1"]')
  assert.ok(app().classList.contains('detail') && page.root.querySelector('.right')?.textContent?.includes('修登录'))
  assert.ok(page.root.querySelector('.left [data-key="s1"]')?.classList.contains('cur'), 'where both sides fit, the list shows which one is open')
  await page.click('← 返回')
  assert.deepEqual([app().classList.contains('detail'), page.panel.store.get().open], [false, null])
  await page.click('[data-key="s1"]')
  await page.click('关闭这个会话')
  assert.deepEqual([page.root.querySelector('.right'), page.panel.store.get().open], [null, null])

  await page.click('设置')
  assert.ok(page.shows('我的电脑') && page.shows('我的登录'), page.text())
  await page.click('← 返回')
  assert.ok(page.shows('修登录'))
})

test('the page lays itself out by its own width: two sides from 640 on, one below', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../panel.css', import.meta.url), 'utf8')
  assert.match(css, /body \{[^}]*container-type: inline-size/)
  assert.match(css, /\.app\.detail \.left, \.app \.shut, \.divider \{ display: none; \}/, 'below 640 an open session has the place of the lists, and 返回; no cross as well, whatever its look as an icon says')
  const wide = /@container \(min-width: 640px\) \{([^@]*?)\n\}/.exec(css)?.[1] ?? ''
  assert.match(wide, /\.app\.detail \.left \{ display: flex; width: clamp\(240px, var\(--p-lists, min\(372px, 44%\)\), calc\(100% - 320px\)\)/, 'from 640 on it stands beside them')
  assert.match(wide, /\.divider \{ display: block; \}\s*\.app \.shut \{ display: inline-flex; \}\s*\.back \{ display: none; \}/, 'with a line between them that can be dragged, and a cross')
  assert.match(css, /:root\.dark \{ color-scheme: dark; \}/)
  assert.match(css, /\.cols \{[^}]*minmax\(min\(300px, 100%\), 1fr\)/, 'a column of the settings is never wider than the panel')
})

test('each notice is taken away by itself, whether it went well, needs a look or failed; what could not be read is none of them', async () => {
  const jobs = [
    ended({ id: 'ok' }),
    ended({ id: 'warn', about: 'h1/own', work: { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } }, result: { id: 's2', removed: 2, changed: 1 } }),
    ended({ id: 'bad', about: 's1 w1', work: { kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w1' }, state: 'failed', result: undefined, failure: fail('failed', '这台电脑上没有找到 Claude Code') })
  ]
  let isAway = false
  const answers = sample({ 'panel.open': () => opening(joined, isAway ? fail('unreachable', '连不上服务器') : teamView(), jobs) })
  page = await open({ answers })
  assert.deepEqual([...page.root.querySelectorAll('.toast')].map((one) => one.className.trim()), ['toast warn', 'toast danger', 'toast'])
  assert.ok(page.shows('「开发机」已连接。') && page.shows('已共享「我的会话」，去掉了 2 处密钥或账号信息。有 1 个文件还没提交，复制会话的人拿不到这些改动。') && page.shows('「修登录」这台电脑上没有找到 Claude Code'), page.text())
  isAway = true
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.ok(page.shows('会话列表没更新到，点这里重试'))
  const dismissed = () => page.asked.filter(([name]) => name === 'jobs.dismiss').map(([, input]) => (input as { id: string }).id)
  await page.click('.toast.warn [title="知道了"]')
  assert.deepEqual([[...page.root.querySelectorAll('.toast')].map((one) => one.className.trim()), dismissed()], [['toast danger', 'toast'], ['warn']], 'the worker need not keep that one any longer; the others stand')
  await page.click('知道了')
  await page.click('知道了')
  assert.deepEqual([page.root.querySelectorAll('.toast').length, dismissed()], [0, ['warn', 'bad', 'ok']])
  assert.ok(page.shows('会话列表没更新到，点这里重试') && page.shows('修登录'), 'what could not be read still says so')
})

test('what went well goes away after eight seconds; what failed stays until it was read', async () => {
  const jobs = [ended({ id: 'ok' }), ended({ id: 'bad', state: 'failed', result: undefined, failure: fail('failed', '没有连上，原因在刚打开的终端里') })]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView(), jobs) }) })
  await page.tick(7_900)
  assert.equal(page.root.querySelectorAll('.toast').length, 2)
  await page.tick(200)
  assert.deepEqual([...page.root.querySelectorAll('.toast span')].map((one) => one.textContent), ['「开发机」没有连上：没有连上，原因在刚打开的终端里'])
  assert.deepEqual(page.last('jobs.dismiss'), { id: 'ok' })
})

test('what went well lies over the page, so that no row moves when it comes and goes by itself; what needs a look has a place of its own', async () => {
  const jobs = [ended({ id: 'ok' }), ended({ id: 'bad', state: 'failed', result: undefined, failure: fail('failed', '没有连上') })]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView(), jobs) }) })
  const { readFileSync } = await import('node:fs')
  assert.match(readFileSync(new URL('../panel.css', import.meta.url), 'utf8'), /\.passing \{ position: absolute;/)
  assert.deepEqual([...page.root.querySelectorAll('.toast')].map((one) => [one.className.trim(), Boolean(one.closest('.passing'))]), [['toast danger', false], ['toast', true]])
  await page.tick(8_100)
  assert.equal(page.root.querySelectorAll('.passing .toast').length, 0)
})

test('says on top that the server cannot be reached for as long as that is so; once it is back, that goes and the list is new', async () => {
  let now = session()
  let isAway = false
  const answers = sample({
    'panel.open': () => (isAway ? opening({ ...joined, online: false }, fail('unreachable', '连不上服务器')) : opening(joined, teamView({ sessions: [now] }))),
    'team.status': () => ({ ...joined, online: !isAway })
  })
  page = await open({ answers })
  isAway = true
  await page.post({ what: 'status' })
  assert.ok(page.shows('连不上团队服务器，正在重试。') && page.shows('看到的可能不是最新的。') && page.shows('修登录'), page.text())
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.ok(page.shows('会话列表没更新到，点这里重试') && page.shows('修登录'), 'the list stays')

  isAway = false
  now = session({ title: '修好了登录' })
  await page.post({ what: 'status' })
  await page.tick(0)
  assert.ok(!page.shows('连不上团队服务器') && !page.shows('没更新到') && page.shows('修好了登录'), page.text())
})

test('says why this computer’s sessions are not connected, while the team’s can be read all the same', async () => {
  const problem = '没能写入 desktop.json，请检查磁盘空间和文件夹权限（ENOSPC）。处理好以后，重新打开 Orca 会再连一次'
  page = await open({ answers: sample({ 'panel.open': opening({ ...joined, problem }) }) })
  assert.ok(page.shows('这台电脑上的会话没有连上团队服务器。') && page.shows(problem) && page.shows('修登录'), page.text())
})

test('after the panel was closed it opens where this person was: the tab, the session, and what was typed to search for', async () => {
  page = await open({ answers: sample() })
  await page.type('搜索', '回调')
  await page.click('[data-key="s1"]')
  await page.tick(600)
  const { tab, inSettings, open: opened, ownView: { place }, typed, opensIn } = page.storage.panel as State
  assert.deepEqual({ tab, inSettings, opened, place, typed, opensIn }, { tab: 'team', inSettings: false, opened: 's1', place: '', typed: '回调', opensIn: 'chat' })
  const { storage } = page
  page.close()

  page = await open({ answers: sample(), storage })
  assert.deepEqual([page.panel.store.get().open, (page.find('搜索') as HTMLInputElement).value, page.root.querySelector('.right .strong')?.textContent], ['s1', '回调', '修登录'])
  await page.click('← 返回')
  await page.click('我的')
  await page.tick(600)
  const again = page.storage
  page.close()
  page = await open({ answers: sample(), storage: again })
  assert.ok(page.shows('我的会话') && page.root.querySelector('[role=radio][aria-checked=true]')?.textContent === '我的', page.text())
})

test('once it is closed the panel does nothing more, also when the list was being read anew and another change waited for that to end', async () => {
  const answers = sample()
  const clock = testClock()
  let done = 0
  page = await open({ answers, clock: { ...clock, later: (ms, work) => clock.later(ms, () => { done++; work() }) } })
  let answer!: (opening: Opening) => void
  answers['panel.open'] = () => new Promise<Opening>((resolve) => { answer = resolve })
  // A change has the list read anew, which the worker takes long to answer; the next one, three seconds later, waits for that.
  await page.post({ what: 'sessions', mine: false })
  await page.tick(3_000)
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  const asked = page.asked.length
  page.close()
  answer(opening())
  done = 0
  await page.tick(60_000)
  assert.deepEqual([done, page.asked.length - asked], [0, 0], 'nothing was done later, and the worker was not asked again')
})

test('for who is removed from the team while the list was being read anew, with another change waiting for that to end, no list is looked for any more', async () => {
  const answers = sample()
  const clock = testClock()
  let done = 0
  page = await open({ answers, clock: { ...clock, later: (ms, work) => clock.later(ms, () => { done++; work() }) } })
  let answer!: (opening: Opening) => void
  answers['panel.open'] = () => new Promise<Opening>((resolve) => { answer = resolve })
  // A change has the list read anew, which the worker takes long to answer; what is said in a session meanwhile waits for that.
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  await page.post({ what: 'items', sessionId: 's1' })
  // An administrator removes this person: the worker says so first, and answers for the list after that.
  const removed = { ...nobody, problem: '你已经被移出这个团队。如果是误操作，请联系管理员' }
  answers['team.status'] = removed
  await page.post({ what: 'status' })
  answer(opening(removed, null))
  await page.tick(0)
  assert.ok(page.shows('你已经被移出这个团队') && page.find('#join-link'), page.text())
  const asked = page.asked.length
  await page.tick(3_000) // what waited has its turn, and finds that there is no list to read
  done = 0
  await page.tick(60_000)
  assert.deepEqual([done, page.asked.length - asked], [2, 0], 'in the minute after, only the time for words like “3 分钟前” moved on, twice: nothing looked for a list, and the worker was not asked')
})

test('typing is saved once it has stopped for half a second, not at every key', async () => {
  page = await open({ answers: sample() })
  const writes = () => page.panel.store.get() && Object.keys(page.storage).length
  for (const typed of ['回', '回调', '回调地', '回调地址']) {
    await page.type('搜索', typed)
    await page.tick(100)
  }
  assert.equal(writes(), 0)
  await page.tick(500)
  assert.equal((page.storage.panel as { typed: string }).typed, '回调地址')
})

test('says why when the worker does not answer at all, and opens on the next try', async () => {
  const answers = sample()
  const real = answers['panel.open']
  answers['panel.open'] = () => { throw Object.assign(new Error('worker is not running'), { code: 'unavailable' }) }
  page = await open({ answers })
  assert.ok(page.shows('没读到登录状态：插件的后台程序没有在运行。重新打开 Orca 再试'), page.text())
  await page.click('重试')
  assert.ok(page.shows('没读到登录状态：插件的后台程序没有在运行。'), 'it still does not')
  answers['panel.open'] = real
  await page.click('重试')
  assert.ok(page.shows('修登录') && !page.shows('没读到'))
  assert.deepEqual(page.last('panel.open'), { filter: { limit: 40 } }, 'asked for as the first time')
})

test('a way through the panel can be written as steps, as the prototype was tried: press, type, Enter, time passing', async () => {
  page = await open({ answers: sample() })
  await page.run([{ type: ['搜索', '登录'] }, { enter: '搜索' }, { click: '筛选' }, { click: '收起筛选' }, { click: '× 不搜了' }, { click: '我的' }, { click: '团队' }, { click: '[data-key="s1"]' }, { key: ['.app', 'Escape'] }, { tick: 600 }])
  assert.deepEqual(page.asked.filter(([name]) => name === 'panel.open').map(([, input]) => (input as { filter: { search?: string } }).filter.search ?? ''), ['', '登录', '', ''])
  const { tab, open: opened, ownView: { place }, typed } = page.storage.panel as State
  assert.deepEqual({ tab, opened, place, typed }, { tab: 'team', opened: null, place: '', typed: '' })
})
