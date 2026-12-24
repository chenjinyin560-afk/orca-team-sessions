/** The menus on screen: how each is opened, gone through with the keyboard and closed, that it goes on about what it was opened on, and what its entries lead to. */
import { afterEach, assert, test } from 'orca/testing'
import { layOut, type Item } from '../../page'
import { NO_OUTPUT, type Computer, type Member, type Session } from '../../protocol'
import { NOON, admin, ann, bob, cat, colleague, focusElsewhere, joined, nobody, open, opening, own, sample, session, teamView, thisComputer, wordsIn, type Answers, type Page } from './kit'
import { askForMenu, clipboard, entriesIn, lookAway, menuIn, press, rightClick, type, wheel } from './pointing'
import { call, pageOf, talk, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const state = () => page.panel.store.get()
const focused = () => page.root.ownerDocument.activeElement as HTMLElement
const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
const row = (key: string) => page.root.querySelector<HTMLElement>(`.left [data-key="${key}"]`)!
const more = (inside: Element) => inside.querySelector<HTMLButtonElement>('.more')!
const list = (...sessions: Session[]) => ({ 'panel.open': opening(joined, teamView({ sessions })) })
const three = () => list(...['a', 'b', 'c'].map((id) => session({ id, title: `会话 ${id}` })))
const COLLEAGUES = ['复制会话…', '只看 博 的会话', '只看 web 这个项目', '复制标题']

// ----- opening -----

test('a right-click on a row opens its menu and not the session; an entry does what it says and closes the menu', async () => {
  page = await open({ answers: sample(three()) })
  assert.equal(await rightClick(page, row('b')), true)
  assert.deepEqual([entriesIn(page), state().open, menuIn(page)?.getAttribute('aria-label')], [COLLEAGUES, null, '会话 b'])
  assert.deepEqual([...menuIn(page)!.children].map((one) => one.getAttribute('role')), ['menuitem', 'separator', 'menuitem', 'menuitem', 'separator', 'menuitem'])
  assert.deepEqual([row('a').dataset.menu, row('b').dataset.menu], [undefined, 'open'], 'the row it is about looks as if it were pointed at')
  await page.click('只看 博 的会话')
  assert.deepEqual([state().narrowing, state().open, Boolean(menuIn(page)), row('b').dataset.menu], [{ ownerId: 'bob' }, null, false, undefined])
})

test('there is one menu at a time: a right-click elsewhere closes the first and opens the other', async () => {
  page = await open({ answers: sample(three()) })
  await rightClick(page, row('a'))
  await rightClick(page, row('c'))
  assert.deepEqual([page.root.querySelectorAll('[role=menu]').length, menuIn(page)?.getAttribute('aria-label')], [1, '会话 c'])
})

test('the ⋯ of a row opens the same menu and not the session, stands under the button, and closes the menu when it is pressed again', async () => {
  page = await open({ answers: sample({ ...three(), 'computers.sessions': [own()] }) })
  const dots = more(row('a'))
  assert.deepEqual([dots.getAttribute('aria-label'), dots.getAttribute('aria-haspopup')], ['更多操作', 'menu'])
  dots.getBoundingClientRect = () => ({ left: 340, right: 364, top: 100, bottom: 120 }) as DOMRect
  dots.focus()
  dots.click()
  await page.tick(0)
  assert.deepEqual([entriesIn(page), state().open, state().menu?.place], [COLLEAGUES, null, { x: 364, top: 100, bottom: 120, isEnd: true }])
  await press(page, dots)
  assert.ok(menuIn(page), 'the press alone is not yet a click')
  dots.click()
  await page.tick(0)
  assert.deepEqual([Boolean(menuIn(page)), focusElsewhere(page, dots)], [false, ''])

  assert.deepEqual([page.root.querySelectorAll('.left .item > .more').length, page.root.querySelectorAll('.left .item .link').length], [3, 0], 'every row has one, and no other way to copy the session')
  await page.click('我的')
  more(row('ann/own')).click()
  await page.tick(0)
  assert.deepEqual(entriesIn(page), ['共享…', '复制会话…', '复制标题', '复制会话 ID'])
})

test('in a field nothing is opened: Orca has its own menu there; and where the panel has nothing to offer, neither', async () => {
  page = await open({ answers: sample(three()) })
  await page.click('[data-key="a"]')
  for (const field of ['搜索', '发话']) {
    assert.equal(await rightClick(page, field), false, field)
    page.find(field)!.focus()
    assert.equal(await type(page, 'F10', { shiftKey: true }), false, `${field}, with the keyboard`)
  }
  assert.equal(await rightClick(page, '.foot'), false)
  await page.click('设置')
  assert.equal(await rightClick(page, '.left .body'), false, 'the settings are no list')
  assert.equal(Boolean(menuIn(page)), false)
})

// ----- the keyboard -----

test('Shift+F10 and the menu key open the menu of the row in focus, at the row, with the first entry marked; Escape closes the menu alone, and the row has the focus again', async () => {
  page = await open({ answers: sample(three()) })
  row('b').getBoundingClientRect = () => ({ left: 12, right: 360, top: 200, bottom: 260 }) as DOMRect
  for (const [key, how] of [['F10', { shiftKey: true }], ['ContextMenu', {}]] as const) {
    row('b').focus()
    assert.equal(await type(page, key, how), true, key)
    assert.deepEqual([menuIn(page)?.getAttribute('aria-label'), state().menu?.place, focused().textContent], ['会话 b', { x: 12, top: 200, bottom: 260 }, '复制会话…'])
    await type(page, 'Escape')
    assert.deepEqual([Boolean(menuIn(page)), focusElsewhere(page, row('b'))], [false, ''])
  }
  await page.click('[data-key="a"]')
  const button = page.root.querySelector<HTMLElement>('.right .head .btn:not(.back)')!
  button.focus()
  await type(page, 'ContextMenu')
  assert.deepEqual(entriesIn(page), COLLEAGUES, 'from a button in the head of its page: the session’s menu')
  await type(page, 'Escape')
  assert.deepEqual([Boolean(menuIn(page)), state().open, focusElsewhere(page, button)], [false, 'a', ''], 'the session under it stays open')
})

test('once the menu of a ⋯ is closed, the arrow keys go on from its row, not from the first one', async () => {
  page = await open({ answers: sample(three()) })
  more(row('b')).focus()
  more(row('b')).click()
  await page.tick(0)
  await type(page, 'Escape')
  assert.equal(focusElsewhere(page, more(row('b'))), '')
  await type(page, 'ArrowDown')
  assert.equal(focusElsewhere(page, row('c')), '')
})

test('the arrow keys, Home, End and the first letter go through the entries that can be used; Tab leads nowhere', async () => {
  page = await open({ answers: sample({ 'computers.sessions': [own()] }), storage: { panel: { tab: 'mine' } } })
  more(row('ann/own')).focus()
  await type(page, 'ContextMenu')
  assert.deepEqual(entriesIn(page), ['共享…', '复制会话…', '复制标题', '复制会话 ID'])
  const after = async (...keys: string[]) => {
    for (const key of keys) assert.equal(await type(page, key), true, key)
    return focused().textContent
  }
  assert.equal(focused().textContent, '共享…')
  assert.equal(await after('ArrowDown'), '复制标题', 'what cannot be copied yet is gone past')
  assert.equal(await after('ArrowDown', 'ArrowDown'), '复制会话 ID', 'the last one stays')
  assert.equal(await after('Home'), '共享…')
  assert.equal(await after('ArrowUp'), '共享…')
  assert.equal(await after('End'), '复制会话 ID')
  assert.equal(await after('g'), '共享…')
  assert.equal(await after('f'), '复制标题')
  assert.equal(await after('F'), '复制会话 ID', 'the next one with that letter')
  assert.equal(await after('f'), '复制标题', 'and round again')
  assert.equal(await after('Tab'), '复制标题')
  assert.equal(await type(page, 'x'), false)
  for (const held of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) assert.equal(await type(page, 'f', held), false, 'with one of these it is no letter, but a key of Orca’s')
  assert.equal(focused().textContent, '复制标题')
  assert.ok(menuIn(page))
})

test('whoever asked with a key has the first entry marked, whoever used the pointer has none: with the ⋯, and as the browser tells it', async () => {
  page = await open({ answers: sample(three()) })
  const { MouseEvent } = page.root.ownerDocument.defaultView as unknown as { MouseEvent: typeof globalThis.MouseEvent }
  /** A click with a mouse counts its presses, one that a key made has none. */
  const click = (detail: number) => async () => {
    more(row('a')).dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
    await page.tick(0)
  }
  const ways: [string, () => Promise<unknown>, boolean][] = [
    ['Enter on the ⋯', click(0), true], ['a click on it', click(1), false], ['the menu key', () => askForMenu(page, row('a')), true], ['Ctrl+click on a Mac', () => askForMenu(page, row('a'), { ctrlKey: true }), false]
  ]
  for (const [name, ask, isMarked] of ways) {
    await ask()
    assert.equal(focusElsewhere(page, isMarked ? page.find('复制会话…') : menuIn(page)), '', name)
    await type(page, 'Escape')
  }
})

test('opened with the mouse no entry is marked until the pointer is on one or an arrow key is pressed; what cannot be used says why', async () => {
  page = await open({ answers: sample({ 'computers.sessions': [own()] }), storage: { panel: { tab: 'mine' } } })
  await rightClick(page, row('ann/own'))
  assert.equal(focusElsewhere(page, menuIn(page)), '')
  await type(page, 'ArrowUp')
  assert.equal(focused().textContent, '复制会话 ID', 'from none, up leads to the last')
  const { PointerEvent } = page.root.ownerDocument.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  const first = menuIn(page)!.querySelector('[role=menuitem]')!
  first.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
  assert.equal(focusElsewhere(page, first), '')
  first.dispatchEvent(new PointerEvent('pointerleave'))
  assert.equal(focusElsewhere(page, menuIn(page)), '')
  const copy = page.find('复制会话…') as HTMLButtonElement
  assert.deepEqual([copy.disabled, copy.title, copy.getAttribute('aria-label')], [true, '它在你的另一台电脑上，还没共享；那里的程序或者团队服务器是旧版，不会把它转过来。到那台电脑上复制，或者先共享', '复制会话…，它在你的另一台电脑上，还没共享；那里的程序或者团队服务器是旧版，不会把它转过来。到那台电脑上复制，或者先共享'], 'with programs of now it would be copied from here')
})

// ----- closing -----

test('a press beside it, the wheel, and the window losing the focus close it; what is said in the open session meanwhile does not', async () => {
  page = await open({ answers: sample({ ...three(), 'session.page': pageOf([turn('t1', '第一句')]) }) })
  await page.click('[data-key="a"]')
  const ways: [string, () => Promise<unknown>][] = [['a press', () => press(page, '.right')], ['the wheel', () => wheel(page, row('a'))], ['another window', () => lookAway(page)]]
  for (const [name, close] of ways) {
    row('b').focus()
    await rightClick(page, row('b'))
    await press(page, menuIn(page)!)
    await wheel(page, menuIn(page)!)
    assert.ok(menuIn(page), 'in the menu itself neither does')
    assert.equal(await rightClick(page, menuIn(page)!), true, 'and it has no menu of its own')
    await close()
    assert.deepEqual([Boolean(menuIn(page)), focusElsewhere(page, row('b'))], [false, ''], name)
  }
  await rightClick(page, row('b'))
  const { Event } = page.root.ownerDocument.defaultView as unknown as { Event: typeof globalThis.Event }
  page.root.querySelector('.talk .body')!.dispatchEvent(new Event('scroll')) // as when more is said and the end stays in sight
  await page.tick(0)
  assert.ok(menuIn(page))
})

test('over a dialog, Escape closes the menu first and then the dialog', async () => {
  page = await open({ answers: sample(three()) })
  await page.click('全部 3 人')
  const dots = more(dialog()!.querySelectorAll('.item')[1])
  dots.focus()
  dots.click()
  await page.tick(0)
  assert.deepEqual(entriesIn(page), ['只看 博 的会话'])
  await type(page, 'Tab')
  assert.ok(menuIn(page)!.contains(focused()), 'nor does Tab lead back into the dialog')
  await type(page, 'Escape')
  assert.deepEqual([Boolean(menuIn(page)), Boolean(dialog()), focusElsewhere(page, dots)], [false, true, ''])
  await type(page, 'Escape')
  assert.equal(Boolean(dialog()), false)
})

// ----- the list goes on meanwhile -----

test('when the list is read anew the menu goes on about the session it was opened on, as it is by then; it closes once that is gone', async () => {
  let sessions = [session({ id: 'a', title: '第一个' }), session({ id: 'b', title: '第二个' })]
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView({ sessions })) }) })
  await rightClick(page, row('a'))
  sessions = [session({ id: 'new', title: '刚来的' }), session({ id: 'b', title: '第二个' }), session({ id: 'a', title: '第一个，改了名', project: 'api' })]
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.deepEqual([page.shows('刚来的'), menuIn(page)?.getAttribute('aria-label'), entriesIn(page)], [true, '第一个，改了名', ['复制会话…', '只看 博 的会话', '只看 api 这个项目', '复制标题']])
  await page.click('复制会话…')
  assert.deepEqual(state().dialog, { kind: 'takeOver', key: 'a' })
  await page.click('关闭')

  await rightClick(page, row('a'))
  sessions = [session({ id: 'b', title: '第二个' })]
  await page.tick(3_000)
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.deepEqual([Boolean(row('a')), Boolean(menuIn(page)), state().menu], [false, false, null], 'and it does not come back by itself')
})

