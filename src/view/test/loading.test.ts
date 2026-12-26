/** Reading for the first time: it says that it reads, and when that fails, why, in the place of the content, with the way to try again. */
import { afterEach, assert, test } from 'orca/testing'
import type { Opening } from '../../protocol'
import { fail, joined, open, opening, sample, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

test('while the first answer is on its way it says that it opens, and nothing turns for ever when it fails', async () => {
  let release!: (answer: Opening) => void
  const answers = sample({ 'panel.open': new Promise<Opening>((resolve) => { release = resolve }) })
  const opened = open({ answers })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal((globalThis as unknown as { document: Document }).document.getElementById('root')?.textContent, '正在打开……')
  release(opening(joined, fail('unreachable', '连不上服务器 https://team.example.com，请检查地址和网络（ECONNREFUSED）')))
  page = await opened
  assert.ok(page.shows('没读到团队的会话') && page.shows('连不上服务器 https://team.example.com，请检查地址和网络（ECONNREFUSED）') && page.find('重新读取'), page.text())
  assert.equal(page.shows('正在'), false)
  assert.ok(page.find('我的') && page.find('设置'), 'the rest of the panel is there')
})

test('the team’s list, read for the first time, says why it could not be, and is there after a press on 重新读取', async () => {
  const answers = sample({ 'panel.open': opening(joined, fail('failed', '服务器内部出错了')) })
  page = await open({ answers })
  assert.ok(page.shows('没读到团队的会话') && page.shows('服务器内部出错了'))
  await page.click('重新读取')
  assert.ok(page.shows('没读到团队的会话') && page.shows('服务器内部出错了'), 'it failed again, and still says so')
  answers['panel.open'] = opening()
  await page.click('重新读取')
  assert.ok(page.shows('修登录') && !page.shows('没读到'))
})

test('what failed to read stays said when something else on screen is closed', async () => {
  const answers = sample({ 'panel.open': opening(joined, fail('failed', '服务器内部出错了'), [{ id: 'j', about: 'ssh:box', work: { kind: 'connect', title: '开发机', place: 'ssh:box' }, startedAt: 1, endedAt: 2, state: 'done', result: null }]) })
  page = await open({ answers })
  assert.ok(page.shows('「开发机」已连接。'))
  await page.click('知道了')
  assert.ok(page.shows('没读到团队的会话') && page.shows('服务器内部出错了') && page.find('重新读取'), page.text())
})

test('once the server is back, what could not be read while it was away is read without a press', async () => {
  let isAway = true
  const answers = sample({ 'panel.open': () => (isAway ? opening({ ...joined, online: false }, fail('unreachable', '连不上服务器')) : opening()), 'team.status': () => ({ ...joined, online: !isAway }) })
  page = await open({ answers })
  assert.ok(page.shows('没读到团队的会话') && page.shows('连不上服务器') && page.shows('连不上团队服务器，正在重试。'), page.text())
  isAway = false
  await page.post({ what: 'status' })
  await page.tick(0)
  assert.ok(page.shows('修登录') && !page.shows('没读到') && !page.shows('连不上'), page.text())
})
