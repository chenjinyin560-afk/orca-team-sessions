/** 我的 on screen: this person's sessions by the place in which each works, one line for each; what a press on one does, and what is said where some are missing. */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer, ListedSession, SessionState, Space } from '../../protocol'
import { CODEX, fail, held, joined, listed, NOON, open, opening, own, ownList, sample, session, settle, teamView, thisComputer, wordsIn, type Answers, type Page } from './kit'
import { entriesIn, menuIn, rightClick } from './pointing'
import { pageOf, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const [MINUTE, DAY] = [60_000, 86_400_000]
const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
const at = (folder: string) => ({ space: { name: folder.split('/').at(-1)!, folder } })
const mine = async (answers: Answers, storage: Record<string, unknown> = {}) => {
  page = await open({ answers: sample(answers), storage: { panel: { tab: 'mine', ...storage } } })
}
const list = (sessions: ListedSession[], more: Answers = {}, storage = {}) => mine({ 'computers.allSessions': ownList(sessions), ...more }, storage)
const heads = () => [...page.root.querySelectorAll('.left .u-group')].map((head) => `${wordsIn(head)}${head.querySelector('button')!.getAttribute('aria-expanded') === 'true' ? ' ▾' : ''}`)
const rows = () => [...page.root.querySelectorAll('.left [data-key]')].map(wordsIn)
const row = (key: string) => page.root.querySelector<HTMLElement>(`.left [data-key="ann/${key}"]`)!
const runs = (key: string) => Boolean(row(key).querySelector('[aria-label$="正在运行"]'))
const seventeen = Array.from({ length: 17 }, (_, nth) => own({ id: `w${nth}`, title: `第 ${nth + 1} 个`, updatedAt: NOON - (nth + 10) * MINUTE, ...at('/home/li/orca-web') }))

test('a line for each place with how many sessions work there, the one used last first and open; in it a line for each session: what it is called, that others see it, and when it was used', async () => {
  await list([
    own({ id: 'a', title: '修登录', state: 'working', updatedAt: NOON - MINUTE, sharedId: 's9', visibility: 'team', preview: { from: 'agent', text: '改好了' }, ...at('/home/li/acme/web') }),
    listed({ id: 'b', title: '记住我', updatedAt: NOON - 62 * MINUTE, ...at('/home/li/acme/web') }), ...seventeen, own({ id: 'd', title: '演示页', updatedAt: NOON - DAY, ...at('/home/li/demo/web') })
  ])
  assert.deepEqual(heads(), ['web acme 2 ▾', 'orca-web 17', 'web demo 1'])
  assert.deepEqual(rows(), ['修登录 已共享 1 分钟前', '记住我 1 小时前'])
  assert.deepEqual([runs('a'), runs('codex:b'), row('a').querySelector('.btn, .chip')], [true, false, null])
  assert.equal(page.root.querySelector('.left .u-group [title="/home/li/acme/web"]')?.textContent, 'web', 'all of its name for who points at it')
})

test('6 号: a chat that was split off from another one has the same title, and is told apart by the word that Orca has before it', async () => {
  await list([own({ id: 'a', title: '修登录', updatedAt: NOON - MINUTE, ...at('/home/li/web') }), own({ id: 'b', title: '修登录', isBranch: true, updatedAt: NOON - 2 * MINUTE, ...at('/home/li/web') })])
  assert.deepEqual(rows(), ['修登录 1 分钟前', '分支 · 修登录 2 分钟前'])
})

// Decided on 12-24: the looks of before said both, and nobody had said that they were to go.
test('of one’s own sessions it is seen in the list which wait for one, and which are shared, one of the two at a time; with whom, for who points at that', async () => {
  const grants = [{ userId: 'bob', role: 'view' as const, name: '博' }]
  await list([
    own({ id: 'a', title: '等着的', state: 'waiting', updatedAt: NOON - MINUTE, doing: { name: 'Bash', about: 'npm test' } }), own({ id: 'b', title: '问着的', state: 'waiting', updatedAt: NOON - 2 * MINUTE, doing: { name: 'AskUserQuestion', about: '' } }),
    own({ id: 'e', title: '等着又共享的', state: 'waiting', updatedAt: NOON - 2.5 * MINUTE, doing: { name: 'Bash', about: 'npm test' }, sharedId: 's7', visibility: 'team' }),
    own({ id: 'c', title: '给博的', updatedAt: NOON - 3 * MINUTE, sharedId: 's9', visibility: 'people', grants }), own({ id: 'd', title: '只有我的', updatedAt: NOON - 4 * MINUTE, sharedId: 's8', visibility: 'private' })
  ])
  assert.deepEqual(rows(), ['等着的 要你本人批准 1 分钟前', '问着的 AI 在问你 2 分钟前', '等着又共享的 要你本人批准 2 分钟前', '给博的 已共享 3 分钟前', '只有我的 4 分钟前'])
  assert.equal(row('c').querySelector('.u-tag')?.getAttribute('title'), '博能看')
})

test('6 号: where every workspace is called main, each group says which project it is', async () => {
  const of = (project: string) => ({ space: { name: 'main', project, folder: `/home/li/work/${project}` } })
  await list([own({ ...of('pay'), ownId: 'here own' }), own({ id: 'b', title: '导出', ...of('web') }), own({ id: 'c', title: '对账', ...of('order') })])
  assert.deepEqual(heads(), ['pay main 1 ▾', 'web main 1', 'order main 1'])
})

// Against: a colleague wrote into a session whose workspace was deleted, and it went on in the main folder. Under the title of the page that its owner had open stood the workspace from before for as long as it was open, and what it was at then.
test('the open page of a session that goes on in another workspace says so within seconds, under its title and by one line in the conversation; and its row is the one that is open', async () => {
  const moved = '工作空间 login-fix 不在了，现在在 web · main 里接着做'
  let now = { file: 'old', state: 'closed' as SessionState, space: { name: 'login-fix', folder: '/work/login-fix' } as Space, said: [turn('t1', '帮我看看登录页')] }
  await mine({
    'computers.allSessions': () => ownList([own({ id: now.file, title: '登录页', sharedId: 's9', visibility: 'team', role: 'edit', state: now.state, space: now.space })]),
    'session.get': () => session({ id: 's9', title: '登录页', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: now.file, project: 'web', state: now.state }), 'session.page': () => pageOf(now.said)
  })
  await page.click('.left [data-key="ann/old"]')
  const head = () => wordsIn(page.root.querySelector('.right .u-head .u-meta')!)
  assert.match(head(), /login-fix · Claude/)
  const before = head()
  now = { file: 'now', state: 'working', space: { name: 'main', project: 'web', folder: '/work/web' }, said: [turn('t2', '还在吗'), turn('moved', moved, { from: 'moved' }), ...now.said] }
  for (const change of [{ what: 'agents' }, { what: 'sessions', mine: true }, { what: 'items', sessionId: 's9' }] as const) await page.post(change)
  await page.tick(3_000)
  assert.match(head(), /web · main · Claude/)
  assert.notEqual(head().split('web')[0], before.split('login-fix')[0], 'and what it is at now')
  assert.deepEqual([...page.root.querySelectorAll('.right .turn')].map((one) => wordsIn(one).includes(moved)), [false, true, false], 'between what was said there and here, and once')
  assert.equal(row('now').getAttribute('aria-current'), 'true')
})

test('a place opens and closes with a press; the first five are in sight, then the others; which ones are open is there again after a restart', async () => {
  await list([own({ id: 'a', updatedAt: NOON, ...at('/home/li/web') }), ...seventeen])
  await page.click('orca-web')
  assert.deepEqual([heads(), rows().length], [['web 1 ▾', 'orca-web 17 ▾'], 6])
  await page.click('再看 12 个')
  assert.deepEqual([rows().length, page.shows('再看')], [18, false])
  await page.click('.left .u-group button')
  assert.deepEqual([heads(), rows().length], [['web 1', 'orca-web 17 ▾'], 17])
  await page.tick(1_000)
  const { storage, answers } = page
  page.close()
  page = await open({ answers, storage })
  assert.deepEqual([heads(), rows().length], [['web 1', 'orca-web 17 ▾'], 5])
})

// Until 12-25 it stayed folded: who opened another workspace, or used their other computer, saw only a name on top of 我的.
test('a place that comes to be the first is open, and closes none; one that its owner has folded stays so, also after a restart', async () => {
  const now = async (...folders: string[]) => {
    page.answers['computers.allSessions'] = ownList(folders.map((folder, nth) => own({ id: folder, updatedAt: NOON - nth * MINUTE, ...at(folder) })))
    await page.post({ what: 'sessions', mine: true })
    return heads()
  }
  await list([own({ id: '/web', updatedAt: NOON - MINUTE, ...at('/web') }), own({ id: '/api', updatedAt: NOON - 2 * MINUTE, ...at('/api') })])
  assert.deepEqual(await now('/api', '/web'), ['api 1 ▾', 'web 1 ▾'])
  await page.click('.left .u-group button')
  assert.deepEqual(await now('/web', '/api'), ['web 1 ▾', 'api 1'])
  assert.deepEqual(await now('/api', '/web'), ['api 1', 'web 1 ▾'])
  await page.tick(1_000)
  const { storage, answers } = page
  page.close()
  page = await open({ answers, storage })
  assert.deepEqual(heads(), ['api 1', 'web 1 ▾'])
})

test('the other computer of this person, used after this one, is on top with its sessions in sight', async () => {
  await mine({
    'computers.list': [thisComputer, box],
    'computers.allSessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? ownList([own({ updatedAt: NOON - DAY })]) : ownList([own({ id: 'r', title: '开发机上的', hostId, updatedAt: NOON - MINUTE, ...at('/srv/api') })], { orca: { kind: 'elsewhere' } }))
  })
  assert.equal(heads()[0], 'api 开发机 1 ▾')
  assert.equal(rows()[0], '开发机上的 1 分钟前')
})

test('with the pointer over the list nothing in it moves while it is read anew; those that run keep their order always', async () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id, nth) => own({ id, title: id, state: nth < 2 ? 'working' : 'idle', updatedAt: NOON - nth * MINUTE, ...at('/web') }))
  await list([a, b, c])
  const names = () => rows().map((words) => words.slice(0, 1)).join('')
  const reads = async (sessions: ListedSession[]) => {
    page.answers['computers.allSessions'] = ownList(sessions)
    await page.post({ what: 'sessions', mine: true })
    await page.tick(3_000)
  }
  await reads([{ ...b, updatedAt: NOON + 1 }, a, c])
  assert.equal(names(), 'abc', 'the other one said something last')
  const { PointerEvent } = page.root.ownerDocument.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  row('a').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  await reads([{ ...c, updatedAt: NOON + 2 }, { ...b, updatedAt: NOON + 1 }, a])
  assert.equal(names(), 'abc')
  page.root.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  await reads([{ ...c, updatedAt: NOON + 2 }, { ...b, updatedAt: NOON + 1 }, a])
  assert.equal(names(), 'cab')
})