test('when the entry in focus goes, as the list is read anew, the menu has the focus: the keys are not for the list under it', async () => {
  let ownerLeft = false
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView({ sessions: [session({ id: 'a', ownerLeft })] })) }) })
  row('a').focus()
  await type(page, 'ContextMenu')
  await type(page, 'ArrowDown')
  assert.equal(focused().textContent, '只看 博 的会话')
  ownerLeft = true
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.deepEqual([entriesIn(page), focusElsewhere(page, menuIn(page))], [['复制会话…', '只看 web 这个项目', '复制标题'], ''])
})

// ----- where it stands -----

test('asked for in the lower right corner of a panel of 300 by 500, all of the menu is inside; asked for with the pointer elsewhere, it is there', async () => {
  page = await open({ answers: sample(three()) })
  page.root.querySelector<HTMLElement>('.app')!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 500 }) as DOMRect
  // A page that is not drawn has no sizes: here everything is as large as such a menu is.
  const { prototype } = (page.root.ownerDocument.defaultView as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement
  const sizes = { offsetWidth: 200, offsetHeight: 180 }
  const before = Object.keys(sizes).map((name) => [name, Object.getOwnPropertyDescriptor(prototype, name)] as const)
  for (const name of Object.keys(sizes) as (keyof typeof sizes)[]) Object.defineProperty(prototype, name, { get: () => sizes[name], configurable: true })
  const at = async (x: number, y: number) => {
    await rightClick(page, row('a'), { x, y })
    const { left, top } = menuIn(page)!.style
    return [left, top]
  }
  try {
    assert.deepEqual([await at(40, 90), await at(290, 490)], [['40px', '90px'], ['90px', '310px']])
    sizes.offsetHeight = 220
    page.panel.store.set({ now: NOON + 60_000 })
    assert.equal(menuIn(page)!.style.top, '270px', 'and it is again once what stands in it takes more room')
  } finally {
    for (const [name, was] of before) {
      if (was) Object.defineProperty(prototype, name, was)
      else Reflect.deleteProperty(prototype, name)
    }
  }
})

