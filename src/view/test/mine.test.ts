/** 我的: the sessions on all computers, or on the one that is chosen, their groups, and what stands there when there are none or a computer is not connected. Older ones are in mine-older.test.ts, finding one in mine-finding.test.ts, what a row does in mine-row.test.ts. */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer, ListedSession, OwnList, OwnSession } from '../../protocol'
import { CODEX, NOON, fail, joined, listed, open, opening, own, ownList, sample, session, teamView, thisComputer, wordsIn, type Page } from './kit'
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

test('lists the shared ones first, then the others by the day they were used, each group with how many', async () => {
  const sessions = [
    own({ id: 'a', title: '共享过的', sharedId: 's9', visibility: 'team', role: 'edit', updatedAt: NOW - 50 * DAY }),
    own({ id: 'b', title: '指定同事的', sharedId: 's8', visibility: 'people', grants: [{ userId: 'cat', name: '陈', role: 'view' }, { userId: 'bob', name: '博', role: 'edit' }], updatedAt: NOW - DAY }),
    own({ id: 'c', title: '最近的', updatedAt: NOW - 2 * DAY, state: 'working', doing: { name: 'Edit', about: 'src/login.ts' } }),
    own({ id: 'd', title: '存上去只有我能看的', sharedId: 's7', visibility: 'private', updatedAt: NOW - 3 * DAY }),
    own({ id: 'e', title: '很久以前的', updatedAt: NOW - 40 * DAY })
  ]
  await mine({ 'computers.sessions': sessions })
  assert.deepEqual([...page.root.querySelectorAll('.group')].map(wordsIn), ['已经共享 2', '最近 7 天 2', '更早 1'])
  assert.ok(page.shows('全团队能看、能发话') && page.shows('博能发话，陈能看') && page.shows('正在改 src/login.ts') && page.shows('很久以前的'), page.text())
  assert.deepEqual([...page.root.querySelectorAll('[data-key] .btn')].map(wordsIn), ['共享设置', '共享设置', '共享', '共享', '共享'])
})