test('of another computer its name stands beside the place; what is on one that is not connected is not there, and that is said under the list', async () => {
  const away: Computer = { place: 'ssh:off', hostId: null, name: 'SSH 电脑（项目 api）', online: false }
  await mine({
    'computers.list': [thisComputer, box, away, { ...away, place: 'ssh:other', name: '共用的开发机', hostId: 'h3', usedBy: '博' }],
    'computers.allSessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? ownList([own()]) : ownList([own({ id: 'r', title: '开发机上的', hostId, updatedAt: NOON - DAY, ...at('/srv/api') })], { orca: { kind: 'elsewhere' } }))
  })
  assert.deepEqual(heads(), ['web 1 ▾', 'api 开发机 1'])
  assert.ok(page.shows('「SSH 电脑（项目 api）」还没连接，那里的看不到') && page.shows('「共用的开发机」看不到：这台电脑上的系统账号现在由 博 使用'), page.text())
  await page.click('连接')
  assert.deepEqual((page.last('jobs.start') as { place: string }).place, 'ssh:off')
})

// ----- opening one -----

test('a press on a line opens the session here; one that nothing of ours can read opens in Orca, and where that did not work the line says why, until it is tried again', async () => {
  await list([own({ id: 'a', title: '共享过的', sharedId: 's9', visibility: 'team' }), listed({ workspaceId: 'w1', ...at('/work/web') })], { 'session.openInOrca': fail('failed', '找不到它原来的文件夹') })
  await page.click('[data-key="ann/a"]')
  assert.equal(page.panel.store.get().open, 'ann/a')
  await page.press('Escape')
  assert.equal((page.root.ownerDocument.activeElement as HTMLElement).dataset.key, 'ann/a', 'back at the line that it was opened from')
  await page.click('[data-key="ann/codex:codex"]')
  assert.deepEqual(page.last('session.openInOrca'), { workspaceId: 'w1', agent: 'codex', sessionId: 'codex' })
  assert.ok(wordsIn(row('codex:codex')).includes('没有打开：找不到它原来的文件夹'), wordsIn(row('codex:codex')))
  const { answer, release } = held<unknown>()
  page.answers['session.openInOrca'] = answer
  await page.click('[data-key="ann/codex:codex"]')
  assert.ok(wordsIn(row('codex:codex')).includes('正在打开…') && !wordsIn(row('codex:codex')).includes('没有打开'), wordsIn(row('codex:codex')))
  release({ said: '它在 Orca 的聊天里', isChat: true })
  await page.tick(0)
  assert.ok(wordsIn(row('codex:codex')).includes('它在 Orca 的聊天里'), 'what there is to know of how it was opened')
})

