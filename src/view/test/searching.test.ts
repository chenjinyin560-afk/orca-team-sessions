/** What is asked for and is not here yet: a search that begins by itself, a filter, a second try and a reading anew each say so, and what is on screen says what it answers. */
import { afterEach, assert, test } from 'orca/testing'
import type { Filter } from '../../protocol'
import { fail, held, joined, open, opening, own, sample, session, settle, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const searches = () => page.asked.filter(([name]) => name === 'panel.open').map(([, input]) => (input as { filter: Filter }).filter.search ?? '')
const button = (what: string) => page.find(what) as HTMLButtonElement
/** The rows on screen are said to be those of the question before. */
const isOutdated = () => page.root.querySelector('.outdated') !== null

test('what is typed is searched for a quarter of a second after the last key, once, and the list says for which word it is', async () => {
  page = await open({ answers: sample() })
  for (const typed of ['登', '登录', '登录页']) {
    await page.type('搜索', typed)
    await page.tick(200)
  }
  assert.deepEqual(searches(), [''], 'not while there is typing')
  await page.tick(50)
  assert.deepEqual(searches(), ['', '登录页'])
  assert.ok(page.shows('搜“登录页” 找到 1 个'), page.text())

  await page.type('搜索', '回调')
  assert.ok(page.shows('搜“登录页” 找到 1 个'), 'what is on screen is still what was found for the word before')
  await page.key('搜索')
  assert.ok(page.shows('搜“回调” 找到 1 个'), 'Enter does not wait')
  await page.tick(1_000)
  assert.deepEqual(searches(), ['', '登录页', '回调'], 'and it is not searched for again')
})

test('letters from which a word is being put together are not searched for; the word is', async () => {
  page = await open({ answers: sample() })
  const box = page.find('搜索') as HTMLInputElement
  const { InputEvent, CompositionEvent, Event } = page.root.ownerDocument.defaultView as unknown as { InputEvent: typeof globalThis.InputEvent; CompositionEvent?: typeof globalThis.CompositionEvent; Event: typeof globalThis.Event }
  box.value = 'deng lu'
  box.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
  await page.tick(1_000)
  assert.deepEqual(searches(), [''])
  box.value = '登录'
  box.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }))
  box.dispatchEvent(new (CompositionEvent ?? Event)('compositionend', { bubbles: true }))
  await page.tick(250)
  assert.deepEqual(searches(), ['', '登录'])
})

test('a search that goes on turns in its box, and the box is emptied by a press', async () => {
  const late = held<ReturnType<typeof teamView>>()
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => (filter.search ? late.answer.then((team) => opening(joined, team)) : opening()) }) })
  await page.type('搜索', '登录')
  await page.tick(250)
  assert.ok(page.root.querySelector('.searchbox .spin') && page.shows('正在搜索“登录”……') && isOutdated() && page.shows('修登录'), page.text())
  late.release(teamView())
  await page.tick(0)
  assert.deepEqual([page.root.querySelector('.searchbox .spin'), page.shows('正在搜索'), isOutdated()], [null, false, false])
  await page.click('清空搜索')
  assert.deepEqual([(page.find('搜索') as HTMLInputElement).value, page.find('清空搜索'), page.root.ownerDocument.activeElement === page.find('搜索')], ['', null, true])
  assert.equal(page.shows('找到'), false)
})

test('a filter that is being applied says that it is read, and the rows of before are marked as such until its own are there', async () => {
  const late = held<ReturnType<typeof teamView>>()
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => (filter.ownerId ? late.answer.then((team) => opening(joined, team)) : opening()) }) })
  await page.click('[title="只看 博 的会话"]')
  assert.ok(page.shows('正在读取……') && isOutdated() && page.shows('修登录'), page.text())
  late.release(teamView({ sessions: [session({ id: 'his', title: '博的' })] }))
  await page.tick(0)
  assert.ok(!page.shows('正在读取') && !isOutdated() && page.shows('博的'), page.text())

  // What the panel reads by itself, for a change it hears of, answers the same question: nothing is said of that.
  const again = held<ReturnType<typeof teamView>>()
  page.answers['panel.open'] = again.answer.then((team) => opening(joined, team))
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.ok(!page.shows('正在读取') && !isOutdated())
  again.release(teamView())
})

test('a filter that could not be applied leaves the rows marked as those of before', async () => {
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, filter.ownerId ? fail('unreachable', '连不上服务器') : teamView()) }) })
  await page.click('[title="只看 博 的会话"]')
  assert.ok(isOutdated() && page.shows('会话列表没更新到，点这里重试') && !page.shows('正在读取'), page.text())
})

test('a second try says that it is being tried, and cannot be pressed until there is an answer', async () => {
  const answers = sample({ 'panel.open': opening(joined, fail('failed', '服务器内部出错了')) })
  page = await open({ answers })
  const late = held<ReturnType<typeof opening>>()
  answers['panel.open'] = late.answer
  await page.click('重试')
  assert.equal(button('正在读取…').disabled, true)
  late.release(opening(joined, fail('failed', '服务器内部出错了')))
  await settle()
  assert.equal(button('重试').disabled, false)

  // The same for the small one over a list that is there and could not be brought up to date.
  answers['panel.open'] = opening()
  await page.click('重试')
  answers['panel.open'] = opening(joined, fail('failed', '服务器内部出错了'))
  await page.post({ what: 'sessions', mine: false })
  await page.tick(3_000)
  const later = held<ReturnType<typeof opening>>()
  answers['panel.open'] = later.answer
  await page.click('会话列表没更新到，点这里重试')
  assert.equal(button('会话列表没更新到，正在读取…').disabled, true)
  later.release(opening())
  await settle()
  assert.equal(page.shows('没更新到'), false)
})

test('刷新 reads what is on screen anew and turns until it is there; so does a press on the tab that is on screen already', async () => {
  const answers = sample()
  page = await open({ answers })
  for (const press of ['刷新', '同事的']) {
    const late = held<ReturnType<typeof opening>>()
    answers['panel.open'] = late.answer
    await page.click(press)
    assert.deepEqual([button('刷新').disabled, button('刷新').querySelector('.spin') !== null], [true, true], press)
    late.release(opening())
    await settle()
    assert.deepEqual([button('刷新').disabled, button('刷新').querySelector('.spin')], [false, null])
  }
  await page.click('我的')
  const late = held<ReturnType<typeof own>[]>()
  answers['computers.sessions'] = late.answer
  await page.click('刷新')
  assert.equal(button('刷新').disabled, true)
  late.release([own({ title: '新来的' })])
  await settle()
  assert.ok(!button('刷新').disabled && page.shows('新来的'), page.text())
})
