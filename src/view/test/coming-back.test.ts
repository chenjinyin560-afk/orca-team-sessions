/** Where a reader is in a conversation: older pages are there before they are reached, nothing moves what is read, and who comes back finds the session as they left it, with a line over what is new. */
import { afterEach, assert, test } from 'orca/testing'
import type { Turn } from '../../protocol'
import { ann, fail, held, joined, NOON, open, opening, sample, session, teamView, type Answers, type Page } from './kit'
import { call, calls, messenger, pageOf, text, turn } from './talk'
import { ruler, type Ruler } from './ruler'

let page: Page
let measured: Ruler | null = null
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
  measured?.putAway()
  measured = null
})

const two = () => opening(joined, teamView({ sessions: [session({ id: 's1', title: '会话甲' }), session({ id: 's2', title: '会话乙' })] }))
/** The turns with these numbers, a minute apart, newest first. */
const turns = (from: number, to: number): Turn[] => Array.from({ length: to - from + 1 }, (_, nth) => turn(`t${to - nth}`, `第 ${to - nth} 句`, { at: NOON - (1_000 - (to - nth)) * 60_000 }))
/** A session of so many turns, of which the server gives ten at a time; `before` is the number of a turn. */
const long = (count: () => number) => ({ before }: { before?: number } = {}) => {
  const last = (before ?? count() + 1) - 1
  const first = Math.max(1, last - 9)
  return pageOf(turns(first, last), first > 1 ? first : null)
}
const asked = () => page.asked.filter(([name]) => name === 'session.page').map(([, input]) => (input as { before?: number }).before ?? 'newest')

async function opened(special: Answers = {}, storage: Record<string, unknown> = {}): Promise<Ruler> {
  page = await open({ answers: sample({ 'panel.open': two(), 'session.get': ({ id }: { id: string }) => session({ id }), ...special }), storage })
  measured = ruler(page)
  await page.click('[data-key="s1"]')
  await page.tick(0)
  return measured
}
/** The words under the line over what is new; null when there is none. */
const isNew = () => {
  const line = page.root.querySelector('.newline')
  return line && (line.nextElementSibling?.querySelector('.words') ?? line.nextElementSibling)?.textContent
}

test('the page before is read when its reader comes near the top, and what they read stays where it is; at the end, nothing is read that nobody looks for', async () => {
  const at = await opened({ 'session.page': long(() => 45) })
  assert.deepEqual([asked(), at.top], [['newest'], at.end], 'opened at its end, and that fills what is seen')
  at.seen = 200
  await at.scroll(700)
  assert.deepEqual(asked(), ['newest'], 'not near enough')
  await at.scroll(590)
  assert.deepEqual([asked(), at.atEdge()], [['newest', 36], ['第 41 句', 58]], 'what was at the upper edge is there still')
  await at.scroll(50)
  assert.deepEqual([asked().slice(2), at.atEdge()], [[26], ['第 26 句', 18]])
})

test('what was read at first and does not fill what is seen is filled up, and pages that hold nearly nothing are not read without end', async () => {
  const at = await opened({ 'session.page': long(() => 200) })
  at.seen = 2_500
  await at.resized()
  assert.deepEqual([asked(), at.top], [['newest', 191, 181], at.end], 'as much as fills it, and the end stays in sight')
  at.turn = 1
  await at.resized()
  assert.deepEqual(asked().slice(3), [171, 161], 'no more than four in a row')
  await page.click('更早的对话')
  assert.deepEqual(asked().slice(5), [151, 141, 131, 121, 111], 'who asks for more gets that, and as many again')
})

test('when the panel is made narrower, who is at the end stays there, and who reads back keeps what is before them', async () => {
  const at = await opened({ 'session.page': pageOf(turns(1, 10)) })
  at.turn = 250
  await at.resized()
  assert.deepEqual([at.top, page.find('回到最新')], [at.end, null], 'nothing says that there is something further down')
  at.turn = 100
  await at.resized()
  await at.scroll(350)
  assert.deepEqual(at.atEdge(), ['第 4 句', 50])
  at.turn = 200
  await at.resized()
  assert.deepEqual(at.atEdge(), ['第 4 句', 100], 'the same half of it is seen')
  assert.ok(page.find('回到最新'))
})

test('a session one comes back to is as it was left: where one read, what was unfolded, and the older pages; it is not read anew under one’s eyes', async () => {
  const at = await opened({ 'session.page': ({ id, before }: { id: string; before?: number }) => (id === 's2' ? pageOf([turn('x', '乙的话')]) : long(() => 45)({ before })) })
  await at.scroll(150)
  const [edge, count] = [at.atEdge(), asked().length]
  await page.click('[data-key="s2"]')
  assert.ok(page.shows('乙的话') && !page.shows('第 30 句'))
  await page.click('[data-key="s1"]')
  assert.deepEqual([at.atEdge(), page.shows('正在读取……')], [edge, false])
  assert.equal(asked().length, count + 1, 'only the other one was asked for')
  assert.ok(page.find('回到最新') && !page.shows('有新内容'), page.text())
  await page.click('[data-key="s1"]')
  assert.deepEqual([asked().length, at.atEdge()], [count + 1, edge], 'a press on the session that is open does nothing')
})

