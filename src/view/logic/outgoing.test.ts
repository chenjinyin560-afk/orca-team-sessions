/** Messages that were sent and that the conversation does not show yet: which of them stand under it, and what is said of each. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../../agents'
import type { Job } from '../../protocol'
import type { GivenTurn } from './conversation'
import { againWords, isAwayFrom, outgoingIn, stillSent, toSay, type Begun, type Sent } from './outgoing'

let count = 0
/** A message as the worker keeps it: on its way, or with what became of it. */
function saying(text: string, how: 'running' | 'sent' | 'not_sent' | 'unsure', why = '', sessionId = 's1'): Job {
  const job = { id: `j${++count}`, about: `${sessionId} m${count}`, startedAt: 1, work: { kind: 'say' as const, title: '修登录', id: sessionId, text, messageId: `m${count}` } }
  if (how === 'running') return { ...job, state: 'running' }
  if (how === 'sent') return { ...job, state: 'done', result: { outcome: how, why: '' } }
  return { ...job, state: 'failed', result: { outcome: how, why }, failure: { ok: false, kind: how === 'unsure' ? 'unsure' : 'refused', text: why } }
}
const s1 = { id: 's1', state: 'idle' as const, agent: CLAUDE, owner: '博', mine: false }
const message = (text: string, messageId = `m ${text}`) => ({ messageId, id: 's1', title: '修登录', text })
const all = (jobs: Job[], sent: Sent[] = [], begun: Begun[] = []) => outgoingIn({ jobs, sent, begun }, s1, true)
const shown = (...known: Parameters<typeof all>) => all(...known).map(({ text, tone, note }) => [text, tone, note])

test('what the worker is asked to begin is the message with its id, and nothing that only the panel knows', () => {
  assert.deepEqual(toSay({ ...message('在吗', 'm1'), at: 5 } as Begun), { kind: 'say', messageId: 'm1', id: 's1', title: '修登录', text: '在吗' })
})

test('each session has its own messages, among all that the worker is doing; several can be on their way at once', () => {
  const share: Job = { id: 'x', about: 'h1/s1', startedAt: 1, state: 'running', work: { kind: 'share', title: '', hostId: 'h1', sessionId: 's1', access: { visibility: 'team', role: 'view', grants: [] } } }
  const jobs = [saying('给第一个的', 'running'), share, saying('给第二个的', 'unsure', '没有回应', 's2'), saying('第一个，再来', 'running'), saying('早就到了', 'sent')]
  assert.deepEqual(shown(jobs), [['给第一个的', 'going', '正在送…'], ['第一个，再来', 'going', '排队中，等上一条送到']])
})

test('what surely did not arrive is told from what may have, each with why and with the id to send it again by', () => {
  const failed = saying('在吗', 'not_sent', '那台电脑现在没有连上')
  const unsure = saying('看到了吗', 'unsure', '那台电脑断开了，不确定送到没有')
  assert.deepEqual(all([failed, unsure]).map(({ tone, note, messageId }) => [tone, note, `s1 ${messageId}`]), [
    ['failed', '没送到：那台电脑现在没有连上', failed.about],
    ['unsure', '那台电脑断开了，不确定送到没有。再发一次的话，要是上一句其实进去了，AI 会听到两遍。', unsure.about]
  ])
  // Its computer typed it, and has seen that it is nowhere there.
  const lost = { ...saying('在吗', 'not_sent', 'Claude 没有收到这句话，多半是它正好停下来问 小李'), result: { outcome: 'not_sent', why: 'Claude 没有收到这句话，多半是它正好停下来问 小李', isLost: true } } as Job
  assert.deepEqual(shown([lost]), [['在吗', 'failed', '没送进去：Claude 没有收到这句话，多半是它正好停下来问 小李']])
  assert.deepEqual(all([failed, unsure, lost]).map(againWords), ['重试', '再发一次', '重试'], 'what the button is called')
  // Orca was closed while it was on its way: the worker says so without a word from the computer.
  const cut: Job = { ...unsure, result: undefined, failure: { ok: false, kind: 'unsure', text: 'Orca 在中途关掉了，不知道这件事做完没有' } }
  assert.equal(all([cut])[0].tone, 'unsure', 'without an answer nobody knows either')
  assert.deepEqual(shown([{ ...failed, read: true }]).length, 1, 'that its author read of it changes nothing: the words are nowhere else')
})

