import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panelModule from './panel'
import type { Delivery, OwnSession, Page, Session, SessionDetails, Status } from './protocol'

const ann = { id: 'ann', name: '安' }
const bob = { id: 'bob', name: '博' }
const cat = { id: 'cat', name: '陈' }
const nobody: Status = { me: null, server: '', online: false, problem: '', connects: true }
const joined: Status = { me: { ...ann, isAdmin: false }, server: 'https://team.example.com', online: true, problem: '', connects: true }
const session: Session = {
  id: 's1', title: '修登录', owner: '博', ownerId: 'bob', project: 'web', remote: 'git.example.com/web', branch: 'main', state: 'working', updatedAt: 1,
  visibility: 'team', role: 'edit', mine: false, canOpen: true, canEdit: true, doing: { name: 'Bash', about: 'npm test' }
}
const page: Page = {
  before: null,
  turns: [{
    id: 't1', from: 'person', at: 1, text: '先跑测试', by: cat,
    steps: [{ kind: 'calls', calls: [{ name: 'Bash', about: 'npm test', input: 'command: npm test', output: 'ok', failed: false }] }, { kind: 'text', text: '通过了' }]
  }]
}
const own: OwnSession = { id: 'own', title: '我的会话', state: 'idle', updatedAt: Date.now(), sharedId: null, visibility: 'private' }
const ownShared: OwnSession = { id: 'own2', title: '共享过的', state: 'idle', updatedAt: Date.now(), sharedId: 's9', visibility: 'team', role: 'view' }
const mine: SessionDetails = {
  ...session, id: 's9', title: '共享过的', owner: '安', ownerId: 'ann', mine: true, state: 'idle', role: 'view', grants: [], visits: [{ name: '博', kind: 'view', at: 1 }]
}
const workspaces = [
  { id: 'w1', name: 'main', project: 'web', branch: 'main', computer: '这台', ready: true },
  { id: 'w2', name: 'fix', project: 'web', branch: 'fix', computer: '这台', ready: true }
]

let panel: TestPanel
let answers: Record<string, unknown>
let asked: [name: string, input: unknown][]
const last = (name: string) => asked.findLast(([one]) => one === name)?.[1]
/** What the list on screen was asked for; the sessions that are open somewhere are asked for beside it. */
const listed = () => asked.findLast(([name, input]) => name === 'sessions.list' && (input as { limit: number }).limit !== 200)?.[1]
const shows = (text: string | RegExp) => Boolean(panel.find({ text }))
const drawn = () => JSON.stringify(panel.tree())
const pause = () => new Promise((resolve) => setTimeout(resolve, 20))

/** Opens the panel; `special` are the worker's answers that matter to the test. */
async function open(special: Record<string, unknown> = {}): Promise<void> {
  asked = []
  answers = {
    'team.status': joined, 'team.people': [ann, bob, cat], 'team.rules': { repositories: [], visibility: 'private', keepDays: 0 }, 'team.members': [], 'team.log': [],
    'sessions.list': [session], 'sessions.projects': ['web'], 'session.get': session, 'session.page': page,
    'computers.list': [{ place: 'local', hostId: 'h1', name: '这台', online: true }], 'computers.sessions': [own], 'workspaces.list': workspaces,
    'session.say': { outcome: 'sent', why: '' }, 'session.setAccess': null, 'session.remove': null, 'session.share': { id: 's2', removed: 2, changed: 1 }, 'session.takeOver': { warnings: [] }, ...special
  }
  const names = [...Object.keys(answers), 'team.join', 'team.setRules', 'team.leave', 'team.invite']
  // As the worker does, an answer says what was asked for, or what went wrong; nothing is thrown.
  const requests = Object.fromEntries(names.map((name) => [name, async (input: unknown) => {
    asked.push([name, input])
    const answer = answers[name]
    try {
      return { ok: true, value: await (typeof answer === 'function' ? answer(input) : answer) }
    } catch (error) {
      return { ok: false, kind: 'failed', text: (error as Error).message }
    }
  }]))
  panel = await mount(panelModule, { host: mockHost({ requests }) })
}

afterEach(async () => {
  assert.deepEqual([panel.errors, panel.warnings, panel.refusals.map(({ method, code, message }) => `${method} ${code} ${message}`)], [[], [], []])
  await panel.unmount()
})

