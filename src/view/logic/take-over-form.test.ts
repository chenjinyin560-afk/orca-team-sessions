import { assert, test } from 'orca/testing'
import type { Agent, HandedOff, InstalledAgent, WorkspaceChoice } from '../../protocol'
import { isFilled, type Known, NO_COPY, opened, type Taken, takenOverTold, type TakeOverForm, takeOverShown, type TakingOver, takingOverOf, toTakeOver } from './take-over-form'

const claude: InstalledAgent = { kind: 'claude', name: 'Claude', isDefault: false }
const codex: InstalledAgent = { kind: 'codex', name: 'Codex', isDefault: false }
const cursor: InstalledAgent = { kind: 'cursor', name: 'Cursor', isDefault: true }
const session: Taken = { id: 's1', title: '修登录', project: 'web', branch: 'fix', owner: '博', mine: false, agent: { kind: 'claude', name: 'Claude' } }
const main: WorkspaceChoice = { id: 'w1', name: 'main', project: 'web', branch: 'main', computer: '这台', ready: true }
const fix: WorkspaceChoice = { id: 'w2', name: 'fix', project: 'web', branch: 'fix', computer: '这台', ready: true }
const api: WorkspaceChoice = { id: 'w3', name: 'api', project: 'api', branch: 'main', computer: '开发机', ready: true }
const away: WorkspaceChoice = { id: 'w4', name: 'web', project: 'web', branch: 'fix', computer: '开发机', ready: false }

const know = (choices: WorkspaceChoice[], about: Partial<Known> = {}): Known => ({ choices, agents: [codex, claude, cursor], connected: true, last: NO_COPY, modelsOf: () => null, ...about })
const show = (form: Partial<TakeOverForm>, known: Known, about: Partial<Taken> = {}) => takeOverShown({ ...opened(), ...form }, { ...session, ...about }, known)
const ask = (form: Partial<TakeOverForm>, known: Known, about: Partial<Taken> = {}) => toTakeOver({ ...opened(), ...form }, { ...session, ...about }, known)
/** The worker's job that goes on with the session in a workspace: going on, done, or why it came to nothing. */
function takingOver(workspaceId: string, how: 'running' | { warnings: string[]; handedOff?: HandedOff } | string, more: { id?: string; agent?: Agent } = {}): TakingOver {
  const work = { kind: 'takeOver' as const, title: '修登录', id: 's1', workspaceId, ...more }
  if (how === 'running') return { state: 'running', work }
  return typeof how === 'string' ? { state: 'failed', work, failure: { text: how } } : { state: 'done', work, result: how }
}

test('says what it does before anything is chosen: all of it here, an agent of one’s own goes on from where it stopped, the original stays as it is', () => {
  assert.equal(show({}, know([main])).about, '在你的电脑上另开一份，带着整段对话，用你自己的 AI 和账号从停下的地方接着做。博 那边的会话不动。只带对话，不带代码：没推送的改动要另外拿。密码不带。')
  assert.match(show({}, know([main]), { mine: true }).about, /^另开一份，带着整段对话，让你选的 AI 工具从停下的地方接着做。原来的会话不动。只带对话/)
})