// Found by whoever used it for a day (12-25): 小李 was back, and it still said that his computer was not connected.
test('one that was not sent as the computer was not connected says how that is by now: nothing sends it by itself, and once it is connected it can go', () => {
  const job = { ...saying('在吗', 'not_sent', '那台电脑现在没有连上'), result: { outcome: 'not_sent', why: '那台电脑现在没有连上', isAway: true } } as Job
  const note = (session: object) => outgoingIn({ jobs: [job], sent: [], begun: [] }, { ...s1, ...session }, true)[0].note
  assert.equal(note({ state: 'closed', lastState: 'idle' }), '没送到：博 的电脑没连上。不会自己补送，等它连上了再点“重试”。')
  assert.equal(note({}), '没送到：刚才 博 的电脑没连上。现在连上了，点“重试”就送进去。')
  assert.equal(note({ mine: true }), '没送到：刚才那台电脑没连上。现在连上了，点“重试”就送进去。')
})

test('where the box is gone, the words that were sent and did not arrive are said to be that, and that nothing sends them later', () => {
  const [why, away] = ['这个会话正在等 博 确认一步操作，确认之后才能送消息', '那台电脑断开了']
  const notes = outgoingIn({ jobs: [saying('我同意，跑吧', 'not_sent', why), saying('在吗', 'unsure', away)], sent: [], begun: [] }, s1, false).map(({ note }) => note)
  assert.deepEqual(notes, [`你这句话没有送进去，以后也不会自己补送：${why}`, `不确定你这句话送到没有：${away}。先看一眼上面的对话里有没有它`])
})

test('a message stands there from the moment it is sent, before the worker has said anything of it and after', () => {
  assert.deepEqual(shown([], [], [{ ...message('在吗'), at: 5 }]), [['在吗', 'going', '正在送…']])
  assert.deepEqual(shown([saying('在吗', 'running')]), [['在吗', 'going', '正在送…']])
  const failure = { ok: false as const, kind: 'unsure' as const, text: '插件的后台程序没有及时回答' }
  assert.deepEqual(shown([], [], [{ ...message('在吗'), at: 5, failure }]), [['在吗', 'unsure', '不确定送到没有：插件的后台程序没有及时回答。再发一次的话，要是上一句其实进去了，AI 会听到两遍。']], 'nobody knows whether the worker has it')
  assert.deepEqual(shown([], [], [{ ...message('给别的会话'), id: 's2', at: 5 }]), [])
})

