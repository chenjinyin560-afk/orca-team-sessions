/** What has to be there again after the panel was closed is saved a moment after it changed, whatever else goes on in the panel. */
import { afterEach, assert, test } from 'orca/testing'
import type { Filter } from '../../protocol'
import { joined, narrow, NOON, open, opening, own, sample, session, teamView, type Page } from './kit'
import { pageOf, turn } from './talk'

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
  assert.equal(kept()?.tab, 'team', 'not yet')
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
  assert.equal(kept()?.typed, undefined)
  await page.tick(200)
  assert.equal(kept()?.typed, '登录页')
})

const wheel = async (top: number) => {
  const list = page.root.querySelector<HTMLElement>('.left .body')!
  list.scrollTop = top
  list.dispatchEvent(new (page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('scroll'))
  await page.tick(200)
}
const at = () => page.root.querySelector('.left .body')!.scrollTop
const asked = () => (page.last('panel.open') as { filter: Filter }).filter

test('after the panel was closed the list is the one that was left: its words, its filters, how much of it, and where it was scrolled to', async () => {
  const many = Array.from({ length: 80 }, (_, nth) => session({ id: `m${nth}`, title: `第 ${nth + 1} 个` }))
  const answers = sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: many.slice(0, filter.limit) })) })
  page = await open({ answers })
  await page.type('搜索', '回调')
  await page.tick(250)
  await narrow(page, '谁的', '博')
  await page.click('更早的会话')
  await wheel(640)
  await page.tick(500)
  const { storage } = page
  page.close()

  page = await open({ answers, storage })
  assert.deepEqual(asked(), { search: '回调', ownerId: 'bob', limit: 80 })
  assert.deepEqual([(page.find('搜索') as HTMLInputElement).value, page.find('筛选 1') !== null, page.root.querySelectorAll('[data-key]').length, at()], ['回调', true, 80, 640], page.text())
})

test('each screen of the lists’ side has a place of its own to come back to; another question is another list, from its top', async () => {
  page = await open({ answers: sample({ 'computers.sessions': [own()] }) })
  await wheel(300)
  await page.click('我的')
  assert.equal(at(), 0)
  await wheel(120)
  await page.click('团队')
  assert.equal(at(), 300)
  await page.click('我的')
  assert.equal(at(), 120)
  await page.click('团队')
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.equal(at(), 300, 'read anew, the list stays where it is')
  await narrow(page, '谁的', '博')
  assert.equal(at(), 0)
})

test('while an open session goes on, up to where it was read is saved every ten seconds, not with all that is said', async () => {
  let said = 1
  const talk = () => pageOf(Array.from({ length: said }, (_, nth) => turn(`t${said - nth}`, `第 ${said - nth} 句`, { at: NOON + (said - nth) * 1_000 })))
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session({ state: 'working' })] })), 'session.page': talk, 'session.get': session({ state: 'working' }) }) })
  await page.click('[data-key="s1"]')
  const saved = new Set<string>()
  for (; said < 40; said++) {
    await page.post({ what: 'items', sessionId: 's1' })
    await page.tick(1_000)
    saved.add(JSON.stringify(page.storage.panel))
  }
  assert.ok(page.shows('第 39 句'), page.text())
  assert.ok(saved.size <= 6, `${saved.size} times in forty seconds`)
  await page.click('返回')
  await page.tick(500)
  const { marks } = page.storage.panel as { marks: Record<string, { seen: number }> }
  assert.equal(marks.s1.seen, NOON + 39_000, 'and at once when one leaves it')
})