test('joins the team, then shows its sessions', async () => {
  await open({ 'team.status': nobody })
  answers['team.join'] = answers['team.status'] = joined
  await panel.type({ label: '服务器地址' }, 'https://team.example.com')
  await panel.type({ label: '你的名字' }, '安')
  await panel.type({ label: '邀请码' }, 'abc')
  await panel.press({ text: '加入' })
  assert.equal(/没有加密/.test(drawn()), false)
  assert.deepEqual(last('team.join'), { server: 'https://team.example.com', name: '安', code: 'abc' })
  assert.ok(shows(/修登录/))
})

test('says why this computer is not connected instead of waiting for ever', async () => {
  const problem = '没能写入 desktop.json，请检查磁盘空间和文件夹权限（ENOSPC）。处理好以后，重新打开 Orca 会再连一次'
  await open({ 'team.status': { ...joined, problem }, 'computers.list': [{ place: 'local', hostId: null, name: '这台', online: false }] })
  assert.ok(drawn().includes(problem) && shows(/修登录/), 'the team’s sessions can be read all the same')
  await panel.select({ label: '团队会话' }, 'mine')
  assert.ok(drawn().includes(problem) && drawn().includes('看不到这台电脑上的会话'))
  assert.equal(panel.find({ type: 'Spinner' }), null)
})

test('searches on Enter, narrows the list down, and gets back to all of it', async () => {
  await open()
  await panel.type({ label: '搜索' }, '回调')
  assert.deepEqual(listed(), { limit: 40 }, 'what is being typed is not searched for yet')
  await panel.submit({ label: '搜索' })
  assert.deepEqual(listed(), { search: '回调', limit: 40 })
  assert.match(drawn(), /找到 1 个/)
  await panel.press({ label: '筛选' })
  await panel.select({ label: '谁的会话' }, 'bob')
  await panel.select({ label: '哪些会话' }, 'running')
  assert.deepEqual(listed(), { search: '回调', ownerId: 'bob', running: true, limit: 40 })
  await assert.rejects(panel.select({ label: '哪些会话' }, 'everyones')) // that is for administrators
  await panel.press({ text: '清除搜索' })
  assert.deepEqual([listed(), panel.valueOf({ label: '搜索' })], [{ ownerId: 'bob', running: true, limit: 40 }, ''])
  assert.equal(/找到/.test(drawn()), false)
})

