/**
 * The panel out of sight, while the sidebar shows something else and Orca keeps the page. That Chromium says so of such a
 * page is taken for granted here; whether it does, only a real Orca shows.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Change, Job } from '../../protocol'
import { joined, nobody, NOON, open, opening, own, sample, session, teamView, type Page } from './kit'
import { pageOf, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const CHANGES: Change[] = [{ what: 'sessions', mine: true }, { what: 'items', sessionId: 's1' }, { what: 'jobs' }, { what: 'computers' }, { what: 'agents' }, { what: 'status' }]
/** The team while agents run: the worker tells of everything, every second. */
async function goOnFor(seconds: number): Promise<void> {
  for (let second = 0; second < seconds; second++) {
    for (const change of CHANGES) await page.post(change)
    await page.tick(1_000)
  }
}
/** What is asked for from now on. */
function asking(): () => string[] {
  const from = page.asked.length
  return () => [...new Set(page.asked.slice(from).map(([name]) => name))].sort()
}

/** What stands behind the number at 待办, which is on screen wherever one is; and whether another copy of the plugin is there. */
const COUNTED = ['copies.other', 'cli.drafts.list', 'hands.list', 'sessions.list', 'sessions.waiting']
for (const [name, where, shown] of [
  ['the team’s list and a session', { tab: 'team', open: 's1' }, ['panel.open', 'session.get', 'session.page', 'session.queue']],
  ['one’s own sessions', { tab: 'mine' }, ['computers.allSessions', 'computers.list']],
  ['the settings', { tab: 'team', inSettings: true }, ['computers.list', 'team.rules']]
] as [string, object, string[]][]) {
  test(`${name}: out of sight nothing is read, whatever the worker tells of; in sight again all of it is read at once`, async () => {
    const answers = sample({ 'computers.sessions': [own()], 'session.get': session({ state: 'working' }), 'team.rules': { repositories: [], visibility: 'private', keepDays: 0 } })
    page = await open({ answers, storage: { panel: where } })
    await goOnFor(3)
    await page.putAway(true)
    await page.tick(4_000) // what was put off a moment before is still read
    const meanwhile = asking()
    await goOnFor(20)
    assert.deepEqual(meanwhile(), [])
    const again = asking()
    await page.putAway(false)
    assert.deepEqual(again(), [...new Set([...shown, ...COUNTED, 'panel.open'])].sort(), 'and who one is')
    const later = asking()
    await goOnFor(4)
    assert.ok(shown.every((one) => later().includes(one)), `it does not go on as before: ${later()}`)
  })
}

test('what was said while nobody looked counts as seen only once the panel is in sight again', async () => {
  let said = [turn('t1', '先跑测试')]
  let updatedAt = NOON - 60_000
  const now = () => session({ updatedAt })
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView({ sessions: [now()] })), 'session.get': now, 'session.page': () => pageOf(said) }) })
  await page.click('[data-key="s1"]')
  const known = () => [page.panel.store.get().records.s1.updatedAt, page.panel.store.get().seen.s1]
  assert.deepEqual(known(), [updatedAt, updatedAt])
  // The panel was told of it a moment before, and reads it when nobody looks any more.
  await page.post({ what: 'items', sessionId: 's1' })
  await page.post({ what: 'items', sessionId: 's1' })
  await page.putAway(true)
  said = [turn('t2', '没人看着时说的'), ...said]
  updatedAt = NOON
  await page.tick(60_000)
  assert.deepEqual(known(), [NOON, NOON - 60_000], 'read, and not seen')
  await page.putAway(false)
  assert.deepEqual([page.shows('没人看着时说的'), known()], [true, [NOON, NOON]])
})

const connected = (id: string, title: string): Job => ({ id, about: id, work: { kind: 'connect', title, place: id }, startedAt: 1, endedAt: 2, state: 'done', result: null })
const notices = () => [...page.root.querySelectorAll('.toast .grow')].map((one) => one.textContent)

test('what stands on top has its time in sight, and what ended meanwhile is told when the panel is seen again', async () => {
  let jobs = [connected('a', '开发机')]
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView(), jobs) }) })
  await page.tick(6_000)
  await page.putAway(true)
  jobs = [...jobs, connected('b', '另一台')]
  await page.post({ what: 'jobs' })
  await page.tick(60_000)
  assert.deepEqual([notices(), page.count('jobs.dismiss')], [['「开发机」已连接。'], 0])
  await page.putAway(false)
  assert.deepEqual(notices(), ['「开发机」已连接。', '「另一台」已连接。'])
  await page.tick(2_100)
  assert.deepEqual([notices(), page.last('jobs.dismiss')], [['「另一台」已连接。'], { id: 'a' }], 'the first one had two seconds left')
})

test('of a panel that opens out of sight nothing goes by unread either', async () => {
  page = await open({ isAway: true, answers: sample({ 'panel.open': opening(joined, teamView(), [connected('a', '开发机')]) }) })
  await page.tick(60_000)
  assert.deepEqual([notices(), page.count('jobs.dismiss')], [['「开发机」已连接。'], 0])
  await page.putAway(false)
  await page.tick(8_100)
  assert.deepEqual(notices(), [])
})

test('who was removed from the team meanwhile sees nothing of it any more', async () => {
  const answers = sample()
  page = await open({ answers })
  await page.putAway(true)
  answers['panel.open'] = opening({ ...nobody, problem: '你已经被移出这个团队。' }, null)
  await page.post({ what: 'status' })
  await page.putAway(false)
  assert.ok(page.shows('你已经被移出这个团队') && page.find('#join-link') && !page.shows('修登录'), page.text())
})
