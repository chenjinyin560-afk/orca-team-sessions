/** Ctrl+F in an open session: what is counted, going from one to the next, what is folded, and closing it again. */
import { afterEach, assert, test } from 'orca/testing'
import { findIn, sameOrNext, spotOf, stepFrom } from '../logic/find'
import { open, sample, type Answers, type Page } from './kit'
import { call, calls, pageOf, text, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

async function opened(special: Answers = {}): Promise<Page> {
  page = await open({ answers: sample(special) })
  await page.click('[data-key="s1"]')
  return page
}
const find = () => page.key('发话', 'f', { ctrlKey: true })
const bar = () => page.root.querySelector('.findbar')
const says = () => bar()?.querySelector('[role=status]')?.textContent
const focused = () => page.root.ownerDocument.activeElement
const three = pageOf([
  turn('c', '限流又来了'),
  turn('b', '看看限流', { steps: [calls(call('Bash', 'grep 限流 src', '限流.ts\n别的'), call('Read', 'a.ts', '没有')), text('**限**流在 `a.ts`')] }),
  turn('a', '无关的话', { steps: [calls(call('Bash', 'npm test', 'ok')), text('好')] })
])

test('Ctrl+F opens a bar with the focus in it, that counts what is typed and goes from one to the next and back, round the end', async () => {
  await opened({ 'session.page': three })
  await find()
  assert.deepEqual([focused(), says()], [page.find('在对话里找'), ''])
  await page.type('在对话里找', '限流')
  assert.equal(says(), '1/5', 'a word is found also where a part of it is bold, and in the command and the output of a step that was closed')
  const steps: (string | null | undefined)[] = []
  for (const shiftKey of [false, false, false, false, false, true]) {
    page.find('在对话里找')!.dispatchEvent(new (page.root.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, shiftKey }))
    await page.tick(0)
    steps.push(says())
  }
  assert.deepEqual(steps, ['2/5', '3/5', '4/5', '5/5', '1/5', '5/5'])
  await page.click('下一处（Enter）')
  assert.equal(says(), '1/5')
  await page.type('在对话里找', '没有这个词')
  assert.deepEqual([says(), (page.find('下一处（Enter）') as HTMLButtonElement).disabled], ['没有找到', true])
  assert.ok(!page.shows('只找了读出来的部分'), 'all of it was read')
})

test('Escape closes the bar first and gives the focus back; the words are there the next time', async () => {
  await opened({ 'session.page': three })
  page.find('发话')!.focus()
  await find()
  await page.type('在对话里找', '限流')
  await page.key('在对话里找', 'Escape')
  assert.deepEqual([bar(), focused(), page.panel.store.get().open], [null, page.find('发话'), 's1'])
  await find()
  assert.equal((page.find('在对话里找') as HTMLInputElement).value, '限流')
  await page.click('关掉查找')
  assert.equal(bar(), null)
})

test('what is folded opens while something in it is looked for; closed again, only the one that was looked at stays open', async () => {
  const both = pageOf([turn('a', '开始', { steps: [calls(call('Bash', 'npm test', '限流一')), text('中间'), calls(call('Bash', 'npm run lint', '限流二')), text('完了')] })])
  await opened({ 'session.page': both })
  await find()
  await page.type('在对话里找', '限流')
  assert.deepEqual([says(), page.shows('限流一'), page.shows('限流二')], ['1/2', true, true])
  await page.key('在对话里找')
  await page.key('在对话里找', 'Escape')
  assert.deepEqual([page.shows('限流一'), page.shows('限流二')], [false, true], page.text())
})

test('one stays at what one looks at while more is said, and hears that there is more of the conversation than was searched', async () => {
  let said = pageOf([turn('b', '限流二'), turn('a', '限流一')], 7)
  await opened({ 'session.page': () => said })
  await find()
  await page.type('在对话里找', '限流')
  await page.key('在对话里找')
  assert.equal(says(), '2/2')
  assert.ok(page.shows('只找了读出来的部分，往上翻会接着读。'))
  said = pageOf([turn('c', '限流三'), ...said.turns], 7)
  await page.post({ what: 'items', sessionId: 's1' })
  assert.equal(says(), '2/3')
})

test('names, times and buttons are not what was said; a place that is gone leads to the next one', async () => {
  await opened({ 'session.page': pageOf([turn('b', '博说：再来'), turn('a', '来了')]) })
  const body = page.root.querySelector<HTMLElement>('.talk .body')!
  assert.equal(findIn(body, '博').length, 1, 'his name stands over both')
  assert.deepEqual([findIn(body, '  '), findIn(body, '.')], [[], []], 'what is typed is looked for as it is')
  const found = findIn(body, '来')
  assert.deepEqual(found.map(String), ['来', '来'])
  assert.deepEqual([sameOrNext(found, spotOf(found[1])), sameOrNext([found[1]], spotOf(found[0])), sameOrNext([found[0]], spotOf(found[1]))], [1, 0, -1])
  assert.deepEqual([stepFrom(-1, 3, 1), stepFrom(-1, 3, -1), stepFrom(2, 3, 1), stepFrom(0, 3, -1)], [0, 2, 0, 2])
})