test('proposes a workspace of the session’s project, on its branch if there is one, and none of another project', () => {
  const shown = show({}, know([main, fix, api, away]))
  assert.deepEqual([shown.title, shown.places.chosen, shown.button, shown.notes, shown.advice, shown.problem], ['接管：修登录', 'w2', { text: '接管，用 Claude 接着做', disabled: false }, [], '', ''])
  assert.deepEqual(shown.places.options, [
    { id: 'w1', label: 'web / main · 这台', disabled: false }, { id: 'w2', label: 'web / fix · 这台', disabled: false },
    { id: 'w3', label: 'api / api（main） · 开发机', disabled: false }, { id: 'w4', label: 'web / web（fix） · 开发机，没连接', disabled: true }
  ])
  assert.deepEqual(ask({}, know([main, fix, api, away])), { kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w2', agent: { kind: 'claude', name: 'Claude' }, way: 'chat' })

  const other = show({}, know([main, api]), { project: 'api', branch: 'gone' })
  assert.deepEqual([other.places.chosen, other.notes], ['w3', ['会话原来在分支 gone，这个工作区在 main。']], 'another branch of its project is proposed, and said to be another')
  const none = show({}, know([main, fix]), { project: 'api' })
  assert.deepEqual([none.places.chosen, none.button, none.placeholder, none.agents, none.brings], [null, { text: '接管', disabled: true }, '你没有打开 api，选一个工作区', null, ''])
  assert.deepEqual([none.advice, none.recheck, none.notes], ['没找到 api 在这台电脑上的文件夹，所以没法替你加到 Orca。选别的项目也能继续，但那里的代码和对话对不上。', true, []])
  assert.equal(ask({}, know([main, fix]), { project: 'api' }), null)
  const chosen = show({ workspaceId: 'w1' }, know([main, fix]), { project: 'api' })
  assert.deepEqual([chosen.button.disabled, chosen.notes], [false, ['这个工作区是 web，会话原来在 api。']], 'whoever chooses it knows')
})

test('9 号：nobody is sent to open a project first: a folder of it that is none of Orca’s yet can be chosen like any other, and says that it is added', () => {
  const found: WorkspaceChoice = { ...api, id: 'new:/code/api', name: 'api', branch: 'main', computer: '这台', here: true, isNew: true }
  const shown = show({}, know([main, found]), { project: 'api' })
  assert.deepEqual([shown.places.chosen, shown.places.options[1].label, shown.advice, shown.button.disabled], ['new:/code/api', 'api / api（main） · 这台，还没加到 Orca，接管时会加上', '', false])
  assert.equal(show({}, know([found]), { project: 'api' }).nothing, '')
  // It was added, and what came after did not work out: it is a workspace of Orca's by now.
  const [job, now] = [{ ...takingOver('new:/code/api', '没有打开'), work: { ...takingOver('new:/code/api', '没有打开').work, id: 's1' } }, { ...found, id: 'w9', isNew: undefined }]
  assert.equal(show({}, know([main, now], { job }), { project: 'api' }).places.chosen, 'w9')
})

test('9 号：where no workspace can be used and no folder of the project was found, says so, and what to do: connect this computer, or open the project', () => {
  const unconnected = show({}, know([], { connected: false }))
  assert.deepEqual([unconnected.connect, unconnected.nothing, unconnected.button.disabled], ['要接管，得先连接这台电脑：新会话是开在你自己的电脑上的。', '', true])
  const connected = show({}, know([away]))
  assert.deepEqual([connected.connect, connected.nothing, connected.recheck, connected.button.disabled], [
    '', '没有能用的工作区，也没找到 web 在这台电脑上的文件夹，所以没法替你加到 Orca。代码在的话，在 Orca 里打开它再回来；如果项目在别的电脑上，到“设置和成员 → 我的电脑”里连接那台电脑。', true, true
  ])
  assert.equal(show({}, know([{ ...away, ready: true }], { connected: false })).connect, '', 'another computer of theirs will do')
})

test('offers the agents that Orca has there by its own names, the session’s own first and chosen, whichever was chosen for another one the last time; without that one, that, or the one this person uses in Orca', () => {
  const last = { ...NO_COPY, agent: 'codex' }
  assert.deepEqual([show({}, know([main], { last })), show({}, know([main], { agents: [codex, cursor], last }))].map(({ agents }) => agents?.chosen?.kind), ['claude', 'codex'])
  const shown = show({}, know([main]))
  assert.deepEqual(shown.agents, { options: [{ kind: 'claude', name: 'Claude', isOwn: true }, { kind: 'codex', name: 'Codex', isOwn: false }, { kind: 'cursor', name: 'Cursor', isOwn: false }], chosen: { kind: 'claude', name: 'Claude' }, setup: {}, isReading: false, note: '', fixed: '' })
  assert.equal(show({}, know([main], { agents: [codex, cursor] })).agents?.chosen?.kind, 'cursor')
  assert.equal(show({}, know([main], { agents: [codex] })).agents?.chosen?.kind, 'codex')
  assert.equal(show({ agent: 'codex' }, know([main], { agents: [claude] })).agents?.chosen?.kind, 'claude', 'what was chosen is not in the workspace that was chosen since')
  assert.deepEqual(show({ agent: 'codex' }, know([main])).button, { text: '接管，用 Codex 接着做', disabled: false })
})

test('while Orca looks which agents there are, nothing can be begun; where there are none it says so; where it does not say, the session’s own can still be tried', () => {
  const reading = show({}, know([main], { agents: null }))
  assert.deepEqual([reading.agents, reading.brings, reading.button], [{ options: [], chosen: null, setup: {}, fixed: '', isReading: true, note: '' }, '', { text: '接管', disabled: true }])
  const none = show({}, know([main], { agents: [] }))
  assert.deepEqual([none.agents?.note, none.agents?.options, none.brings, none.button.disabled], ['这台上没有能用的 AI 工具：没有装，或者在 Orca 的设置里关掉了。装好再来，或者换一个工作区。', [], '', true])
  const unknown = know([api], { agents: null, agentsFailure: 'Orca 没有及时回答' })
  const shown = show({ workspaceId: 'w3' }, unknown)
  assert.deepEqual(shown.agents, { options: [{ kind: 'claude', name: 'Claude', isOwn: true }], chosen: { kind: 'claude', name: 'Claude' }, setup: {}, fixed: '', isReading: false, note: '没问到开发机上装了哪些 AI 工具：Orca 没有及时回答。先只能用这个会话原来的 Claude。' })
  assert.equal(ask({ workspaceId: 'w3' }, unknown)?.agent.kind, 'claude')
})

test('there is nothing to choose of how much it gets: Claude goes on with a session of Claude’s as it is, and Codex with one of Codex’s; any other agent reads the record of it', () => {
  const asIt = '对话原样带过去，接着往下聊。'
  const reads = (name: string) => `${name} 会新开一个会话，从对话记录接着做：先读最近的，要查以前的自己往回翻。`
  assert.deepEqual([show({}, know([main])).brings, show({ agent: 'codex' }, know([main])).brings], [asIt, reads('Codex')])
  const codexs = { agent: { kind: 'codex', name: 'Codex' } }
  assert.deepEqual([show({}, know([main]), codexs).brings, show({ agent: 'claude' }, know([main]), codexs).brings], [asIt, reads('Claude')])
})

test('what does not come along is said before anything is begun, each thing by its number: pictures only where they are not on that very computer', () => {
  const lacks = (leftBehind: Known['leftBehind'], form: Partial<TakeOverForm> = {}, about: Partial<Taken> = {}) => show(form, know([{ ...main, hostId: 'h1' }], { leftBehind }), about).lacks
  const some = { pictures: 12, cut: 3, hasEarlier: true }
  assert.equal(lacks(some), '带不过去的：12 张图片；3 处太长的内容，只有开头；压缩以前的对话，只有摘要。')
  assert.equal(lacks(some, { agent: 'codex' }), '带不过去的：12 张图片；3 处太长的内容，只有开头。', 'the record has what was before, too')
  assert.equal(lacks(some, { agent: 'codex' }, { mine: true, hostId: 'h2' }), '带不过去的：12 张图片；3 处太长的内容，只有开头。', 'mine, and on another computer')
  assert.equal(lacks(some, { agent: 'codex' }, { mine: true, hostId: 'h1' }), '带不过去的：3 处太长的内容，只有开头。')
  assert.equal(lacks(some, {}, { mine: true, hostId: 'h1' }), '带不过去的：12 张图片；3 处太长的内容，只有开头；压缩以前的对话，只有摘要。', 'in a session of its own an agent has no pictures')
  assert.deepEqual([lacks({ pictures: 0, cut: 0, hasEarlier: false }), lacks(undefined), lacks(null)], ['', '', '图片带不过去，特别长的内容可能只有开头。'], 'nothing; not known yet; and nobody can say')
})

test('that the program on the chosen computer is an old one is said before anything is asked of it, unless it is Claude’s for Claude, which every one can write', () => {
  const known = know([main, { ...api, outdated: true }])
  const notes = (form: Partial<TakeOverForm>) => show(form, known, { project: 'api', branch: 'main' }).notes
  const old = '开发机上的程序是旧版，可能只会把 Claude 的会话交给 Claude，别的会把对话记录截短。先到“设置和成员 → 我的电脑”里点它旁边的“更新”。'
  assert.deepEqual([notes({}), notes({ agent: 'codex' })], [[], [old]])
  assert.deepEqual(notes({ workspaceId: 'w1', agent: 'codex' }), ['这个工作区是 web，会话原来在 api。'], 'not of another computer')
  assert.equal(show({ agent: 'codex' }, known, { project: 'api', branch: 'main' }).button.disabled, false, 'it may know how to all the same')
})

test('each session has what was last asked for about it, among all that the worker is doing', () => {
  const jobs = [
    takingOver('w1', '这个工作区所在的电脑还没有连接'), takingOver('w2', 'running'), takingOver('w3', { warnings: [] }, { id: 's2' }),
    { state: 'failed' as const, work: { kind: 'share', hostId: 'h1', sessionId: 's1' } }, { state: 'running' as const, work: { kind: 'say', id: 's1', text: '在吗' } }
  ]
  assert.deepEqual([takingOverOf(jobs, session)?.work.workspaceId, takingOverOf(jobs, { id: 's2' })?.state, takingOverOf(jobs, { id: 's3' })], ['w2', 'done', undefined])
  assert.deepEqual(show({}, know([main, fix], { job: takingOverOf(jobs, session) })).button, { text: '正在接管…', disabled: true }, 'nobody asks twice while it goes on')
  assert.deepEqual(show({}, know([main], { job: takingOver('w1', 'running', { agent: codex }) })).button.text, '正在接管，用 Codex…')
})

test('after a try that came to nothing, the form stays with what was asked for: asking again uses the copy that was written, and makes no other', () => {
  const why = '对话已经带到「web / fix」，但 Orca 没能打开它：没有回应。再点一次会接着打开这一份'
  const job = takingOver('w2', why)
  // By now another workspace on that branch is listed first, and would be proposed; and the panel was closed meanwhile.
  const newer: WorkspaceChoice = { ...fix, id: 'w9', name: 'fix-2' }
  assert.equal(show({}, know([newer, main, fix])).places.chosen, 'w9')
  const shown = show({}, know([newer, main, fix], { job }))
  assert.deepEqual([shown.problem, shown.prompt, shown.places.chosen, shown.button.disabled], [why, '', 'w2', false], 'what went wrong is said where it was asked for')
  assert.equal(ask({}, know([newer, main, fix], { job }))?.workspaceId, 'w2')

  const gone = know([newer, main, { ...fix, ready: false }], { job })
  assert.deepEqual([show({}, gone).button.disabled, show({}, gone).notes], [true, ['选的工作区现在用不了：它所在的电脑没连接，或者已经关掉了。换一个，或者连接以后再来。']])
  assert.deepEqual([ask({}, gone), ask({}, know([newer, main], { job }))], [null, null], 'it does not go somewhere else by itself')
  const elsewhere = show({ workspaceId: 'w9' }, know([newer, main, fix], { job }))
  assert.deepEqual([elsewhere.places.chosen, elsewhere.problem], ['w9', ''], 'but where its reader says, and what went wrong there is not said of here')
  assert.equal(show({}, know([newer, main, fix], { job: takingOver('w2', { warnings: [] }) })).places.chosen, 'w9', 'one that goes on is done with: the next one is proposed anew')

  const notStarted = { ...takingOver('w2', '对话已经带过去，但 Orca 没能启动 Codex', { agent: codex }), result: { warnings: [], handedOff: { agent: codex, began: 'no' as const, prompt: 'Continue' } } }
  const again = know([main, fix], { job: notStarted })
  assert.deepEqual([ask({}, again), show({}, again).prompt], [{ kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w2', agent: { kind: 'codex', name: 'Codex' }, way: 'chat' }, 'Continue'], 'with the same agent, and the prompt to give it by hand')
})

test('says where the session goes on and with which agent, and what the computer found to differ there', () => {
  const told = (result: { warnings: string[]; handedOff?: HandedOff }, choices = [main, fix]) => takenOverTold(session, choices, takingOver('w2', result))
  assert.deepEqual(told({ warnings: ['这里还没有原来的提交'] }), { told: '「修登录」已经接管到 web / fix，在那里用 Claude 打开了。', caution: '这里还没有原来的提交。' })
  assert.equal(told({ warnings: [] }, [main]).told, '「修登录」已经接管到你选的工作区，在那里用 Claude 打开了。', 'also when that workspace was closed since')
  assert.deepEqual(told({ warnings: [], handedOff: { agent: codex, began: 'yes' } }), { told: '「修登录」已经接管到 web / fix，Codex 正在那里接着做。', caution: '' })
  assert.deepEqual(told({ warnings: ['这里还没有原来的提交'], handedOff: { agent: codex, began: 'unsure', prompt: 'Continue' } }), {
    told: '「修登录」已经接管到 web / fix，Codex 的终端也打开了，但没看到它开始干活，可能没收到提示。',
    caution: '看一眼那个终端：它在问你什么，就先回答；Codex 的输入框空着，就点“复制提示”，粘进去再回车。只剩一行命令行，就是 Codex 已经退出了，别往那里粘。这里还没有原来的提交。', prompt: 'Continue'
  })
})

test('the next session’s form knows nothing of this one', () => {
  assert.deepEqual([isFilled(opened()), isFilled({ ...opened(), agent: 'codex' }), isFilled({ ...opened(), workspaceId: 'w1' })], [false, true, true])
})
