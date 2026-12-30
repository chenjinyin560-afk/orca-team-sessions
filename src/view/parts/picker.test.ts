/** Choosing one out of many: by its whole name and what tells it from others, with the pointer, with the keys and by what is typed, and why one cannot be chosen. */
import { Window } from '../../../node_modules/happy-dom/lib/index.js'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { h, html, render, useState } from '../lib/preact-htm.mjs'
import { settle } from '../test/kit'
import { Picker, type Options } from './picker'

const SESSIONS: Options[] = [
  { title: '项目甲', options: [{ id: 'a', name: '修复登录页在深色模式下按钮看不清的问题', more: 'Claude · 开着' }, { id: 'b', name: '整理缺陷清单', more: 'Codex · 开着', words: 'laptop' }] },
  { title: '项目乙', options: [{ id: 'c', name: '每晚回归', more: 'Claude', why: '这台电脑没有连上' }] }
]
let root: HTMLElement
let picked: string[]
const globals = globalThis as { document?: Document; window?: unknown }
beforeEach(() => {
  const window = new Window()
  globals.document = window.document as unknown as Document
  document.body.innerHTML = '<div id="root"></div>'
  root = document.getElementById('root')!
  picked = []
})
afterEach(() => render(null, root))

async function draw(more: object = {}, value: string | null = 'b'): Promise<void> {
  const Held = () => {
    const [chosen, choose] = useState(value)
    return html`<${Picker} label="回复会话" value=${chosen} groups=${SESSIONS} hint="选一个会话" pick=${(id: string) => { picked.push(id); choose(id) }} ...${more} />`
  }
  render(h(Held), root)
  await settle()
}
const field = () => root.querySelector<HTMLButtonElement>('.pick')!
const ones = () => [...root.querySelectorAll<HTMLElement>('[role=option]')]
const names = () => ones().map((one) => one.querySelector('.lines2')!.textContent)
const search = () => root.querySelector('input')
const said = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const focused = () => said(document.activeElement)
async function key(name: string): Promise<void> {
  const { KeyboardEvent } = document.defaultView as unknown as { KeyboardEvent: typeof globalThis.KeyboardEvent }
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  await settle()
}
async function press(element: HTMLElement): Promise<void> {
  element.click()
  await settle()
}
async function type(words: string): Promise<void> {
  const { Event } = document.defaultView as unknown as { Event: typeof globalThis.Event }
  search()!.value = words
  search()!.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

test('the field says what is chosen with its whole name, and under it all stand by their groups; the chosen one is marked, and another one is taken with a press', async () => {
  await draw()
  assert.deepEqual([said(field()), field().getAttribute('aria-expanded'), ones().length], ['整理缺陷清单Codex · 开着', 'false', 0])
  await press(field())
  assert.deepEqual([...root.querySelectorAll('.pick-title')].map(said), ['项目甲', '项目乙'])
  assert.deepEqual(names(), ['修复登录页在深色模式下按钮看不清的问题', '整理缺陷清单', '每晚回归'])
  assert.deepEqual(ones().map((one) => one.getAttribute('aria-selected')), ['false', 'true', 'false'])
  await press(ones()[0])
  assert.deepEqual([picked, ones().length, said(field())], [['a'], 0, '修复登录页在深色模式下按钮看不清的问题Claude · 开着'])
})

test('while it is open, the panel is made narrower: it stands at its field again', async () => {
  await draw()
  await press(field())
  const box = root.querySelector<HTMLElement>('.feishu-pop')!
  box.parentElement!.getBoundingClientRect = () => ({ left: 40, right: 240, top: 100, bottom: 134, width: 200, height: 34 }) as DOMRect
  const { Event } = document.defaultView as unknown as { Event: typeof globalThis.Event }
  document.defaultView!.dispatchEvent(new Event('resize'))
  assert.deepEqual([box.style.top, box.style.left], ['140px', '40px'])
})

test('one that cannot be chosen says why, stays where the arrow keys come to it, and is not taken; the one that is chosen already changes nothing', async () => {
  await draw()
  await press(field())
  assert.ok(focused().startsWith('整理缺陷清单'), focused())
  await key('ArrowDown')
  assert.equal(focused(), '每晚回归这台电脑没有连上')
  await press(ones()[2])
  assert.deepEqual([picked, ones().length], [[], 3])
  await key('Home')
  assert.ok(focused().startsWith('修复登录页'))
  await press(ones()[1])
  assert.deepEqual([picked, ones().length], [[], 0])
})

test('typed words find it by its name, its project and what else it is known by; Enter takes the first that can be chosen, and Escape leaves all as it was', async () => {
  await draw({ find: '搜索项目或会话' })
  await press(field())
  assert.equal(document.activeElement === search(), true)
  for (const [words, found] of [['清单', ['整理缺陷清单']], ['项目甲 CODEX', ['整理缺陷清单']], ['laptop', ['整理缺陷清单']], ['没有这个', []]] as const) {
    await type(words)
    assert.deepEqual(names(), [...found])
  }
  assert.ok(said(root).includes('没有找到'))
  await type('claude')
  await key('Enter')
  assert.deepEqual(picked, ['a'])
  await press(field())
  await key('Escape')
  assert.deepEqual([ones().length, picked.length], [0, 1])
})

test('there are many: a search is there without being asked for, and what is not drawn is said and can be found', async () => {
  const many: Options[] = [{ title: '', options: Array.from({ length: 200 }, (_, nth) => ({ id: `${nth}`, name: `会话 ${nth}` })) }]
  await draw({ groups: many }, null)
  assert.equal(said(field()), '选一个会话')
  await press(field())
  assert.deepEqual([ones().length, said(root).includes('还有 140 个，搜名字就能找到')], [60, true])
  await type('会话 199')
  assert.deepEqual(names(), ['会话 199'])
})

test('there is nothing to choose: it says why, and what else can be done is there all the same; that asks what it has to know in the same place', async () => {
  const Fill = ({ back, close }: { back: () => void; close: () => void }) => html`<button onClick=${back}>返回</button><button onClick=${close}>开新会话</button>`
  await draw({ groups: [], none: '正在看你有哪些会话……', last: { name: '新开一个会话', Fill } }, null)
  await press(field())
  assert.ok(said(root).includes('正在看你有哪些会话……'))
  await press(root.querySelector('.pick-last')!)
  assert.deepEqual([focused(), said(root).includes('正在看')], ['返回', false])
  await press([...root.querySelectorAll('button')].find((one) => one.textContent === '返回')!)
  assert.ok(root.querySelector('.pick-last'))
  await press(root.querySelector('.pick-last')!)
  await press([...root.querySelectorAll('button')].find((one) => one.textContent === '开新会话')!)
  assert.equal(root.querySelector('.feishu-pop'), null)
})

test('what is chosen is not among them any more: the field still says what it is', async () => {
  await draw({ now: { name: '别人的会话', more: '不能选了' } }, 'gone')
  assert.equal(said(field()), '别人的会话不能选了')
})
