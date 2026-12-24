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
function takingOver(workspaceId: string, how: 'running' | { warnings: string[]; handedOff?: HandedOff } | string, more: { id?: string; agent?: Agent; gets?: 'exact' | 'latest' | 'full' } = {}): TakingOver {
  const work = { kind: 'takeOver' as const, title: '修登录', id: 's1', workspaceId, ...more }
  if (how === 'running') return { state: 'running', work }
  return typeof how === 'string' ? { state: 'failed', work, failure: { text: how } } : { state: 'done', work, result: how }
}

test('says what it does before anything is chosen: a copy here, an agent of one’s own goes on from where it stopped, the original stays as it is', () => {
  assert.equal(show({}, know([main])).about, '把这段对话复制到你的电脑上，你的 AI 工具从停下的地方接着做，用你自己的账号。原来的会话不受影响。博 会知道你复制了。只带对话，不带代码：没推送的改动要另外拿。图片不带；对话太长被压缩过的，前面部分只带摘要。')
  assert.match(show({}, know([main]), { ownerLeft: true }).about, /原来的会话不受影响。博 已经离开团队。只带对话/)
  assert.match(show({}, know([main]), { mine: true }).about, /^把这段对话复制一份，你选的 AI 工具从停下的地方接着做。原来的会话不受影响。只带对话/)
})