test('8 号：one of any agent is opened by a press, also of one that Orca resumes for no plugin', async () => {
  const cline = { kind: 'cline', name: 'Cline' }
  await list([listed({ id: 'x', agent: cline, title: '改样式', workspaceId: 'w1', ...at('/work/web') })])
  await page.click('[data-key="ann/cline:x"]')
  assert.deepEqual(page.last('session.openInOrca'), { workspaceId: 'w1', agent: 'cline', sessionId: 'x' })
  await rightClick(page, row('cline:x'))
  assert.deepEqual([entriesIn(page), menuIn(page)!.querySelector<HTMLButtonElement>('[role=menuitem]')!.disabled], [['在 Orca 里打开'], false])
})

test('9 号：it is grey in the menu only where it cannot be, with the reason under it: a folder that is gone, or that is all of a disk; one that Orca has not yet is opened with its folder', async () => {
  const of = (kind: string, about: Partial<ListedSession>) => own({ id: `${kind}:1`, agent: { kind, name: kind }, title: `${kind} 的`, here: true, ownId: `here ${kind}:1`, state: 'closed', ...at('/work/web'), ...about })
  await list([of('gemini', { workspaceId: null }), of('pi', { workspaceId: null }), of('dsh', { workspaceId: null, noWay: 'gone' }), of('kiro', { workspaceId: null, noWay: 'whole' }), of('openclaw', { workspaceId: null, state: 'idle', inChat: true })])
  const first = async (kind: string) => {
    await rightClick(page, row(`${kind}:1`))
    const entry = menuIn(page)!.querySelector<HTMLButtonElement>('[role=menuitem]')!
    return [entry.disabled, entry.querySelector('.entry-why')?.textContent ?? '']
  }
  for (const kind of ['gemini', 'pi', 'openclaw']) assert.deepEqual(await first(kind), [false, ''], kind)
  assert.deepEqual([await first('dsh'), await first('kiro')], [[true, '它原来的文件夹不在了，可能删掉、改名或者挪走了。'], [true, '它的文件夹是整个主文件夹或者整个盘，不会自己加到 Orca。']])
})

