import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../../agents'
import type { Session } from '../../protocol'
import { nowLine } from './now-line'

type Told = Pick<Session, 'agent' | 'state' | 'lastState' | 'doing' | 'mine' | 'owner' | 'preview' | 'updatedAt'>
const [NOW, MINUTE] = [1_000_000_000, 60_000]
const bobs: Told = { agent: CLAUDE, state: 'working', doing: { name: 'Bash', about: 'npm test' }, mine: false, owner: '博', updatedAt: NOW }
const said = (told: Partial<Told>) => nowLine({ ...bobs, ...told }, NOW)

test('says the step an agent is at while it runs, that it thinks between two, and nothing once it has stopped', () => {
  assert.deepEqual(said({}), { kind: 'running', text: '正在运行 npm test', note: '' })
  assert.deepEqual(said({ doing: null }), { kind: 'running', text: 'Claude 正在想', note: '' }, 'the command is over: the step before is not what it is at')
  assert.deepEqual(said({ agent: agentOf('codex'), state: 'starting', doing: undefined })?.text, 'Codex 正在想', 'by the name of its own agent')
  assert.equal(said({ state: 'idle', doing: null }), null)
  assert.equal(said({ state: 'closed', doing: null }), null)
  // The server leaves out the step of a session that does not run; one that is still there from before says nothing either.
  assert.equal(said({ state: 'idle' }), null)
})

test('of another agent it says its name, that nobody can see whether it waits, and that it needs its owner where Orca knows that', () => {
  const agent = agentOf('codex')
  assert.deepEqual(said({ agent, doing: { name: 'exec', about: 'text(1)' } }), { kind: 'running', text: '正在运行 text(1)', note: '也可能停在等 博 批准，这里看不出来。' })
  assert.deepEqual(said({ agent, doing: null, mine: true }), { kind: 'running', text: 'Codex 正在想', note: '也可能停在等你批准，这里看不出来。' })
  assert.equal(said({ agent, doing: null, mine: true, state: 'waiting' })?.text, '在等你本人')
  assert.deepEqual(said({ agent, doing: null, state: 'unknown' }), { kind: 'away', text: '看不出现在开没开着', note: 'Codex 自己不记这个，会话在 Orca 里开着时才看得出来。' }, 'and not that it is closed')
})

// Against: “Claude 正在想”, a day after it had said that it could not reach its server.
test('an agent that gave no answer is not said to think, whatever its program says of itself, until something comes after that', () => {
  const failed = { from: 'agent', text: 'Not logged in · Please run /login', failed: true } as const
  for (const state of ['working', 'starting'] as const) assert.equal(said({ state, doing: null, preview: failed }), null)
  assert.equal(said({ doing: null, preview: { from: 'person', text: '再试一次' } })?.text, 'Claude 正在想')
  assert.equal(said({ preview: failed })?.text, '正在运行 npm test')
})

test('where nothing has come for two minutes, it says for how long, what that may be, and to its owner where to look; not of a step, which takes as long as it takes', () => {
  const waits = (ms: number, told: Partial<Told> = {}) => said({ doing: null, mine: true, updatedAt: NOW - ms, ...told })
  assert.equal(waits(2 * MINUTE - 1)?.text, 'Claude 正在想')
  assert.deepEqual(waits(2 * MINUTE), { kind: 'running', text: 'Claude 没有动静，已经等了 2 分钟', note: '可能在重试。点“在 Orca 里打开”看一眼。' })
  assert.equal(waits(65 * MINUTE)?.text, 'Claude 没有动静，已经等了 1 小时 5 分')
  assert.equal(waits(5 * MINUTE, { mine: false })?.note, '可能在重试。')
  assert.equal(waits(5 * MINUTE, { agent: agentOf('codex') })?.note, '可能在重试。也可能停在等你批准，这里看不出来。点“在 Orca 里打开”看一眼。')
  assert.equal(waits(65 * MINUTE, { doing: { name: 'Bash', about: 'npm test' } })?.text, '正在运行 npm test')
})

test('says whom an agent waits for and what for, and of a computer that is away what it was at when last heard of', () => {
  assert.deepEqual(said({ state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' } }), { kind: 'waiting', text: '等博本人确认：想运行 rm -rf build', note: '' })
  assert.equal(said({ state: 'waiting', doing: null, mine: true })?.text, '等你本人确认')
  assert.deepEqual(said({ state: 'waiting', doing: { name: 'Edit', about: 'a.ts', at: NOW - 3 * 3_600_000 } }), { kind: 'waiting', text: '等博本人确认：想改 a.ts', note: '3 小时前开始等的' })
  assert.equal(said({ state: 'waiting', doing: { name: 'Task', about: '查日志' } })?.text, '等博本人确认：子智能体有一步要批准，它在做 查日志', 'that one itself needs no consent')
  assert.deepEqual(said({ state: 'closed', lastState: 'working', doing: null }), { kind: 'away', text: '没连上，最后看到时在运行', note: '博 的电脑关机、睡眠或者断网时会这样，连上后自动更新。' })
  assert.deepEqual(said({ state: 'closed', lastState: 'waiting', doing: null, mine: true }), { kind: 'away', text: '没连上，最后看到时在等人确认', note: '会话所在的电脑关机、睡眠或者断网时会这样，连上后自动更新。' })
})
