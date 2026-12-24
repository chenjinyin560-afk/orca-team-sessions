/** What a row of the team's list says besides its title: in full for whoever points at it, why it was found, what was written and not sent, and that something is new. */
import { afterEach, assert, test } from 'orca/testing'
import { inFull } from '../logic/time'
import { joined, NOON, open, opening, sample, session, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const row = (key = 's1') => page.root.querySelector<HTMLElement>(`.left [data-key="${key}"]`)!
const titles = (key?: string) => [...row(key).querySelectorAll('[title]')].map((one) => one.getAttribute('title'))
const HOUR = 3_600_000

test('every line that may be cut short is there in full for whoever points at it, and “1 小时前” with its day and time', async () => {
  const long = '很长的一句话'.repeat(20)
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session({ preview: { from: 'agent', text: long } }), session({ id: 'lost', lastState: 'working', state: 'closed' })] })) }) })
  assert.equal(inFull(new Date(2026, 11, 2, 5, 4).getTime()), '2026年12月2日 5:04')
  assert.ok(titles().includes(`Claude：${long}`), titles().join('\n'))
  assert.ok(titles().includes(`博 · web · ${inFull(NOON - HOUR)} · 12 条`), titles().join('\n'))
  assert.ok(titles('lost').includes('没连上，最后看到时在运行'))
  const cut = [...page.root.querySelectorAll('.left .item .cut')].filter((one) => !one.getAttribute('title'))
  assert.deepEqual(cut.map((one) => one.outerHTML), [], 'nothing that may be cut is without its words')
})

test('a sign on a row says what it means and what to do about it; only what can be pressed looks as if it could', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session({ canEdit: false }), session({ id: 'w', state: 'waiting', doing: { name: 'Bash', about: 'npm test' } })] })) }) })
  assert.match(row().querySelector('.chip')!.getAttribute('title')!, /^博 只让你看。要往里发话，请他在共享设置里选“.+”。$/)
  assert.match(row('w').querySelector('.chip')!.getAttribute('title')!, /^只有 博 能在自己的电脑上点同意/)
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
  const found = row().querySelector('.lines2')!
  assert.deepEqual([[...found.querySelectorAll('mark')].map((one) => one.textContent), found.getAttribute('title')], [['登录'], passage])
  assert.equal(found.textContent!.indexOf('登录'), 13, 'twelve characters and the sign that more was before them')
})

test('what was written for a session and not sent stands on its row, but not on that of the session one is writing in', async () => {
  page = await open({ answers: sample(), storage: { panel: { tab: 'team', drafts: { s1: '先用分页\n再说缓存' } } } })
  assert.ok(row().textContent!.includes('[草稿] 先用分页'), row().textContent!)
  assert.equal(row().textContent!.includes('通过了'), false, 'in the place of what was said last')
  await page.click('[data-key="s1"]')
  assert.equal(row().textContent!.includes('[草稿]'), false)
})

test('a session has a mark once something was said in it since this person looked at it, also after a restart; none that they never looked at', async () => {
  let at = NOON - HOUR
  let state: 'idle' | 'working' = 'idle'
  const now = () => [session({ updatedAt: at, state }), session({ id: 'other', updatedAt: at })]
  const answers = sample({ 'panel.open': () => opening(joined, teamView({ sessions: now(), active: now().filter((one) => one.state !== 'idle') })), 'session.get': () => now()[0] })
  page = await open({ answers })
  const marked = () => [...page.root.querySelectorAll<HTMLElement>('.left .item.new')].map((one) => one.dataset.key)
  const readAnew = async () => {
    await page.post({ what: 'sessions', mine: false })
    await page.tick(3_000)
  }
  assert.deepEqual(marked(), [])
  await page.click('[data-key="s1"]')
  at += 60_000
  await readAnew()
  await page.click('← 返回')
  assert.deepEqual(marked(), [], 'what came while it was open was seen')

  // Something is said to it and it runs: its row turns, and that is enough until it stops.
  at += 60_000
  state = 'working'
  await readAnew()
  assert.deepEqual(marked(), [])
  state = 'idle'
  await readAnew()
  assert.deepEqual(marked(), ['s1'])
  assert.equal(row().querySelector('.unseen')?.getAttribute('aria-label'), '有新内容')
  await page.tick(500)
  const { storage } = page
  page.close()

  page = await open({ answers, storage })
  assert.deepEqual(marked(), ['s1'])
  await page.click('[data-key="s1"]')
  await page.click('← 返回')
  assert.deepEqual(marked(), [])
})
