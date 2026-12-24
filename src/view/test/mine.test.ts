/** 我的: the sessions on the computer that is chosen, their groups, and what stands there when there are none or the computer is not connected. */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer, ListedSession, OwnSession } from '../../protocol'
import { NOON, fail, joined, listed, open, opening, own, ownList, sample, session, teamView, thisComputer, wordsIn, type Page } from './kit'
import { entriesIn, menuIn, rightClick } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const NOW = NOON
const DAY = 86_400_000
const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
const mine = async (answers: Record<string, unknown>) => {
  page = await open({ answers: sample(answers), storage: { panel: { tab: 'mine' } } })
}

test('lists the shared ones, those of the last thirty days, and folds the older ones away, each group with how many', async () => {
  const sessions = [
    own({ id: 'a', title: '共享过的', sharedId: 's9', visibility: 'team', role: 'edit', updatedAt: NOW - 50 * DAY }),
    own({ id: 'b', title: '指定同事的', sharedId: 's8', visibility: 'people', updatedAt: NOW - DAY }),
    own({ id: 'c', title: '最近的', updatedAt: NOW - 2 * DAY, state: 'working', doing: { name: 'Edit', about: 'src/login.ts' } }),
    own({ id: 'd', title: '存上去只有我能看的', sharedId: 's7', visibility: 'private', updatedAt: NOW - 3 * DAY }),
    own({ id: 'e', title: '很久以前的', updatedAt: NOW - 40 * DAY })
  ]
  await mine({ 'computers.sessions': sessions })
  assert.deepEqual([...page.root.querySelectorAll('.sec')].map(wordsIn), ['已经共享 2', '最近 30 天，没共享 2'])
  assert.ok(page.shows('全团队能看、能发消息') && page.shows('指定同事能看') && page.shows('正在改 src/login.ts'), page.text())
  assert.ok(page.find('更早的 1 个') && !page.shows('很久以前的'))
  await page.click('更早的 1 个')
  assert.ok(page.shows('很久以前的'))
  assert.deepEqual([...page.root.querySelectorAll('[data-key] .btn')].map(wordsIn), ['共享设置', '共享设置', '共享', '共享', '共享'])
  assert.equal(page.shows('插件只读这台电脑最近用过的'), false)
})

test('a session of one’s own says its project and what was said last, and that it is for its owner to say yes when it waits', async () => {
  await mine({
    'computers.sessions': [
      own({ id: 'w', title: '等着的', project: 'shop', state: 'waiting', updatedAt: NOW - DAY }),
      own({ id: 'i', title: '停着的', project: 'web', state: 'idle', preview: { from: 'agent', text: '登录修好了，测试都过' }, updatedAt: NOW - 2 * DAY })
    ]
  })
  const [waiting, idle] = ['w', 'i'].map((id) => wordsIn([...page.root.querySelectorAll('[data-key]')].find((row) => row.getAttribute('data-key')?.endsWith(`/${id}`))!))
  assert.ok(waiting.includes('要你本人批准') && waiting.includes('shop'), waiting)
  assert.ok(idle.includes('登录修好了，测试都过') && idle.includes('web') && !idle.includes('要你本人批准'), idle)
})

test('with a hundred sessions it says that only the hundred used last are listed', async () => {
  const sessions = Array.from({ length: 100 }, (_, at) => own({ id: `o${at}`, title: `第 ${at + 1} 个`, updatedAt: NOW - at * DAY, ...(at < 3 && { sharedId: `s${at}`, visibility: 'team' as const }) }))
  await mine({ 'computers.sessions': sessions })
  assert.deepEqual([...page.root.querySelectorAll('.sec')].map(wordsIn), ['已经共享 3', '最近 30 天，没共享 27'])
  assert.ok(page.find('更早的 70 个') && page.shows('插件只读这台电脑最近用过的 100 个 Claude 会话，更早的不能在这里共享。'), page.text())
})