test('lists who waits for a person first, then what runs, then the rest by when it was used', async () => {
  const waiting = { ...session, id: 'w', title: '等确认的', state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' } }
  const old = { ...session, id: 'o', title: '很久以前的', state: 'closed', doing: null, preview: { from: 'agent', text: '做完了' } }
  await open({ 'sessions.list': ({ running }: { running?: boolean }) => (running ? [session, waiting] : [session, old, waiting]) })
  const places = ['等人确认', '等确认的', '想运行 rm -rf build', '正在运行', '修登录', '正在运行 npm test', '更早', '很久以前的', '做完了'].map((words) => drawn().indexOf(words))
  assert.deepEqual(places, places.toSorted((a, b) => a - b))
  assert.ok(places.every((at) => at >= 0))
})

test('says what a session was at when its computer is not connected, and does not call it closed', async () => {
  const lost = { ...session, state: 'closed', lastState: 'working', doing: null, preview: { from: 'agent', text: '做完了' } }
  await open({ 'sessions.list': ({ running }: { running?: boolean }) => (running ? [] : [lost]), 'session.get': lost })
  assert.ok(shows('没连上') && shows('最后看到时在运行'))
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.ok(shows('没连上，最后看到时在运行') && shows(/那台电脑连上以后才能送到/))
  assert.equal(/没开着|没打开|正在运行/.test(drawn()), false)
  answers['session.get'] = { ...lost, lastState: 'waiting' }
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.ok(shows('没连上，最后看到时在等人确认'))
  answers['session.get'] = { ...session, state: 'closed', doing: null }
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.ok(!shows(/没连上/) && shows(/没开着/), 'closed is something else')
})

test('does not promise to open a session whose computer was disconnected', async () => {
  const cut = { ...session, state: 'closed', disconnected: true, doing: null }
  await open({ 'session.get': cut })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.ok(shows(/那台电脑已经断开，消息送不到。要发的话，请 博 重新连接那台电脑/) && !shows(/会先/))
  answers['session.get'] = { ...cut, mine: true }
  await panel.post('changed', { what: 'sessions', mine: true })
  assert.ok(shows(/消息送不到。要发的话，先在“设置和成员 → 我的电脑”里重新连接它/) && !shows(/会先/))
  answers['session.get'] = { ...cut, ownerLeft: true }
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.ok(shows(/博 已经离开团队，消息送不到。要接着做就点上面的“复制一份继续”/) && !shows(/会先/))
})

test('what was half written stays when the owner only lets one read meanwhile', async () => {
  await open()
  await panel.press({ type: 'ListItem', text: /修登录/ })
  await panel.type({ label: '发消息' }, '写了一半')
  answers['session.get'] = { ...session, role: 'view', canEdit: false }
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.equal(panel.find({ label: '发消息' }), null)
  answers['session.get'] = session
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.equal(panel.valueOf({ label: '发消息' }), '写了一半')
})

test('follows a session, says who said what, and shows a message as soon as it is sent', async () => {
  await open()
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.ok(shows('陈') && shows('先跑测试'), 'a message from the panel is shown as its author’s')
  assert.match(drawn(), /正在运行 npm test/)
  await panel.type({ label: '发消息' }, '再补个测试')
  await panel.press({ text: '发送' })
  const { messageId, ...said } = last('session.say') as { messageId: string }
  assert.deepEqual([said, typeof messageId], [{ id: 's1', text: '再补个测试' }, 'string'])
  assert.equal(panel.valueOf({ label: '发消息' }), '')
  assert.ok(shows('再补个测试') && shows(/已送进会话/), 'what was sent is in the conversation at once')

  answers['session.page'] = { ...page, turns: [{ ...page.turns[0], id: 't2', text: '再补个测试', by: ann, steps: [] }, ...page.turns] }
  await panel.post('changed', { what: 'items', sessionId: 's1' })
  assert.ok(shows('再补个测试') && !shows(/已送进会话/), 'and once only when the session has it')
})

test('does not offer to write where the owner has to answer first, or where one may only read', async () => {
  await open({ 'session.get': { ...session, state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' } } })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.equal(panel.find({ label: '发消息' }), null, 'nobody else can answer what the agent asks its owner')
  assert.ok(shows(/等博本人确认：想运行 rm -rf build/))
  await panel.press({ text: '← 返回' })

  answers['session.get'] = { ...session, role: 'view', canEdit: false }
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.equal(panel.find({ label: '发消息' }), null)
  assert.ok(shows('只能看，不能发消息') && panel.find({ text: '复制一份继续' }))
  assert.ok(shows(/请 博 在共享设置里选/))
  await panel.press({ text: '← 返回' })

  answers['session.get'] = { ...session, state: 'closed', doing: null, role: 'view', canEdit: false, ownerLeft: true }
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.ok(shows(/^博 已经离开团队，这个会话停在这里了。你能看，要接着做就点上面的“复制一份继续”。$/) && panel.find({ text: '复制一份继续' }))
  assert.equal(shows(/共享设置里选/), false, 'nobody is there to be asked')
})

test('nothing begun in one session goes on in the next', async () => {
  const other = { ...session, id: 's2', title: '另一个' }
  let answerFirst = () => {}
  await open({ 'sessions.list': [session, other], 'session.get': ({ id }: { id: string }) => (id === 's2' ? other : session) })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  await panel.type({ label: '发消息' }, '给第一个的话')
  await panel.press({ text: '复制一份继续' })
  await panel.press({ text: '← 返回' })
  await panel.press({ type: 'ListItem', text: /另一个/ })
  assert.equal(panel.valueOf({ label: '发消息' }), '')
  assert.ok(panel.find({ text: '复制一份继续' }), 'the question where to copy it to is not asked by itself')
  await panel.press({ text: '← 返回' })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.equal(panel.valueOf({ label: '发消息' }), '给第一个的话', 'a draft waits where it was written')
  assert.ok(shows(/上次写了没发/))
  await panel.press({ text: '← 返回' })

  answers['session.get'] = ({ id }: { id: string }) => (id === 's2' ? other : new Promise((resolve) => (answerFirst = () => resolve(session))))
  const presses = [panel.press({ type: 'ListItem', text: /修登录/ })]
  await pause()
  presses.push(panel.press({ text: '← 返回' }))
  await pause()
  presses.push(panel.press({ type: 'ListItem', text: /另一个/ }))
  await pause()
  answerFirst()
  await Promise.all(presses)
  assert.ok(shows('另一个') && !shows('修登录'), 'an answer that comes too late changes nothing')
})

test('what went wrong when sending stays with the message; elsewhere it names the session', async () => {
  const other = { ...session, id: 's2', title: '另一个' }
  let answer = (_: Delivery) => {}
  await open({ 'sessions.list': [session, other], 'session.get': ({ id }: { id: string }) => (id === 's2' ? other : session) })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  answers['session.say'] = { outcome: 'not_sent', why: '那台电脑现在没有连上' }
  await panel.type({ label: '发消息' }, '在吗')
  await panel.press({ text: '发送' })
  assert.match(drawn(), /没发出去.*那台电脑现在没有连上/)
  assert.equal(panel.valueOf({ label: '发消息' }), '在吗', 'the message is not lost')

  answers['session.say'] = () => new Promise((resolve) => (answer = resolve))
  const sending = panel.press({ text: '发送' })
  await pause()
  const leaving = panel.press({ text: '← 返回' })
  await pause()
  const opening = panel.press({ type: 'ListItem', text: /另一个/ })
  await pause()
  answer({ outcome: 'not_sent', why: '输入框里有字' })
  await Promise.all([sending, leaving, opening])
  assert.match(drawn(), /「修登录」：输入框里有字/)
})

test('tells what surely did not arrive from what may have, and sends the same message again under its name', async () => {
  const other = { ...session, id: 's2', title: '另一个' }
  await open({ 'sessions.list': [session, other], 'session.get': ({ id }: { id: string }) => (id === 's2' ? other : session) })
  const names = () => asked.filter(([name]) => name === 'session.say').map(([, input]) => (input as { messageId: string }).messageId)
  await panel.press({ type: 'ListItem', text: /修登录/ })
  answers['session.say'] = { outcome: 'unsure', why: '那台电脑断开了，不确定送到没有' }
  await panel.type({ label: '发消息' }, '在吗')
  await panel.press({ text: '发送' })
  assert.match(drawn(), /不确定送到没有，你写的话还在.*那台电脑断开了.*先看一眼上面的对话/)
  assert.equal(/没发出去/.test(drawn()), false)
  answers['session.say'] = () => {
    throw new Error('插件没有回应')
  }
  await panel.press({ text: '发送' })
  assert.match(drawn(), /不确定送到没有，你写的话还在.*插件没有回应/, 'without an answer nobody knows either')

  await panel.press({ text: '← 返回' })
  await panel.press({ type: 'ListItem', text: /另一个/ })
  assert.equal(/不确定送到没有/.test(drawn()), false)
  await panel.press({ text: '← 返回' })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.match(drawn(), /不确定送到没有/, 'it still is so when they come back')
  answers['session.say'] = { outcome: 'repeated', why: '' }
  await panel.press({ text: '发送' })
  assert.match(drawn(), /这条之前已经送到了，没有再送一遍/)
  assert.deepEqual([panel.valueOf({ label: '发消息' }), shows(/已发出/), /不确定送到没有/.test(drawn())], ['', false, false])
  assert.equal(new Set(names()).size, 1)

  answers['session.say'] = { outcome: 'unsure', why: '那台电脑没有及时回应，不确定送到没有' }
  await panel.type({ label: '发消息' }, '在吗')
  await panel.press({ text: '发送' })
  await panel.type({ label: '发消息' }, '换个说法')
  answers['session.say'] = { outcome: 'sent', why: '' }
  await panel.press({ text: '发送' })
  assert.equal(new Set(names()).size, 3, 'other words, or the same ones once they arrived, are another message')
  assert.ok(shows('在吗换个说法'))
})

test('an older page stays, whatever happens in the session meanwhile', async () => {
  const older: Page = { before: null, turns: [{ ...page.turns[0], id: 'old', text: '很早的话' }] }
  await open({ 'session.page': ({ before }: { before?: number }) => (before ? older : { ...page, before: 9 }) })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  await panel.press({ text: '更早的对话' })
  await panel.post('changed', { what: 'items', sessionId: 's1' })
  assert.match(drawn(), /很早的话/)
  assert.ok(shows('回到最新'))
})

test('the form for sharing is about the session pressed last, without old news', async () => {
  const second = { ...own, id: 'second', title: '第二个' }
  await open({ 'computers.sessions': [own, second] })
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.press(panel.findAll({ type: 'Button', text: '共享' })[0])
  assert.ok(shows('我的会话'))
  await panel.press({ text: '共享给全团队' })
  assert.deepEqual(last('session.share'), { hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } })
  assert.match(drawn(), /已共享「我的会话」，去掉了 2 处.*有 1 个文件还没提交/)
  await panel.press(panel.findAll({ type: 'Button', text: '共享' })[1])
  assert.equal(/已共享/.test(drawn()), false)
  assert.ok(shows('第二个'))
})

test('changes how a session is shared, and stops sharing it after asking', async () => {
  await open({ 'computers.sessions': [ownShared], 'session.get': mine })
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.press({ text: '共享设置' })
  assert.match(drawn(), /1 位同事来过/)
  await panel.select({ label: '他们能做什么' }, 'edit')
  await panel.press({ text: '保存' })
  assert.deepEqual(last('session.setAccess'), { id: 's9', access: { visibility: 'team', role: 'edit', grants: [] } })

  await panel.press({ text: '共享设置' })
  await panel.press({ text: '停止共享…' })
  assert.equal(last('session.remove'), undefined, 'asking is not doing')
  assert.equal(panel.find({ label: '以后也不要自动存上去' }), null, 'a question only where the team stores sessions by itself')
  await panel.press({ text: '停止共享' })
  assert.deepEqual(last('session.setAccess'), { id: 's9', access: { visibility: 'private', role: 'view', grants: [] } })
  assert.match(drawn(), /已停止共享「共享过的」/)

  answers['team.rules'] = { repositories: ['git.example.com'], visibility: 'private', keepDays: 0 }
  await panel.press({ text: '共享设置' })
  await panel.press({ text: '停止共享…' })
  await panel.toggle({ label: '以后也不要自动存上去' })
  await panel.press({ text: '停止共享' })
  assert.deepEqual(last('session.remove'), { id: 's9' })
})

test('someone who is removed while they read a session is back where one joins, and reads why', async () => {
  await open()
  await panel.press({ type: 'ListItem', text: /修登录/ })
  answers['team.status'] = { ...nobody, problem: '你已经被移出这个团队。如果是误操作，请联系管理员' }
  await panel.post('changed', { what: 'status' })
  assert.ok(shows('加入') && !shows('先跑测试') && drawn().includes('你已经被移出这个团队'))
  answers['team.status'] = joined
  await panel.post('changed', { what: 'status' })
  assert.equal(drawn().includes('被移出'), false)
})

test('shows its lists once the login is there', async () => {
  await open({ 'team.status': nobody })
  answers['team.status'] = joined
  await panel.post('changed', { what: 'status' })
  assert.ok(shows(/修登录/))
})

test('draws a session with very many lines', async () => {
  const lines = Array.from({ length: 6_000 }, (_, at) => at).join('\n').slice(0, 5_000)
  await open({ 'session.page': { before: null, turns: Array.from({ length: 6 }, (_, at) => ({ ...page.turns[0], id: `t${at}`, text: lines })) } })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  assert.ok(panel.find({ label: '发消息' }))
  await panel.press({ text: /再显示更早的 2 轮/ })
  assert.equal(panel.find({ text: /再显示更早的/ }), null, 'the earlier exchanges are listed a few at a time')
})

test('asks before leaving, as coming back needs an administrator; what administrators look after is theirs', async () => {
  await open({ 'team.leave': nobody })
  await panel.press({ label: '设置和成员' })
  assert.ok(shows('我的电脑') && !shows('成员'))
  await panel.press({ text: '退出团队…' })
  assert.match(drawn(), /重新登录码/)
  await panel.press({ text: '退出' })
  assert.ok(shows('加入'))
})

test('an administrator invites a colleague with words to pass on', async () => {
  await open({ 'team.status': { ...joined, me: { ...ann, isAdmin: true } }, 'team.people': [ann], 'sessions.list': [], 'team.invite': { server: 'https://team.example.com', code: 'c0de' } })
  await panel.press({ text: '邀请同事' })
  assert.deepEqual(last('team.invite'), { self: false })
  assert.match(drawn(), /邀请码：c0de/)
  assert.match(drawn(), /邀请码只能用一次，7 天内有效/)
  assert.ok(shows('成员'))
})

const admin: Status = { ...joined, me: { ...ann, isAdmin: true } }
const colleague = { isAdmin: false, leftAt: null, sessions: 1, working: 0, lastActive: 1, connected: 0, kept: 0, keeper: null }

test('an administrator removes someone, who hands over their own sessions and those they once got', async () => {
  await open({ 'team.status': admin, 'team.members': [{ ...bob, ...colleague, sessions: 3, kept: 2, unshared: 1, keptUnshared: 1 }], 'team.removeMember': null })
  await panel.press({ label: '设置和成员' })
  assert.ok(shows(/3 个会话 · 接手了 2 个/))
  await panel.press({ label: '管理 博' })
  await panel.press({ text: '移除…' })
  assert.match(drawn(), /5.*个会话.*其中 2 个是以前接手的/)
  assert.match(drawn(), /没有共享的 2 个，谁都打不开，接手的同事和管理员也不行。/)
  await assert.rejects(panel.press({ text: '移除并交接' })) // not before it is clear to whom
  await panel.select({ label: '交给谁' }, 'cat')
  await panel.press({ text: '移除并交接' })
  assert.deepEqual(last('team.removeMember'), { userId: 'bob', successorId: 'cat' })
  assert.match(drawn(), /博 已不能登录/)
})

test('points out sessions that nobody is responsible for, and hands them over', async () => {
  const left = { ...colleague, leftAt: 1 }
  await open({ 'team.status': admin, 'team.members': [{ id: 'eve', name: '叶', ...left, keeper: '博' }, { id: 'dan', name: '丹', ...left }], 'team.handOver': null })
  await panel.press({ label: '设置和成员' })
  assert.ok(shows(/已离开 · 1 个会话 · 由 博 负责/))
  assert.equal(panel.findAll({ text: /没人负责/, type: 'Text' }).length, 1)
  await panel.press({ label: '管理 丹' })
  assert.equal(panel.find({ text: '移除…' }), null)
  await panel.press({ text: '重新交接…' })
  await panel.select({ label: '交给谁' }, 'cat')
  await panel.press({ text: '交接' })
  assert.deepEqual([last('team.handOver'), last('team.removeMember')], [{ userId: 'dan', successorId: 'cat' }, undefined])
})

test('lets someone who left come back, with words to pass on', async () => {
  const left = { ...colleague, leftAt: 1 }
  await open({ 'team.status': admin, 'team.members': [{ id: 'eve', name: '叶', ...left, keeper: '博' }, { id: 'dan', name: '丹', ...left, sessions: 0 }], 'team.relogin': { server: 'https://team.example.com', code: 'c0de' } })
  await panel.press({ label: '设置和成员' })
  assert.equal(shows(/没人负责/), false, 'there is nothing to be responsible for')
  await panel.press({ label: '管理 丹' })
  assert.equal(panel.find({ text: '重新交接…' }), null)
  await panel.press({ label: '管理 叶' })
  await panel.press({ text: '让他回来' })
  assert.deepEqual(last('team.relogin'), { userId: 'eve' })
  assert.match(drawn(), /用了它才算回来。回来后先是普通成员，自己的会话由本人负责/)
  assert.match(drawn(), /用原来的身份回到团队.*邀请码：c0de/)
  assert.match(drawn(), /邀请码只能用一次，1 小时内有效/)

  answers['team.members'] = [{ id: 'eve', name: '叶', ...colleague }]
  await panel.post('changed', { what: 'sessions', mine: false }) // which the server says when someone came back
  assert.ok(shows(/不在线 · 1 个会话/) && !shows(/已离开/))
})

test('offers nothing for someone who left where the server is too old for it', async () => {
  const { kept, keeper, ...old } = colleague
  await open({ 'team.status': admin, 'team.members': [{ ...bob, ...old, leftAt: 1 }, { ...cat, ...old }] })
  await panel.press({ label: '设置和成员' })
  assert.ok(shows(/已离开 · 1 个会话/) && !shows(/负责|接手/))
  assert.deepEqual([panel.find({ label: '管理 博' }), Boolean(panel.find({ label: '管理 陈' }))], [null, true])
})

test('keeps the older sessions on screen when something changes, and a session open when the server is away', async () => {
  const many = Array.from({ length: 40 }, (_, at) => ({ ...session, id: `s${at}`, title: `会话 ${at}`, state: 'closed' }))
  await open({ 'sessions.list': many, 'session.get': { ...session, id: 'old' } })
  answers['sessions.list'] = [...many, { ...session, id: 'old', title: '很早的会话', state: 'closed' }]
  await panel.press({ text: '更早的会话' })
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.deepEqual([listed(), shows(/很早的会话/)], [{ limit: 80 }, true])
  await panel.press({ type: 'ListItem', text: /很早的会话/ })
  answers['session.get'] = () => {
    throw new Error('连不上服务器')
  }
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.ok(shows('先跑测试'), 'not reachable is not the same as no longer shared')
  answers['session.get'] = null
  await panel.post('changed', { what: 'sessions', mine: false })
  assert.match(drawn(), /这个会话已经停止共享/)
})

test('copies a session into a workspace of its project and branch, and says before what differs', async () => {
  await open({ 'session.get': { ...session, branch: 'fix' }, 'session.takeOver': { warnings: ['这里还没有原来的提交'] } })
  await panel.press({ type: 'ListItem', text: /修登录/ })
  await panel.press({ text: '复制一份继续' })
  assert.deepEqual(last('workspaces.list'), { project: 'web' })
  await panel.press({ text: '复制到 web / fix' })
  assert.deepEqual(last('session.takeOver'), { id: 's1', workspaceId: 'w2' })
  assert.match(drawn(), /「修登录」已经复制到 web \/ fix.*这里还没有原来的提交/)
  assert.ok(shows('团队'), 'back on the list: the copy is open in its workspace')

  answers['session.get'] = { ...session, branch: 'gone' }
  await panel.press({ type: 'ListItem', text: /修登录/ })
  await panel.press({ text: '复制一份继续' })
  assert.match(drawn(), /会话原来在分支 gone，这个工作区在 main/)
  await panel.press({ text: '取消' })
  await panel.press({ text: '← 返回' })

  answers['session.get'] = { ...session, project: 'api' }
  await panel.press({ type: 'ListItem', text: /修登录/ })
  await panel.press({ text: '复制一份继续' })
  assert.match(drawn(), /你没有打开 api/)
  await assert.rejects(panel.press({ text: '复制一份继续' })) // no workspace of another project is chosen for them
})

test('shares one of one’s own sessions with chosen people', async () => {
  await open()
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.press({ text: '共享' })
  await panel.select({ label: '谁能看' }, 'people')
  await panel.select({ label: '博' }, 'edit')
  await panel.press({ text: '共享给 1 位同事' })
  assert.deepEqual(last('session.share'), { hostId: 'h1', sessionId: 'own', access: { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'edit' }] } })
  assert.ok(shows('我的会话'), 'back on the list')
})

test('its owner decides whether to share a session whose .env is gone', async () => {
  const collected = { ...own, id: 'own3', title: '自动存的', sharedId: 's8', envMissing: true }
  await open({ 'computers.sessions': [own, collected], 'session.share': ({ confirmed }: { confirmed?: boolean }) => ({ id: confirmed ? 's2' : null, removed: 0, changed: 0 }) })
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.press(panel.findAll({ type: 'Button', text: '共享' })[0])
  assert.equal(/\.env/.test(drawn()), false)
  await panel.press({ text: '共享给全团队' })
  assert.match(drawn(), /\.env 已经读不到，里面的密码可能认不出来/)
  assert.equal(/已共享/.test(drawn()), false)
  await panel.press({ text: '仍然共享' })
  assert.deepEqual(last('session.share'), { hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] }, confirmed: true })
  assert.match(drawn(), /已共享「我的会话」/)

  await panel.press(panel.findAll({ type: 'Button', text: '共享' })[1])
  assert.match(drawn(), /\.env 已经读不到/, 'what is there for its owner alone was uploaded without it')
  await panel.press({ text: '仍然共享' })
  assert.equal((last('session.setAccess') as { id: string }).id, 's8')
})

