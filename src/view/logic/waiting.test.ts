/** What is said of a session that waits: a question is no step to allow, and what was not told is not guessed. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../../agents'
import type { Doing } from '../../protocol'
import { waitingLine, waitsFor, waitsHint, waitsSince, waitsWords } from './waiting'

const NOW = 1_000_000_000
const runs: Doing = { name: 'Bash', about: 'rm -rf build', at: NOW - 5 * 60_000 }
const asks: Doing = { name: 'AskUserQuestion', about: '', at: NOW - 3 * 3_600_000, asks: [{ text: '删 src/**/*.test.ts 还是 2**10 个都留？', options: ['删 **/*.ts', '都留'] }] }
const bobs = (doing: Doing | null) => ({ agent: CLAUDE, mine: false, owner: '小李', doing })
const own = (doing: Doing | null) => ({ ...bobs(doing), mine: true })

test('a question of the agent’s is called one, and can be read with what there is to choose; a step to allow says which', () => {
  assert.deepEqual([asks, runs, null].map((doing) => [waitsWords(bobs(doing)), waitsWords(own(doing))]), [['AI 在问小李', 'AI 在问你'], ['要小李本人批准', '要你本人批准'], ['在等小李', '在等你']])
  assert.deepEqual([waitsFor(asks), waitsFor(runs)], ['问：删 src/**/*.test.ts 还是 2**10 个都留？', '想运行 rm -rf build'])
  assert.deepEqual(waitingLine(bobs(asks), NOW), { text: 'AI 在问小李：删 src/**/*.test.ts 还是 2**10 个都留？', note: '可以选：删 **/*.ts / 都留。3 小时前开始等的' }, 'word for word: each star may be what is asked about')
  assert.deepEqual(waitingLine(bobs(runs), NOW), { text: '等小李本人确认：想运行 rm -rf build', note: '5 分钟前开始等的' })
})

test('several questions at once are told apart, and a server that does not say what is asked has it said that something is', () => {
  const two: Doing = { ...asks, at: undefined, asks: [...asks.asks!, { text: '要改测试吗？', options: ['要', '不要'] }] }
  assert.deepEqual(waitingLine(own(two), NOW), { text: 'AI 在问你：1. 删 src/**/*.test.ts 还是 2**10 个都留？ 2. 要改测试吗？', note: '可以选：1. 删 **/*.ts / 都留 2. 要 / 不要' })
  const older: Doing = { name: 'AskUserQuestion', about: '' }
  assert.deepEqual([waitsWords(bobs(older)), waitsFor(older), waitingLine(bobs(older), NOW)], ['AI 在问小李', '有问题要问', { text: 'AI 有问题要问小李', note: '' }])
})

test('since when it waits is not said of a step that a subagent has come to: only when that one was sent off is known', () => {
  const sent: Doing = { name: 'Task', about: '查日志', at: NOW - 3 * 3_600_000 }
  assert.deepEqual([sent, runs, null].map((doing) => waitsSince(bobs(doing))), [undefined, runs.at, undefined])
  assert.deepEqual(waitingLine(bobs(sent), NOW), { text: '等小李本人确认：子智能体有一步要批准，它在做 查日志', note: '' })
})

test('whoever points at the sign reads who can go on with it, and that nobody else can allow a step for them', () => {
  assert.equal(waitsHint(bobs(asks)), '只有 小李 能在自己的电脑上回答。知道答案的话，直接告诉他。')
  assert.equal(waitsHint(bobs(runs)), '只有 小李 能在自己的电脑上点同意，别人不能替。')
  const [inTerminal, inChat, somewhere] = [false, true, null].map((where) => [asks, runs, null].map((doing) => waitsHint({ ...own(doing), inChat: where })))
  assert.deepEqual(inTerminal, ['到这个会话的终端里回答，它才往下做。', '到这个会话的终端里点同意，它才往下做。', '到这个会话的终端里看它在等什么。'])
  assert.deepEqual(inChat, ['到这个会话的聊天里回答，它才往下做。', '到这个会话的聊天里点同意，它才往下做。', '到这个会话的聊天里看它在等什么。'])
  assert.deepEqual(somewhere, ['到 Orca 的这个会话里回答，它才往下做。', '到 Orca 的这个会话里点同意，它才往下做。', '到 Orca 的这个会话里看它在等什么。'], 'nobody told in what it runs')
})

test('of another agent Orca knows only that it needs a person: neither that this is to allow the step it is at, nor since when', () => {
  const codex = { agent: agentOf('codex') }
  assert.deepEqual([bobs(runs), own(runs)].map((session) => waitsWords({ ...session, ...codex })), ['在等小李', '在等你'])
  assert.deepEqual([bobs(runs), own(runs)].map((session) => waitsHint({ ...session, ...codex })), ['只有 小李 能在自己的电脑上处理，别人不能替。', '到 Orca 的这个会话里看它在等什么。'])
  assert.deepEqual(waitingLine({ ...bobs(runs), ...codex }, NOW), { text: '在等小李本人：想运行 rm -rf build', note: '' })
  assert.equal(waitsSince({ ...bobs(runs), ...codex }), undefined)
})
