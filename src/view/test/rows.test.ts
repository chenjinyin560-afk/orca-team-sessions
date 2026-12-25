/** What a row of the team's list says besides its title: in full for whoever points at it, why it was found, what was written and not sent, and that something is new. */
import { afterEach, assert, test } from 'orca/testing'
import { joined, open, opening, sample, session, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const row = (key = 's1') => page.root.querySelector<HTMLElement>(`.left [data-key="${key}"]`)!

test('a title that may be cut short is there in full for whoever points at it', async () => {
  const long = '很长的标题'.repeat(20)
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session({ title: long })] })) }) })
  assert.equal(row().querySelector('.t')?.getAttribute('title'), long)
  const cut = [...page.root.querySelectorAll('.left .item .cut')].filter((one) => !one.getAttribute('title'))
  assert.deepEqual(cut.map((one) => one.outerHTML), [], 'nothing that may be cut is without its words')
})

test('a sign on a row says what it means and what to do about it; only what can be pressed looks as if it could', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session(), session({ id: 'w', state: 'waiting', doing: { name: 'Bash', about: 'npm test' } })] })) }) })
  assert.equal(row().querySelector('.u-tag'), null, 'one that only rests has none')
  assert.match(row('w').querySelector('.u-tag')!.getAttribute('title')!, /^只有 博 能在自己的电脑上点同意/)
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../panel.css', import.meta.url), 'utf8')
  assert.match(css, /^\.chip \{[^}]*border: 1px solid transparent/m)
  assert.match(css, /button\.chip \{ border-color: var\(--p-bd\)/)
})

test('a row that was found shows the words it was found by, marked, with a few characters before them; also when the passage is long', async () => {
  const passage = `${'前面说了很多'.repeat(6)}再去改登录的重试，${'后面还有'.repeat(20)}`
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session({ excerpt: passage })] })) }) })
  await page.type('搜索', '登录')
  await page.key('搜索')
  const found = row().querySelector('.u-sub div[title]')!
  assert.deepEqual([[...found.querySelectorAll('mark')].map((one) => one.textContent), found.getAttribute('title')], [['登录'], passage])
  assert.equal(found.textContent!.indexOf('登录'), 13, 'twelve characters and the sign that more was before them')
})
