/** What a row of the team's list says besides its title: in full for whoever points at it, why it was found, what was written and not sent, and that something is new. */
import { afterEach, assert, test } from 'orca/testing'
import { ann, bob, cat, colleague, joined, NOON, open, opening, own, ownList, sample, session, teamView, type Page } from './kit'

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
  assert.equal(row().querySelector('.u-tag')?.textContent, '停着')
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

// Guards the new looks of beta.5: the rows of before said so with the words, and who had left some unsent had to open one session after the other to find them.
test('a session in whose box something was written and not sent says so on its row, in both lists; not the words, and not any more once they are sent or taken out', async () => {
  const marked = () => [...page.root.querySelectorAll<HTMLElement>('.left [data-key]')].filter((one) => one.querySelector('.u-draft')?.textContent === '草稿').map((one) => one.dataset.key)
  const team = opening(joined, teamView({ sessions: [session(), session({ id: 's2' }), session({ id: 's3' })] }))
  page = await open({ answers: sample({ 'panel.open': team }), storage: { 'draft s2': { text: '明天接着写' }, 'draft s3': { text: '  ' } } })
  assert.deepEqual([marked(), page.root.querySelector('.left')!.textContent!.includes('明天接着写')], [['s2'], false])
  await page.click('[data-key="s1"]')
  await page.type('发话', '写了半句')
  assert.deepEqual(marked(), ['s1', 's2'])
  await page.type('发话', '')
  assert.deepEqual(marked(), ['s2'])
  page.close()

  page = await open({ answers: sample({ 'computers.allSessions': ownList([own({ id: 'a', title: '写了一半的', onlyOn: 'h1', ownId: 'here a', here: true, composer: { kind: 'own' } }), own({ id: 'b' })]) }), storage: { panel: { tab: 'mine' } } })
  await page.click('写了一半的')
  await page.type('发话', '自己的也一样')
  const halfWritten = [...page.root.querySelectorAll<HTMLElement>('.left [data-key]')].find((one) => one.textContent!.includes('写了一半的'))!
  assert.deepEqual(marked(), [halfWritten.dataset.key])
})

// The owner chose this look (87): how each one is stands on a line of its own, also of one that rests.
test('87 号：in 团队 each row says how it is in a tag under it, and who may only read it says so beside that; of an agent of which nobody can tell, nothing is said', async () => {
  const away = { state: 'closed' as const, lastState: 'working' as const }
  const all = [
    session({ id: 'runs', state: 'working', doing: { name: 'Bash', about: 'npm test' } }), session({ id: 'asks', state: 'waiting', doing: { name: 'AskUserQuestion', about: '' } }), session({ id: 'closed', state: 'closed' }),
    session({ id: 'away', ...away, canEdit: false }), session({ id: 'gone', state: 'closed', disconnected: true }),
    session({ id: 'codex', agent: { kind: 'codex', name: 'Codex' }, state: 'unknown' }), session({ id: 'gemini', agent: { kind: 'gemini', name: 'Gemini' }, state: 'unknown', canEdit: false }), session({ id: 'open', agent: { kind: 'gemini', name: 'Gemini' } })
  ]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: all, active: all.slice(0, 2) })) }) })
  const tags = (key: string) => [...row(key).querySelectorAll('.u-how > .u-tag')].map((one) => one.textContent!.trim())
  assert.deepEqual(Object.fromEntries(all.map(({ id }) => [id, tags(id)])), {
    runs: ['正在运行'], asks: ['AI 在问博'], closed: ['停着'], away: ['电脑没连上', '只能看'], gone: ['电脑没连上'], codex: ['停着'], gemini: ['只能看'], open: ['停着']
  })
  assert.match(row('away').querySelectorAll('.u-tag')[1].getAttribute('title')!, /^博 只让你看。要往里发话，请他在共享设置里选“还能往里发话”。$/)
  assert.deepEqual([row('runs').querySelector('.ava .dot'), row('runs').querySelector('.ava')!.getAttribute('title')], [null, '博'], 'whether they are there, no dot on their picture says')
  assert.ok(all.every(({ id }) => row(id).querySelector(':scope > .more')), 'each has its ⋯')
})

