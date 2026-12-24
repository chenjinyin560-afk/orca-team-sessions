/**
 * How often the page is drawn: a few times for what somebody does, and then not at all until something happens. Every change
 * of the state is drawn, so those are counted. Behind it stands a panel that was frozen for good once somebody went to an
 * answer from 待办, or opened a defect: what a part does once it is on screen was done again for each drawing that it led to.
 * The worker was asked for the same thing each time, too, so what it is asked for is counted as well.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Status } from '../../protocol'
import type { InboxItem } from '../../session-circle/protocol'
import type { Ready } from '../../hand-to-session'
import { openDefect, openFeishu, openIteration, painted } from '../feishu/project/testing'
import { joined, NOON, open, opening, own, sample, session, settle, type Answers, type Page } from './kit'
import { pageOf, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** More than anything that is pressed here takes, and far less than one that never ends. */
const MOST = 60

/** Counts from now on. @returns how many since it was asked last */
function drawings(): () => number {
  let count = 0
  page.panel.store.watch(() => {
    count++
    if (count > 50 * MOST) throw new Error('The page is drawn without end')
  })
  return () => {
    const so = count
    count = 0
    return so
  }
}
/** What was begun has all the time it needs, but nothing happens, and no time passes for the panel. */
async function resting(): Promise<void> {
  await painted(page)
  for (let turns = 0; turns < 10; turns++) await settle()
}
async function comesToRest(does: () => Promise<unknown>): Promise<void> {
  const [drawn, from] = [drawings(), page.asked.length]
  await does()
  await resting()
  const taken = drawn()
  assert.ok(taken <= MOST, `drawn ${taken} times for one thing that was done`)
  const asked = page.asked.slice(from).map((one) => JSON.stringify(one))
  assert.deepEqual(asked.filter((one, nth) => asked.indexOf(one) !== nth), [], 'the worker was asked for the same thing more than once')
  await resting()
  assert.deepEqual([drawn(), page.asked.length - from], [0, asked.length], 'nothing happened, and it was drawn or asked for all the same')
}

const circled: Status = { ...joined, blocks: ['session-circle'] }
const at = (nr: number) => NOON - (60 - nr) * 60_000
const answered: InboxItem = { id: 1, key: 'k', block: 'session-circle', kind: 'answered', by: null, sessionId: 's1', at: at(50), text: '你问的，「修登录」里的 AI 答完了', quote: '都好了', about: { at: at(20) }, isNews: true }
const answers = (special: Answers = {}): Answers => sample({
  'panel.open': opening(circled), 'team.status': circled, 'session.get': ({ id }: { id: string }) => session({ id }), 'computers.sessions': [own()],
  'session.page': ({ before = 41 }: { before?: number }) => pageOf(Array.from({ length: 10 }, (_, nth) => turn(`t${before - 1 - nth}`, `第 ${before - 1 - nth} 句`, { at: at(before - 1 - nth) })), before > 11 ? before - 10 : null),
  'session-circle.inbox': [answered], 'session-circle.passes': [], 'session-circle.left': [], 'session-circle.away': null,
  'session-circle.about': { wishes: [], isReminded: false, note: null }, 'hands.list': { ready: [], places: {} }, ...special
})

test('whatever is on screen, the page is drawn no more once it is there', async () => {
  for (const panel of [{ tab: 'team' }, { tab: 'team', open: 's1' }, { tab: 'mine' }, { tab: 'mine', inSettings: true }, { page: 'todo' }]) {
    page = await open({ answers: answers(), storage: { panel } })
    await resting()
    const asked = page.asked.map((one) => JSON.stringify(one))
    assert.deepEqual(asked.filter((one, nth) => asked.indexOf(one) !== nth), [], `opened with ${JSON.stringify(panel)}, it asked for the same thing more than once`)
    const drawn = drawings()
    await resting()
    assert.equal(drawn(), 0, `with ${JSON.stringify(panel)}`)
    page.close()
  }
  page = await open({ answers: answers() })
})

test('from 待办 to an answer that is pages back takes a few drawings, and then none', async () => {
  page = await open({ answers: answers() })
  await page.click('待办')
  await page.click('件告诉你一声')
  await comesToRest(() => page.click('.told .item'))
  assert.ok(page.shows('第 20 句'), page.text())
})

test('words that wait in the box, before 我的 was read: it is read for them once', async () => {
  const goes = { to: 'place' as const, place: { agent: { kind: 'claude', name: 'Claude' }, title: '修登录', session: { workspaceId: null, agent: 'claude', sessionId: 'own' } } }
  const ready: Ready = { id: 'r1', about: 'back p1', title: '修登录', words: '接着做', at: NOON, state: 'ready', along: [], goes }
  page = await open({ answers: answers({ 'hands.list': { ready: [ready], places: {} } }) })
  await page.click('待办')
  assert.equal(page.count('computers.allSessions'), 0)
  await comesToRest(() => page.click('去发'))
  assert.equal(page.count('computers.allSessions'), 1)
})

test('one’s own sessions, one of them, and a colleague’s: each takes a few drawings when it is opened, and then none', async () => {
  page = await open({ answers: answers() })
  await comesToRest(() => page.click('[data-key="s1"]'))
  await comesToRest(() => page.click('我的'))
  await comesToRest(() => page.click('我的会话'))
})

test('a defect that is opened, beside its iteration, takes a few drawings, and then none; so does who is told of what changes', async () => {
  page = await openFeishu()
  await comesToRest(() => openIteration(page))
  await comesToRest(() => openDefect(page))
  await comesToRest(() => page.click('告诉谁'))
})
