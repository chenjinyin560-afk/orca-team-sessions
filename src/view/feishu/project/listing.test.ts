/** The lists of 飞书项目: when Feishu itself is asked for them, and what says how old they are. */
import { afterEach, assert, test } from 'orca/testing'
import type { Page } from '../../test/kit'
import { all, openFeishu } from './testing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** Whether Feishu itself was to be asked, each time that the list was read. */
const wasAsked = (name: 'iterations' | 'defects') => all(page, name).map(({ anew }) => anew === true)

// Guards beta.5: a ticket that was filed a moment ago did not come with 刷新, for a whole minute.
test('42 号：opening 项目 and coming back to it goes by what was read a moment ago; 刷新 asks Feishu for both lists, and so does a press on 飞书 while that is on screen', async () => {
  page = await openFeishu()
  await page.click('机器人')
  await page.click('项目')
  for (const name of ['iterations', 'defects'] as const) assert.ok(wasAsked(name).length > 0 && !wasAsked(name).includes(true), name)
  for (const press of ['刷新', '飞书']) {
    await page.click(press)
    assert.deepEqual([wasAsked('iterations').at(-1), wasAsked('defects').at(-1)], [true, true], press)
  }
})

test('how long ago Feishu was looked at stands over the list, and goes on by itself', async () => {
  page = await openFeishu()
  assert.ok(page.shows('刚刚看过飞书'), page.text())
  await page.tick(3 * 60_000)
  assert.ok(page.shows('3 分钟前看过飞书'), page.text())
})
