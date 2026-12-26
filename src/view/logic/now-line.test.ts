import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../../agents'
import type { Session, Turn } from '../../protocol'
import { nowLine, quietSince, stepAtEnd } from './now-line'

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
  assert.equal(said({ agent, doing: null, state: 'unknown' }), null, 'it can be spoken to all the same, and is opened for that')
})

// Against: “Claude 正在想”, a day after it had said that it could not reach its server.
test('an agent that gave no answer is not said to think, whatever its program says of itself, until something comes after that', () => {
  const failed = { from: 'agent', text: 'Not logged in · Please run /login', failed: true } as const
  for (const state of ['working', 'starting'] as const) assert.equal(said({ state, doing: null, preview: failed }), null)
  assert.equal(said({ doing: null, preview: { from: 'person', text: '再试一次' } })?.text, 'Claude 正在想')
  assert.equal(said({ preview: failed })?.text, '正在运行 npm test')
})

// Against: the real Claude Code, whose server nobody answers for, says nothing at all for 135 seconds, and “Claude 正在想” stood there (91, item 11).
test('11 号：where nothing has come for half a minute, it says for how long, to the second, what that may be, and where to look; not of a step, which takes as long as it takes, nor where nobody knows of one', () => {
  const waits = (ms: number, told: Partial<Told> = {}) => said({ doing: null, mine: true, updatedAt: NOW - ms, ...told })
  assert.equal(waits(29_999)?.text, 'Claude 正在想')
  assert.deepEqual(waits(40_000, { mine: false }), { kind: 'running', lasts: '已经 40 秒', text: '没有动静', note: '可能连不上模型，也可能在想。到 博 的电脑上看一眼。' })
  assert.deepEqual([waits(30_000)?.lasts, waits(5 * MINUTE + 3_000)?.lasts, waits(65 * MINUTE)?.lasts], ['已经 30 秒', '已经 5 分 3 秒', '已经 1 小时 5 分'])
  assert.equal(waits(30_000)?.note, '可能连不上模型，也可能在想。点“在 Orca 里打开”看一眼。')
  assert.equal(waits(5 * MINUTE, { agent: agentOf('codex') })?.note, '可能连不上模型，也可能在想。也可能停在等你批准，这里看不出来。点“在 Orca 里打开”看一眼。')
  assert.deepEqual(waits(65 * MINUTE, { doing: { name: 'Bash', about: 'npm test' } }), { kind: 'running', text: '正在运行 npm test', note: '' })
  assert.equal(waits(5 * MINUTE, { doing: undefined })?.text, 'Claude 正在想')
  assert.equal(waits(5 * MINUTE, { state: 'idle' }), null)
})

test('since when nothing comes: from the newest that is known, but for what is from before it went on; and from what was said to it where the news of that was here first', () => {
  const [LONG_AGO, wentOn] = [NOW - 90 * MINUTE, NOW - 3_000]
  assert.equal(quietSince(LONG_AGO, { wentOn: 0, newestThen: 0 }), LONG_AGO, 'nobody saw it go on: it can have been still all the time')
  assert.equal(quietSince(LONG_AGO, { wentOn, newestThen: LONG_AGO }), wentOn, 'that is from before')
  assert.equal(quietSince(NOW - 4_000, { wentOn, newestThen: LONG_AGO }), NOW - 4_000, 'something has come since')
  assert.equal(quietSince(NOW - 5_000, { wentOn, newestThen: NOW - 5_000 }), NOW - 5_000, 'it is what made it go on')
})

test('11 号：while an agent does not get through and tries again by itself, it is said what is in the way, which try that is, and that nobody has to say it once more; once the next try is overdue, that nobody knows', () => {
  const refused = 'Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)'
  const tries = (words: string, told: Partial<Told> = {}) => said({ doing: null, updatedAt: NOW - 90_000, preview: { from: 'agent', text: words, failed: true, retry: { nth: 4, most: 10, until: NOW + 4_000 } }, ...told })
  assert.deepEqual(tries(refused), { kind: 'running', text: 'Claude 连不上它的服务器，连接被拒绝', note: '正在自己重试，第 4 次，最多 10 次。要等 博 在自己的电脑上弄好，它自己接着答，不用再发。' })
  assert.equal(tries(refused, { mine: true })?.note, '正在自己重试，第 4 次，最多 10 次。多半是代理软件没开，或者代理的端口变了。弄好以后它自己接着答，不用再发。')
  assert.deepEqual(tries('It rains.', { mine: true }), { kind: 'running', text: 'Claude 还没得到回答', note: '正在自己重试，第 4 次，最多 10 次。它说：It rains.' })
  const late = (until: number) => tries(refused, { preview: { from: 'agent', text: refused, failed: true, retry: { nth: 1, most: 10, until } } })
  assert.equal(late(NOW - 14_999)?.text, 'Claude 连不上它的服务器，连接被拒绝')
  assert.deepEqual(late(NOW - 15_000), { kind: 'running', lasts: '已经 1 分 30 秒', text: '没有动静', note: '刚才连不上它的服务器，连接被拒绝。可能连不上模型，也可能在想。到 博 的电脑上看一眼。' })
  assert.equal(tries(refused, { state: 'closed' }), null)
  assert.equal(tries(refused, { doing: { name: 'Bash', about: 'npm test' } })?.text, '正在运行 npm test')
})

test('of a session that the server does not have, the step at the end of its conversation is the one that it is at, as long as nothing has come of it', () => {
  const calls = (...outputs: string[]): Turn => ({ id: 't', seq: 1, at: 1, steps: [{ kind: 'calls', calls: outputs.map((output, nth) => ({ id: `c${nth}`, at: 1, name: 'Bash', about: `第 ${nth} 个`, input: '', output, failed: false })) }] }) as unknown as Turn
  assert.deepEqual(stepAtEnd([calls('好了', '')]), { name: 'Bash', about: '第 1 个' })
  assert.equal(stepAtEnd([calls(''), calls('好了')]), null)
  assert.equal(stepAtEnd([]), null)
  assert.equal(stepAtEnd(null), undefined, 'its end is not read')
})

test('says whom an agent waits for and what for, and of a computer that is away what it was at when last heard of', () => {
  assert.deepEqual(said({ state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' } }), { kind: 'waiting', text: '等博本人确认：想运行 rm -rf build', note: '' })
  assert.equal(said({ state: 'waiting', doing: null, mine: true })?.text, '等你本人确认')
  assert.deepEqual(said({ state: 'waiting', doing: { name: 'Edit', about: 'a.ts', at: NOW - 3 * 3_600_000 } }), { kind: 'waiting', text: '等博本人确认：想改 a.ts', note: '3 小时前开始等的' })
  assert.equal(said({ state: 'waiting', doing: { name: 'Task', about: '查日志' } })?.text, '等博本人确认：子智能体有一步要批准，它在做 查日志', 'that one itself needs no consent')
  assert.deepEqual(said({ state: 'closed', lastState: 'working', doing: null }), { kind: 'away', text: '没连上，最后看到时在运行', note: '博 的电脑关机、睡眠或者断网时会这样，连上后自动更新。' })
  assert.deepEqual(said({ state: 'closed', lastState: 'waiting', doing: null, mine: true }), { kind: 'away', text: '没连上，最后看到时在等人确认', note: '会话所在的电脑关机、睡眠或者断网时会这样，连上后自动更新。' })
})