test('proposes a workspace of the session’s project, on its branch if there is one, and none of another project', () => {
  const shown = show({}, know([main, fix, api, away]))
  assert.deepEqual([shown.title, shown.places.chosen, shown.button, shown.notes, shown.advice, shown.problem], ['复制会话：修登录', 'w2', { text: '复制，用 Claude 接着做', disabled: false }, [], '', ''])
  assert.deepEqual(shown.places.options, [
    { id: 'w1', label: 'web / main · 这台', disabled: false }, { id: 'w2', label: 'web / fix · 这台', disabled: false },
    { id: 'w3', label: 'api / api（main） · 开发机', disabled: false }, { id: 'w4', label: 'web / web（fix） · 开发机，没连接', disabled: true }
  ])
  assert.deepEqual(ask({}, know([main, fix, api, away])), { kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w2', agent: { kind: 'claude', name: 'Claude' }, gets: 'exact', way: 'chat' })

  const other = show({}, know([main, api]), { project: 'api', branch: 'gone' })
  assert.deepEqual([other.places.chosen, other.notes], ['w3', ['会话原来在分支 gone，这个工作区在 main。']], 'another branch of its project is proposed, and said to be another')
  const none = show({}, know([main, fix]), { project: 'api' })
  assert.deepEqual([none.places.chosen, none.button, none.placeholder, none.agents, none.gets], [null, { text: '复制', disabled: true }, '你没有打开 api，选一个工作区', null, null])
  assert.deepEqual([none.advice, none.recheck, none.notes], ['最好先在 Orca 里打开 api 再来。选别的项目也能继续，但那里的代码和对话对不上。', true, []])
  assert.equal(ask({}, know([main, fix]), { project: 'api' }), null)
  const chosen = show({ workspaceId: 'w1' }, know([main, fix]), { project: 'api' })
  assert.deepEqual([chosen.button.disabled, chosen.notes], [false, ['这个工作区是 web，会话原来在 api。']], 'whoever chooses it knows')
})

test('where no workspace can be used, says what to do first: connect this computer, or open the project', () => {
  const unconnected = show({}, know([], { connected: false }))
  assert.deepEqual([unconnected.connect, unconnected.nothing, unconnected.button.disabled], ['要复制过来，得先连接这台电脑：新会话是开在你自己的电脑上的。', '', true])
  const connected = show({}, know([away]))
  assert.deepEqual([connected.connect, connected.nothing, connected.recheck, connected.button.disabled], [
    '', '没有能用的工作区。先在 Orca 里打开 web 这个项目；如果项目在别的电脑上，到“设置和成员 → 我的电脑”里连接那台电脑。', true, true
  ])
  assert.equal(show({}, know([{ ...away, ready: true }], { connected: false })).connect, '', 'another computer of theirs will do')
})

test('offers the agents that Orca has there by its own names, the session’s own first and chosen; without that one, the one this person uses in Orca', () => {
  const shown = show({}, know([main]))
  assert.deepEqual(shown.agents, { options: [{ kind: 'claude', name: 'Claude', isOwn: true }, { kind: 'codex', name: 'Codex', isOwn: false }, { kind: 'cursor', name: 'Cursor', isOwn: false }], chosen: { kind: 'claude', name: 'Claude' }, setup: {}, isReading: false, note: '', fixed: '' })
  assert.equal(show({}, know([main], { agents: [codex, cursor] })).agents?.chosen?.kind, 'cursor')
  assert.equal(show({}, know([main], { agents: [codex] })).agents?.chosen?.kind, 'codex')
  assert.equal(show({ agent: 'codex' }, know([main], { agents: [claude] })).agents?.chosen?.kind, 'claude', 'what was chosen is not in the workspace that was chosen since')
  assert.deepEqual(show({ agent: 'codex' }, know([main])).button, { text: '复制，用 Codex 接着做', disabled: false })
})

test('while Orca looks which agents there are, nothing can be begun; where there are none it says so; where it does not say, the session’s own can still be tried', () => {
  const reading = show({}, know([main], { agents: null }))
  assert.deepEqual([reading.agents, reading.gets, reading.button], [{ options: [], chosen: null, setup: {}, fixed: '', isReading: true, note: '' }, null, { text: '复制', disabled: true }])
  const none = show({}, know([main], { agents: [] }))
  assert.deepEqual([none.agents?.note, none.agents?.options, none.gets, none.button.disabled], ['这台上没有能用的 AI 工具：没有装，或者在 Orca 的设置里关掉了。装好再来，或者换一个工作区。', [], null, true])
  const unknown = know([api], { agents: null, agentsFailure: 'Orca 没有及时回答' })
  const shown = show({ workspaceId: 'w3' }, unknown)
  assert.deepEqual(shown.agents, { options: [{ kind: 'claude', name: 'Claude', isOwn: true }], chosen: { kind: 'claude', name: 'Claude' }, setup: {}, fixed: '', isReading: false, note: '没问到开发机上装了哪些 AI 工具：Orca 没有及时回答。先只能用这个会话原来的 Claude。' })
  assert.deepEqual([ask({ workspaceId: 'w3' }, unknown)?.agent.kind, ask({ workspaceId: 'w3' }, unknown)?.gets], ['claude', 'exact'])
})

test('only Claude can take a session of Claude’s as it is, and then that is chosen; any other agent gets where it stopped, or all of it to read', () => {
  const claudes = show({}, know([main])).gets
  assert.deepEqual([claudes?.chosen, claudes?.options.map(({ id, label }) => [id, label])], ['exact', [['exact', '原样复制（推荐）'], ['latest', '最新状态'], ['full', '完整记录']]])
  const others = show({ agent: 'codex' }, know([main])).gets
  assert.deepEqual([others?.chosen, others?.options.map(({ id, label }) => [id, label])], ['latest', [['latest', '最新状态（推荐）'], ['full', '完整记录']]])
  assert.ok(claudes!.options.every(({ about }) => about) && /更慢，更花额度/.test(others!.options[1].about), 'each says what follows from it')
  assert.deepEqual([ask({ agent: 'codex', gets: 'full' }, know([main]))?.gets, ask({ agent: 'claude', gets: 'latest' }, know([main]))?.gets], ['full', 'latest'])
  assert.equal(ask({ agent: 'codex', gets: 'exact' }, know([main]))?.gets, 'latest', 'chosen for Claude, before another was')
  const codexs = { agent: { kind: 'codex', name: 'Codex' } }
  assert.deepEqual([show({}, know([main]), codexs).gets?.options.map(({ id }) => id), show({ agent: 'claude' }, know([main]), codexs).gets?.options.map(({ id }) => id)], [['latest', 'full'], ['latest', 'full']], 'a session of another agent’s, once there are any')
})

test('that the program on the chosen computer is an old one is said before anything is asked of it, unless it is an exact copy, which every one can write', () => {
  const known = know([main, { ...api, outdated: true }])
  const notes = (form: Partial<TakeOverForm>) => show(form, known, { project: 'api', branch: 'main' }).notes
  const old = '开发机上的程序是旧版，可能只会原样复制。先到“设置和成员 → 我的电脑”里点它旁边的“更新”。'
  assert.deepEqual([notes({}), notes({ gets: 'latest' }), notes({ gets: 'full' }), notes({ agent: 'codex' })], [[], [old], [old], [old]])
  assert.deepEqual(notes({ workspaceId: 'w1', agent: 'codex' }), ['这个工作区是 web，会话原来在 api。'], 'not of another computer')
  assert.equal(show({ agent: 'codex' }, known, { project: 'api', branch: 'main' }).button.disabled, false, 'it may know how to all the same')
})

test('each session has what was last asked for about it, among all that the worker is doing', () => {
  const jobs = [
    takingOver('w1', '这个工作区所在的电脑还没有连接'), takingOver('w2', 'running'), takingOver('w3', { warnings: [] }, { id: 's2' }),
    { state: 'failed' as const, work: { kind: 'share', hostId: 'h1', sessionId: 's1' } }, { state: 'running' as const, work: { kind: 'say', id: 's1', text: '在吗' } }
  ]
  assert.deepEqual([takingOverOf(jobs, session)?.work.workspaceId, takingOverOf(jobs, { id: 's2' })?.state, takingOverOf(jobs, { id: 's3' })], ['w2', 'done', undefined])
  assert.deepEqual(show({}, know([main, fix], { job: takingOverOf(jobs, session) })).button, { text: '正在复制…', disabled: true }, 'nobody asks twice while it goes on')
  assert.deepEqual(show({}, know([main], { job: takingOver('w1', 'running', { agent: codex, gets: 'latest' }) })).button.text, '正在复制并启动 Codex…')
})

test('after a try that came to nothing, the form stays with what was asked for: asking again uses the copy that was written, and makes no other', () => {
  const why = '对话已经复制到「web / fix」，但 Orca 没能打开它：没有回应。再点一次会接着打开这一份'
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

  const notStarted = { ...takingOver('w2', '对话已经复制过去，但 Orca 没能启动 Codex', { agent: codex, gets: 'full' }), result: { warnings: [], handedOff: { agent: codex, began: 'no' as const, prompt: 'Continue' } } }
  const again = know([main, fix], { job: notStarted })
  assert.deepEqual([ask({}, again), show({}, again).prompt], [{ kind: 'takeOver', title: '修登录', id: 's1', workspaceId: 'w2', agent: { kind: 'codex', name: 'Codex' }, gets: 'full', way: 'chat' }, 'Continue'], 'with the same agent, and the prompt to give it by hand')
})

test('says where the session goes on and with which agent, and what the computer found to differ there', () => {
  const told = (result: { warnings: string[]; handedOff?: HandedOff }, choices = [main, fix]) => takenOverTold(session, choices, takingOver('w2', result))
  assert.deepEqual(told({ warnings: ['这里还没有原来的提交'] }), { told: '「修登录」已经复制到 web / fix，在那里用 Claude 打开了。', caution: '这里还没有原来的提交。' })
  assert.equal(told({ warnings: [] }, [main]).told, '「修登录」已经复制到你选的工作区，在那里用 Claude 打开了。', 'also when that workspace was closed since')
  assert.deepEqual(told({ warnings: [], handedOff: { agent: codex, began: 'yes' } }), { told: '「修登录」已经复制到 web / fix，Codex 正在那里接着做。', caution: '' })
  assert.deepEqual(told({ warnings: ['这里还没有原来的提交'], handedOff: { agent: codex, began: 'unsure', prompt: 'Continue' } }), {
    told: '「修登录」已经复制到 web / fix，Codex 的终端也打开了，但没看到它开始干活，可能没收到提示。',
    caution: '看一眼那个终端：它在问你什么，就先回答；Codex 的输入框空着，就点“复制提示”，粘进去再回车。只剩一行命令行，就是 Codex 已经退出了，别往那里粘。这里还没有原来的提交。', prompt: 'Continue'
  })
})

test('the next session’s form knows nothing of this one', () => {
  assert.deepEqual([isFilled(opened()), isFilled({ ...opened(), agent: 'codex' }), isFilled({ ...opened(), gets: 'full' }), isFilled({ ...opened(), workspaceId: 'w1' })], [false, true, true, true])
})