test('says that a session is not shared yet, also when its owner is somewhere else by then', async () => {
  let answer = (_: unknown) => {}
  await open({ 'session.share': () => new Promise((resolve) => { answer = resolve }) })
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.press({ text: '共享' })
  const presses = [panel.press({ text: '共享给全团队' })]
  await pause()
  presses.push(panel.press({ text: '← 返回' }))
  await pause()
  answer({ id: null, removed: 0, changed: 0 })
  await Promise.all(presses)
  assert.match(drawn(), /「我的会话」还没有共享：.*\.env 已经读不到/)
})

test('warns before a session is opened to others from its own page, too', async () => {
  const details = { ...mine, visibility: 'private', envMissing: true }
  await open({ 'sessions.list': [details], 'session.get': details })
  await panel.press({ type: 'ListItem', text: /共享过的/ })
  await panel.press({ type: 'Button', text: '共享' })
  assert.match(drawn(), /\.env 已经读不到/)
})

test('one’s own computers can be disconnected also while they are away, and say when a colleague has the account now', async () => {
  const box = { place: 'ssh:box', hostId: 'h2', name: 'box', online: false, usedBy: null }
  const taken = { ...box, place: 'ssh:lab', hostId: 'h3', name: 'lab', usedBy: '博' }
  const never = { ...box, place: 'ssh:new', hostId: null, name: 'new' }
  await open({ 'computers.list': [{ place: 'local', hostId: 'h1', name: '这台', online: true }, box, taken, never], 'computers.disconnect': null })
  await panel.press({ label: '设置和成员' })
  const row = (name: string) => panel.find({ type: 'ListItem', text: new RegExp(`^${name} `) })!.text
  assert.deepEqual(['这台', 'box', 'lab', 'new'].map((name) => ['连接', '断开'].map((button) => row(name).split(' ').includes(button))), [[false, false], [true, true], [true, true], [true, false]])
  assert.deepEqual(['box', 'lab'].map((name) => /现在由 博 使用/.test(row(name))), [false, true])
  await panel.press({ text: '断开' })
  assert.deepEqual(last('computers.disconnect'), { hostId: 'h2' })
  await panel.press({ text: '← 返回' })
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.select({ label: '哪台电脑上的会话' }, 'ssh:lab')
  assert.ok(shows(/现在由 博 使用/))
})