test('one that arrived says what comes next, and stands there until the conversation shows it', () => {
  const sent: Sent[] = [{ ...message('再补个测试'), at: 1_000, after: 't2' }, { ...message('第二句'), at: 2_000, after: 't2' }]
  assert.deepEqual(shown([saying('第三句', 'running')], sent).map(([text, tone]) => [text, tone]), [['再补个测试', 'arrived'], ['第二句', 'arrived'], ['第三句', 'going']])
  const noteIn = (state: 'idle' | 'working') => outgoingIn({ jobs: [], sent, begun: [] }, { ...s1, state, agent: state === 'idle' ? agentOf('codex') : CLAUDE }, true)[0].note
  assert.deepEqual([noteIn('working'), noteIn('idle')], ['已送进会话。Claude 忙完手上这一步才会看到，正在做的不会停。', '已送进会话，等 Codex 回答。'])

  const turn = (id: string, by?: string): GivenTurn => ({ id, from: 'person', at: 1, text: '话', steps: [], ...(by && { by: { id: by, name: by } }) })
  const left = (turns: GivenTurn[], now = 3_000) => stillSent(sent, 's1', turns, 'ann', now).map(({ text }) => text)
  assert.deepEqual(left([turn('t1', 'ann'), turn('t2')]), ['再补个测试', '第二句'], 'what this person wrote before does not count')
  assert.deepEqual(left([turn('t1', 'ann'), turn('t2'), turn('t3', 'cat'), turn('t4')]), ['再补个测试', '第二句'], 'nor does what others write')
  assert.deepEqual(left([turn('t2'), turn('t3', 'ann')]), ['第二句'], 'each turn is one message')
  assert.deepEqual(left([turn('t2'), turn('t3', 'ann'), turn('t4', 'ann')]), [])
  assert.deepEqual(left([turn('t7', 'ann')]), ['第二句'], 'when the conversation has moved on past where it was, all of it is newer')
  assert.deepEqual(left([turn('t2')], 1_000 + 10 * 60_000), ['第二句'], 'nobody waits for ever')
  assert.equal(stillSent(sent, 's2', [turn('t2'), turn('t3', 'ann')], 'ann', 3_000).length, 2, 'the conversation of another session says nothing about them')
})

test('one that has not left, as the agent is at work and may ask its owner something, says for what it waits, and can be called off', () => {
  const waits = { ...saying('在吗', 'running'), waits: true }
  const [first, second] = all([waits, saying('还有一句', 'running')])
  assert.deepEqual([first.tone, first.waits, second.note, second.waits], ['going', true, '排队中，等上一条送到', undefined])
  assert.equal(first.note, '还没送出去。等 博 的 Claude 停下来，会自动送进去：它正在干活，随时可能要主人确认，现在送会被当成点了“同意”。这段时间 Orca 要开着；那台电脑断开的话，就不送了。')
  assert.match(outgoingIn({ jobs: [waits], sent: [], begun: [] }, { ...s1, mine: true }, true)[0].note, /等你的 Claude 停下来.*随时可能要你确认/)
})

test('one for which the server cannot be reached says so, and that it goes by itself later; only one that has surely not left can be called off', () => {
  const [mayHaveLeft, hasNot] = [{ ...saying('在吗', 'running'), away: 'server' as const }, { ...saying('在吗', 'running'), away: 'server' as const, waits: true }]
  const note = '连不上服务器，网好了自动送。这段时间 Orca 要开着。'
  assert.deepEqual([mayHaveLeft, hasNot].map((one) => all([one])[0]).map((one) => [one.tone, one.note, one.waits]), [['going', note, undefined], ['going', note, true]])
  assert.deepEqual(['s1', 's2'].map((id) => isAwayFrom([saying('早一点的', 'running'), hasNot], id)), [true, false])
  const behind = { ...saying('接着一句', 'running'), behind: true }
  assert.deepEqual([[hasNot, behind], [saying('在吗', 'running'), behind]].map((jobs) => all(jobs)[1]).map((one) => [one.note, one.waits]), [['排队中，等上一条送到', true], ['排队中，等上一条送到', undefined]], 'that takes long only while the server is away')
  const asked = { ...saying('在吗', 'running'), asks: true }
  assert.deepEqual([all([asked])[0].note, isAwayFrom([asked], 's1')], ['正在看刚才那句送到没有…', true], 'the server is back, and nothing is to be decided before it has said')
  const notBack = { ...saying('在吗', 'running'), away: 'computer' as const, waits: true }
  assert.deepEqual([false, true].map((mine) => outgoingIn({ jobs: [notBack], sent: [], begun: [] }, { ...s1, mine }, true)[0]).map((one) => [one.note, one.waits]), [
    ['服务器刚重新开，博 的电脑还没连上，连上了自动送。这段时间 Orca 要开着。', true], ['服务器刚重新开，那台电脑还没连上，连上了自动送。这段时间 Orca 要开着。', true]
  ])
})