// ----- copying -----

test('copying says 已复制 on top, once however often; where it did not work it says that', async () => {
  page = await open({ answers: sample(three()) })
  const notices = () => [...page.root.querySelectorAll('.toast > span')].map((one) => one.textContent)
  const copied = clipboard(page)
  row('b').focus()
  for (const key of ['a', 'b']) {
    await rightClick(page, row(key))
    await page.click('复制标题')
  }
  assert.deepEqual([copied.text, notices(), Boolean(menuIn(page)), focusElsewhere(page, row('b'))], ['会话 b', ['已复制'], false, ''])
  clipboard(page, false)
  await rightClick(page, row('a'))
  await page.click('复制标题')
  assert.deepEqual(notices(), ['没有复制上，再试一次'])
})

// ----- what is done in a dialog -----

test('停止共享… leads to the question in the dialog, and nothing has happened by then; 返回 leads to the settings of the same session', async () => {
  const mine = session({ id: 'srv', title: '我的会话', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own' })
  page = await open({
    answers: sample({ 'computers.sessions': [own({ sharedId: 'srv', visibility: 'team', role: 'edit' })], 'session.get': { ...mine, grants: [], visits: [], collected: false }, 'session.setAccess': null }), storage: { panel: { tab: 'mine' } }
  })
  await rightClick(page, row('ann/own'))
  const stop = page.find('停止共享…')!
  assert.deepEqual([stop.classList.contains('danger'), entriesIn(page).at(-1), stop.previousElementSibling?.getAttribute('role')], [true, '停止共享…', 'separator'])
  await page.click('停止共享…')
  assert.equal(dialog()?.getAttribute('aria-label'), '停止共享：我的会话')
  assert.deepEqual([page.count('session.setAccess'), page.count('session.remove')], [0, 0])
  await page.click('返回')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享设置：我的会话')
  await page.click('取消')

  await rightClick(page, row('ann/own'))
  await page.click('共享设置…')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享设置：我的会话')
})

test('停止共享… of one that nobody else can see any more by the time it is read shows how to share it, not a question about nothing', async () => {
  page = await open({ answers: sample({ 'computers.sessions': [own({ sharedId: 'srv', visibility: 'team' })], 'session.get': null }), storage: { panel: { tab: 'mine' } } })
  await rightClick(page, row('ann/own'))
  await page.click('停止共享…')
  assert.equal(dialog()?.getAttribute('aria-label'), '共享：我的会话')
})

// ----- people and computers -----

const member = (person: { id: string; name: string }, about: Partial<Member> = {}): Member => ({ ...person, isAdmin: false, leftAt: null, sessions: 0, working: 0, lastActive: null, connected: 0, kept: 0, keeper: null, ...about })
const asAdmin = (special: Answers = {}) => sample({
  'panel.open': opening(admin, teamView({ people: [colleague(ann, { isAdmin: true }), colleague(bob, { isAdmin: false, sessions: 1 }), colleague(cat, { isAdmin: false })] })), 'team.status': admin,
  'team.members': [member(ann, { isAdmin: true }), member(bob, { sessions: 1 }), member(cat)], 'team.rules': { repositories: [], visibility: 'private', keepDays: 0 }, 'team.log': [], 'team.removeMember': null, ...special
})

test('the menu of a member lists only their sessions; an administrator gets from it to the dialog with the choice made, and nothing is done before it is pressed there', async () => {
  page = await open({ answers: asAdmin() })
  const bobs = () => page.root.querySelectorAll('.people .person')[1]
  await rightClick(page, bobs())
  assert.deepEqual(entriesIn(page), ['只看 博 的会话', '重新登录码…', '设为管理员…', '移除…'])
  await page.click('只看 博 的会话')
  assert.deepEqual([state().narrowing, bobs().getAttribute('aria-pressed')], [{ ownerId: 'bob' }, 'true'], 'as a press on the circle does')

  await rightClick(page, bobs())
  await page.click('移除…')
  assert.deepEqual([state().inSettings, dialog()?.getAttribute('aria-label')], [true, '成员：博'])
  assert.equal(dialog()?.querySelector('[role=radio][aria-checked=true] b')?.textContent, '移除')
  assert.equal(page.count('team.removeMember'), 0)
  assert.equal(dialog()?.querySelector<HTMLButtonElement>('.df .pri')?.disabled, true, 'who takes over is still to be chosen')
  await page.click('取消')

  const inSettings = [...page.root.querySelectorAll('.cols .item')].find((one) => wordsIn(one).includes('博'))!
  await rightClick(page, inSettings)
  await page.click('设为管理员…')
  assert.equal(dialog()?.querySelector('[role=radio][aria-checked=true] b')?.textContent, '设为管理员')
  await page.click('取消')

  page.panel.acts.narrow({ ownerId: undefined })
  await rightClick(page, inSettings)
  await page.click('只看 博 的会话')
  assert.deepEqual([state().inSettings, state().tab, state().narrowing], [false, 'team', { ownerId: 'bob' }], 'from the settings to the list that it is about')
})

test('from the list of everyone, a member’s sessions are listed and the list of everyone is gone', async () => {
  page = await open({ answers: sample() })
  await page.click('全部 3 人')
  await rightClick(page, dialog()!.querySelectorAll('.item')[1])
  await page.click('只看 博 的会话')
  assert.deepEqual([Boolean(dialog()), state().narrowing], [false, { ownerId: 'bob' }])
})

test('a computer in the settings: its menu does what its buttons do, and 断开 only once it was asked about', async () => {
  const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true, outdated: true }
  page = await open({ answers: asAdmin({ 'computers.list': [thisComputer, box], 'sessions.list': [], 'computers.disconnect': null }), storage: { panel: { tab: 'team', inSettings: true } } })
  const copied = clipboard(page)
  const its = () => page.root.querySelectorAll('.cols > :first-child > .item')[1]
  await rightClick(page, its())
  assert.deepEqual(entriesIn(page), ['更新', '复制电脑名', '断开…'])
  await page.click('复制电脑名')
  assert.equal(copied.text, '开发机')
  await rightClick(page, its())
  const stop = page.find('断开…')!
  assert.deepEqual([stop.classList.contains('danger'), stop.previousElementSibling?.getAttribute('role')], [true, 'separator'])
  await page.click('断开…')
  assert.deepEqual([dialog()?.getAttribute('aria-label'), page.count('computers.disconnect')], ['断开：开发机', 0])
  await page.click('.dlg .pri')
  assert.deepEqual([Boolean(dialog()), page.last('computers.disconnect')], [false, { hostId: 'h2' }])
})

test('the empty part of a list reads it anew, and takes the filters off', async () => {
  page = await open({ answers: sample() })
  await page.click('[title="只看 博 的会话"]')
  const before = page.count('panel.open')
  await rightClick(page, '.left .body')
  assert.deepEqual(entriesIn(page), ['刷新', '清除筛选'])
  await page.click('刷新')
  assert.equal(page.count('panel.open'), before + 1)
  await rightClick(page, '.left .body')
  await page.click('清除筛选')
  assert.deepEqual(page.last('panel.open'), { filter: { limit: 40 } })
  assert.ok(page.root.querySelector('.head [title="刷新"]'), 'and there is a way to do that without a menu')
})

// ----- what was said -----

/** Opens the session of the sample, with one of everything said in it. */
const reading = async (about: Partial<Session> = {}) => {
  page = await open({ answers: sample({ ...list(session(about)), 'session.page': talk() }) })
  await page.click('[data-key="s1"]')
}
const all = (selector: string) => [...page.root.querySelectorAll<HTMLElement>(selector)]
const select = (element: Element) => page.root.ownerDocument.getSelection()!.selectAllChildren(element)

test('what someone said, what the agent answered, a piece of code in it, and a step each have their own to copy', async () => {
  await reading()
  const copied = clipboard(page)
  const take = async (element: Element, label: string) => {
    await rightClick(page, element)
    await page.click(label)
    return copied.text
  }
  assert.equal(await take(all('.bubble .words').find((one) => one.textContent === '就是这里')!, '复制这段话'), '看这张图\n就是这里', 'all of the message, on both sides of its picture')
  const answer = all('.md').find((one) => one.textContent?.includes('好的'))!
  assert.ok((await take(answer.querySelector('b')!, '复制这段话'))?.startsWith('**好的**，改了 `login.ts`：'), 'as it was written')
  await rightClick(page, answer.querySelector('pre')!)
  assert.deepEqual(entriesIn(page), ['复制代码', '复制这段话', '引用到输入框'])
  assert.equal(await take(answer.querySelector('pre')!, '复制代码'), 'const a = 1')

  await page.click('运行 1 条命令、读了 1 个文件')
  const step = page.find('Bash（出错）')!
  await rightClick(page, step)
  assert.deepEqual(entriesIn(page), ['复制命令', '复制输出'])
  assert.deepEqual([await take(step, '复制命令'), await take(step, '复制输出')], ['npm test', '1 failed'])
})

test('a link in an answer can be copied: the address, not the words that lead there', async () => {
  page = await open({ answers: sample({ 'session.page': pageOf([turn('t1', '合并请求在哪', { steps: [{ kind: 'text', at: NOON, text: '在[这里](https://git.example.com/web/merge_requests/7?tab=1#note)，**看一下**' }] })]) }) })
  await page.click('[data-key="s1"]')
  const copied = clipboard(page)
  await rightClick(page, all('.md a')[0])
  assert.deepEqual(entriesIn(page), ['打开链接', '复制链接', '复制这段话', '引用到输入框'])
  await page.click('复制链接')
  assert.equal(copied.text, 'https://git.example.com/web/merge_requests/7?tab=1#note')
  await rightClick(page, all('.md b')[0])
  assert.deepEqual([entriesIn(page), page.links], [['复制这段话', '引用到输入框'], []])
})

test('复制命令 copies the command alone, all of it, also where the page shows only its beginning; one that is too long cannot be pressed', async () => {
  const [long, tooLong] = [`echo ${'长'.repeat(3_000)}\nmake`, `echo ${'长'.repeat(6_000)}`]
  const at = new Date(NOON).toISOString()
  const steps = [{ command: long, description: '说明', sandbox: 'off' }, { command: tooLong }]
  page = await open({
    answers: sample({
      'session.page': layOut([
        { seq: 1, id: 'i1', kind: 'user', at, blocks: [{ t: 'text', text: '跑两条' }] },
        ...steps.flatMap((input, nth): Item[] => [
          { seq: 2 * nth + 2, id: `u${nth}`, kind: 'assistant', at, blocks: [{ t: 'use', id: `c${nth}`, name: 'Bash', input }] },
          { seq: 2 * nth + 3, id: `r${nth}`, kind: 'user', at, blocks: [{ t: 'result', id: `c${nth}`, text: 'ok' }] }
        ])
      ], false)
    })
  })
  await page.click('[data-key="s1"]')
  await page.click('运行 2 条命令')
  const copied = clipboard(page)
  await rightClick(page, all('.step')[0])
  await page.click('复制命令')
  assert.equal(copied.text, long)
  await rightClick(page, all('.step')[1])
  const entry = page.find('复制命令') as HTMLButtonElement
  assert.deepEqual([entry.disabled, entry.title], [true, '这条命令太长，这里只有它的开头'])
})

test('of a long output, message or piece of code at its end only the beginning is here, and the panel says that no more was copied; code before that is whole', async () => {
  const long = (words: string) => words.repeat(1_700)
  const cut = (left: number) => ({ left, lost: 0, of: { seq: left, item: 'i1', block: null } })
  page = await open({
    answers: sample({
      'session.page': pageOf([turn('t3', '很长的通知', { from: 'program', cut: cut(9) }), turn('t2', '很长的摘要', { from: 'summary', cut: cut(9) }), turn('t1', '很长的要求', {
        cut: cut(9), steps: [{ kind: 'text', at: NOON, text: '很长的说明', cut: cut(9) }, { kind: 'calls', calls: [{ ...call('Read', 'a.ts', long('出')), outputCut: cut(200) }, call('Bash', 'mkdir a', NO_OUTPUT), call('Read', 'b.ts', NO_OUTPUT)] }, { kind: 'text', at: NOON, text: '先\n\n```\nnpm ci\n```\n然后\n\n```\nnpm run', cut: cut(30) }]
      })])
    })
  })
  await page.click('[data-key="s1"]')
  await page.click('运行 1 条命令、读了 2 个文件')
  const [copied, notices] = [clipboard(page), () => all('.toast').map((one) => `${one.className} ${one.querySelector('span')!.textContent}`)]
  const PART = 'toast warn 只复制了显示出来的部分，后面没显示的没有复制'
  const take = async (element: Element, label: string) => {
    await rightClick(page, element)
    await page.click(label)
    return [copied.text!.slice(0, 8), notices()]
  }
  const [read, ran, silent] = all('.step')
  assert.deepEqual(await take(read, '复制输出'), [long('出').slice(0, 8), [PART]])
  assert.deepEqual(await take(all('.md .code')[0], '复制代码'), ['npm ci', ['toast  已复制']])
  assert.deepEqual(await take(all('.md .code')[1], '复制代码'), ['npm run', [PART]])
  await page.click('自动消息')
  await page.click('摘要')
  for (const [words, copy] of [['先', '先\n\n```\nn'], ...['很长的通知', '很长的摘要', '很长的要求', '很长的说明'].map((one) => [one, one])]) {
    assert.deepEqual(await take(all('.words, .md p').find((one) => one.textContent === words)!, '复制这段话'), [copy, [PART]], words)
  }
  await rightClick(page, ran)
  assert.deepEqual(entriesIn(page), ['复制命令'], 'there was no output')
  await type(page, 'Escape')
  assert.deepEqual([await rightClick(page, silent), Boolean(more(ran)), Boolean(more(silent))], [false, true, false], 'nothing to offer, and no ⋯ that opens nothing')
})

test('on an address the menu is about the address first, whoever wrote it; beside it, about what it stands in', async () => {
  page = await open({ answers: sample({ 'session.page': pageOf([turn('t6', '看 https://example.com/a?b=1 ，对吗'), ...talk().turns]) }) })
  await page.click('[data-key="s1"]')
  const copied = clipboard(page)
  const address = all('.bubble a').at(-1)!
  await rightClick(page, address)
  assert.deepEqual(entriesIn(page), ['打开链接', '复制链接', '复制这段话', '引用到输入框'])
  await page.click('复制链接')
  assert.equal(copied.text, 'https://example.com/a?b=1')
  address.focus()
  await type(page, 'ContextMenu')
  await page.click('打开链接')
  assert.deepEqual(page.links, ['https://example.com/a?b=1'], 'asked for with the keyboard as well')
  await rightClick(page, address.closest('.words')!)
  assert.deepEqual(entriesIn(page), ['复制这段话', '引用到输入框'])
  await rightClick(page, all('.md a')[0])
  assert.deepEqual(entriesIn(page).slice(0, 2), ['打开链接', '复制链接'], 'in what the agent answered')
})

test('all of that can be had without the right button as well: a ⋯ stands in each message, answer, piece of code and step, but not in a message that is a picture', async () => {
  page = await open({ answers: sample({ 'session.page': pageOf([turn('t6', '［图片］'), ...talk().turns]) }) })
  await page.click('[data-key="s1"]')
  await page.click('运行 1 条命令、读了 1 个文件')
  const offered = async (inside: Element) => {
    more(inside).click()
    await page.tick(0)
    const entries = entriesIn(page)
    await type(page, 'Escape')
    return entries
  }
  const message = ['复制这段话', '引用到输入框']
  assert.deepEqual(await offered(all('.bubble')[0]), message)
  assert.deepEqual(await offered(all('.md').at(-1)!), message)
  assert.deepEqual(await offered(all('.md .code')[0]), ['复制代码', ...message])
  assert.deepEqual(await offered(page.find('Bash（出错）')!.closest('.step')!), ['复制命令', '复制输出'])
  const picture = all('.bubble').at(-1)!
  assert.deepEqual([wordsIn(picture).includes('［图片］'), Boolean(more(picture))], [true, false])
})

test('a message is quoted into the box, under what is written there, and the keyboard is in the box after it', async () => {
  await reading()
  await page.type('发话', '看这里：')
  await rightClick(page, all('.bubble .words')[0])
  await page.click('引用到输入框')
  const box = page.find('发话') as HTMLTextAreaElement
  assert.deepEqual([box.value, focusElsewhere(page, box), box.selectionStart], ['看这里：\n\n> 先跑测试\n\n', '', box.value.length])
  page.close()

  await reading({ canEdit: false, composer: { kind: 'none', why: 'view' } })
  await rightClick(page, all('.bubble .words')[0])
  assert.deepEqual(entriesIn(page), ['复制这段话'], 'where there is no box, nothing is quoted')
})

test('words that are selected are copied and searched for in the team: beside the session where both fit, in its place where only one does', async () => {
  await reading()
  await page.click('[title="只看 博 的会话"]')
  const copied = clipboard(page)
  const words = all('.bubble .words')[0]
  select(words)
  await rightClick(page, all('.md')[0])
  assert.ok(!entriesIn(page).includes('复制选中的文字'), 'they are not in what was pointed at')
  await rightClick(page, words)
  assert.deepEqual(entriesIn(page), ['复制选中的文字', '引用到输入框', '在同事的会话里搜这几个字', '复制这段话'])
  await page.click('复制选中的文字')
  assert.equal(copied.text, '先跑测试')

  select(words)
  await rightClick(page, words)
  await page.click('在同事的会话里搜这几个字')
  assert.deepEqual([page.last('panel.open'), state().open], [{ filter: { search: '先跑测试', limit: 40 } }, 's1'], 'in all of the team, whatever was filtered')

  page.root.querySelector<HTMLElement>('.left')!.getClientRects = () => [] as unknown as DOMRectList // a narrow panel shows one side
  select(words)
  await rightClick(page, words)
  await page.click('在同事的会话里搜这几个字')
  assert.equal(state().open, null)
  assert.ok(page.shows('找到 1 个'), page.text())
})

test('words can be copied wherever they are selected: in a notice, in a dialog, in the settings, before one has joined; in a field that is left to Orca', async () => {
  const copied = clipboard(page = await open({ answers: sample({ ...three(), 'team.rules': { repositories: [], visibility: 'private', keepDays: 0 } }) }))
  const take = async (element: Element) => {
    select(element)
    assert.equal(await rightClick(page, element), true, wordsIn(element))
    assert.equal(entriesIn(page)[0], '复制选中的文字')
    await page.click('复制选中的文字')
    return copied.text
  }
  page.panel.acts.begin({ kind: 'connect', title: '开发机', place: 'ssh:box' }) // which this worker does not know
  await page.tick(0)
  const notice = all('.toast.danger > span')[0]
  assert.equal(await take(notice), notice.textContent)
  await page.click('全部 3 人')
  assert.equal(await take(all('.dlg .mt12')[0]), '数的是你看得到的会话。没有共享给你的不算在里面。')
  assert.ok(dialog(), 'and the dialog is still there')
  await page.click('关闭')
  select(page.root)
  assert.equal(await rightClick(page, '搜索'), false, 'though it is among what is selected')
  await page.click('设置')
  assert.equal(await take(all('.cols .kv span').find((one) => one.textContent === joined.server)!), joined.server)
  page.close()

  const refused = { ok: false, kind: 'refused', text: '邀请码不对或已过期' }
  const again = clipboard(page = await open({ answers: sample({ 'panel.open': opening(nobody, null), 'team.join': refused }) }))
  await page.click('分开填')
  for (const field of ['#join-server', '#join-name', '#join-code']) await page.type(field, 'x')
  await page.click('加入')
  const why = page.root.querySelector('.note.danger')!
  select(why)
  await rightClick(page, why)
  await type(page, 'Escape')
  assert.equal(Boolean(menuIn(page)), false)
  await rightClick(page, why)
  await page.click('复制选中的文字')
  assert.equal(again.text, '没有加入：邀请码不对或已过期')
})

test('from the page of a session, its owner’s sessions are listed in 团队, whichever list was there', async () => {
  page = await open({ answers: sample(), storage: { panel: { tab: 'mine', open: 's1' } } })
  await rightClick(page, '.right .head')
  await page.click('只看 博 的会话')
  assert.deepEqual([state().tab, state().narrowing, page.last('panel.open')], ['team', { ownerId: 'bob' }, { filter: { ownerId: 'bob', limit: 40 } }])
})

// ----- what others wrote -----

test('page code in a title, a name and a project is text in a menu as well', async () => {
  const HOSTILE = '<img src=x onerror=alert(1)><b>粗</b>'
  const people = [colleague(ann), colleague({ id: 'bob', name: HOSTILE })]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ people, sessions: [session({ title: HOSTILE, owner: HOSTILE, project: HOSTILE })] })) }) })
  const copied = clipboard(page)
  await rightClick(page, row('s1'))
  assert.deepEqual([entriesIn(page), menuIn(page)?.getAttribute('aria-label')], [['复制会话…', `只看 ${HOSTILE} 的会话`, `只看 ${HOSTILE} 这个项目`, '复制标题'], HOSTILE])
  assert.equal(menuIn(page)!.querySelectorAll('img, b').length, 0)
  await page.click('复制标题')
  assert.equal(copied.text, HOSTILE)
})