test('after one was opened in Orca the keyboard goes there: Orca is asked again while the panel still has it, and no more once it has gone, or once somebody goes on in the panel', async () => {
  await list([listed({ workspaceId: 'w1', ...at('/work/web') }), own({ id: 'k', here: true, state: 'closed' })], { 'session.openInOrca': { said: '', isChat: true }, 'session.show': null })
  page.hasKeys = true
  await page.click('[data-key="ann/codex:codex"]')
  assert.equal(page.count('session.openInOrca'), 1)
  await page.tick(250)
  assert.equal(page.count('session.openInOrca'), 2)
  page.hasKeys = false
  await page.tick(5_000)
  assert.equal(page.count('session.openInOrca'), 2, 'it has gone')

  page.hasKeys = true
  await page.click('[data-key="ann/k"]')
  await page.tick(250)
  assert.equal(page.count('session.show'), 2)
  await page.key('找我的会话', 'a')
  await page.tick(5_000)
  assert.equal(page.count('session.show'), 2, 'somebody types here')
})

// Guards: on the real Orca, of two that were pressed within 150 ms the first was in front in the end, in 3 of 4 rounds. The panel had not noticed the second press, and asked for the first one again.
test('two are pressed one right after the other, before the first is in front: only the second is asked for again, so that it stays there', async () => {
  const first = held<{ said: string; isChat: true }>()
  await list([listed({ workspaceId: 'w1', ...at('/work/web') }), own({ id: 'k', here: true, state: 'closed' })], { 'session.openInOrca': () => first.answer, 'session.show': null })
  page.hasKeys = true
  const press = async (what: string) => {
    const { Event: Any } = page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }
    page.find(what)!.dispatchEvent(new Any('pointerdown', { bubbles: true }))
    await page.click(what)
  }
  await press('[data-key="ann/codex:codex"]')
  await press('[data-key="ann/k"]')
  first.release({ said: '', isChat: true })
  await page.tick(5_000)
  assert.deepEqual([page.count('session.openInOrca'), page.count('session.show')], [1, 1 + 12])
})

