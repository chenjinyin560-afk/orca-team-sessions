/** Finding one among many in 我的: the box that narrows the rows, looking through older ones, and which rows there are, in which groups and order. */
import { afterEach, assert, test } from 'orca/testing'
import { NOON, fail, held, listed, longHistory, open, own, ownList, sample, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const [MINUTE, DAY] = [60_000, 86_400_000]
const BOX = '找我的会话'
const mine = async (answers: Answers, storage: Record<string, unknown> = {}) => {
  page = await open({ answers: sample(answers), storage: { panel: { tab: 'mine', ...storage } } })
}
const titles = () => [...page.root.querySelectorAll('.left .item .t')].map((one) => one.textContent)
const heads = () => [...page.root.querySelectorAll('.left .group')].map((head) => head.textContent)
const counted = () => page.root.querySelector('.counted [role=status]')!.textContent
const olderAsked = () => page.count('computers.olderSessions')
const gemini = { kind: 'gemini', name: 'Gemini' }
const few = () => longHistory([
  own({ id: 'a', title: '修登录', project: 'web', updatedAt: NOON - MINUTE }),
  listed({ id: 'b', title: '改支付的 Bug', branch: 'pay-2', project: 'shop', updatedAt: NOON - 2 * MINUTE }),
  listed({ id: 'c', agent: gemini, title: '查图片', project: 'web', updatedAt: NOON - DAY })
])
/** 300 of them, a day apart; every hundredth is about 发票. */
const years = () => longHistory(Array.from({ length: 300 }, (_, at) => listed({ id: `c${at}`, title: at % 100 === 60 ? `发票 ${at}` : `别的 ${at}`, updatedAt: NOON - at * DAY })))

test('the rows are narrowed down a quarter of a second after the last letter, by title, branch, project and agent, every word of it, and it says how many there are', async () => {
  await mine(few())
  assert.deepEqual([titles(), counted()], [['修登录', '改支付的 Bug', '查图片'], '一共 3 个会话'])
  await page.type(BOX, '支')
  await page.tick(200)
  await page.type(BOX, '支付')
  await page.tick(200)
  assert.equal(titles().length, 3, 'not while somebody types')
  await page.tick(50)
  assert.deepEqual([titles(), counted()], [['改支付的 Bug'], '找到 1 个，全都找过了'])
  for (const [words, found] of [['PAY', ['改支付的 Bug']], ['shop bug', ['改支付的 Bug']], ['web', ['修登录', '查图片']], ['gemini', ['查图片']], ['web claude', ['修登录']], ['没有的', []]] as const) {
    await page.type(BOX, words)
    await page.key(BOX, 'Enter')
    assert.deepEqual(titles(), found, `${words}, and Enter does not wait`)
  }
  assert.ok(page.shows('没有找到“没有的”') && page.shows('不找对话里说了什么'), page.text())
  await page.click('.empty .btn')
  assert.deepEqual([titles().length, (page.find(BOX) as HTMLInputElement).value], [3, ''])
})

test('what cannot be shared is said of what is listed alone; and of what was found, how many ran by themselves, which stand open under their own head', async () => {
  const answers = few()
  const all = answers['computers.allSessions'] as ReturnType<typeof ownList>
  await mine({ 'computers.allSessions': { ...all, sessions: [...all.sessions, listed({ id: 'r', title: '看日志', byProgram: true, updatedAt: NOON - 2 * DAY })] } })
  const says = () => [page.shows('Gemini 的会话点开以后在 Orca 里看，还不能共享给同事。'), page.shows('没有“共享”按钮的 Codex 会话，插件没读到。')]
  assert.deepEqual([says(), counted()], [[true, true], '一共 4 个会话'])
  for (const [words, said, count, found] of [['修登录', [false, false], '找到 1 个，全都找过了', []], ['日志', [false, false], '找到 1 个，全都找过了', ['程序自动跑的1 个']], ['图片', [true, false], '找到 1 个，全都找过了', []]] as const) {
    await page.type(BOX, words)
    await page.key(BOX, 'Enter')
    assert.deepEqual([says(), counted(), heads(), titles().length], [said, count, found, 1], words)
  }
})

test('Escape empties the box first, and nothing else is closed by it', async () => {
  await mine(few())
  await page.type(BOX, '支付')
  await page.tick(250)
  await page.key(BOX, 'Escape')
  assert.deepEqual([(page.find(BOX) as HTMLInputElement).value, titles().length], ['', 3])
})

test('it goes on looking through older ones by itself, says how far back it has looked, and stops and goes on when it is told to', async () => {
  await mine(years())
  let release: () => void = () => {}
  const answers = years()
  page.answers['computers.olderSessions'] = (input: unknown) => new Promise((resolve) => { release = () => resolve((answers['computers.olderSessions'] as (input: unknown) => unknown)(input)) })
  await page.type(BOX, '发票')
  await page.tick(250)
  assert.deepEqual([titles(), counted(), olderAsked()], [['发票 60', '发票 160'], '找到 2 个，已经找到 6 月 7 日', 1])
  assert.ok(page.shows('正在读取更早的会话…') && page.find('停'), page.text())
  await page.click('停')
  release()
  await page.tick(1_000)
  assert.deepEqual([olderAsked(), counted(), Boolean(page.find('停'))], [1, '找到 2 个，已经找到 4 月 19 日', false])
  await page.click('接着找')
  for (let batch = 0; batch < 2; batch++) {
    release()
    await page.tick(1_000)
  }
  assert.deepEqual([titles(), counted(), Boolean(page.find('接着找'))], [['发票 60', '发票 160', '发票 260'], '找到 3 个，全都找过了', false])
})

test('words that are found often enough are not looked for all the way back; more of them are, once somebody comes near the end', async () => {
  await mine(years())
  await page.type(BOX, '别的')
  await page.tick(250)
  assert.deepEqual([titles().length, olderAsked(), counted()], [50, 0, '找到 198 个，已经找到 6 月 7 日'])
  for (let nth = 0; nth < 4; nth++) await page.click('显示更多')
  assert.deepEqual([titles().length, olderAsked()], [198 + 49, 1])
})

test('other words while older ones are read are looked for in all that is known and in all that comes', async () => {
  await mine(years())
  const { answer, release } = held<unknown>()
  const answers = years()['computers.olderSessions'] as (input: unknown) => unknown
  page.answers['computers.olderSessions'] = answer
  await page.type(BOX, '没有的')
  await page.tick(250)
  page.answers['computers.olderSessions'] = answers
  await page.type(BOX, '260')
  await page.tick(250)
  assert.equal(olderAsked(), 1, 'one at a time')
  release(answers(page.last('computers.olderSessions')))
  await page.tick(1_000)
  assert.deepEqual([titles(), counted()], [['发票 260'], '找到 1 个，全都找过了'])
})

test('when an older batch cannot be read, the search says why and goes on with 重试', async () => {
  await mine({ ...years(), 'computers.olderSessions': fail('failed', '读不了那个文件夹') })
  await page.type(BOX, '260')
  await page.tick(250)
  assert.ok(page.shows('没读到更早的会话：读不了那个文件夹') && olderAsked() === 1, page.text())
  Object.assign(page.answers, years())
  await page.tick(1_000)
  await page.click('重试')
  await page.tick(1_000)
  assert.deepEqual(titles(), ['发票 260'])
})

test('only some agents’ sessions, only one project’s: each stands under the box when the filters are folded, and is taken off with a press', async () => {
  await mine(few())
  await page.click('筛选')
  await page.click('Gemini')
  assert.deepEqual([titles(), page.find('Gemini')?.getAttribute('aria-pressed')], [['查图片'], 'true'])
  await page.click('Codex')
  assert.deepEqual(titles(), ['改支付的 Bug', '查图片'])
  await page.choose('哪个项目', 'web')
  assert.deepEqual([titles(), counted()], [['查图片'], '找到 1 个，全都找过了'])
  await page.click('收起筛选')
  assert.ok(page.find('Gemini ×') && page.find('Codex ×') && page.find('web ×'), page.text())
  await page.click('Codex ×')
  await page.click('web ×')
  await page.click('Gemini ×')
  assert.equal(titles().length, 3)
})

test('grouped by project or by agent, and by title: chosen once, it is so after a restart as well, and so are the filters and the words', async () => {
  await mine(few())
  assert.deepEqual(heads(), ['今天2', '昨天1'])
  await page.click('筛选')
  await page.choose('怎么分组', 'project')
  assert.deepEqual(heads(), ['web2', 'shop1'])
  await page.choose('怎么分组', 'agent')
  assert.deepEqual(heads(), ['Claude1', 'Codex1', 'Gemini1'])
  await page.choose('怎么分组', 'project')
  await page.choose('怎么排序', 'title')
  assert.deepEqual(titles(), ['查图片', '修登录', '改支付的 Bug'])
  await page.choose('哪个项目', 'web')
  await page.type(BOX, '图')
  await page.tick(1_000)
  const { storage } = page
  page.close()
  page = await open({ answers: sample(few()), storage })
  assert.deepEqual([titles(), (page.find(BOX) as HTMLInputElement).value, Boolean(page.find('web ×'))], [['查图片'], '图', true])
  await page.click('看全部')
  assert.deepEqual([titles(), heads()], [['查图片', '修登录', '改支付的 Bug'], ['web2', 'shop1']], 'how they are put stays')
})

test('a group folds and opens again, which is remembered; of one that is folded no row takes the place of another', async () => {
  const shared = Array.from({ length: 60 }, (_, at) => own({ id: `s${at}`, title: `共享 ${at}`, sharedId: `x${at}`, visibility: 'team' }))
  await mine({ 'computers.allSessions': ownList([...shared, own({ id: 'last', title: '没共享的' })]) })
  assert.deepEqual([heads(), titles().length], [['已经共享60'], 50])
  await page.click('已经共享')
  assert.deepEqual([heads(), titles()], [['已经共享60', '今天1'], ['没共享的']])
  await page.tick(1_000)
  const { storage, answers } = page
  page.close()
  page = await open({ answers, storage })
  assert.deepEqual(titles(), ['没共享的'])
  await page.click('已经共享')
  await page.click('显示更多')
  assert.deepEqual([heads(), titles().length], [['已经共享60', '今天1'], 61])
})

test('after a new word, another filter or another order the list begins at its top; read anew it stays where it is', async () => {
  await mine(few())
  const list = () => page.root.querySelector<HTMLElement>('.left .body')!
  const at = async (change: () => Promise<void>) => {
    list().scrollTop = 300
    await change()
    return list().scrollTop
  }
  assert.equal(await at(() => page.post({ what: 'sessions', mine: true })), 300)
  assert.equal(await at(async () => { await page.type(BOX, 'web'); await page.tick(250) }), 0)
  await page.click('筛选')
  assert.equal(await at(() => page.click('Claude')), 0)
  assert.equal(await at(() => page.choose('怎么分组', 'agent')), 0)
})

test('down from the box leads to the first row, and up from there back into it', async () => {
  await mine(few())
  const focused = () => page.root.ownerDocument.activeElement as HTMLElement
  page.find(BOX)!.focus()
  await page.press('ArrowDown')
  assert.equal(focused().dataset.key, 'ann/a')
  await page.press('ArrowDown')
  assert.equal(focused().dataset.key, 'ann/codex:b')
  await page.press('ArrowUp')
  await page.press('ArrowUp')
  assert.equal(focused().getAttribute('aria-label'), BOX)
})

test('while older ones are looked through, 停 is the same button from batch to batch, so that a press on it is not lost when one comes in', async () => {
  await mine(longHistory(Array.from({ length: 900 }, (_, at) => listed({ id: `c${at}`, title: `别的 ${at}`, updatedAt: NOON - at * MINUTE }))))
  await page.type(BOX, '没有的')
  await page.tick(250)
  const [stop, after] = [page.find('停'), olderAsked()]
  assert.ok(stop)
  let wasThere = true
  page.panel.store.watch(() => { wasThere &&= stop.isConnected })
  await page.tick(180)
  assert.deepEqual([olderAsked() > after, wasThere, page.find('停') === stop], [true, true, true])
  await page.click('停')
  const asked = olderAsked()
  await page.tick(2_000)
  assert.deepEqual([olderAsked() <= asked + 1, Boolean(page.find('接着找'))], [true, true])
})