test('what people are told to press is there under that name', async () => {
  await open({
    'team.status': admin, 'team.members': [{ ...bob, ...colleague }, { ...cat, ...colleague, leftAt: 1, keeper: '博' }],
    'computers.list': [
      { place: 'ssh:box', hostId: null, name: 'box', online: false }, { place: 'ssh:lab', hostId: 'h2', name: 'lab', online: true, outdated: true }
    ]
  })
  await panel.press({ label: '设置和成员' })
  await panel.press({ label: '管理 博' })
  for (const text of ['设置和成员', '我的电脑', '成员', '连接', '更新', '断开', '生成登录码', '重新登录码', '退出团队…']) assert.ok(panel.find({ text }), text)
  await panel.press({ label: '管理 陈' })
  assert.ok(panel.find({ text: '让他回来' }))
})

test('says that the program on a computer is an old one, and updates it by connecting it again', async () => {
  const box = { place: 'ssh:box', hostId: 'h2', name: 'box', online: true, usedBy: null, outdated: true }
  await open({ 'computers.list': [{ place: 'local', hostId: 'h1', name: '这台', online: true }, box], 'computers.connect': null })
  await panel.press({ label: '设置和成员' })
  assert.ok(shows('这台电脑上的程序是旧版'))
  answers['computers.list'] = [{ ...box, outdated: false }]
  await panel.press({ text: '更新' })
  assert.deepEqual(last('computers.connect'), { place: 'ssh:box' })
  assert.deepEqual([shows('这台电脑上的程序是旧版'), shows('更新')], [false, false])
})

