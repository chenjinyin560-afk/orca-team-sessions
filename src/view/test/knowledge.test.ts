/**
 * 知识 on screen: what a member and an administrator can press, what has to be chosen when two have changed the same, what is said about a
 * night, and what is read before something goes to everybody. The worker is a stand-in.
 *
 * Behind each test stands what it guards: the review of this block by its number (`codex #11`; `last #4` for the last one), or
 * a line of what was to be tested when it was handed over (`handover`).
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Deed, Fields } from '../../knowledge/protocol'
import { admin, fail, joined, NOON, type Page } from './kit'
import { buttonOn, deedsOn, entry, found, known, night, opens, run } from './knowledge-kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const deeds = () => deedsOn(page)
const boxOf = (label: string) => page.root.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)
const button = (words: string) => buttonOn(page, words)

// ----- who may what -----

test('a member looks an entry up and takes it into a session, and has nothing else to press on it; an administrator changes it and takes it back', async () => {
  // Guards: 知识只有一个来源，管理员改字、撤下；其他人查、用到会话里.
  page = await opens(joined, known(), { 'knowledge.entry': fail('refused', '没有') })
  await page.click('全部')
  await page.click('看到 port 5433 already in use')
  assert.ok(button('用到会话里') && !button('更多'), page.text())
  for (const gone of ['记一条', '有用', '不对', '提个改法', '照这条查一遍']) assert.ok(!page.shows(gone), gone)
  page.close()
  page = await opens(admin, known(), { 'knowledge.entry': fail('refused', '没有') })
  await page.click('全部')
  await page.click('看到 port 5433 already in use')
  await page.click('更多')
  assert.ok(page.find('改') && page.find('撤下'), page.text())
})

// ----- before it goes to everybody -----

test('an administrator reads what no program can see before they take anything; a member, who takes nothing, does not', async () => {
  // Guards: what was decided about names (“看一眼有没有人名、客户、地址”).
  page = await opens(admin, known({ proposals: [found(1)] }))
  const words = page.text()
  assert.ok(words.indexOf('看一眼有没有人名、客户、地址') > -1 && words.indexOf('看一眼有没有人名、客户、地址') < words.indexOf('发布 1 处'), words)
  page.close()
  page = await opens(joined, known({ proposals: [found(1)] }))
  assert.ok(!page.shows('看一眼有没有人名'))
})

// ----- two at once -----

/** 安 changes 17, and meanwhile somebody else has: `now` is what it says by then. */
async function changes(mine: Partial<Fields>, now: Partial<Fields>): Promise<void> {
  let isChanged = false
  page = await opens(admin, known(), {
    'knowledge.entry': fail('refused', '没有'), 'knowledge.page': () => known({ entries: [entry(isChanged ? { ...now, rev: 5 } : {})] }),
    'knowledge.do': (deed: Deed) => {
      if (deed.do !== 'edit' || deed.rev === 5) return { undo: null }
      isChanged = true
      return fail('refused', '你写的这会儿，别人也改了“照这个做”。看看他写的，挑一个')
    }
  })
  await page.click('全部')
  await page.click('看到 port 5433 already in use')
  await page.click('更多')
  await page.click('改')
  const LABELS: Partial<Record<keyof Fields, string>> = { when: '什么时候', do: '照这个做', good: '怎样算成了' }
  for (const [name, words] of Object.entries(mine)) await page.type(`[aria-label="${LABELS[name as keyof Fields]}"]`, words)
  await page.click('发布')
}

test('both have changed the same field: both are on screen, nothing can be saved before one is chosen, and mine goes on from there', async () => {
  // Guards: codex #11 (第二次保存盖掉对方刚改的).
  await changes({ do: '乙的办法', good: '乙看到的' }, { do: '甲的办法' })
  assert.ok(page.shows('甲的办法') && boxOf('照这个做')?.value === '乙的办法', page.text())
  assert.equal(button('发布')?.disabled, true)
  await page.click('用我的')
  assert.equal(button('发布')?.disabled, false)
  await page.click('发布')
  const [, second] = deeds() as Extract<Deed, { do: 'edit' }>[]
  assert.deepEqual([second!.rev, second!.fields.do, second!.fields.good], [5, '乙的办法', '乙看到的'])
})

