/** What has to be there again after the panel was closed is saved a moment after it changed, whatever else goes on in the panel. */
import { afterEach, assert, test } from 'orca/testing'
import { open, sample, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const kept = () => page.storage.panel as { tab?: string; typed?: string } | undefined

test('where one is, is saved half a second after one got there, though the lists are read anew all the while', async () => {
  page = await open({ answers: sample() })
  await page.click('我的')
  // Sessions change four times a second, as they do while agents run: each time the list is read, and the panel changes.
  for (const wait of [250, 200]) {
    await page.tick(wait)
    await page.post({ what: 'sessions', mine: true })
  }
  assert.equal(kept()?.tab, undefined, 'not yet')
  await page.tick(100)
  assert.equal(kept()?.tab, 'mine')
  assert.ok(page.count('computers.allSessions') >= 3, 'and the list was read meanwhile')
})

test('what is typed is saved once the typing has stopped for half a second, not with every key', async () => {
  page = await open({ answers: sample() })
  for (const typed of ['登', '登录', '登录页']) {
    await page.type('搜索', typed)
    await page.tick(300)
  }
  assert.equal(kept(), undefined)
  await page.tick(200)
  assert.equal(kept()?.typed, '登录页')
})