test('the ⋯ of a line has the few things that can be done with a session: opened in Orca, taken over, shared, its title copied', async () => {
  const onServer = session({ id: 's9', title: '我的会话', mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', here: true, state: 'closed', composer: { kind: 'own' } })
  await list([own({ sharedId: 's9', visibility: 'team', here: true, state: 'closed' }), own({ id: 'b', title: '没共享的', here: true, ownId: 'here b', state: 'closed' })], { 'session.get': onServer })
  const more = async (key: string) => {
    row(key).querySelector<HTMLElement>('.more')!.click()
    await page.tick(0)
    return entriesIn(page)
  }
  assert.deepEqual(await more('own'), ['在 Orca 里打开', '接管…', '共享设置…', '停止共享…'])
  await page.key('[role=menu]', 'Escape')
  assert.deepEqual(await more('b'), ['在 Orca 里打开', '接管…', '共享…'])
  await page.click('共享…')
  assert.equal(page.root.querySelector('[role=dialog]')?.getAttribute('aria-label'), '共享这个会话')
})

// ----- looking for one -----

const BOX = '找我的会话'
const few = () => ownList([
  own({ id: 'a', title: '修登录', updatedAt: NOON - MINUTE, ...at('/home/li/web') }), listed({ id: 'b', title: '改支付的 Bug', branch: 'pay-2', updatedAt: NOON - 2 * MINUTE, ...at('/home/li/shop') }),
  own({ id: 'r', title: '夜里跑的', byProgram: true, hostId: null, updatedAt: NOON - 3 * MINUTE, ...at('/home/li/web') })
])

test('the box narrows the list down a quarter of a second after the last letter, in all places at once, each open; what ran by itself is found there alone', async () => {
  await mine({ 'computers.allSessions': few() })
  assert.deepEqual([heads(), rows()], [['web 1 ▾', 'shop 1'], ['修登录 1 分钟前']])
  await page.type(BOX, '支付')
  await page.tick(200)
  assert.equal(heads().length, 2, 'not while somebody types')
  await page.tick(50)
  assert.deepEqual([heads(), rows()], [['shop 1 ▾'], ['改支付的 Bug 2 分钟前']])
  await page.type(BOX, '夜里')
  await page.key(BOX, 'Enter')
  assert.deepEqual([heads(), rows()], [['web 1 ▾'], ['夜里跑的 3 分钟前']], 'and Enter does not wait')
  await page.type(BOX, '没有的')
  await page.key(BOX, 'Enter')
  assert.ok(page.shows('没有找到“没有的”') && page.shows('不找对话里说了什么'), page.text())
  await page.click('.u-nothing .btn')
  assert.deepEqual([heads(), (page.find(BOX) as HTMLInputElement).value], [['web 1 ▾', 'shop 1'], ''], 'as it was before')
  await page.type(BOX, '支付')
  await page.tick(250)
  await page.key(BOX, 'Escape')
  assert.deepEqual([heads().length, (page.find(BOX) as HTMLInputElement).value], [2, ''], 'Escape empties the box')
})

test('down from the box leads to the first session, and up from there back into it', async () => {
  await mine({ 'computers.allSessions': few() })
  const focused = () => page.root.ownerDocument.activeElement as HTMLElement
  page.find(BOX)!.focus()
  await page.press('ArrowDown')
  assert.equal(focused().dataset.key, 'ann/a')
  await page.press('ArrowUp')
  assert.equal(focused().getAttribute('aria-label'), BOX)
})

// ----- what they belong to -----

test('behind the title of a session that follows an iteration of Feishu’s stands a sign that leads there; where it follows several, it asks which', async () => {
  const follows = (sourceId: string, iteration: string, name: string, hostId = 'h1') => ({ sourceId, hostId, space: 'demo', iteration, name })
  const all = [follows('one', '1', '26.12.2'), follows('two', '1', '26.12.2'), follows('two', '2', '27.1.1'), follows('none', '1', '26.12.2', 'h9')]
  await list([own({ id: 'one', title: '一个' }), own({ id: 'two', title: '两个' }), own({ id: 'none', title: '没有' })], { 'panel.open': opening({ ...joined, blocks: ['feishu'] }), 'feishu.project.following': () => all })
  const mark = (key: string) => row(key).querySelector<HTMLElement>('.u-mark')
  assert.deepEqual(['one', 'two', 'none'].map((key) => mark(key)?.getAttribute('aria-label')), ['订着迭代：26.12.2', '订着迭代：26.12.2、27.1.1', undefined], 'the one of the same name on another computer is another session')
  mark('two')!.click()
  await settle()
  assert.deepEqual([...row('two').querySelectorAll('[role=menuitem]')].map((one) => one.textContent), ['26.12.2', '27.1.1'])
  mark('one')!.click()
  await settle()
  const { page: shown, beside, open: opened } = page.panel.store.get()
  assert.deepEqual([shown, beside, opened], ['feishu', [{ page: 'feishu', kind: 'iteration', id: 'demo/1' }], null], 'and the session itself is not opened by that')

  await page.click('会话')
  all.splice(0, all.length)
  await page.post({ what: 'page', page: 'feishu', about: 'following' })
  assert.equal(mark('one'), null)
})

test('once the server has no page for Feishu any more, no sign leads there', async () => {
  const following = [{ sourceId: 'one', hostId: 'h1', space: 'demo', iteration: '1', name: '26.12.2' }]
  await list([own({ id: 'one', title: '一个' })], { 'panel.open': opening({ ...joined, blocks: ['feishu'] }), 'feishu.project.following': following })
  assert.ok(row('one').querySelector('.u-mark'))
  Object.assign(page.answers, { 'team.status': { ...joined, blocks: [] }, 'panel.open': opening({ ...joined, blocks: [] }) })
  await page.post({ what: 'status' })
  await page.click('[aria-label="刷新"]')
  assert.equal(row('one').querySelector('.u-mark'), null)
})

// ----- how it goes with reading them -----

test('while they are read there is their place; where there are none it says how they come to be here, and there is no box to look through nothing', async () => {
  const { answer, release } = held<unknown>()
  const opened = mine({ 'computers.allSessions': answer })
  await settle()
  const { document } = globalThis as unknown as { document: Document }
  assert.deepEqual([document.querySelector('.left .u-waiting') !== null, document.querySelector('.left input')], [true, null])
  release(ownList([]))
  await opened
  assert.ok(page.shows('这里还没有你的会话') && page.shows('在 Orca 里开一个 AI 会话，它就会按工作空间出现在这里。') && !page.find(BOX), page.text())
})

test('this computer says why its sessions are not there: not connected, still connecting, or what is wrong', async () => {
  const off: Computer = { ...thisComputer, hostId: null, online: false }
  await mine({ 'computers.list': [off] })
  assert.ok(page.shows('这台电脑正在连接团队服务器'), page.text())
  page.close()
  const problem = '没能写入 desktop.json，请检查磁盘空间和文件夹权限（ENOSPC）。处理好以后，重新打开 Orca 会再连一次'
  await mine({ 'computers.list': [off], 'panel.open': opening({ ...joined, problem }) })
  assert.ok(page.shows(problem) && page.shows('看不到这台电脑上的会话'), page.text())
  page.close()
  await mine({ 'computers.list': [off], 'panel.open': opening({ ...joined, connects: false }, teamView()) })
  assert.ok(page.shows('这台电脑还没连接'), page.text())
  await page.click('连接这台电脑')
  assert.equal((page.last('jobs.start') as { kind: string }).kind, 'connect')
})

test('says why the computers or the sessions could not be read, in their place, and reads them on the next try', async () => {
  await mine({ 'computers.list': fail('unreachable', '连不上服务器，请检查地址和网络'), 'computers.here': fail('failed', '还没准备好') })
  assert.ok(page.shows('没读到你的电脑') && page.shows('连不上服务器，请检查地址和网络'), page.text())
  page.answers['computers.list'] = [thisComputer]
  page.answers['computers.allSessions'] = fail('offline', '那台电脑现在没有连上')
  await page.click('重新读取')
  assert.ok(page.shows('没读到这台电脑上的会话：那台电脑现在没有连上'), page.text())
  page.answers['computers.allSessions'] = ownList([own()])
  await page.click('重试')
  assert.ok(page.shows('我的会话') && !page.shows('没读到'), page.text())
})

test('one’s own sessions are read again when one of them changed, and not when a colleague’s did', async () => {
  await mine({})
  const before = page.count('computers.allSessions')
  await page.post({ what: 'sessions', mine: false })
  await page.post({ what: 'items', sessionId: 's1' })
  await page.tick(4_000)
  assert.equal(page.count('computers.allSessions'), before)
  await page.post({ what: 'sessions', mine: true })
  assert.equal(page.count('computers.allSessions'), before + 1)
})

test('that a session of any agent runs shows on its line, and follows when it changes, without the list being read more than once in three seconds', async () => {
  let state: 'working' | 'idle' = 'working'
  await mine({ 'computers.allSessions': () => ownList([listed({ state, ...at('/work/web') })]) })
  assert.equal(runs('codex:codex'), true)
  state = 'idle'
  await page.post({ what: 'agents' })
  assert.equal(runs('codex:codex'), false)
  const before = page.count('computers.allSessions')
  for (let nth = 0; nth < 5; nth++) await page.post({ what: 'agents' })
  assert.equal(page.count('computers.allSessions'), before, 'not at once again')
  await page.tick(3_000)
  assert.equal(page.count('computers.allSessions'), before + 1)
})

test('one that is open in Orca is looked at again now and then, as Orca does not tell when it has ended; with none open, nothing is asked', async () => {
  let state: 'working' | 'closed' = 'working'
  await mine({ 'computers.allSessions': () => ownList([listed({ state, ...at('/work/web') })]) })
  state = 'closed'
  await page.tick(35_000)
  assert.equal(runs('codex:codex'), false)
  const before = page.count('computers.allSessions')
  await page.tick(120_000)
  assert.equal(page.count('computers.allSessions'), before)
})

test('while Orca has not listed the sessions, it says why under them, and Claude’s are there all the same; the list is read again on 重试', async () => {
  const reasons = { reading: /Orca 还在找会话，找完会自己补到这里/, old: /看不出哪些在 Orca 里开着：你的 Orca 版本太旧/, not_allowed: /Orca 没有允许这个插件看/ }
  for (const [kind, why] of Object.entries(reasons)) {
    await mine({ 'computers.allSessions': ownList([own()], { orca: { kind: kind as keyof typeof reasons } }) })
    assert.ok(page.shows(why) && page.shows('我的会话'), page.text())
    page.close()
  }
  await mine({ 'computers.allSessions': ownList([own()], { orca: { kind: 'failed', why: 'the service is not running yet' } }) })
  assert.ok(page.shows('这次没能从 Orca 拿到会话（the service is not running yet）。') && page.shows('我的会话'), page.text())
  page.answers['computers.allSessions'] = ownList([own(), listed({ ...at('/work/web') })])
  await page.click('重试')
  assert.ok(page.shows('修支付') && !page.shows('没能从 Orca 拿到'), page.text())
})

test('sessions that could be here and are not are named with the reason; where all are there, nothing is said', async () => {
  await mine({ 'computers.allSessions': ownList([own()]) })
  assert.equal(page.root.querySelectorAll('.left .tiny.muted').length, 0, page.text())
  page.close()
  await mine({ 'computers.allSessions': ownList([own()], { others: { hermes: { kind: 'no_database' } } }) })
  assert.ok(page.shows('有 Hermes 的会话，但是读不了：它们存在数据库里，要 Node 22.13 或更新的版本。'), page.text())
  page.close()
  await mine({ 'computers.allSessions': ownList([own()], { others: {}, agents: ['claude'], isOld: true }) })
  assert.ok(page.shows('这台电脑上的程序是旧版，只会读 Claude 的会话。'), page.text())
})

test('two agents that call a session the same have a line each', async () => {
  await list([own({ id: 'same', title: '甲' }), listed({ id: 'same', title: '乙', agent: CODEX, ...at('/work/web') }), listed({ id: 'same', agent: { kind: 'gemini', name: 'Gemini' }, title: '丙', ...at('/work/web') })])
  assert.deepEqual(['same', 'codex:same', 'gemini:same'].map((key) => row(key).querySelector('.t')?.textContent), ['甲', '乙', '丙'])
})

test('what somebody called a session or a folder is text, whatever it is', async () => {
  const evil = '<img src=x onerror=alert(1)>'
  await list([own({ title: evil, space: { name: evil, folder: `/${evil}` } })])
  assert.equal(page.root.querySelectorAll('.left img').length, 0)
  assert.ok(page.shows(evil))
})