test('a session of one’s own says its project and what was said last, and that it is for its owner to say yes when it waits', async () => {
  await mine({
    'computers.sessions': [
      own({ id: 'w', title: '等着的', project: 'shop', state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' }, inChat: true, updatedAt: NOW - DAY }),
      own({ id: 'q', title: '在问的', state: 'waiting', doing: { name: 'AskUserQuestion', about: '', at: NOW - 3 * 3_600_000, asks: [{ text: '用方案一还是方案二？', options: [] }] }, inChat: false, updatedAt: NOW - DAY }),
      own({ id: 'u', title: '不知道等什么的', state: 'waiting', updatedAt: NOW - DAY }),
      own({ id: 'i', title: '停着的', project: 'web', state: 'idle', preview: { from: 'agent', text: '登录修好了，测试都过' }, updatedAt: NOW - 2 * DAY })
    ]
  })
  const [waiting, idle, asking, unknown] = ['w', 'i', 'q', 'u'].map((id) => wordsIn([...page.root.querySelectorAll('[data-key]')].find((row) => row.getAttribute('data-key')?.endsWith(`/${id}`))!))
  assert.ok(waiting.includes('要你本人批准') && waiting.includes('shop') && waiting.includes('想运行 rm -rf build'), waiting)
  assert.ok(asking.includes('AI 在问你') && asking.includes('问：用方案一还是方案二？') && asking.includes('3 小时前开始等') && !asking.includes('批准'), asking)
  assert.ok(unknown.includes('在等你') && !unknown.includes('批准'), unknown)
  const hints = ['w', 'q', 'u'].map((id) => page.root.querySelector(`[data-key$="/${id}"] .chip.warn`)?.getAttribute('title'))
  assert.deepEqual(hints, ['到这个会话的聊天里点同意，它才往下做。', '到这个会话的终端里回答，它才往下做。', '到 Orca 的这个会话里看它在等什么。'], 'where it is, as far as Orca says')
  assert.ok(idle.includes('登录修好了，测试都过') && idle.includes('web') && !idle.includes('要你本人批准'), idle)
})

test('once a session is not on the server any more, its row does not go on saying which step it was at then', async () => {
  const running = (about: Partial<ListedSession>) => own({ id: 'r', title: '还在跑的', state: 'working', updatedAt: NOW, ...about })
  await mine({ 'computers.sessions': [running({ sharedId: 's9', visibility: 'team', doing: { name: 'Bash', about: 'npm test' } })] })
  assert.ok(page.shows('正在运行 npm test'), page.text())
  page.answers['computers.sessions'] = [running({ preview: { from: 'agent', text: '在改登录' } })]
  await page.post({ what: 'sessions', mine: true })
  await page.tick(5_000)
  assert.ok(!page.shows('npm test') && page.shows('在改登录'), page.text())
})

test('says on which computer there are no sessions, and where to look then: with one computer otherwise than with two', async () => {
  await mine({ 'computers.sessions': [] })
  assert.equal(page.root.querySelector('.searchbox'), null, 'there is nothing to look through')
  assert.ok(page.shows('笔记本（这台）上没有会话') && page.shows('Orca 在这台电脑上也没有找到任何 AI 工具（Claude、Codex、Gemini 等）的会话。') && page.shows('点上面的“＋ 添加电脑”。'), page.text())
  assert.equal(page.root.querySelector('[aria-label="哪台电脑上的会话"]'), null, 'one computer needs no choosing')
  page.close()
  await mine({ 'computers.sessions': [], 'computers.list': [thisComputer, box] })
  assert.ok(page.shows('你的电脑上都没有会话') && !page.shows('在上面换一台电脑。'), page.text())
  await page.click('笔记本（这台）')
  assert.ok(page.shows('笔记本（这台）上没有会话') && page.shows('在上面换一台电脑。'), page.text())
})

test('the sessions of all computers are one list, and those of one alone once it is chosen; an answer about another that comes later changes nothing', async () => {
  let release!: (sessions: OwnSession[]) => void
  const slow = new Promise<OwnSession[]>((resolve) => { release = resolve })
  const answers = { 'computers.list': [thisComputer, box], 'computers.sessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? [own({ title: '笔记本上的' })] : [own({ id: 'x', title: '开发机上的' })]) }
  await mine(answers)
  assert.ok(page.shows('笔记本上的') && page.shows('开发机上的'), page.text())
  page.answers['computers.sessions'] = ({ hostId }: { hostId: string }) => (hostId === 'h1' ? slow : [own({ id: 'x', title: '开发机上的' })])
  await page.post({ what: 'computers' }) // the list of this computer is being read again, slowly
  await page.click('开发机')
  assert.ok(page.shows('开发机上的') && !page.shows('笔记本上的'), page.text())
  release([own({ title: '笔记本上来晚的' })])
  await page.tick(0)
  assert.ok(page.shows('开发机上的') && !page.shows('来晚的'), page.text())
  assert.notEqual((page.storage.panel as { ownView?: { place: string } } | undefined)?.ownView?.place, 'ssh:box', 'not saved before half a second has passed')
  await page.tick(600)
  assert.equal((page.storage.panel as { ownView: { place: string } }).ownView.place, 'ssh:box', 'the computer chosen is the one shown next time')
})

test('while the sessions of one computer are read, those of the others are there; once it is chosen alone, they are not on screen', async () => {
  let release!: (sessions: OwnSession[]) => void
  const slow = new Promise<OwnSession[]>((resolve) => { release = resolve })
  await mine({ 'computers.list': [thisComputer, box], 'computers.sessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? [own({ title: '笔记本上的' })] : slow) })
  assert.ok(page.shows('正在读「开发机」上的会话') && page.shows('笔记本上的'), page.text())
  await page.click('开发机')
  assert.ok(page.shows('正在读取') && !page.shows('笔记本上的'), page.text())
  release([own({ id: 'x', title: '开发机上的' })])
  await page.tick(0)
  assert.ok(page.shows('开发机上的') && !page.shows('正在读取'))
})

test('a computer that is not connected says so, and why when a colleague has its account now', async () => {
  const away: Computer = { place: 'ssh:box', hostId: null, name: 'SSH 电脑（项目 api）', online: false }
  await mine({ 'computers.list': [thisComputer, away, { ...away, place: 'ssh:other', name: '共用的开发机', hostId: 'h3', usedBy: '博' }] })
  assert.ok(page.shows('「SSH 电脑（项目 api）」还没连接，那里的看不到') && page.shows('「共用的开发机」看不到：这台电脑上的系统账号现在由 博 使用') && page.shows('我的会话'), 'the list of the others stands')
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
  const heads = () => [...page.root.querySelectorAll('.group')].map((head) => [wordsIn(head), head.getAttribute('aria-expanded')])
  const rows = () => [...page.root.querySelectorAll('[data-key]')].map((row) => row.getAttribute('data-key'))
  assert.deepEqual(heads(), [['昨天 1', 'true'], ['更早 1', 'true'], ['Orca 机器人自动跑的 3 个', 'false']])
  assert.ok(!page.shows('Look around') && !page.shows('Tidy-up'), page.text())
  assert.equal(page.shows('还不能共享给同事'), false, 'no session of a person’s is of Codex')
  await page.click('Orca 机器人自动跑的')
  assert.ok(page.shows('这些是 Orca 的机器人定时自己跑的，不是你开的。不想要，就在那个机器人的“Bot 设置”里关掉“巡视”（Look around）和“记忆维护”（Tidy-up）。'), page.text())
  assert.deepEqual(rows(), ['ann/own', 'ann/old', 'ann/codex:b1', 'ann/codex:b2', 'ann/codex:b3'])
  await page.click('Orca 机器人自动跑的')
  assert.equal(page.shows('Look around'), false)

  // Its owner gives one of them a name of their own: it is a session like any other from then on.
  page.answers['computers.allSessions'] = ownList([own({ title: '修登录' }), listed({ id: 'b1', title: '看看有什么要我处理' })])
  await page.post({ what: 'sessions', mine: true })
  assert.deepEqual(heads(), [['今天 2', 'true']])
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
  assert.ok(page.shows('brand-new 的会话点开以后在 Orca 里看，还不能共享给同事。') && page.shows('没有“共享”按钮的 Codex 会话，插件没读到。Windows 上多半是在 WSL 里开的：到那台 WSL 电脑的列表里共享。'), page.text())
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
  assert.equal(wordsIn(row('brand-new:new')), 'B 更早的 brand-new · 40 天前 不在 Orca 的工作区里')
  assert.equal(row('brand-new:new').querySelector('button:not(.more)'), null, 'where there is no way to open it there is nothing to press')
})

test('a session has a button wherever there is a way to open it: Orca resumes it in its workspace, or the worker finds its folder; else its row says what to do', async () => {
  const [codex, pi, cursor, cline] = [['codex', 'Codex'], ['pi', 'Pi'], ['cursor', 'Cursor'], ['cline', 'Cline']].map(([kind, name]) => ({ kind, name }))
  await all(ownList([codex, pi, cursor, cline].flatMap((agent) => [listed({ id: 'in', agent, workspaceId: 'w1' }), listed({ id: 'out', agent, workspaceId: null })])))
  const has = (kind: string) => ['in', 'out'].map((id) => row(`${kind}:${id}`).querySelector('.btn')?.textContent ?? [...row(`${kind}:${id}`).querySelectorAll('.facts [title]')].at(-1)!.textContent)
  assert.deepEqual(['codex', 'pi', 'cursor', 'cline'].map(has), [['打开', '打开'], ['打开', '打开'], ['打开', '不在 Orca 的工作区里'], ['插件打不开', '插件打不开']])
  const why = (key: string) => [...row(key).querySelectorAll<HTMLElement>('.facts [title]')].at(-1)!.title
  assert.equal(why('cursor:out'), '它的文件夹没有加到 Orca 里，Cursor 的会话只能在它自己的工作区里接着打开。先在 Orca 里打开它原来的文件夹，再回来点它；或者在 Orca 右边栏的“智能体会话历史”里选“全部”，找到它，从那里打开。')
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
  assert.deepEqual(entriesIn(page), ['转到', '复制标题', '复制会话 ID'], 'one that is open is gone to, wherever that is')
  await page.key('[role=menu]', 'Escape')

  await page.click('设置')
  await page.click('更多')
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
  const onServer = session({ id: 'srv', title: '我的会话', mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', here: true, state: 'closed', composer: { kind: 'own' } })
  await all(ownList([own({ here: true, state: 'closed', sharedId: 'srv', visibility: 'team' })]), { 'panel.open': opening(joined, teamView({ sessions: [onServer] })), 'session.get': onServer, 'session.show': { said: IN_CHAT, copy }, 'session.copyInTerminal': null })
  const choose = async (words: string) => {
    await rightClick(page, '[data-key="ann/own"]')
    ;[...menuIn(page)!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((one) => one.textContent === words)!.click()
    await page.tick(0)
  }
  await choose('在 Orca 里打开')
  assert.ok(wordsIn(row('own').querySelector('.note.plain')!).startsWith(IN_CHAT))
  await page.click('[data-key="ann/own"] .note .btn')
  assert.deepEqual([page.last('session.copyInTerminal'), page.root.querySelector('.toast')], [copy, null])

  await page.click('同事的')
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
  for (const elsewhere of ['开发机', '同事的']) {
    await page.click(elsewhere)
    await page.tick(4_000)
    const before = page.count('computers.allSessions')
    await page.post({ what: 'agents' })
    await page.tick(4_000)
    assert.equal(page.count('computers.allSessions'), before, elsewhere)
  }
})

test('while Orca has not listed the sessions, it says why, and Claude’s are there all the same; the list is read again on 重试', async () => {
  const reasons = { reading: /Orca 还在找会话，找完会自己补到这里/, old: /看不出哪些在 Orca 里开着：你的 Orca 版本太旧/, not_allowed: /Orca 没有允许这个插件看/ }
  for (const [kind, why] of Object.entries(reasons)) {
    await all(ownList([own()], { orca: { kind: kind as keyof typeof reasons } }))
    assert.ok(page.shows(why) && page.shows('我的会话') && page.find('共享'), page.text())
    page.close()
    await all(ownList([], { orca: { kind: kind as keyof typeof reasons } }))
    assert.ok(page.shows('笔记本（这台）上没有会话') && page.shows(why), page.text())
    page.close()
  }
  await all(ownList([own()], { orca: { kind: 'failed', why: 'the service is not running yet' } }))
  assert.ok(page.shows('这次没能从 Orca 拿到会话（the service is not running yet）。') && page.shows('我的会话'), page.text())
  page.answers['computers.allSessions'] = ownList([own(), listed()])
  await page.click('重试')
  assert.ok(page.shows('修支付') && !page.shows('没能从 Orca 拿到'), page.text())
})

test('on another computer there is what the program there has read, and nothing is said to be missing; an empty one says so', async () => {
  const wsl: Computer = { place: 'wsl:Ubuntu', hostId: 'h3', name: 'WSL Ubuntu', online: true }
  await all(({ hostId }: { hostId: string }) => (hostId === 'h1' ? ownList([listed()]) : ownList(hostId === 'h2' ? [own({ hostId })] : [], { orca: { kind: 'elsewhere' } })), { 'computers.list': [thisComputer, box, wsl] })
  await page.click('开发机')
  assert.ok(page.shows('我的会话') && !page.shows('这里只有'), page.text())
  await page.click('WSL Ubuntu')
  assert.ok(page.shows('WSL Ubuntu上没有会话') && !page.shows('Orca 在这台电脑上'), page.text())
})

test('one that the plugin has read is opened from its row as one that only Orca lists: where that cannot be, the row says why and offers no button', async () => {
  const of = (kind: string, about: Partial<ListedSession>) => own({ id: `${kind}:1`, agent: { kind, name: kind }, title: `${kind} 的`, here: true, ...about })
  await all(ownList([of('cursor', { workspaceId: 'w1' }), of('gemini', { workspaceId: null }), of('grok', {}), of('cline', { workspaceId: 'w1' }), of('pi', { workspaceId: null })]))
  const opens = (kind: string) => [...row(`${kind}:1`).querySelectorAll('.btn')].map((button) => button.textContent).join('、')
  assert.deepEqual(['cursor', 'gemini', 'grok', 'cline', 'pi'].map(opens), ['在 Orca 里打开、共享', '共享', '在 Orca 里打开、共享', '共享', '在 Orca 里打开、共享'], 'Orca did not list the one of grok, so nobody knows yet')
  assert.ok(wordsIn(row('gemini:1')).endsWith('不在 Orca 的工作区里') && wordsIn(row('cline:1')).endsWith('插件打不开'), page.text())
})

test('one of Codex’s that the plugin has read is shared from its row and opened in Orca from there, says what it is at, and opens in the panel once it is on the server', async () => {
  const codexs = (about: Partial<ListedSession>) => own({ id: 'codex:c1', agent: CODEX, title: '修支付', branch: 'pay', composer: { kind: 'none', why: 'agent' }, workspaceId: 'w1', updatedAt: NOW - DAY, ...about })
  await all(ownList([codexs({ state: 'waiting', here: true, preview: { from: 'agent', text: '改好了' } })]), { 'session.show': null })
  assert.equal(wordsIn(row('codex:c1')), '修支付 在等你 转到 共享 Codex： 改好了 Codex · web · 分支 pay · 1 天前')
  await page.click('转到')
  assert.deepEqual(page.last('session.show'), { hostId: 'h1', sessionId: 'codex:c1', way: 'chat' })
  await page.click('共享')
  assert.ok(page.root.querySelector('[role=dialog]'), page.text())
  page.close()
  await all(ownList([codexs({ state: 'idle', here: true, sharedId: 's9', visibility: 'team', role: 'view', workspaceId: undefined })]), { 'session.get': session({ id: 's9', agent: CODEX, mine: true, sourceId: 'codex:c1', hostId: 'h1', title: '修支付' }) })
  assert.equal(wordsIn(row('codex:c1')), '修支付 转到 共享设置 Codex · web · 分支 pay · 1 天前 · 在 Orca 里开着 全团队能看', 'its title leads to it by now, and 转到 to where it is open')
  await page.click('[data-key="ann/codex:c1"] .t')
  assert.equal(page.last('session.page') && (page.last('session.page') as { id: string }).id, 's9')
})

test('of which agents sessions can be shared is what the worker says, whichever these are', async () => {
  const strange = listed({ agent: { kind: 'brand-new', name: 'brand-new' }, title: '查图片' })
  const cannot = 'brand-new 的会话点开以后在 Orca 里看，还不能共享给同事。'
  await all(ownList([strange]))
  assert.ok(page.shows(cannot), page.text())
  page.close()
  await all(ownList([listed({ agent: { kind: 'gemini', name: 'Gemini' }, title: '查图片' })], { orca: { kind: 'failed', why: '没有回答' } }))
  assert.equal(page.shows('还不能共享给同事'), false, page.text())
  assert.ok(page.shows('这里只有插件自己读到的会话，看不出哪些在 Orca 里开着：这次没能从 Orca 拿到会话（没有回答）。'), page.text())
})

test('says why the sessions of other agents are not here or cannot be shared, of all that it goes for at once, and how many there are that cannot be read', async () => {
  const says: [Partial<OwnList>, here: string, there: string][] = [
    [{ others: { codex: { kind: 'old_server' }, gemini: { kind: 'old_server' } } }, '团队服务器更新以后才能共享 Codex、Gemini 的会话。', '团队服务器更新以后才能共享 Codex、Gemini 的会话，这台电脑上的到那时才列得出来。'],
    [{ others: { codex: { kind: 'off' } } }, '团队服务器上共享 Codex 会话这一块被管理员关掉了，现在不能共享。', '现在不能共享，这里也列不出来。'],
    [{ others: { hermes: { kind: 'no_database' } } }, '这台电脑上有 Hermes 的会话，但是读不了：它们存在数据库里，要 Node 22.13 或更新的版本。', '那台电脑装上以后，断开再连接一次。'],
    [{ others: {}, agents: ['claude'], isOld: true }, '', '这台电脑上的程序是旧版，只会读 Claude 的会话。'],
    [{ others: { codex: { kind: 'read', unreadable: 7 } } }, '更新 Orca 以后再看。', '还有 7 个 Codex 会话这里读不了，不能共享，里面可能有程序自己跑的：它们是压缩起来存的，要 Node 22.15 或更新的版本才打得开。']
  ]
  for (const [about, here, there] of says) {
    const isRead = !about.isOld && (about.others!.codex?.kind ?? 'read') === 'read'
    await all(({ hostId }: { hostId: string }) => ownList(hostId === 'h1' ? [listed({ workspaceId: 'w1' })] : [], { ...about, ...(hostId !== 'h1' && { orca: { kind: 'elsewhere' } }) }), { 'computers.list': [thisComputer, box] })
    assert.ok(page.shows(here) && page.shows('修支付'), page.text())
    assert.equal(page.shows('没有“共享”按钮的 Codex 会话'), isRead, 'one reason at a time')
    await page.click('开发机')
    assert.ok(page.shows(there), page.text())
    page.close()
  }
})