test('what was unfolded is unfolded when one comes back', async () => {
  const steps = [calls(call('Bash', 'npm test', '全部通过')), text('好了')]
  await opened({ 'session.page': ({ id }: { id: string }) => pageOf([turn('a', id === 's1' ? '跑测试' : '别的', { steps: id === 's1' ? steps : [] })]) })
  await page.click('运行 1 条命令')
  await page.click('Bash')
  assert.ok(page.shows('全部通过'))
  await page.click('[data-key="s2"]')
  await page.click('[data-key="s1"]')
  assert.ok(page.shows('全部通过'), page.text())
})

test('who comes back in the middle hears that more was said since, and gets to it under a line', async () => {
  let count = 20
  let updatedAt = NOON - 60_000
  const at = await opened({ 'session.page': long(() => count), 'session.get': ({ id }: { id: string }) => session({ id, updatedAt }) })
  await at.scroll(100)
  const [, below] = at.atEdge()
  await page.click('[data-key="s2"]')
  count = 23
  updatedAt = NOON
  await page.click('[data-key="s1"]')
  assert.deepEqual([at.atEdge()[1], page.shows('第 23 句'), isNew()], [below, false, null], 'nothing moved')
  await page.click('有新内容，回到最新')
  assert.deepEqual([isNew(), at.top], ['第 21 句', at.end])
  await page.type('发话', '看')
  assert.equal(isNew(), null, 'who writes has read it')
})

test('at the end of a session, a line stands over what came while one was elsewhere, one’s own words excepted; not over what one saw coming', async () => {
  let said = [turn('a', '第一句', { at: NOON - 5_000 })]
  await opened({ 'session.page': () => pageOf(said) })
  said = [turn('b', '看着来的', { at: NOON - 4_000 }), ...said]
  await page.post({ what: 'items', sessionId: 's1' })
  assert.deepEqual([page.shows('看着来的'), isNew()], [true, null])
  await page.click('← 返回')
  await page.click('[data-key="s1"]')
  assert.equal(isNew(), null, 'nothing is new')

  await page.click('← 返回')
  said = [turn('d', '新来的', { at: NOON - 2_000 }), turn('c', '我说的', { at: NOON - 3_000, by: ann, steps: [text('答我的', { at: NOON - 2_500 })] }), ...said]
  await page.click('[data-key="s1"]')
  assert.equal(isNew(), '答我的')
})

test('what comes in while the panel is out of sight is new to who comes back to it, though the session was open all the while', async () => {
  let said = [turn('a', '第一句', { at: NOON - 5_000 })]
  await opened({ 'session.page': () => pageOf(said) })
  const document = page.root.ownerDocument
  const be = async (hidden: boolean) => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
    document.dispatchEvent(new (document.defaultView as unknown as { Event: typeof Event }).Event('visibilitychange'))
    await page.tick(0)
  }
  await be(true)
  await be(false)
  assert.equal(isNew(), null)
  await be(true)
  said = [turn('b', '没人看着时来的', { at: NOON - 4_000 }), ...said]
  await page.post({ what: 'items', sessionId: 's1' })
  await be(false)
  assert.equal(isNew(), '没人看着时来的')
})

test('after the panel was closed, a session opens where it was left; from its end, with the line over what is new', async () => {
  let count = 45
  let at = await opened({ 'session.page': long(() => count) })
  /** Closes the panel and opens the session in a new one. */
  const again = async (): Promise<void> => {
    // A page gets its sizes here only once it is there: so the session is opened by hand, and not with the panel.
    const storage = { panel: { ...page.storage.panel as object, open: null } }
    page.close()
    at.putAway()
    at = await opened({ 'session.page': long(() => count) }, storage)
  }
  await at.scroll(300)
  await at.scroll(100)
  const edge = at.atEdge()
  assert.deepEqual(edge, ['第 26 句', 68])
  await page.tick(2_000)
  await again()
  assert.deepEqual(at.atEdge(), edge, 'it is on the page before the newest')

  await page.click('回到最新')
  await page.click('← 返回')
  await page.tick(600)
  count = 47
  await again()
  assert.deepEqual([isNew(), at.top], ['第 46 句', at.end])
})

