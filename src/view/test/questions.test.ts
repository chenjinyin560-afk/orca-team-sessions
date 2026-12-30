/** From question to question in a long conversation, by the marks at its edge and by the two buttons of a narrow panel. */
import { afterEach, assert, test } from 'orca/testing'
import type { Turn } from '../../protocol'
import { currentOf, marked, questionsIn, type Question } from '../logic/questions'
import type { Exchange } from '../logic/conversation'
import { NOON, open, sample, settle, type Page } from './kit'
import { ruler, type Ruler } from './ruler'
import { pageOf, text, turn } from './talk'

let page: Page | null = null
let measured: Ruler | null = null
afterEach(() => {
  if (!page) return
  assert.deepEqual(page.errors, [])
  page.close()
  measured?.putAway()
  page = measured = null
})

const question = (nth: number): Question => ({ id: `q${nth}`, at: nth, who: '博', text: `第 ${nth} 问` })
const many = (count: number) => Array.from({ length: count }, (_, nth) => question(nth))

test('what people said is a question, in one line; what a program sent is none', () => {
  const said = (parts: { kind: 'words'; text: string }[] | { kind: 'picture' }[], isMe = false) => ({ kind: 'person' as const, id: 'bob', name: '博', isMe, chip: '', parts, isLong: false })
  const exchange = (id: string, one: Exchange['said']): Exchange => ({ id, at: 1, said: one, process: null, answer: null, after: [] })
  assert.deepEqual(questionsIn([
    exchange('a', said([{ kind: 'words', text: '看这里\n  还有那里' }])), exchange('b', { kind: 'program', title: '自动消息', text: 'x' }), exchange('c', said([{ kind: 'picture' }], true))
  ]).map(({ id, who, text: words }) => [id, who, words]), [['a', '博', '看这里 还有那里'], ['c', '我', '一张图片']])
})

test('of very many questions some have no mark: the first, the last and the current one always have', () => {
  assert.equal(marked(many(20), 3).length, 20)
  for (const current of [0, 1, 57, 98, 99]) {
    const chosen = marked(many(100), current).map(({ at }) => at)
    assert.equal(chosen.length, 20)
    assert.ok([0, current, 99].every((nth) => chosen.includes(nth)), `${current}: ${chosen}`)
    assert.deepEqual(chosen, chosen.toSorted((a, b) => a - b))
  }
  assert.deepEqual([currentOf(many(5), -1), currentOf(many(5), 2.5), currentOf(many(5), Infinity)], [-1, 2, 4])
})

/** Ten questions, a hundred pixels each with their answers. */
const ten = (): Turn[] => Array.from({ length: 10 }, (_, nth) => turn(`t${10 - nth}`, `第 ${10 - nth} 问`, { at: NOON - nth * 60_000, steps: [text('答')] }))

async function opened(turns: Turn[]): Promise<[Page, Ruler]> {
  page = await open({ answers: sample({ 'session.page': pageOf(turns) }) })
  measured = ruler(page)
  await page.click('[data-key="s1"]')
  await page.tick(0)
  return [page, measured]
}

test('one up leads to the beginning of what one reads about, the next one up to the question before; one down to the next', async () => {
  const [on, at] = await opened(ten())
  await at.scroll(450)
  assert.deepEqual(at.atEdge(), ['第 5 问', 50])
  /** The question that stands just below the upper edge now. */
  const top = () => Math.round((at.top + 8) / 100) + 1
  await on.click('上一问')
  assert.deepEqual([top(), at.top], [5, 392])
  await on.click('上一问')
  assert.equal(top(), 4)
  await on.click('下一问')
  assert.equal(top(), 5)
  assert.ok(on.find('回到最新'), 'the reader is not at the end any more, and is not brought there by what comes in')
  at.seen = 50
  await at.scroll(930)
  await on.click('下一问')
  assert.deepEqual([at.top, on.find('回到最新'), (on.find('下一问') as HTMLButtonElement).disabled], [at.end, null, true], 'after the last question there is the end')
})

test('a press on a mark leads to its question; pointed at, it says which one it is; the arrow keys go from mark to mark', async () => {
  const [on, at] = await opened(ten())
  const marks = () => [...on.root.querySelectorAll<HTMLElement>('.questions button')]
  const current = () => marks().findIndex((mark) => mark.getAttribute('aria-current') === 'true') + 1
  assert.deepEqual([marks().length, marks()[1].getAttribute('aria-label')], [10, '博：第 2 问'])
  await at.scroll(250)
  assert.equal(current(), 3)
  assert.deepEqual(marks().map((mark) => mark.getAttribute('tabindex')).filter((one) => one === '0').length, 1, 'Tab reaches one of them')

  marks()[2].focus()
  await settle()
  assert.equal(on.root.querySelector('.questions .preview .anywhere')?.textContent, '第 3 问')
  marks()[2].dispatchEvent(new (on.root.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }))
  await settle()
  assert.equal(on.root.ownerDocument.activeElement, marks()[1])
  marks()[1].click()
  await on.tick(0)
  assert.equal(at.top, 92)
})

test('a conversation with one question has nothing to go to', async () => {
  const [on] = await opened([turn('a', '只有一问')])
  assert.deepEqual([on.find('上一问'), on.root.querySelector('.questions')], [null, null])
})