test('theirs is chosen: it stands in the field, and what this person has changed elsewhere stays', async () => {
  // Guards: codex #11.
  await changes({ do: '乙的办法', good: '乙看到的' }, { do: '甲的办法' })
  await page.click('用他的')
  assert.deepEqual([boxOf('照这个做')?.value, boxOf('怎样算成了')?.value, page.find('用他的')], ['甲的办法', '乙看到的', null])
})

test('a field that this person has not touched has what somebody else wrote meanwhile, and is not asked about', async () => {
  // Guards: codex #11.
  await changes({ do: '乙的办法' }, { do: '甲的办法', good: '甲看到的' })
  assert.equal(boxOf('怎样算成了')?.value, '甲看到的')
})

// ----- a night -----

test('nobody has given the server an agent: a member reads who sees to that, and has nothing to press', async () => {
  // Guards: handover (没接 AI 时，普通成员打开知识页).
  page = await opens(joined, known({ night: night({ agent: null }) }))
  assert.ok(page.shows('还没有给团队服务器接上整理用的 AI') && page.shows('等管理员（博）弄好'), page.text())
  assert.deepEqual([page.find('接上 AI'), button('记一条')], [null, undefined])
})

test('the page says of which sessions only the beginning was read, which piece is passed over, and that nothing is to be seen of a run any more', async () => {
  // Guards: codex #13, last #6, last #4.
  page = await opens(joined, known({ night: night({ last: run({ partly: 1, left: 2, unread: [{ title: '读不进去的', why: 'AI 没有从头读它。3 次都没有成，这一段跳过了' }] }) }) }))
  await page.click('每晚整理')
  assert.ok(page.shows('其中 1 个太长，只读了前面一段，下次接着读') && page.shows('还有 2 个下次读') && page.shows('这一段跳过了'), page.text())
  page.close()
  page = await opens(joined, known({ night: night({ last: run({ state: 'failed', why: '没有写出结果', unread: [{ title: '读不进去的', why: '读了，没有整理出来。3 次都没有成，这一段跳过了' }] }) }) }))
  assert.ok(page.shows('没有整理成：没有写出结果') && page.shows('这一段跳过了'), page.text())
  page.close()
  page = await opens(joined, known({ night: night({ last: run({ notOpen: '它读过的会话里，有的已经删掉，或者不再给读' }) }) }))
  await page.click('每晚整理')
  assert.ok(page.shows('有的已经删掉，或者不再给读'))
})

test('while it goes on, those that could not be read are not counted among those that were', async () => {
  // Guards: function review of 知识 #26 (把失败会话算进「读完」).
  page = await opens(joined, known({ night: night({ now: run({ state: 'running', endedAt: null, step: '读会话', progress: { read: 7, unread: 1, all: 10 } }) }) }))
  assert.ok(page.shows('一共 10 个会话，读完 7 个，没读成 1 个'), page.text())
})

test('too little is left for the month: the page says what was spent, and does not say that the whole amount was', async () => {
  // Guards: function review of 知识 #27 (剩不到 0.50 美元就显示已经到上限).
  page = await opens(admin, known({ night: night({ month: { spent: 29.7, isOver: true } }) }))
  assert.ok(page.shows('这个月花了 $29.7，上限是 $30，剩下的不够再整理一次'), page.text())
})

test('an agent that says only at its end what it has used: whoever sets the amount reads that it can be a little more', async () => {
  // Guards: codex #9 (界面说明本地停止的粒度).
  page = await opens(admin, known({ night: night({ agent: { kind: 'codex', name: 'Codex', state: 'ok', unit: 'tokens', isPlan: false, by: { id: 'bob', name: '博' }, at: NOON } }) }))
  await page.click('每晚整理')
  assert.ok(page.shows('可能多花一点') && page.shows('在它的后台也设一个每月上限'), page.text())
})
