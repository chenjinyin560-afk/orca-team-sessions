/** 我的, when there are many sessions: fifty rows at a time, older ones read as one goes on, and rows that stay where they are meanwhile. */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer } from '../../protocol'
import { NOON, fail, held, listed, longHistory, open, own, ownList, sample, settle, thisComputer, wordsIn, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const MINUTE = 60_000
const of = (count: number, first = 0) => Array.from({ length: count }, (_, at) => listed({ id: `c${first + at}`, title: `第 ${first + at + 1} 个`, updatedAt: NOON - (first + at) * MINUTE }))
const mine = async (answers: Answers, storage: Record<string, unknown> = { tab: 'mine' }) => {
  page = await open({ answers: sample(answers), storage: { panel: storage } })
}
const rows = () => [...page.root.querySelectorAll<HTMLElement>('.left [data-key]')].map((row) => row.dataset.key!.replace('ann/codex:', ''))
const list = () => page.root.querySelector<HTMLElement>('.left .body')!
/** The wheel has gone so far that this many pixels are left under what is seen. */
const scroll = async (left: number) => {
  Object.defineProperties(list(), { scrollHeight: { configurable: true, value: 5_000 }, clientHeight: { configurable: true, value: 800 } })
  list().scrollTop = 4_200 - left
  list().dispatchEvent(new (page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('scroll'))
  await settle()
}
const olderAsked = () => page.asked.filter(([name]) => name === 'computers.olderSessions').map(([, input]) => input)

test('fifty rows are drawn at first; the next fifty come by themselves for who scrolls near the end, and on 显示更多 for who does not', async () => {
  await mine(longHistory(of(120), 120))
  assert.deepEqual([rows().length, rows()[0], rows().at(-1)], [50, 'c0', 'c49'])
  await scroll(2_000)
  assert.equal(rows().length, 50, 'the end is far')
  await scroll(500)
  assert.equal(rows().length, 100)
  await page.click('显示更多')
  assert.deepEqual([rows().length, page.shows('Orca 一次最多列出')], [120, false])
  assert.deepEqual(olderAsked(), [], 'the list had all of these')
})

test('from the last one of the list on, older ones are asked for, fifty at a time, until there are none; that last one has no second row', async () => {
  await mine(longHistory(of(290)), { tab: 'mine', ownShown: 200 })
  assert.deepEqual([rows().length, page.shows('最近的 200 个会话')], [200, true])
  await scroll(500)
  assert.deepEqual(olderAsked(), [{ place: 'local', before: NOON - 199 * MINUTE + 1, limit: 50 }])
  assert.deepEqual([rows().length, rows().at(-1), page.shows('最近的 249 个会话')], [249, 'c248', true])
  await page.tick(200)
  await page.click('显示更多')
  assert.deepEqual(olderAsked().at(-1), { place: 'local', before: NOON - 248 * MINUTE, limit: 50 })
  assert.deepEqual([rows().length, new Set(rows()).size, page.shows('没有更早的了'), page.shows('一共 290 个会话'), Boolean(page.find('显示更多'))], [290, 290, true, true, false])
  await scroll(0)
  assert.equal(olderAsked().length, 2, 'there is nothing more to ask for')
})

test('who has few sessions is told at once that there are no older ones', async () => {
  await mine(longHistory(of(3)))
  assert.deepEqual([rows().length, page.shows('一共 3 个会话'), page.shows('没有更早的了'), olderAsked()], [3, true, true, []])
})

test('while older ones are read it says so; when that did not work, why, and it is tried again on 重试, not by scrolling', async () => {
  const { answer, release } = held<unknown>()
  await mine({ ...longHistory(of(210)), 'computers.olderSessions': answer }, { tab: 'mine', ownShown: 200 })
  await page.click('显示更多')
  assert.ok(page.shows('正在读取更早的会话…') && rows().length === 200, page.text().slice(-200))
  await scroll(0)
  assert.equal(olderAsked().length, 1, 'one at a time')
  release(fail('offline', '那台电脑现在没有连上'))
  await page.tick(0)
  assert.ok(page.shows('没读到更早的会话：那台电脑现在没有连上') && !page.shows('正在读取'), page.text().slice(-200))
  await scroll(0)
  assert.equal(olderAsked().length, 1)
  Object.assign(page.answers, longHistory(of(210)))
  await page.tick(200)
  await page.click('重试')
  assert.deepEqual([rows().length, page.shows('没读到更早')], [210, false])
})

test('where an older program on a computer is why, the words lead to where that is put right', async () => {
  await mine({ ...longHistory(of(210)), 'computers.olderSessions': fail('failed', '这台电脑上的程序是旧版，还不会找更早的会话。到右上角的“设置和成员 → 我的电脑”里点“更新”，再回来看') }, { tab: 'mine', ownShown: 200 })
  await page.click('显示更多')
  await page.click('设置 → 我的电脑')
  assert.equal(page.panel.store.get().inSettings, true)
})

test('an older session that was shared says so at once, though the list that is read anew ends before it', async () => {
  const old = own({ id: 'old', title: '很久以前的', updatedAt: NOON - 400 * MINUTE, state: 'closed' })
  await mine(longHistory([...of(210), old]), { tab: 'mine', ownShown: 200 })
  await page.click('显示更多')
  const button = () => page.root.querySelector('[data-key="ann/old"] .btn')?.textContent
  assert.equal(button(), '共享')
  const work = { kind: 'share', title: old.title, hostId: 'h1', sessionId: 'old', access: { visibility: 'team', role: 'view', grants: [] } }
  page.answers['jobs.list'] = [{ id: 'j', about: 'h1/old', work, startedAt: 1, endedAt: 2, state: 'done', result: { id: 'srv', removed: 0, changed: 0 } }]
  await page.post({ what: 'jobs' })
  await page.tick(200)
  assert.deepEqual([button(), page.root.querySelector('.group')!.textContent], ['共享设置', '已经共享1'])
})

test('read anew, the list keeps the rows that newer sessions have pushed off its end, and those that were read after it; one that was deleted goes', async () => {
  const all = of(230)
  await mine(longHistory(all), { tab: 'mine', ownShown: 200 })
  assert.deepEqual([rows().length, olderAsked()], [200, []], 'nothing older is read for a list that is as it was left')
  await page.click('显示更多')
  assert.equal(rows().length, 230)
  const now = [listed({ id: 'new', title: '刚开的', updatedAt: NOON + 1 }), listed({ id: 'new2', title: '刚开的', updatedAt: NOON }), ...all.filter(({ id }) => id !== 'codex:c5')]
  Object.assign(page.answers, longHistory(now))
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual(rows(), now.map(({ id }) => id.replace('codex:', '')), 'the list ends at c198 now, and c199 is there all the same')
  assert.equal(olderAsked().length, 1, 'and nothing was asked for again')
})

test('grouped by project, the rows of the group below stay while older ones come into the one above', async () => {
  const all = of(70).map((one, at) => ({ ...one, project: at > 4 && at < 10 ? 'api' : 'web' }))
  await mine(longHistory(all, 10), { tab: 'mine', ownView: { words: '', agents: [], project: '', by: 'project', order: 'used' } })
  assert.deepEqual([rows().length, rows().slice(-5), olderAsked().length], [59, ['c5', 'c6', 'c7', 'c8', 'c9'], 1])
})

test('what programs ran is in a line at the end, closed, with what older batches bring as well; older ones are read until there are enough that a person had', async () => {
  const all = of(320).map((one, at) => (at === 3 || (at > 199 && at < 260) ? { ...one, byProgram: true } : one))
  await mine(longHistory(all), { tab: 'mine', ownShown: 199 })
  const runs = () => [...page.root.querySelectorAll('.group')].filter((head) => wordsIn(head).startsWith('程序自动跑的')).map((head) => [wordsIn(head), head.getAttribute('aria-expanded')])
  assert.deepEqual([rows().length, rows().includes('c3'), runs(), page.shows('最近的 200 个会话') && page.shows('1 个是自动跑的')], [199, false, [['程序自动跑的 1 个', 'false']], true])
  await page.click('显示更多')
  await page.tick(1_000)
  assert.deepEqual([olderAsked().length, rows().length, rows()[199], runs()], [2, 238, 'c260', [['程序自动跑的 61 个', 'false']]])

  await page.click('程序自动跑的')
  assert.ok(page.shows('这些是脚本或别的程序用命令跑的（比如 codex exec、claude -p），不是你自己聊的。能打开看，不能共享给同事。'), page.text())
  assert.deepEqual([rows().length, rows()[238], rows().at(-1)], [299, 'c3', 'c259'])
  assert.equal(page.shows('没有“共享”按钮的 Codex 会话'), true, 'that is said of the others')
})

test('there can be more that programs ran than anybody looks through: opened, they come fifty at a time as well, and are open after a restart', async () => {
  const all = of(200).map((one, at) => (at > 9 ? { ...one, byProgram: true } : one))
  await mine(longHistory(all))
  assert.equal(rows().length, 10)
  await page.click('程序自动跑的')
  assert.equal(rows().length, 60)
  await scroll(500)
  assert.equal(rows().length, 110)
  const { folded } = page.panel.store.get()
  page.close()
  await mine(longHistory(all), { tab: 'mine', folded })
  assert.equal(rows().length, 60)
})

test('the number of what ran by itself leads there: opened, in sight and with the keyboard, though older ones still come in before it', async () => {
  await mine(longHistory(of(200).map((one, at) => (at % 2 ? { ...one, byProgram: true } : one))))
  const { Element, document } = page.root.ownerDocument.defaultView as unknown as { Element: typeof globalThis.Element; document: Document }
  const shown: string[] = []
  Element.prototype.scrollIntoView = function (this: Element) { shown.push(wordsIn(this as HTMLElement)) }
  for (const isOpen of ['not open yet', 'open already']) {
    await page.click('100 个是自动跑的')
    const head = document.activeElement as HTMLElement
    assert.deepEqual([wordsIn(head), head.getAttribute('aria-expanded'), rows().length, shown.at(-1)], ['程序自动跑的 100 个', 'true', 100, '程序自动跑的 100 个'], isOpen)
  }
})

test('of a session that Orca alone had listed, an older batch says that the plugin has read it: it keeps its one row and its place, and can be shared from then on', async () => {
  const all = of(260)
  /** As the program has read them: under the time of the file, and with its computer. */
  const read = all.map((one) => ({ ...one, hostId: 'h1', updatedAt: one.updatedAt + 30_000 }))
  await mine({
    ...longHistory(read),
    'computers.allSessions': ownList([...read.slice(0, 100), ...all.slice(100, 200)], { orca: { kind: 'listed', more: true }, allSince: read[99].updatedAt + 1 })
  }, { tab: 'mine', ownShown: 100 })
  assert.deepEqual([rows().length, olderAsked()], [100, []])
  const canShare = (id: string) => page.root.querySelector(`[data-key="ann/codex:${id}"]`)!.textContent!.includes('共享')
  await page.click('显示更多')
  await page.tick(1_000)
  assert.deepEqual([rows().length, page.shows('最近的 200 个会话'), olderAsked().length], [150, true, 2], 'read ahead of the rows that are drawn')
  assert.deepEqual([rows()[120], canShare('c120'), canShare('c149')], ['c120', true, true])
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual([rows().length, canShare('c120')], [150, true], 'read anew, the list of Orca does not take it back')
})

test('an older session that is used again has one row, at the top', async () => {
  const all = of(230)
  await mine(longHistory(all), { tab: 'mine', ownShown: 200 })
  await page.click('显示更多')
  Object.assign(page.answers, longHistory([{ ...all[220], updatedAt: NOON + 1 }, ...all.filter(({ id }) => id !== 'codex:c220')]))
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual([rows()[0], rows().filter((id) => id === 'c220').length, rows().length], ['c220', 1, 230])
})

test('with the pointer over the list no row moves for a list that is read anew', async () => {
  await mine(longHistory(of(4)))
  const { PointerEvent } = page.root.ownerDocument.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  page.root.querySelector('[data-key="ann/codex:c1"]')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  const [a, b, c, d] = of(4)
  Object.assign(page.answers, longHistory([{ ...d, updatedAt: NOON + 1, title: '又说了话' }, a, b, c]))
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual([rows(), page.shows('又说了话')], [['c0', 'c1', 'c2', 'c3'], true])
  page.root.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  await settle()
  assert.deepEqual(rows(), ['c3', 'c0', 'c1', 'c2'])
})

test('where one of the two lists ends before the other, what lies between is asked for, and nothing has two rows', async () => {
  const claudes = Array.from({ length: 3 }, (_, at) => own({ id: `k${at}`, title: `Claude ${at}`, updatedAt: NOON - (at + 1) * 3 * MINUTE }))
  const between = listed({ id: 'between', title: '夹在中间的', updatedAt: NOON - 7 * MINUTE })
  await mine({
    'computers.allSessions': ownList([listed({ id: 'c0', updatedAt: NOON }), claudes[0], listed({ id: 'c1', updatedAt: NOON - 5 * MINUTE }), ...claudes.slice(1)], { orca: { kind: 'listed', more: true }, allSince: NOON - 5 * MINUTE + 1 }),
    'computers.olderSessions': { sessions: [{ ...claudes[1], hostId: null, sharedId: null, project: undefined }, between, claudes[2]], more: false }
  })
  assert.deepEqual(olderAsked(), [{ place: 'local', before: NOON - 5 * MINUTE + 1, limit: 50 }])
  assert.deepEqual(rows(), ['c0', 'ann/k0', 'c1', 'ann/k1', 'between', 'ann/k2'])
  assert.equal(page.root.querySelector('[data-key="ann/k1"] .btn')?.textContent, '共享', 'what the plugin has read of it itself stands')
})

test('while Orca still looks for its sessions, nothing older is asked for: where its list ends is not known yet', async () => {
  await mine({ 'computers.allSessions': ownList([own()], { orca: { kind: 'reading' }, allSince: NOON - 1 }) })
  assert.deepEqual([olderAsked().length, page.shows('没有更早的了')], [0, false])
  Object.assign(page.answers, longHistory(of(45), 40))
  await page.post({ what: 'agents' })
  assert.deepEqual([olderAsked().length, rows().length, page.shows('没有更早的了')], [1, 45, true])
})

test('of another computer, older sessions are asked for by its own name; an answer about the one before changes nothing', async () => {
  const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
  const { answer, release } = held<unknown>()
  await mine({
    'computers.list': [thisComputer, box],
    'computers.allSessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? ownList([listed()], { orca: { kind: 'listed', more: true }, allSince: NOON }) : ownList([own({ hostId, title: '开发机上的' })], { orca: { kind: 'elsewhere' }, allSince: NOON - 1 })),
    'computers.olderSessions': ({ place }: { place: string }) => (place === 'local' ? answer : { sessions: [own({ id: 'o', hostId: 'h2', title: '开发机上更早的', updatedAt: NOON - 90 * 86_400_000 })], more: false })
  })
  await page.click('开发机')
  await page.tick(200)
  release({ sessions: [listed({ id: 'late', title: '来晚的' })], more: false })
  await page.tick(200)
  assert.deepEqual(rows(), ['ann/own', 'ann/o'])
  assert.deepEqual(olderAsked().map((input) => (input as { place: string }).place), ['local', 'ssh:box'])
})

test('older rows are still there after a look at the team, and who left the team keeps none of them', async () => {
  await mine(longHistory(of(230)), { tab: 'mine', ownShown: 200 })
  await page.click('显示更多')
  await page.click('同事的')
  await page.click('我的')
  assert.deepEqual([rows().length, olderAsked().length], [230, 1])
  page.answers['team.status'] = { me: null, server: '', online: false, problem: '', connects: true }
  await page.post({ what: 'status' })
  assert.deepEqual([page.panel.store.get().own.older, page.panel.store.get().mine], [{}, {}])
})

test('while nobody sees the panel no older ones are read, also in the middle of looking through them; in sight again it goes on from there', async () => {
  const all = of(500).map((one, at) => (at === 480 ? { ...one, title: '发票' } : one))
  await mine(longHistory(all), { tab: 'mine', ownView: { words: '发票', agents: [], project: '', by: 'time', order: 'used' } })
  await page.tick(200)
  const before = olderAsked().length
  assert.ok(before > 0 && before < 6, `asked ${before} times`)
  await page.putAway(true)
  await page.tick(5_000)
  assert.ok(olderAsked().length <= before + 1, 'the answer that was on its way')
  await page.putAway(false)
  await page.tick(5_000)
  assert.deepEqual([rows(), page.shows('找到 1 个，全都找过了')], [['c480'], true])
})