test('a message that did not arrive while its author has scrolled up is told on top as well; at the end it is said where it stands', async () => {
  const worker = messenger()
  const at = await opened({ ...worker.answers, 'session.page': long(() => 20) })
  const toasts = () => [...page.root.querySelectorAll('.toast span')].map((toast) => toast.textContent)
  const fails = async (words: string, whileAway: () => Promise<void> = async () => {}) => {
    await page.type('发话', words)
    await page.key('发话', 'Enter', { ctrlKey: true })
    await whileAway()
    await worker.end({ outcome: 'not_sent', why: '那台电脑现在没有连上' })
    await page.post({ what: 'jobs' })
  }
  await fails('在吗')
  assert.deepEqual([toasts(), worker.jobs()[0].read], [[], true])
  await fails('还在吗', () => at.scroll(100))
  assert.deepEqual([toasts(), worker.jobs()[1].read], [['发到「修登录」的那句话没发出去：那台电脑现在没有连上'], undefined])
  assert.equal(page.root.querySelectorAll('.delivery').length, 2, 'and it stands under the conversation')
  await page.click('.toast button')
  await page.post({ what: 'jobs' })
  assert.deepEqual([toasts(), worker.jobs()[1].read, page.root.querySelectorAll('.delivery').length], [[], true, 2])
})

test('when the server is back, the open session is read as it is by then; who reads back only hears that there is more', async () => {
  let online = true
  let count = 5
  let updatedAt = NOON - 60_000
  const at = await opened({ 'team.status': () => ({ ...joined, online }), 'session.page': long(() => count), 'session.get': ({ id }: { id: string }) => session({ id, updatedAt }) })
  const away = async () => {
    online = false
    await page.post({ what: 'status' })
    count++
    updatedAt += 1_000
    online = true
    await page.post({ what: 'status' })
  }
  await away()
  assert.ok(page.shows('第 6 句'), page.text())
  await at.scroll(50)
  await away()
  assert.ok(!page.shows('第 7 句') && page.find('有新内容，回到最新'), page.text())
})

/** Two sessions of a colleague's, of which the first is long, and a server that can be away. */
function longWithServer() {
  const server = { isAway: false }
  const orAway = <I, O>(answer: (input: I) => O) => (input: I) => (server.isAway ? fail('unreachable', '连不上服务器') : answer(input))
  const answers: Answers = {
    'team.status': () => ({ ...joined, online: !server.isAway }), 'session.get': orAway(({ id }: { id: string }) => session({ id })),
    'session.page': orAway(({ id, before }: { id: string; before?: number }) => (id === 's2' ? pageOf([turn('x', '乙的话')]) : long(() => 45)({ before })))
  }
  return { server, answers }
}

// Guards 37b0b745: a colleague's session is not shown before the server has said that one may still see it. Without a network that failed, and whoever tried again was at its end, with their place lost.
for (const [how, again] of [
  ['by the button', () => page.click('重试')],
  ['by itself, once the server is there again', () => page.post({ what: 'status' })]
] as const) {
  test(`a session is opened once more while the server is away: ${how}, it is there as it was left`, async () => {
    const { server, answers } = longWithServer()
    const at = await opened(answers)
    await at.scroll(150)
    const edge = at.atEdge()
    await page.click('[data-key="s2"]')
    server.isAway = true
    await page.post({ what: 'status' })
    await page.click('[data-key="s1"]')
    await page.tick(0)
    assert.ok(page.shows('没读到对话：连不上服务器') && !page.shows(edge[0]!), page.text())
    server.isAway = false
    await again()
    await page.tick(0)
    assert.deepEqual([at.atEdge(), page.shows('没读到对话')], [edge, false])
  })
}

test('the panel is opened again while the server is away: once a session can be read, it is where its reader was', async () => {
  const { server, answers } = longWithServer()
  let at = await opened(answers)
  await at.scroll(150)
  const edge = at.atEdge()
  await page.tick(2_000)
  const storage = { panel: { ...page.storage.panel as object, open: null } }
  page.close()
  at.putAway()
  server.isAway = true
  at = await opened(answers, storage)
  assert.ok(page.shows('没读到对话：连不上服务器'), page.text())
  server.isAway = false
  await page.click('重试')
  await page.tick(0)
  assert.deepEqual(at.atEdge(), edge)
})

// Guards c2ef88e8: what was kept of a colleague's session was on the screen until the server answered, also when they had taken it back meanwhile.
test('a session that was taken back while one was elsewhere: nothing of it is seen again, not even while that is asked', async () => {
  let answer: unknown = session({ id: 's1' })
  await opened({ 'session.page': ({ id }: { id: string }) => pageOf([turn('a', id === 's1' ? '不该再看到的' : '乙的话')]), 'session.get': ({ id }: { id: string }) => (id === 's1' ? answer : session({ id })) })
  assert.ok(page.shows('不该再看到的'))
  await page.click('[data-key="s2"]')
  const asked = held<null>()
  answer = asked.answer
  await page.click('[data-key="s1"]')
  assert.ok(!page.shows('不该再看到的') && page.shows('正在读取'), page.text())
  asked.release(null)
  await page.tick(0)
  assert.ok(!page.shows('不该再看到的') && page.shows('已经看不到了'), page.text())
  assert.equal(page.panel.store.get().open, null)
})