test('says on which computer there are no sessions, and where to look then: with one computer otherwise than with two', async () => {
  await mine({ 'computers.sessions': [] })
  assert.ok(page.shows('笔记本（这台）上没有会话') && page.shows('Orca 在这台电脑上也没有找到任何 AI 工具（Claude、Codex 等）的会话。') && page.shows('到右上角的设置里连接那台电脑。'), page.text())
  assert.equal(page.root.querySelector('[aria-label="哪台电脑上的会话"]'), null, 'one computer needs no choosing')
  page.close()
  await mine({ 'computers.sessions': [], 'computers.list': [thisComputer, box] })
  assert.ok(page.shows('笔记本（这台）上没有会话') && page.shows('在上面换一台电脑。'), page.text())
})

test('another computer’s sessions are listed once it is chosen; an answer about the one before that comes later changes nothing', async () => {
  let release!: (sessions: OwnSession[]) => void
  const slow = new Promise<OwnSession[]>((resolve) => { release = resolve })
  const answers = { 'computers.list': [thisComputer, box], 'computers.sessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? [own({ title: '笔记本上的' })] : [own({ id: 'x', title: '开发机上的' })]) }
  await mine(answers)
  assert.ok(page.shows('笔记本上的'))
  page.answers['computers.sessions'] = ({ hostId }: { hostId: string }) => (hostId === 'h1' ? slow : [own({ id: 'x', title: '开发机上的' })])
  await page.post({ what: 'computers' }) // the list of this computer is being read again, slowly
  await page.click('开发机')
  assert.ok(page.shows('开发机上的') && !page.shows('笔记本上的'), page.text())
  release([own({ title: '笔记本上来晚的' })])
  await page.tick(0)
  assert.ok(page.shows('开发机上的') && !page.shows('来晚的'), page.text())
  assert.equal(page.storage.panel && (page.storage.panel as { computer: string }).computer, undefined, 'not saved before half a second has passed')
  await page.tick(600)
  assert.equal((page.storage.panel as { computer: string }).computer, 'ssh:box', 'the computer chosen is the one shown next time')
})

test('while the sessions of the computer chosen are read, those of the one before are not on screen', async () => {
  let release!: (sessions: OwnSession[]) => void
  const slow = new Promise<OwnSession[]>((resolve) => { release = resolve })
  await mine({ 'computers.list': [thisComputer, box], 'computers.sessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? [own({ title: '笔记本上的' })] : slow) })
  await page.click('开发机')
  assert.ok(page.shows('正在读取') && !page.shows('笔记本上的'), page.text())
  release([own({ id: 'x', title: '开发机上的' })])
  await page.tick(0)
  assert.ok(page.shows('开发机上的') && !page.shows('正在读取'))
})

test('a computer that is not connected says so, and why when a colleague has its account now', async () => {
  const away: Computer = { place: 'ssh:box', hostId: null, name: 'SSH 电脑（项目 api）', online: false }
  await mine({ 'computers.list': [thisComputer, away, { ...away, place: 'ssh:other', name: '共用的开发机', hostId: 'h3', usedBy: '博' }] })
  await page.click('SSH 电脑（项目 api）（未连接）')
  assert.ok(page.shows('SSH 电脑（项目 api） 还没连接') && page.shows('会在那台电脑上打开一个终端'), page.text())
  assert.equal(page.root.querySelector('.empty .btn')?.textContent, '连接')
  await page.click('共用的开发机（未连接）')
  assert.ok(page.shows('这台电脑上的系统账号现在由 博 使用'), page.text())
  assert.equal(page.root.querySelector('.empty .btn'), null, 'connecting it would not work')
})

test('this computer says why its sessions are not there: still connecting, or what is wrong', async () => {
  const off: Computer = { ...thisComputer, hostId: null, online: false }
  await mine({ 'computers.list': [off] })
  assert.ok(page.shows('这台电脑正在连接团队服务器'), page.text())
  page.close()
  const problem = '没能写入 desktop.json，请检查磁盘空间和文件夹权限（ENOSPC）。处理好以后，重新打开 Orca 会再连一次'
  await mine({ 'computers.list': [off], 'panel.open': opening({ ...joined, problem }) })
  assert.ok(page.shows('这台电脑上的会话没有连上团队服务器。') && page.shows(problem) && page.shows('看不到这台电脑上的会话'), page.text())
})

test('says why the computers or the sessions could not be read, in their place, and reads them on the next try', async () => {
  const answers: Record<string, unknown> = { 'computers.list': fail('unreachable', '连不上服务器，请检查地址和网络') }
  await mine(answers)
  assert.ok(page.shows('没读到 你的电脑 ：连不上服务器，请检查地址和网络') || page.shows('没读到你的电脑：连不上服务器，请检查地址和网络'), page.text())
  page.answers['computers.list'] = [thisComputer]
  page.answers['computers.sessions'] = fail('offline', '那台电脑现在没有连上')
  await page.click('重试')
  assert.ok(page.shows('没读到这台电脑上的会话：那台电脑现在没有连上'), page.text())
  page.answers['computers.sessions'] = [own()]
  await page.click('重试')
  assert.ok(page.shows('我的会话') && !page.shows('没读到'))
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

test('what Orca’s bots ran by themselves is in one line at the end, whatever its age, and counts nowhere else; pressed, it says what that is and lists it', async () => {
  const bots = (id: string, days: number, about: Partial<ListedSession> = {}) => listed({ id, title: 'Look around', updatedAt: NOW - days * DAY, byBot: true, ...about })
  const sessions = [bots('b1', 0), own({ title: '修登录', updatedAt: NOW - DAY }), bots('b2', 20), own({ id: 'old', title: '很久以前的', updatedAt: NOW - 40 * DAY }), bots('b3', 45, { title: 'Tidy-up' })]
  await mine({ 'computers.allSessions': ownList(sessions, { orca: { kind: 'listed', more: true } }) })
  assert.deepEqual([...page.root.querySelectorAll('.sec, .fold')].map(wordsIn), ['最近 30 天，没共享 1', '▸ 更早的 1 个', '▸ Orca 机器人自动跑的 3 个'])
  assert.ok(!page.shows('Look around') && !page.shows('Tidy-up'), page.text())
  assert.equal(page.shows('还不能共享给同事'), false, 'no session of a person’s is of Codex')
  await page.click('Orca 机器人自动跑的')
  assert.ok(page.shows('这些是 Orca 的机器人定时自己跑的，不是你开的。不想要，就在那个机器人的“Bot 设置”里关掉“巡视”（Look around）和“记忆维护”（Tidy-up）。'), page.text())
  assert.deepEqual([...page.root.querySelectorAll('[data-key]')].map((row) => row.getAttribute('data-key')), ['ann/own', 'ann/codex:b1', 'ann/codex:b2', 'ann/codex:b3'])
  await page.click('Orca 机器人自动跑的')
  assert.equal(page.shows('Look around'), false)

  // Its owner gives one of them a name of their own: it is a session like any other from then on.
  page.answers['computers.allSessions'] = ownList([own({ title: '修登录' }), listed({ id: 'b1', title: '看看有什么要我处理' })])
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual([...page.root.querySelectorAll('.sec, .fold')].map(wordsIn), ['最近 30 天，没共享 2'])
})

// ----- the sessions of other agents -----

const row = (key: string) => page.root.querySelector<HTMLElement>(`[data-key="ann/${key}"]`)!
const all = (list: unknown, more: Record<string, unknown> = {}) => mine({ 'computers.allSessions': list, ...more })

test('a session that Orca alone lists says of which agent it is, on which branch, when it was used and how much was said; it is opened in Orca by its title or by 打开, and that it cannot be shared is said once', async () => {
  await all(ownList([
    listed({ title: '修支付', branch: 'pay', updatedAt: NOW - 3 * 3_600_000, messages: 8, workspaceId: 'w1' }),
    own({ title: '修登录', updatedAt: NOW - DAY }),
    listed({ id: 'far', title: '别处的', updatedAt: NOW - 2 * DAY, messages: 3 }),
    listed({ id: 'new', agent: { kind: 'brand-new', name: 'brand-new' }, title: '更早的', updatedAt: NOW - 40 * DAY, messages: 0 })
  ]))
  assert.equal(wordsIn(row('codex:codex')), '修支付 打开 Codex · 分支 pay · 3 小时前 · 8 条')
  assert.ok(page.shows('Codex、brand-new 的会话点开以后在 Orca 里看，还不能共享给同事。'), page.text())
  assert.equal(row('own').querySelector('button')?.textContent, '共享')
  const asked = { workspaceId: 'w1', agent: 'codex', sessionId: 'codex', way: 'chat' }
  await page.click('[data-key="ann/codex:codex"] .t')
  assert.deepEqual(page.last('session.openInOrca'), asked)
  page.answers['session.openInOrca'] = fail('failed', '这个会话正开在聊天窗口里')
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.deepEqual([page.count('session.openInOrca'), page.last('session.openInOrca')], [2, asked])
  assert.ok(wordsIn(row('codex:codex')).endsWith('没有打开：这个会话正开在聊天窗口里'), wordsIn(row('codex:codex')))
  await page.click('[data-key="ann/codex:far"] .btn')
  assert.deepEqual(page.last('session.openInOrca'), { workspaceId: null, agent: 'codex', sessionId: 'far', way: 'chat' }, 'the worker finds its folder')
  assert.ok(wordsIn(row('own')).includes('Claude · web'), 'in a list of several agents, Claude’s say so as well')
  await page.click('更早的 1 个')
  assert.equal(wordsIn(row('brand-new:new')), 'B 更早的 brand-new · 40 天前 不在 Orca 的工作区里')
  assert.equal(row('brand-new:new').querySelector('button:not(.more)'), null, 'where there is no way to open it there is nothing to press')
})

test('a session has a button wherever there is a way to open it: Orca resumes it in its workspace, or the worker finds its folder; else its row says what to do', async () => {
  const [codex, pi, cursor, cline] = [['codex', 'Codex'], ['pi', 'Pi'], ['cursor', 'Cursor'], ['cline', 'Cline']].map(([kind, name]) => ({ kind, name }))
  await all(ownList([codex, pi, cursor, cline].flatMap((agent) => [listed({ id: 'in', agent, workspaceId: 'w1' }), listed({ id: 'out', agent, workspaceId: null })])))
  const has = (kind: string) => ['in', 'out'].map((id) => row(`${kind}:${id}`).querySelector('.btn')?.textContent ?? row(`${kind}:${id}`).querySelector('.facts [title]')!.textContent)
  assert.deepEqual(['codex', 'pi', 'cursor', 'cline'].map(has), [['打开', '打开'], ['打开', '打开'], ['打开', '不在 Orca 的工作区里'], ['插件打不开', '插件打不开']])
  const why = (key: string) => row(key).querySelector<HTMLElement>('.facts [title]')!.title
  assert.equal(why('cursor:out'), '它的文件夹没有加到 Orca 里，插件又读不懂 Cursor 的记录，不知道是哪个文件夹。先在 Orca 里打开它原来的文件夹，再回来点它；或者在 Orca 右边栏的“智能体会话历史”里选“全部”，找到它，从那里打开。')
  assert.equal(why('cline:in'), 'Orca 不替插件打开 Cline 的会话。在 Orca 右边栏的“智能体会话历史”里选“全部”，找到它，从那里打开。')
})

test('a right-click on a session that Orca alone lists, or its ⋯, opens a menu with what can be done with it; 打开 there is the row’s 打开, and why it did not work is in the row until that is tried again', async () => {
  const cline = { kind: 'cline', name: 'Cline' }
  await all(ownList([listed({ workspaceId: 'w1' }), listed({ id: 'x', agent: cline, title: '改样式' })]))
  let answer: (how: unknown) => void = () => {}
  page.answers['session.openInOrca'] = () => new Promise((resolve) => { answer = resolve })
  const its = row('codex:codex')
  assert.equal(await rightClick(page, its), true)
  assert.deepEqual([menuIn(page)?.getAttribute('aria-label'), entriesIn(page)], ['修支付', ['打开', '在终端里打开', '复制标题', '复制会话 ID']])
  const entry = () => menuIn(page)!.querySelector<HTMLButtonElement>('[role=menuitem]')!
  entry().click()
  await page.tick(0)
  const button = () => row('codex:codex').querySelector<HTMLButtonElement>('.btn')!
  assert.deepEqual([page.last('session.openInOrca'), menuIn(page), button().textContent, button().disabled], [{ workspaceId: 'w1', agent: 'codex', sessionId: 'codex', way: 'chat' }, null, '正在打开…', true])
  row('codex:codex').querySelector<HTMLElement>('.t')!.click()
  row('codex:codex').querySelector<HTMLElement>('.more')!.click()
  await page.tick(0)
  assert.deepEqual([page.count('session.openInOrca'), entry().disabled, entry().title], [1, true, '正在打开…'], 'nor is it asked for twice at once')
  answer(fail('failed', '找不到它原来的文件夹 /web'))
  await page.tick(0)
  const says = () => wordsIn(row('codex:codex')).includes('没有打开：找不到它原来的文件夹 /web')
  assert.deepEqual([says(), page.root.querySelector('.toast'), button().textContent], [true, null, '打开'])
  await page.click('我的')
  assert.equal(says(), false, 'the list was read anew')

  await rightClick(page, row('cline:x'))
  assert.deepEqual([entriesIn(page), entry().disabled, entry().title], [['打开', '复制标题', '复制会话 ID'], true, 'Orca 不替插件打开 Cline 的会话。在 Orca 右边栏的“智能体会话历史”里选“全部”，找到它，从那里打开。'])
})

const IN_CHAT = '它在 Orca 的聊天里。已经切到它的工作区，点聊天标签“修支付”就能接着用'

test('one that Orca has in a chat says so in its row, and not as something that failed; a copy of it goes on in a terminal, by the button there or from the menu', async () => {
  const copy = { workspaceId: 'w9', agent: 'codex', sessionId: 'codex' }
  await all(ownList([listed({ workspaceId: 'w1' }), listed({ id: 'other', title: '别的' })]), { 'session.openInOrca': { said: IN_CHAT, copy } })
  const its = () => row('codex:codex')
  await rightClick(page, its())
  assert.deepEqual(entriesIn(page), ['打开', '在终端里打开', '复制标题', '复制会话 ID'], 'nobody knows yet that it is in a chat')
  await page.key('[role=menu]', 'Escape')
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.equal(wordsIn(its().querySelector('.note.plain')!), `${IN_CHAT} 在终端里接着聊 接着聊的是一份副本，原来的聊天不变`)
  assert.equal(page.root.querySelector('.danger, [role=alert]'), null)
  assert.equal(row('codex:other').querySelector('.note'), null)
  await rightClick(page, its())
  assert.deepEqual(entriesIn(page), ['打开', '在终端里接着聊', '复制标题', '复制会话 ID'])

  let answer: (how: unknown) => void = () => {}
  page.answers['session.copyInTerminal'] = () => new Promise((resolve) => { answer = resolve })
  menuIn(page)!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')[1].click()
  await page.tick(0)
  const button = () => its().querySelector<HTMLButtonElement>('.note .btn')!
  assert.deepEqual([page.last('session.copyInTerminal'), button().textContent, button().disabled], [copy, '正在打开…', true])
  answer(null)
  await page.tick(0)
  assert.deepEqual([button().textContent, page.root.querySelector('.toast, [role=alert]')], ['在终端里接着聊', null], 'Orca shows the terminal')
  await page.click('[data-key="ann/codex:codex"] .note .btn')
  answer(fail('failed', '找不到它原来的文件夹 /web'))
  await page.tick(0)
  assert.equal(page.count('session.copyInTerminal'), 2)
  assert.deepEqual([wordsIn(its().querySelector('[role=alert]')!), Boolean(button())], ['没有打开：找不到它原来的文件夹 /web', true])
  await page.click('我的')
  assert.equal(its().querySelector('.note'), null, 'the list was read anew')

  page.answers['session.openInOrca'] = { said: IN_CHAT, copy: null }
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.deepEqual([wordsIn(its().querySelector('.note.plain')!), page.find('在终端里接着聊')], [IN_CHAT, null], 'Orca copies none of this agent')
})

test('a session is opened in a chat unless this person has it otherwise for all of them, or wants the other way for this one; there is nothing to say once it is in front', async () => {
  const copy = { workspaceId: 'w1', agent: 'codex', sessionId: 'codex' }
  await all(ownList([listed({ workspaceId: 'w1' }), listed({ id: 'runs', title: '开着的', state: 'idle' })]), { 'session.openInOrca': { said: '', copy } })
  const way = () => (page.last('session.openInOrca') as { way: string }).way
  const inMenu = async (words: string) => {
    await rightClick(page, row('codex:codex'))
    ;[...menuIn(page)!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((one) => one.textContent === words)!.click()
    await page.tick(0)
  }
  await inMenu('在终端里打开')
  assert.equal(way(), 'terminal')
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.deepEqual([way(), row('codex:codex').querySelector('.note'), page.root.querySelector('.toast')], ['chat', null, null])
  await rightClick(page, row('codex:codex'))
  assert.deepEqual(entriesIn(page), ['打开', '在终端里接着聊', '复制标题', '复制会话 ID'], 'of what is in a chat only a copy goes on in a terminal')
  await page.key('[role=menu]', 'Escape')
  await rightClick(page, row('codex:runs'))
  assert.deepEqual(entriesIn(page), ['打开', '复制标题', '复制会话 ID'], 'one that is open is gone to, wherever that is')
  await page.key('[role=menu]', 'Escape')

  await page.click('设置')
  const choice = () => [...page.root.querySelectorAll('[aria-label="打开会话用"] button')].map((one) => [one.textContent, one.getAttribute('aria-checked')])
  assert.deepEqual(choice(), [['聊天', 'true'], ['终端', 'false']])
  await page.click('终端')
  assert.deepEqual(choice(), [['聊天', 'false'], ['终端', 'true']])
  await page.tick(500)
  assert.equal((page.storage.panel as { opensIn: string }).opensIn, 'terminal', 'it is remembered')
  await page.click('我的')
  await page.click('[data-key="ann/codex:codex"] .btn')
  assert.equal(way(), 'terminal')
  await page.click('我的')
  await inMenu('在聊天里打开')
  assert.equal(way(), 'chat')
})

test('one that could only be opened in a terminal, as Orca does not know its folder, says so in its row, and offers to add that folder, by its name', async () => {
  const said = '它的文件夹 C:\\Users\\Administrator 没有加到 Orca 里，所以只能开在终端里'
  await all(ownList([listed({ agent: { kind: 'claude', name: 'Claude' } })]), { 'session.openInOrca': { said, copy: null, folder: 'C:\\Users\\Administrator' }, 'session.addFolder': fail('failed', 'Orca 没有加上') })
  const its = () => wordsIn(row('codex').querySelector('.note.plain')!)
  await page.click('[data-key="ann/codex"] .btn')
  assert.equal(its(), `${said} 把文件夹 Administrator 加到 Orca 它会出现在 Orca 左边栏的项目里`)
  await page.click('把文件夹 Administrator 加到 Orca')
  assert.deepEqual([page.last('session.addFolder'), its().endsWith('没有加上：Orca 没有加上')], [{ agent: 'claude', sessionId: 'codex' }, true])
  page.answers['session.addFolder'] = 'C:\\Users\\Administrator'
  await page.click('把文件夹 Administrator 加到 Orca')
  assert.equal(its(), '文件夹 C:\\Users\\Administrator 加到 Orca 里了。关掉刚才那个终端，再打开它，就是聊天')
})

test('one of Claude’s own that is in a chat says so where it was asked for: in its row, on its page, or on top from the team’s list', async () => {
  const copy = { workspaceId: 'w9', agent: 'claude', sessionId: 'own' }
  const onServer = session({ id: 'srv', title: '我的会话', mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', here: true, composer: { kind: 'own' } })
  await all(ownList([own({ here: true, sharedId: 'srv', visibility: 'team' })]), { 'panel.open': opening(joined, teamView({ sessions: [onServer] })), 'session.get': onServer, 'session.show': { said: IN_CHAT, copy }, 'session.copyInTerminal': null })
  const choose = async (words: string) => {
    await rightClick(page, '[data-key="ann/own"]')
    ;[...menuIn(page)!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((one) => one.textContent === words)!.click()
    await page.tick(0)
  }
  await choose('在 Orca 里打开')
  assert.ok(wordsIn(row('own').querySelector('.note.plain')!).startsWith(IN_CHAT))
  await page.click('[data-key="ann/own"] .note .btn')
  assert.deepEqual([page.last('session.copyInTerminal'), page.root.querySelector('.toast')], [copy, null])

  await page.click('团队')
  await choose('在 Orca 里打开')
  assert.equal(page.root.querySelector('.toast span')?.textContent, `「我的会话」：${IN_CHAT}。`)
  await choose('在终端里接着聊')
  assert.equal(page.count('session.copyInTerminal'), 2)
  await page.click('知道了')

  await page.click('[data-key="ann/own"]')
  await page.click('.right .head .btn:not(.ghost)')
  assert.deepEqual([wordsIn(page.root.querySelector('.right .note.plain')!), page.root.querySelector('.toast')], [`${IN_CHAT} 在终端里接着聊 接着聊的是一份副本，原来的聊天不变`, null])
})

test('one of Claude’s that the plugin has not read gives that as the reason, and not that it cannot read Claude’s', async () => {
  await all(ownList([listed({ agent: { kind: 'claude', name: 'Claude' }, title: '在 WSL 里的' })]))
  assert.ok(page.shows('没有“共享”按钮的 Claude 会话，插件没读到') && page.shows('到那台 WSL 电脑的列表里共享') && !page.shows('还不能共享给同事'), page.text())
})

test('two agents that call a session the same have a row each', async () => {
  await all(ownList([own({ id: 'same', title: '甲' }), listed({ id: 'same', title: '乙' }), listed({ id: 'same', agent: { kind: 'gemini', name: 'Gemini' }, title: '丙' })]))
  assert.deepEqual(['same', 'codex:same', 'gemini:same'].map((key) => row(key).querySelector('.t')?.textContent), ['甲', '乙', '丙'])
})

test('what a session is at in Orca shows on its row: at work, waiting for this person, or just open; and follows when it changes, without the list being read more than once in three seconds', async () => {
  let state: 'working' | 'waiting' | 'idle' | 'closed' = 'working'
  await all(() => ownList([listed({ state })]))
  const signs = () => [Boolean(row('codex:codex').querySelector('[aria-label="正在运行"]')), wordsIn(row('codex:codex')).includes('在等你'), wordsIn(row('codex:codex')).includes('在 Orca 里开着')]
  assert.deepEqual(signs(), [true, false, false])
  state = 'waiting'
  await page.post({ what: 'agents' })
  assert.deepEqual(signs(), [false, true, false])
  const before = page.count('computers.allSessions')
  state = 'idle'
  for (let nth = 0; nth < 5; nth++) await page.post({ what: 'agents' })
  assert.equal(page.count('computers.allSessions'), before, 'not at once again')
  await page.tick(3_000)
  assert.deepEqual([signs(), page.count('computers.allSessions')], [[false, false, true], before + 1])
  state = 'closed'
  await page.post({ what: 'agents' })
  await page.tick(3_000)
  assert.deepEqual(signs(), [false, false, false])
})

test('one that is open in Orca is looked at again now and then, as Orca does not tell when it has ended; with none open, nothing is asked', async () => {
  let state: 'idle' | 'closed' = 'idle'
  await all(() => ownList([listed({ state })]))
  const isOpen = () => wordsIn(row('codex:codex')).includes('在 Orca 里开着')
  assert.equal(isOpen(), true)
  state = 'closed'
  await page.tick(35_000)
  assert.equal(isOpen(), false)
  const before = page.count('computers.allSessions')
  await page.tick(120_000)
  assert.equal(page.count('computers.allSessions'), before)
})

test('news of the agents does not cut off a list that takes long to be read, and is nothing to another computer’s list or to the team’s', async () => {
  await all(ownList([]), { 'computers.list': [thisComputer, box] })
  let release!: (list: unknown) => void
  page.answers['computers.allSessions'] = () => new Promise((resolve) => { release = resolve })
  const asked = page.count('computers.allSessions')
  for (let nth = 0; nth < 4; nth++) {
    await page.post({ what: 'agents' })
    await page.tick(3_000)
  }
  assert.equal(page.count('computers.allSessions'), asked + 1)
  page.answers['computers.allSessions'] = ownList([listed({ title: '后来的' })])
  release(ownList([listed()]))
  await page.tick(0)
  assert.ok(page.shows('修支付'), page.text())
  await page.tick(3_000)
  assert.ok(page.shows('后来的'), 'what was told of meanwhile is read once that is done')
  for (const elsewhere of ['开发机', '团队']) {
    await page.click(elsewhere)
    await page.tick(4_000)
    const before = page.count('computers.allSessions')
    await page.post({ what: 'agents' })
    await page.tick(4_000)
    assert.equal(page.count('computers.allSessions'), before, elsewhere)
  }
})

test('while Orca has not listed the sessions, it says why, and Claude’s are there all the same; the list is read again on 重试', async () => {
  const reasons = { reading: /Orca 还在找其他 AI 工具（比如 Codex）的会话，找完会自己出现在这里/, old: /你的 Orca 版本太旧/, not_allowed: /Orca 没有允许这个插件看/ }
  for (const [kind, why] of Object.entries(reasons)) {
    await all(ownList([own()], { orca: { kind: kind as keyof typeof reasons } }))
    assert.ok(page.shows(why) && page.shows('我的会话') && page.find('共享'), page.text())
    page.close()
    await all(ownList([], { orca: { kind: kind as keyof typeof reasons } }))
    assert.ok(page.shows('笔记本（这台）上没有 Claude 的会话') && page.shows(why), page.text())
    page.close()
  }
  await all(ownList([own()], { orca: { kind: 'failed', why: 'the service is not running yet' } }))
  assert.ok(page.shows('这次没能从 Orca 拿到其他 AI 工具（比如 Codex）的会话（the service is not running yet）。') && page.shows('我的会话'), page.text())
  page.answers['computers.allSessions'] = ownList([own(), listed()])
  await page.click('重试')
  assert.ok(page.shows('修支付') && !page.shows('没能从 Orca 拿到'), page.text())
})

test('on another computer it says that Orca tells of its own computer’s sessions alone; and of one in WSL, where to look', async () => {
  const wsl: Computer = { place: 'wsl:Ubuntu', hostId: 'h3', name: 'WSL Ubuntu', online: true }
  await all(({ hostId }: { hostId: string }) => (hostId === 'h1' ? ownList([listed()]) : ownList(hostId === 'h2' ? [own({ hostId })] : [], { orca: { kind: 'elsewhere' } })), { 'computers.list': [thisComputer, box, wsl] })
  assert.equal(page.shows('这里只有 Claude 的会话'), false)
  await page.click('开发机')
  assert.ok(page.shows('我的会话') && page.shows('Orca 只把它所在那台电脑上的会话告诉插件，别的电脑上其他 AI 工具（比如 Codex）的会话这里看不到。'), page.text())
  await page.click('WSL Ubuntu')
  assert.ok(page.shows('WSL Ubuntu上没有 Claude 的会话') && page.shows('在写着“这台”的那台电脑的列表里'), page.text())
})

test('says that there may be more when Orca gave as many as it gives', async () => {
  const many = Array.from({ length: 200 }, (_, at) => listed({ id: `c${at}`, title: `第 ${at + 1} 个`, updatedAt: NOW - at * 60_000 }))
  await all(ownList(many, { orca: { kind: 'listed', more: true } }))
  assert.equal(page.root.querySelectorAll('[data-key]').length, 200)
  assert.ok(page.shows('Orca 一次最多列出 200 个会话，可能还有更早的没列在这里。') && !page.shows('插件只读这台电脑'), page.text().slice(-200))
  page.answers['computers.allSessions'] = ownList(many)
  await page.post({ what: 'sessions', mine: true })
  assert.equal(page.shows('Orca 一次最多列出'), false)
})
