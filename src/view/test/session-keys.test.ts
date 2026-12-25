/** In an open session without looking for the box or the way back: where the focus is, what is typed anywhere, Escape, the keys that turn pages, and the back button of a mouse. */
import { afterEach, assert, test } from 'orca/testing'
import type { Session } from '../../protocol'
import { ann, joined, open, opening, sample, session, settle, teamView, type Answers, type Page } from './kit'
import { messenger, pageOf, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

async function opened(special: Answers = {}, about: Partial<Session> = {}): Promise<Page> {
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session(about)] })), ...special }) })
  await page.click('[data-key="s1"]')
  return page
}
const box = () => page.find('发话') as HTMLTextAreaElement
const conversation = () => page.root.querySelector<HTMLElement>('.talk .body')!
const focused = () => page.root.ownerDocument.activeElement
const isOpen = () => page.panel.store.get().open !== null
const view = () => page.root.ownerDocument.defaultView as unknown as { Event: typeof Event; MouseEvent: typeof MouseEvent }

test('who opens a session can write into it at once; where nothing can be written, the keys are for the conversation', async () => {
  await opened()
  assert.equal(focused(), box())
  page.close()
  await opened({}, { composer: { kind: 'none', why: 'view' } })
  assert.equal(focused(), conversation())
  assert.deepEqual([conversation().getAttribute('tabindex'), conversation().getAttribute('role')], ['0', 'region'], 'a press on it gives it the focus, and with it the keys that turn pages')
})

test('a session that opens does not take the focus from whoever is writing', async () => {
  page = await open({ answers: sample() })
  page.find('搜索')!.focus()
  page.panel.acts.openSession('s1')
  await settle()
  assert.equal(focused(), page.find('搜索'))
})

test('what is typed while nothing takes words goes into the box, from the conversation and from nowhere; not from another field, and not while a dialog is open', async () => {
  await opened()
  for (const from of ['.talk .body', '.app']) {
    page.root.querySelector<HTMLElement>(from)!.focus()
    await page.key(from, '在')
    assert.equal(focused(), box(), from)
  }
  conversation().focus()
  await page.key('.talk .body', 'PageDown')
  await page.key('.talk .body', ' ')
  assert.equal(focused(), conversation(), 'those turn pages')
  page.find('搜索')!.focus()
  await page.key('搜索', 'a')
  assert.equal(focused(), page.find('搜索'))
  await page.click('接管')
  const before = focused()
  await page.key('.app', 'a')
  assert.equal(focused(), before)
})

test('Escape leaves what one is writing first, and closes the session next; an empty box is nothing to leave', async () => {
  await opened()
  await page.type('发话', '写到一半')
  await page.key('发话', 'Escape')
  assert.deepEqual([isOpen(), focused() === conversation(), box().value], [true, true, '写到一半'])
  await page.key('.talk .body', 'Escape')
  assert.equal(isOpen(), false)
  await page.click('[data-key="s1"]')
  await page.type('发话', '')
  await page.key('发话', 'Escape')
  assert.equal(isOpen(), false)
})

test('PageUp and PageDown turn the pages of the conversation from the box too', async () => {
  await opened()
  const body = conversation()
  Object.defineProperty(body, 'clientHeight', { value: 400, configurable: true })
  body.scrollTop = 1_000
  await page.key('发话', 'PageUp')
  assert.equal(body.scrollTop, 640)
  await page.key('发话', 'PageDown')
  assert.equal(body.scrollTop, 1_000)
})

test('the back button of a mouse goes back to the list, as 返回 does', async () => {
  await opened()
  const release = (button: number) => conversation().dispatchEvent(new (view().MouseEvent)('mouseup', { bubbles: true, cancelable: true, button }))
  release(0)
  await settle()
  assert.equal(isOpen(), true)
  release(3)
  await settle()
  assert.equal(isOpen(), false)
})

test('in the empty box, the up arrow brings back what this person said here before', async () => {
  const worker = messenger()
  await opened({ ...worker.answers, 'session.page': pageOf([turn('c', '别人的'), turn('b', '再跑一遍', { by: ann }), turn('a', '先跑测试', { by: ann })]) })
  await page.type('发话', '看看日志')
  await page.key('发话', 'Enter', { ctrlKey: true })
  const back: string[] = []
  for (let nth = 0; nth < 3; nth++) {
    await page.key('发话', 'ArrowUp')
    back.push(box().value)
  }
  assert.deepEqual(back, ['看看日志', '再跑一遍', '先跑测试'])
  await page.key('发话', 'ArrowDown')
  assert.equal(box().value, '再跑一遍')
})

test('a picture that is pasted, or a file that is dropped anywhere on the session, is said not to be possible, until one types; words that come with a picture are pasted', async () => {
  await opened()
  const give = async (name: string, target: Element, how: 'clipboardData' | 'dataTransfer', types: string[]) => {
    const event = Object.assign(new (view().Event)(name, { bubbles: true, cancelable: true }), { [how]: { types } })
    target.dispatchEvent(event)
    await settle()
    return event.defaultPrevented
  }
  const says = () => page.shows('这里只能发文字，图片和文件发不过去。')
  await give('paste', box(), 'clipboardData', ['text/plain', 'Files'])
  assert.equal(says(), false)
  await give('paste', box(), 'clipboardData', ['Files'])
  assert.equal(says(), true)
  await page.type('发话', '好')
  assert.equal(says(), false)
  assert.deepEqual([await give('dragover', conversation(), 'dataTransfer', ['Files']), says()], [true, false], 'it may be dropped here')
  await give('drop', conversation(), 'dataTransfer', ['Files'])
  assert.equal(says(), true)
  assert.equal(await give('dragover', box(), 'dataTransfer', ['text/plain']), false, 'words are the box’s own')
})

// Guards: one that was drawn anew while it was coming on screen stayed on listening after it was gone, and each press after that failed.
test('whatever one goes through, only the session that is open listens to the page', async () => {
  const both = [session(), session({ id: 's2', title: '只能看的', state: 'working', canEdit: false, role: 'view', composer: { kind: 'none', why: 'view' } })]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: both, active: [both[1]] })), 'workspaces.list': [] }) })
  const document = page.root.ownerDocument
  const [add, remove, heard] = [document.addEventListener.bind(document), document.removeEventListener.bind(document), new Map<unknown, string>()]
  document.addEventListener = (type: string, listener: unknown, how?: unknown) => { heard.set(listener, type); add(type, listener as never, how as never) }
  document.removeEventListener = (type: string, listener: unknown, how?: unknown) => { heard.delete(listener); remove(type, listener as never, how as never) }
  const press = async (what: string) => {
    page.find(what)!.focus()
    await page.click(what)
  }
  await press('[data-key="s1"]')
  /** What nobody but an open session listens for. */
  const ofSessions = () => [...heard.values()].filter((type) => type === 'mouseup' || type === 'focusin').sort()
  assert.deepEqual(ofSessions(), ['focusin', 'mouseup'])
  for (const what of ['[data-key="s2"]', '[data-key="s1"]', '待办', '会话', '接管', '取消', '[data-key="s2"]', '[data-key="s1"]']) {
    await press(what)
    assert.equal(ofSessions().length, what === '待办' ? 0 : 2, what)
  }
  await press('返回')
  assert.deepEqual(ofSessions(), [])
})
