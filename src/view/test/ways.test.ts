/** Words that say where something is done lead there, by the name the place has for whoever reads them. */
import { afterEach, assert, test } from 'orca/testing'
import type { Job } from '../../protocol'
import { admin, fail, joined, open, opening, sample, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const noWorkspace = (status = joined, jobs: Job[] = []) => sample({ 'panel.open': opening(status, teamView(), jobs), 'workspaces.list': [], 'team.rules': { repositories: [], visibility: 'private', keepDays: 0 }, 'team.members': [], 'team.log': [] })

test('with no workspace to continue a session in, the words about the computers lead to them, also from a session that lies over the lists', async () => {
  page = await open({ answers: noWorkspace() })
  await page.click('[data-key="s1"]')
  page.root.querySelector('.left')!.getClientRects = () => (page.panel.store.get().open ? [] : [{}]) as unknown as DOMRectList
  await page.click('复制会话')
  assert.ok(page.shows('到“ 设置 → 我的电脑 ”里连接那台电脑'), page.text())
  let shown = ''
  const { Element } = page.root.ownerDocument.defaultView as unknown as { Element: typeof globalThis.Element }
  Element.prototype.scrollIntoView = function () { shown = this.id }
  await page.click('设置 → 我的电脑')
  const { inSettings, dialog, open: opened } = page.panel.store.get()
  assert.deepEqual([inSettings, dialog, opened, shown], [true, null, null, 'settings-computers'])
})

test('what the worker says about it, in a notice, leads there as well; an administrator finds it under the name their settings have', async () => {
  const text = '这个工作区所在的电脑还没有连接，先到“设置和成员 → 我的电脑”里点“连接”'
  page = await open({ answers: noWorkspace(admin, [{ id: 'j', about: 'x', work: { kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w1' }, startedAt: 1, endedAt: 2, state: 'failed', failure: fail('failed', text) }]) })
  const { Element } = page.root.ownerDocument.defaultView as unknown as { Element: typeof globalThis.Element }
  Element.prototype.scrollIntoView = () => {}
  await page.click('设置和成员 → 我的电脑')
  assert.equal(page.panel.store.get().inSettings, true)
})
