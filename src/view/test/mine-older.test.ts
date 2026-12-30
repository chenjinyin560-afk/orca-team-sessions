/** 我的, when there are many sessions: older ones are read as somebody asks for them, or looks for one, and what is known already stays meanwhile. */
import { afterEach, assert, test } from 'orca/testing'
import { foundOwn } from '../logic/own-view'
import { fail, held, listed, longHistory, NOON, open, own, ownList, sample, settle, wordsIn, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const [MINUTE, DAY] = [60_000, 86_400_000]
const BOX = '找我的会话'
const [OLDER, FURTHER] = ['更早的会话', '接着往前找']
const of = (count: number, first = 0) => Array.from({ length: count }, (_, at) => listed({ id: `c${first + at}`, title: `第 ${first + at + 1} 个`, updatedAt: NOON - (first + at) * MINUTE }))
const mine = async (answers: Answers, storage: Record<string, unknown> = {}) => {
  page = await open({ answers: sample(answers), storage: { panel: { tab: 'mine', ...storage } } })
}
/** All that the list has, also of what is not in sight. */
const known = () => foundOwn(page.panel.store.get()).map(({ key }) => key.replace('ann/codex:', ''))
const count = () => wordsIn(page.root.querySelector('.left .u-count')!)
const olderAsked = () => page.asked.filter(([name]) => name === 'computers.olderSessions').map(([, input]) => input)
/** 300 of them, a day apart; every hundredth is about 发票. */
const years = () => longHistory(Array.from({ length: 300 }, (_, at) => listed({ id: `c${at}`, title: at % 100 === 60 ? `发票 ${at}` : `别的 ${at}`, updatedAt: NOON - at * DAY })))

test('it says how far back the list goes, and older ones are read when somebody asks for them, fifty at a time, until there are none', async () => {
  await mine(longHistory(of(270)))
  assert.deepEqual([known().length, count(), olderAsked()], [200, '200', []])
  assert.ok(page.shows('列到 12 月 23 日为止。'), page.text().slice(-200))
  await page.click(OLDER)
  assert.deepEqual(olderAsked(), [{ place: 'local', before: NOON - 199 * MINUTE + 1, limit: 50 }])
  assert.deepEqual([known().length, known().at(-1), count()], [249, 'c248', '249'])
  await page.tick(200)
  await page.click(OLDER)
  assert.deepEqual([known().length, new Set(known()).size, page.find(OLDER)], [270, 270, null], 'there is nothing more to ask for')
})

test('those that Orca alone knows of and was still looking for come in between once it is done, as far back as the list goes', async () => {
  const [all, { answer, release }] = [of(270), held<unknown>()]
  const older = longHistory(all)['computers.olderSessions'] as (input: { before: number; limit: number }) => object
  await mine({ ...longHistory(all), 'computers.olderSessions': (input: { before: number; limit: number }) => ({ ...older(input), isPart: true }), 'computers.olderInOrca': answer })
  await page.click(OLDER)
  assert.equal(known().length, 249)
  release([listed({ id: 'wsl', title: '在 WSL 里的', updatedAt: NOON - 220.5 * MINUTE }), listed({ id: 'far', title: '还要早的', updatedAt: NOON - 260.5 * MINUTE })])
  await page.tick(0)
  assert.deepEqual([known().length, known()[221], known().includes('far')], [250, 'wsl', false])
})

test('who has few sessions is asked nothing about older ones', async () => {
  await mine(longHistory(of(3)))
  assert.deepEqual([known().length, page.find(OLDER), olderAsked()], [3, null, []])
})

test('while older ones are read it says so; when that did not work, why, and it is tried again on 重新读取', async () => {
  const { answer, release } = held<unknown>()
  await mine({ ...longHistory(of(210)), 'computers.olderSessions': answer })
  await page.click(OLDER)
  assert.ok(page.shows('正在读取更早的会话') && known().length === 200, page.text().slice(-200))
  release(fail('offline', '那台电脑现在没有连上'))
  await page.tick(0)
  assert.ok(page.shows('更早的会话没读到') && page.shows('那台电脑现在没有连上') && !page.shows('正在读取'), page.text().slice(-200))
  assert.equal(olderAsked().length, 1)
  Object.assign(page.answers, longHistory(of(210)))
  await page.tick(200)
  await page.click('重新读取')
  assert.deepEqual([known().length, page.shows('没读到')], [210, false])
})

test('where an older program on a computer is why, the words lead to where that is put right', async () => {
  await mine({ ...longHistory(of(210)), 'computers.olderSessions': fail('failed', '这台电脑上的程序是旧版，还不会找更早的会话。到右上角的“设置和成员 → 我的电脑”里点“更新”，再回来看') })
  await page.click(OLDER)
  await page.click('设置 → 我的电脑')
  assert.equal(page.panel.store.get().inSettings, true)
})

test('an older session that was shared is so at once, though the list that is read anew ends before it', async () => {
  const old = own({ id: 'old', title: '很久以前的', updatedAt: NOON - 400 * MINUTE, state: 'closed' })
  await mine(longHistory([...of(210), old]))
  await page.click(OLDER)
  const isShared = () => page.panel.store.get().records['ann/old']!.id
  assert.equal(isShared(), null)
  const work = { kind: 'share', title: old.title, hostId: 'h1', sessionId: 'old', access: { visibility: 'team', role: 'view', grants: [] } }
  page.answers['jobs.list'] = [{ id: 'j', about: 'h1/old', work, startedAt: 1, endedAt: 2, state: 'done', result: { id: 'srv', changed: 0 } }]
  await page.post({ what: 'jobs' })
  await page.tick(200)
  assert.equal(isShared(), 'srv')
})

test('read anew, the list keeps the sessions that newer ones have pushed off its end, and those that were read after it; one that was deleted goes, and one that is used again has one place, at the top', async () => {
  const all = of(230)
  await mine(longHistory(all))
  await page.click(OLDER)
  assert.equal(known().length, 230)
  const now = [listed({ id: 'new', title: '刚开的', updatedAt: NOON + 1 }), { ...all[220]!, updatedAt: NOON }, ...all.filter(({ id }) => id !== 'codex:c5' && id !== 'codex:c220')]
  Object.assign(page.answers, longHistory(now))
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual(known(), now.map(({ id }) => id.replace('codex:', '')), 'the list ends before the last of these now, and all are there')
  assert.equal(olderAsked().length, 1, 'and nothing was asked for again')
})

test('what programs ran is not counted among the older ones that are looked for: they are read until there are enough that a person had', async () => {
  const all = of(320).map((one, at) => (at === 3 || (at > 199 && at < 260) ? { ...one, byProgram: true as const } : one))
  await mine(longHistory(all))
  assert.deepEqual([known().length, known().includes('c3')], [199, false])
  await page.click(OLDER)
  await page.tick(1_000)
  assert.deepEqual([olderAsked().length, known().length, known()[199]], [2, 238, 'c260'])
})

test('of a session that Orca alone had listed, an older batch says that the plugin has read it: it keeps its one row and its place, and can be shared from then on', async () => {
  const all = of(260)
  /** As the program has read them: under the time of the file, and with its computer. */
  const read = all.map((one) => ({ ...one, hostId: 'h1', updatedAt: one.updatedAt + 30_000 }))
  await mine({
    ...longHistory(read),
    'computers.allSessions': ownList([...read.slice(0, 100), ...all.slice(100, 200)], { orca: { kind: 'listed', more: true }, allSince: read[99]!.updatedAt + 1 })
  })
  const canShare = (id: string) => page.panel.store.get().records[`ann/codex:${id}`]!.own !== null
  assert.deepEqual([known().length, canShare('c120')], [200, false])
  await page.click(OLDER)
  await page.tick(1_000)
  assert.deepEqual([known()[120], canShare('c120')], ['c120', true])
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual([known()[120], canShare('c120')], ['c120', true], 'read anew, the list of Orca does not take it back')
})

test('where one of the two lists ends before the other, what lies between is asked for, and nothing has two rows', async () => {
  const claudes = Array.from({ length: 3 }, (_, at) => own({ id: `k${at}`, title: `Claude ${at}`, updatedAt: NOON - (at + 1) * 3 * MINUTE }))
  const between = listed({ id: 'between', title: '夹在中间的', updatedAt: NOON - 7 * MINUTE })
  await mine({
    'computers.allSessions': ownList([listed({ id: 'c0', updatedAt: NOON }), claudes[0]!, listed({ id: 'c1', updatedAt: NOON - 5 * MINUTE }), ...claudes.slice(1)], { orca: { kind: 'listed', more: true }, allSince: NOON - 5 * MINUTE + 1 }),
    'computers.olderSessions': { sessions: [{ ...claudes[1], hostId: null, sharedId: null, project: undefined }, between, claudes[2]], more: false }
  })
  assert.deepEqual(olderAsked(), [{ place: 'local', before: NOON - 5 * MINUTE + 1, limit: 50 }])
  assert.deepEqual(known(), ['c0', 'ann/k0', 'c1', 'ann/k1', 'between', 'ann/k2'])
  assert.notEqual(page.panel.store.get().records['ann/k1']!.own, null, 'what the plugin has read of it itself stands')
})

test('while Orca still looks for its sessions, nothing older is asked for: where its list ends is not known yet', async () => {
  await mine({ 'computers.allSessions': ownList([own()], { orca: { kind: 'reading' }, allSince: NOON - 1 }) })
  assert.deepEqual([olderAsked().length, page.find(OLDER)], [0, null])
  Object.assign(page.answers, longHistory(of(45), 40))
  await page.post({ what: 'agents' })
  assert.deepEqual([olderAsked().length, known().length], [1, 45])
})

test('older ones are still there after a look at the team, and who left the team keeps none of them', async () => {
  await mine(longHistory(of(230)))
  await page.click(OLDER)
  await page.click('团队')
  await page.click('我的')
  assert.deepEqual([known().length, olderAsked().length], [230, 1])
  page.answers['team.status'] = { me: null, server: '', online: false, problem: '', connects: true }
  await page.post({ what: 'status' })
  assert.deepEqual([page.panel.store.get().own.older, page.panel.store.get().mine], [{}, {}])
})

// ----- looking for one -----

test('it goes on looking through older ones by itself, says how far back it has looked, and stops and goes on when it is told to', async () => {
  await mine(years())
  let release: () => void = () => {}
  const answers = years()
  page.answers['computers.olderSessions'] = (input: unknown) => new Promise((resolve) => { release = () => resolve((answers['computers.olderSessions'] as (input: unknown) => unknown)(input)) })
  await page.type(BOX, '发票')
  await page.tick(250)
  assert.deepEqual([known(), olderAsked().length], [['c60', 'c160'], 1])
  assert.ok(page.shows('正在找更早的会话，已经找到 6 月 7 日') && page.find('不找了'), page.text())
  await page.click('不找了')
  release()
  await page.tick(1_000)
  assert.deepEqual([olderAsked().length, page.shows('找到 4 月 19 日为止。'), page.find('不找了')], [1, true, null])
  await page.click(FURTHER)
  for (let batch = 0; batch < 2; batch++) {
    release()
    await page.tick(1_000)
  }
  assert.deepEqual([known(), page.find(FURTHER)], [['c60', 'c160', 'c260'], null])
})

test('words that are found often enough are not looked for all the way back; more of them are, once somebody asks for it', async () => {
  await mine(years())
  await page.type(BOX, '别的')
  await page.tick(250)
  assert.deepEqual([known().length, olderAsked().length], [198, 0])
  await page.click(FURTHER)
  assert.deepEqual([known().length, olderAsked().length], [198 + 49, 1])
})

test('other words while older ones are read are looked for in all that is known and in all that comes', async () => {
  await mine(years())
  const { answer, release } = held<unknown>()
  const answers = years()['computers.olderSessions'] as (input: unknown) => unknown
  page.answers['computers.olderSessions'] = answer
  await page.type(BOX, '没有的')
  await page.tick(250)
  assert.equal(page.shows('没有找到'), false, 'it still looks')
  page.answers['computers.olderSessions'] = answers
  await page.type(BOX, '260')
  await page.tick(250)
  assert.equal(olderAsked().length, 1, 'one at a time')
  release(answers(page.last('computers.olderSessions')))
  await page.tick(1_000)
  assert.deepEqual(known(), ['c260'])
})

test('when an older batch cannot be read, the search says why and goes on with 重新读取', async () => {
  await mine({ ...years(), 'computers.olderSessions': fail('failed', '读不了那个文件夹') })
  await page.type(BOX, '260')
  await page.tick(250)
  assert.ok(page.shows('更早的会话没读到') && page.shows('读不了那个文件夹') && olderAsked().length === 1, page.text())
  Object.assign(page.answers, years())
  await page.tick(1_000)
  await page.click('重新读取')
  await page.tick(1_000)
  assert.deepEqual(known(), ['c260'])
})

test('while older ones are looked through, 不找了 is the same button from batch to batch, so that a press on it is not lost when one comes in', async () => {
  await mine(longHistory(Array.from({ length: 900 }, (_, at) => listed({ id: `c${at}`, title: `别的 ${at}`, updatedAt: NOON - at * MINUTE }))))
  await page.type(BOX, '没有的')
  await page.tick(250)
  const [stop, after] = [page.find('不找了'), olderAsked().length]
  assert.ok(stop)
  let wasThere = true
  page.panel.store.watch(() => { wasThere &&= stop.isConnected })
  await page.tick(180)
  assert.deepEqual([olderAsked().length > after, wasThere, page.find('不找了') === stop], [true, true, true])
  await page.click('不找了')
  const asked = olderAsked().length
  await page.tick(2_000)
  assert.deepEqual([olderAsked().length <= asked + 1, Boolean(page.find(FURTHER))], [true, true])
})

test('while nobody sees the panel no older ones are read, also in the middle of looking through them; in sight again it goes on from there', async () => {
  const all = of(500).map((one, at) => (at === 480 ? { ...one, title: '发票' } : one))
  await mine(longHistory(all), { ownView: { words: '发票', open: [], folded: [] } })
  await page.tick(200)
  const before = olderAsked().length
  assert.ok(before > 0 && before < 6, `asked ${before} times`)
  await page.putAway(true)
  await page.tick(5_000)
  assert.ok(olderAsked().length <= before + 1, 'the answer that was on its way')
  await page.putAway(false)
  await page.tick(5_000)
  assert.deepEqual(known(), ['c480'])
})

test('after a new word the list begins at its top; read anew it stays where it is', async () => {
  await mine(longHistory(of(4)))
  const body = () => page.root.querySelector<HTMLElement>('.left .body')!
  const at = async (change: () => Promise<void>) => {
    body().scrollTop = 300
    await change()
    await settle()
    return body().scrollTop
  }
  assert.equal(await at(() => page.post({ what: 'sessions', mine: true })), 300)
  assert.equal(await at(async () => { await page.type(BOX, '第'); await page.tick(250) }), 0)
})