test('88 号：a dot before the title says that something came since this person looked at it; not while it runs or is open, not of their own, nor of what they said themselves, and not once they have looked', async () => {
  const [before, since] = [NOON - 5 * 3_600_000, NOON - 3_600_000]
  const said = (name: string) => ({ preview: { from: 'person' as const, text: `【${name}】好了吗？` } })
  const all = [
    session({ id: 'new' }), session({ id: 'never' }), session({ id: 'same' }), session({ id: 'runs', state: 'working', doing: { name: 'Bash', about: 'npm test' } }), session({ id: 'words', ...said('安') }), session({ id: 'others', ...said('陈') }),
    session({ id: 's9', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own', composer: { kind: 'own' } })
  ]
  const seen = { new: before, same: since, runs: before, words: before, others: before, 'ann/own': before }
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: all })), 'session.get': ({ id }: { id: string }) => all.find((one) => one.id === id) }), storage: { panel: { tab: 'team', seen } } })
  const dotted = () => [...page.root.querySelectorAll<HTMLElement>('.left [data-key]')].filter((one) => one.querySelector('.unseen')).map((one) => one.dataset.key)
  assert.deepEqual(dotted(), ['new', 'others'])
  assert.equal(row('new').querySelector('.unseen')!.nextElementSibling, row('new').querySelector('.t'), 'it stands before the title')
  await page.click('[data-key="new"]')
  assert.deepEqual(dotted(), ['others'])
  await page.key('[data-key="new"]', 'Escape')
  assert.deepEqual(dotted(), ['others'], 'it was looked at')
})

test('88 号：over the list stand the colleagues who are there, six at most; one of them alone is a filter, the same as under 筛选, and off with another press; where nobody else is there, there is nothing', async () => {
  const more = ['丁', '戊', '己', '庚', '辛'].map((name, nth) => colleague({ id: `p${nth}`, name }, { online: true }))
  const asked: object[] = []
  const answers = sample({
    'panel.open': opening(joined, teamView({ people: [colleague(ann, { online: true }), colleague(bob, { online: true }), colleague(cat, { online: false }), ...more, colleague({ id: 'last', name: '壬' }, { online: true })] })),
    'team.view': (input: object) => { asked.push(input); return teamView({ people: [colleague(ann, { online: true }), colleague(bob, { online: true }), ...more, colleague({ id: 'last', name: '壬' }, { online: true })] }) }
  })
  page = await open({ answers, storage: { panel: { tab: 'team' } } })
  const faces = () => [...page.root.querySelectorAll('[aria-label=谁在线] button')].map((one) => `${one.querySelector('.ava')!.textContent!.trim()}${one.getAttribute('aria-pressed') === 'true' ? ' *' : ''}`)
  assert.deepEqual([faces(), page.root.querySelector('[aria-label=谁在线] > span:last-child')?.textContent], [['博', '丁', '戊', '己', '庚', '辛'], '+1'], 'neither themselves nor who is not there')
  assert.equal(page.root.querySelector('[aria-label=谁在线] .ava')!.getAttribute('title'), '博（在线）')
  await page.click('丁，在线。只看他的会话')
  assert.deepEqual([faces()[1], page.find('筛选 1') !== null], ['丁 *', true])
  await page.click('丁，在线。只看他的会话')
  assert.deepEqual([faces()[1], page.find('筛选 1')], ['丁', null])
  await page.click('筛选')
  await page.click('壬')
  assert.deepEqual(faces(), ['博', '丁', '戊', '己', '庚', '壬 *'], 'whoever is chosen is always among them, so that a press takes it off')
  page.close()

  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ people: [colleague(ann, { online: true }), colleague(bob, { online: false }), colleague(cat)] })) }) })
  assert.equal(page.root.querySelector('[aria-label=谁在线]'), null)
})