test('says that nobody knows how many passwords were left out, or whether files are not committed, when the answer to sharing was lost', async () => {
  await open({ 'session.share': { id: 's2', removed: null, changed: null } })
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.press({ text: '共享' })
  await panel.press({ text: '共享给全团队' })
  assert.match(drawn(), /已共享「我的会话」，这次不知道去掉了几处密钥或账号信息。/)
  assert.match(drawn(), /有没有没提交的文件，这次没数出来/)
})

test('its owner decides whether to share from a computer whose program is from before it looked for the .env, and reads that this is why', async () => {
  await open({ 'session.share': ({ confirmed }: { confirmed?: boolean }) => (confirmed ? { id: 's2', removed: 0, changed: 0 } : { id: null, removed: 0, changed: 0, oldProgram: true }) })
  await panel.select({ label: '团队会话' }, 'mine')
  await panel.press({ text: '共享' })
  await panel.press({ text: '共享给全团队' })
  assert.match(drawn(), /那台电脑上的程序是旧版，不会先检查项目的 \.env 还读不读得到/)
  assert.equal(/项目文件夹已经不在了|已共享/.test(drawn()), false, 'nobody knows whether the folder is gone')
  await panel.press({ text: '仍然共享' })
  assert.deepEqual(last('session.share'), { hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] }, confirmed: true })
  assert.match(drawn(), /已共享「我的会话」/)
})
