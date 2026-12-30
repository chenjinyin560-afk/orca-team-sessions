/** The parts that every page is made of: what can be pressed in them, and that nothing stands there where there is nothing to say. */
import { Window } from '../../../node_modules/happy-dom/lib/index.js'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { html, render, type Child } from '../lib/preact-htm.mjs'
import { Dialog } from '../parts/dialog'
import { settle } from '../test/kit'
import { DetailHead } from './detail'
import { Held, OnOff, SaveBar } from './form'
import { Further, Group, Row } from './list'
import { Nothing, Problem, Waiting } from './states'

let root: HTMLElement
let done: string[]
beforeEach(() => {
  const globals = globalThis as { document?: Document }
  globals.document = new Window().document as unknown as Document
  document.body.innerHTML = '<div id="root"></div>'
  root = document.getElementById('root')!
  done = []
})
afterEach(() => render(null, root))

const did = (what: string) => () => { done.push(what) }
const said = (element: Element | null = root) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)]
async function draw(tree: Child): Promise<void> {
  render(tree, root)
  await settle()
}
async function press(words: string): Promise<void> {
  const button = all('button').find((one) => said(one) === words || one.getAttribute('aria-label') === words)
  if (!button) throw new Error(`no button ${words}: ${said()}`)
  button.click()
  await settle()
}

test('a press on a row opens it, one on its buttons does what these say and does not open it as well', async () => {
  await draw(html`<${Row} id="a" title="修登录" at="3 分钟前" sub="小王 · web" open=${did('open')} acts=${html`<button onClick=${did('again')}>重新发送</button>`} items=${() => [{ label: '复制标题', act: did('copy') }]} />`)
  all('.item')[0].click()
  await press('重新发送')
  await press('更多操作')
  await press('复制标题')
  assert.deepEqual(done, ['open', 'again', 'copy'])
  assert.equal(all('.item')[0].dataset.key, 'a', 'the focus finds it when what it opened is closed')
})

test('where all is well a row has its words and nothing more: no sign, no empty line', async () => {
  await draw(html`<${Row} id="a" title="修登录" open=${did('open')} isLine />`)
  assert.equal(said(), '修登录')
  assert.deepEqual([all('.u-sub').length, all('.u-below').length, all('.u-acts').length, all('.unseen').length, all('button').length], [0, 0, 0, 0, 0])
  await draw(html`<${Row} id="a" title="修登录" open=${did('open')} isNew below="没发出去：连不上飞书" />`)
  assert.deepEqual([all('.unseen')[0].getAttribute('aria-label'), said(all('.u-below')[0])], ['有新的', '没发出去：连不上飞书'])
})

test('the head of a group folds it where it can be folded, and is no button where it cannot', async () => {
  await draw(html`<${Group} title="web" note="work/a" count=${12} isFolded=${true} onToggle=${did('toggle')} /><${Further} count=${7} onPress=${did('further')} />`)
  assert.equal(all('.u-fold')[0].getAttribute('aria-expanded'), 'false')
  await press('webwork/a12')
  await press('再看 7 个')
  assert.deepEqual(done, ['toggle', 'further'])
  await draw(html`<${Group} title="今天" />`)
  assert.deepEqual([all('button').length, said()], [0, '今天'])
})

test('the bar at the end is there once something was changed, says why it cannot be saved, and then that it was', async () => {
  const bar = (more: object) => html`<${SaveBar} isChanged=${false} onCancel=${did('cancel')} onSave=${did('save')} ...${more} />`
  await draw(bar({ times: 0 }))
  assert.deepEqual([said(), all('button').length], ['', 0])
  await draw(bar({ times: 0, isChanged: true, why: '还没选群' }))
  assert.equal(all('button').find((one) => said(one) === '保存')!.hasAttribute('disabled'), true)
  assert.ok(said().startsWith('还没选群'))
  await draw(bar({ times: 0, isChanged: true }))
  await press('保存')
  await press('取消')
  assert.deepEqual(done, ['save', 'cancel'])
  await draw(bar({ times: 1 }))
  await settle()
  assert.equal(said(), '已保存')
})

test('what goes on by itself says in one line what holds; what somebody else has set up is only told', async () => {
  await draw(html`<${Held} label="发进我的会话" on=${true} onChange=${(on: boolean) => done.push(`on ${on}`)} change=${html`<button onClick=${did('change')}>换</button>`}>关于我的缺陷 → 会话「修登录」<//>`)
  await press('发进我的会话')
  await press('换')
  assert.deepEqual(done, ['on false', 'change'])
  await draw(html`<${Held} label="小周的">小周 → 自己的会话<//>`)
  assert.deepEqual([all('button').length, said()], [0, '小周 → 自己的会话'])
})

test('a switch that cannot be used now says why in the place of what it is for', async () => {
  await draw(html`<${OnOff} label="也能动手" about="能改代码" on=${false} why="只有会话的主人能开" onChange=${did('no')} />`)
  assert.equal(said(), '也能动手只有会话的主人能开')
  assert.equal(all('button')[0].hasAttribute('disabled'), true)
})

test('the head of what is open has its way back and its way out, and only what it was given', async () => {
  await draw(html`<${DetailHead} title="修登录" meta="小王 · web" back=${did('back')} close=${did('close')} acts=${html`<button onClick=${did('take')}>接管</button>`} />`)
  await press('返回')
  await press('关闭')
  await press('接管')
  assert.deepEqual([done, all('.u-tag').length], [['back', 'close', 'take'], 0])
})

test('nothing there, being read, and not read are told apart also by whoever cannot see them', async () => {
  await draw(html`<${Nothing} title="还没有会话" act=${html`<button onClick=${did('go')}>去打开一个</button>`}>在 Orca 里开一个，就会出现在这里。<//><${Waiting} what="会话" rows=${3} /><${Problem} what="没读到会话" why="连不上团队服务器"><button onClick=${did('again')}>重新读取</button><//>`)
  await press('去打开一个')
  await press('重新读取')
  assert.deepEqual(done, ['go', 'again'])
  assert.deepEqual([said(all('[role=status]')[0]), said(all('[role=alert]')[0])], ['正在读取会话……', '没读到会话连不上团队服务器重新读取'])
})

test('a drawer is a dialog: it keeps the keyboard, says what it is about, and asks before what was filled in is lost', async () => {
  await draw(html`<${Dialog} isDrawer title="接管" sub="小王的「修登录」" filled=${true} onClose=${did('close')} foot=${html`<button onClick=${did('take')}>接管</button>`}><button>工作区</button><//>`)
  assert.ok(root.querySelector('.u-side [role=dialog][aria-modal=true]') && said().includes('小王的「修登录」'))
  await press('关闭')
  assert.deepEqual(done, [])
  await press('不保存，关掉')
  assert.deepEqual(done, ['close'])
})
