/**
 * Why 飞书, 知识 and 技能 are not among the tabs: the server is from before them, or an administrator has turned them off. Said
 * on top of the settings, and once to whoever is new. Found in a real run of 12-24 with 0.2.0 at the released server: there
 * were two tabs, and nothing said why. What a server says of itself is tested in src/server-blocks.test.ts.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Status } from '../../protocol'
import { admin, joined, open, opening, sample, type Page } from './kit'

let page: Page
let isOpen = false
const close = () => {
  isOpen = false
  assert.deepEqual(page.errors, [])
  page.close()
}
afterEach(close)

const ALL = ['feishu', 'knowledge', 'skills']
const opens = async (status: Status, storage: Record<string, unknown>) => {
  if (isOpen) close()
  page = await open({ answers: sample({ 'panel.open': opening(status), 'team.status': status, 'sessions.list': [] }), storage })
  isOpen = true
}
const settings = (status: Status) => opens(status, { panel: { inSettings: true } })
/** What stands on top of the settings. */
const said = () => [...page.root.querySelectorAll('[role=note]')].map((one) => one.textContent)
const OLD = '团队服务器是旧版，飞书、知识、技能要等它更新才有。'

test('a server from before the pages: the settings begin with that, a member is sent to an administrator, and an administrator gets what is to be run', async () => {
  for (const blocks of [[], ['safety']]) {
    await settings({ ...joined, blocks })
    assert.deepEqual(said(), [`${OLD}请管理员更新。`])
  }
  const top = page.root.querySelector('[role=note]')!
  assert.equal(top.compareDocumentPosition(page.root.querySelector('.u-section')!) & 4, 4, 'it is above all else')

  await settings({ ...admin, blocks: [] })
  assert.deepEqual(said(), [`${OLD}怎么更新`])
  await page.click('.u-side [role=note] .link') // the page under it leads here by the same words
  assert.ok(page.shows('git pull') && page.shows('再运行一次原来那条 docker run') && page.shows('备份') && page.find('复制命令'), page.text())
})

test('what an administrator has turned off is told as that, and never as a server that is old; of what is there nothing is said', async () => {
  await settings({ ...joined, blocks: ['feishu', 'skills'], off: ['knowledge', 'codex'] })
  assert.deepEqual(said(), ['管理员关掉了知识。'])
  await settings({ ...admin, blocks: ['feishu'], off: ['knowledge', 'skills'] })
  await page.click('怎么打开')
  assert.ok(page.shows('docker exec team-sessions node server/switch.mjs on knowledge') && page.shows('switch.mjs on skills') && !page.shows('旧版'), page.text())
  await settings({ ...joined, blocks: ['feishu'], off: ['knowledge'] })
  assert.deepEqual(said(), ['团队服务器是旧版，技能要等它更新才有。请管理员更新。', '管理员关掉了知识。'], 'both at once, each for itself')
  await settings({ ...joined, blocks: ALL })
  assert.deepEqual(said(), [])
})

test('as long as the server has not said what it can do, nobody is told that it is old', async () => {
  await settings(joined)
  assert.deepEqual(said(), [])
  page.answers['team.status'] = { ...joined, blocks: [] }
  await page.post({ what: 'status' })
  assert.deepEqual(said(), [`${OLD}请管理员更新。`])
  page.answers['team.status'] = { ...joined, blocks: ALL }
  await page.post({ what: 'status' })
  assert.deepEqual(said(), [], 'and it goes once it was updated')
})

test('whoever has just joined reads it with the first things to do, and not again once they have put those away', async () => {
  await opens({ ...joined, blocks: [] }, {})
  assert.ok(page.shows('先做一件') && page.shows(`${OLD}请管理员更新。`), page.text())
  await page.click('不用了')
  assert.equal(page.shows('旧版'), false)
  await page.tick(1_000)
  await opens({ ...joined, blocks: [] }, page.storage)
  assert.equal(page.shows('旧版'), false, 'also when the panel is opened again')

  await opens({ ...admin, blocks: [] }, {})
  await page.click('怎么更新')
  assert.deepEqual(said(), [`${OLD}怎么更新`], 'which is in the settings')
  await opens({ ...joined, blocks: ['feishu', 'skills'], off: ['knowledge'] }, {})
  assert.ok(page.shows('先做一件') && !page.shows('关掉了'), 'what is turned off on purpose, nobody who is new has to know')
})
