/** The team's sessions on the left of Orca: the line above their list that offers it, and the switch in the settings. The worker is a stand-in. */
import { afterEach, assert, test } from 'orca/testing'
import { fail, joined, open, opening, sample, type Answers, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const begins = async (answers: Answers) => {
  page = await open({ answers: sample({ 'panel.open': opening(joined), ...answers }), storage: { panel: { tab: 'team' } } })
}
const line = () => page.root.querySelector('[aria-label="在 Orca 左边显示"]')
const buttons = () => [...line()?.querySelectorAll('button') ?? []].map((one) => one.textContent)
const asked = () => page.asked.map(([name]) => name).filter((name) => name.startsWith('orca-side.') && name !== 'orca-side.shown')

const toggle = () => page.root.querySelector('.u-section [aria-label="在 Orca 左边显示同事的会话"][role=switch]')
const isOn = () => toggle()?.getAttribute('aria-checked')
const DECLINED = { state: 'off', isDeclined: true }

test('91 号: one press puts them there; the line says no more than what goes on or is wrong, and is gone once they stand there; what is not known is not offered', async () => {
  await begins({ 'orca-side.shown': { state: 'off' }, 'orca-side.show': { state: 'coming' } })
  assert.deepEqual(buttons(), ['在 Orca 左边显示', ''])
  const [search, first] = ['.searchbox', '.item'].map((one) => page.root.querySelector(one)!)
  assert.deepEqual([search!.compareDocumentPosition(line()!) & 4, line()!.compareDocumentPosition(first!) & 4], [4, 4], 'between the box to search in and the list')
  await page.click('在 Orca 左边显示')
  assert.equal(line()!.textContent, '正在放到 Orca 左边，第一次最多等半分钟…')
  page.answers['orca-side.shown'] = { state: 'on' }
  await page.post({ what: 'page', page: 'orca-side' })
  assert.deepEqual([line(), asked()], [null, ['orca-side.show']])
  page.close()
  await begins({ 'orca-side.shown': fail('failed', '没有这一项') })
  assert.equal(line(), null)
})

test('91 号: the line is closed, and does not come again; the settings have it still', async () => {
  await begins({ 'orca-side.shown': { state: 'off' }, 'orca-side.takeAway': DECLINED, 'orca-side.show': { state: 'coming' } })
  await page.click('不用了')
  assert.deepEqual([line(), asked()], [null, ['orca-side.takeAway']])
  page.answers['orca-side.shown'] = DECLINED
  page.close()
  await begins({ 'orca-side.shown': DECLINED, 'orca-side.show': { state: 'coming' } })
  assert.equal(line(), null, 'nor when the panel is opened anew')
  await page.click('设置')
  assert.equal(isOn(), 'false')
  await page.click('在 Orca 左边显示同事的会话')
  assert.deepEqual([isOn(), asked()], ['true', ['orca-side.show']])
  assert.ok(page.shows('正在放到 Orca 左边'), page.text())
})

test('91 号: turned off in the settings, and what another window did is seen there', async () => {
  await begins({ 'orca-side.shown': { state: 'on' }, 'orca-side.takeAway': fail('failed', 'Orca 没有回话') })
  await page.click('设置')
  assert.equal(isOn(), 'true')
  page.answers['orca-side.shown'] = { state: 'trouble', why: 'Orca 里那台“团队会话”还没去掉', isLeftover: true }
  await page.click('在 Orca 左边显示同事的会话')
  assert.deepEqual([isOn(), line()!.textContent], ['false', 'Orca 里那台“团队会话”还没去掉再试一次'], 'it says what is left, in the list as well')
  page.answers['orca-side.takeAway'] = DECLINED
  await page.click('再试一次')
  assert.deepEqual([isOn(), line(), asked()], ['false', null, ['orca-side.takeAway', 'orca-side.takeAway']], 'to try again is to take away again, not to put there')
  page.answers['orca-side.shown'] = { state: 'on' }
  await page.post({ what: 'page', page: 'orca-side' })
  assert.equal(isOn(), 'true')
})

test('it did not work: why stands there, and it can be pressed again', async () => {
  await begins({ 'orca-side.shown': { state: 'off' }, 'orca-side.show': fail('failed', 'Orca 没有接受') })
  await page.click('在 Orca 左边显示')
  assert.ok(page.shows('没有显示到左边：Orca 没有接受'), page.text())
  assert.deepEqual(buttons(), ['在 Orca 左边显示', ''])
})

test('what became of it while Orca started is there without a press', async () => {
  await begins({ 'orca-side.shown': { state: 'on' } })
  page.answers['orca-side.shown'] = { state: 'trouble', why: '左边的团队会话没有起来：端口打不开' }
  await page.post({ what: 'page', page: 'orca-side' })
  assert.ok(page.shows('端口打不开'), page.text())
  assert.deepEqual(buttons(), ['再试一次', ''])
})

test('91 号: to close what is wrong puts these words away and nothing else: it is still turned on, and another trouble is told', async () => {
  const trouble = { state: 'trouble', why: '左边的团队会话没有起来：端口打不开' }
  await begins({ 'orca-side.shown': trouble, 'orca-side.read': { ...trouble, isRead: true } })
  page.answers['orca-side.shown'] = { ...trouble, isRead: true }
  await page.click('收起')
  assert.deepEqual([line(), asked(), page.last('orca-side.read')], [null, ['orca-side.read'], { why: trouble.why }], 'it is not taken away by that')
  await page.click('设置')
  assert.deepEqual([isOn(), page.shows('端口打不开')], ['true', true], 'why stays to be read where it is turned off')
  page.answers['orca-side.shown'] = { state: 'trouble', why: '左边的团队会话没有起来：Orca 没有回话' }
  await page.post({ what: 'page', page: 'orca-side' })
  assert.equal(line()!.textContent, '左边的团队会话没有起来：Orca 没有回话再试一次')
})
