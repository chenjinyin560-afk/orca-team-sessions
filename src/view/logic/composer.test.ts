import { assert, test } from 'orca/testing'
import {
  boxOf, canSend, draftNote, draftOpened, draftTyped, MAX_LENGTH, notArrived, type Saying, sendsOn, type Sent, sentNote, stateOf, stillSent, toSay, withDraft, withoutSent, type Written
} from './composer'
import type { GivenTurn } from './conversation'

const bobs: Written = { owner: '博', mine: false, state: 'idle', composer: { kind: 'direct' } }
const own: Written = { owner: '安', mine: true, state: 'idle', composer: { kind: 'own' } }
const box = (session: Written, draft = '') => boxOf(session, draft)
const no = (why: 'view' | 'waiting' | 'left' | 'disconnected', rest: Partial<Written> = {}, draft = '') => box({ ...bobs, ...rest, composer: { kind: 'none', why } }, draft)

test('the box says whose agent a message goes to, and what becomes of it there', () => {
  assert.deepEqual(box(own), { kind: 'box', placeholder: '对我的 Claude 说（Ctrl+Enter 发送）', button: '发送', hint: '', warning: '' }, 'in one’s own session nobody is told, and nothing is warned of')
  assert.deepEqual(box(bobs), {
    kind: 'box', placeholder: '对 博 的 Claude 说（Ctrl+Enter 发送）', button: '直接发给 博 的 Claude', hint: '以你的名字发出，博 会收到通知。', warning: '马上在 博 的电脑上执行，他不会先看。'
  })
  assert.deepEqual(box({ ...bobs, composer: { kind: 'ask' } }), { kind: 'box', placeholder: '对 博 的 Claude 说（Ctrl+Enter 发送）', button: '发送，等 博 同意', hint: '在 博 的电脑上执行，他同意后才送进去。', warning: '' })

  const then = (session: Written) => {
    const shown = box(session)
    return shown.kind === 'box' && shown.hint
  }
  assert.equal(then({ ...own, state: 'working' }), 'Claude 忙完这一步就会看到。')
  assert.equal(then({ ...own, state: 'closed' }), '', 'that it is closed makes no difference: it goes on by itself')
  assert.equal(then({ ...bobs, state: 'closed' }), '以你的名字发出，博 会收到通知。')
  assert.equal(then({ ...bobs, state: 'closed', lastState: 'working' }), '以你的名字发出，博 会收到通知。那台电脑连上以后才能送到。')
})

test('where nothing can be written there is no box, and it says why and what to do about it', () => {
  assert.deepEqual(no('view'), { kind: 'none', text: '你只能看这个会话，不能往里发话。要发的话，请 博 在共享设置里选“还能往里发话”。' })
  assert.deepEqual(no('waiting', { state: 'waiting' }), { kind: 'none', text: '只有 博 本人能确认，别人不能替他点，也不能往里发话。' })
  assert.deepEqual(no('waiting', { state: 'waiting' }, '写了一半'), { kind: 'none', text: '只有 博 本人能确认，别人不能替他点，也不能往里发话。你写了一半的话还留着。' })
  assert.deepEqual(no('waiting', { state: 'waiting', mine: true, owner: '安' }), { kind: 'none', text: '到你的会话里确认之后，才能往里发话。' })
  assert.deepEqual(no('left', {}, '写了一半'), { kind: 'none', text: '博 已经离开团队，这个会话停在这里了。你能看；想在自己的电脑上接着做，点上面的“复制会话”。' }, 'nobody is there to be asked, and nothing will be sent')
  assert.deepEqual(no('disconnected'), { kind: 'none', text: '那台电脑已经断开，话送不到。要发的话，请 博 重新连接那台电脑。' })
  assert.deepEqual(no('disconnected', { mine: true }), { kind: 'none', text: '那台电脑已经断开，话送不到。要发的话，先在“设置和成员 → 我的电脑”里重新连接它。' })
})

test('one’s own session that Orca could open in nothing that takes a message says so before anything is written, and what to do', () => {
  const closed: Written = { ...own, state: 'closed', noWayIn: { folder: 'C:\\Users\\Administrator' } }
  const text = '这个会话没开着，它的文件夹 C:\\Users\\Administrator 也没有加到 Orca 里，所以开不成聊天，话送不进去。把这个文件夹加到 Orca，就能在这里发话。'
  assert.deepEqual(box(closed), { kind: 'none', text, folder: 'C:\\Users\\Administrator' })
  assert.deepEqual(box(closed, '写了一半'), { kind: 'none', text: `${text}你写了一半的话还留着。`, folder: 'C:\\Users\\Administrator' })
  const other = box({ ...closed, noWayIn: {} })
  assert.ok(other.kind === 'none' && other.text.startsWith('这个会话没开着，Orca 现在也不能把它开成聊天') && !other.folder)
  assert.deepEqual([box({ ...closed, state: 'idle' }).kind, box({ ...closed, noWayIn: null }).kind], ['box', 'box'], 'once it is open, or its folder was added')
})

test('Ctrl+Enter sends, Enter alone does not, and no key does while a Chinese word is being picked', () => {
  const key = { key: 'Enter', ctrlKey: false, metaKey: false, isComposing: false }
  assert.equal(sendsOn({ ...key, ctrlKey: true }), true)
  assert.equal(sendsOn({ ...key, metaKey: true }), true, 'Cmd+Enter on a Mac')
  assert.equal(sendsOn(key), false, 'a new line')
  assert.equal(sendsOn({ ...key, ctrlKey: true, isComposing: true }), false)
  assert.equal(sendsOn({ ...key, isComposing: true }), false)
  assert.equal(sendsOn({ ...key, key: 'a', ctrlKey: true }), false)
})

test('a draft waits in the session it was written in, and says so when it is found there again', () => {
  let drafts = withDraft({}, 's1', '给第一个的话')
  assert.deepEqual([draftOpened(drafts.s2), draftNote(draftOpened(drafts.s2))], [{ text: '', fromBefore: false }, ''], 'another session begins empty')
  const kept = draftOpened(drafts.s1)
  assert.deepEqual([kept, draftNote(kept)], [{ text: '给第一个的话', fromBefore: true }, '这是你上次写了没发的话。'])
  assert.deepEqual([draftTyped('给第一个的话，再加一句'), draftNote(draftTyped('改了'))], [{ text: '给第一个的话，再加一句', fromBefore: false }, ''])
  drafts = withDraft(withDraft(drafts, 's2', '另一句'), 's1', '')
  assert.deepEqual(drafts, { s2: '另一句' }, 'what was emptied is not kept')
})

/** A message as the worker keeps it: on its way, or with what became of it. */
function saying(text: string, how: 'running' | 'sent' | 'not_sent' | 'unsure', why = '', sessionId = 's1', startedAt = 1): Saying {
  const job = { id: `j ${text}`, startedAt, work: { kind: 'say' as const, title: '修登录', id: sessionId, text, messageId: 'm1' } }
  if (how === 'running') return { ...job, state: 'running' }
  if (how === 'sent') return { ...job, state: 'done', result: { outcome: how, why: '' } }
  return { ...job, state: 'failed', result: { outcome: how, why }, failure: { kind: how === 'unsure' ? 'unsure' : 'refused', text: why } }
}

test('only words can be sent, and not too many of them; what was typed behind them meanwhile stays in the box', () => {
  assert.deepEqual([canSend('在吗'), canSend('  \n '), canSend('在'.repeat(MAX_LENGTH + 1))], [true, false, false])
  assert.deepEqual(toSay({ id: 's1', title: '修登录' }, '在吗'), { kind: 'say', title: '修登录', id: 's1', text: '在吗' }, 'the worker names it: sent again as they are, the same words are the same message to it')
  assert.deepEqual([withoutSent('在吗', '在吗'), withoutSent('在吗？还有', '在吗'), withoutSent('全改了', '在吗')], ['', '？还有', '全改了'])
})

test('each session has its own messages that have not arrived, the oldest first, among all that the worker is doing', () => {
  const jobs = [
    saying('第三句', 'running', '', 's1', 3), { id: 'x', startedAt: 1, state: 'running' as const, work: { kind: 'share', hostId: 'h1', sessionId: 's1' } },
    saying('给第二个的', 'unsure', '没有回应', 's2'), saying('第一句', 'not_sent', '输入框里有字', 's1', 1), saying('第二句', 'running', '', 's1', 2),
    saying('到了的', 'sent'), { ...saying('说过不要了', 'not_sent'), read: true }
  ]
  const words = (id: string) => notArrived(jobs, id).map(({ work }) => work.text)
  assert.deepEqual([words('s1'), words('s2'), words('s3')], [['第一句', '第二句', '第三句'], ['给第二个的'], []])
})

test('under a message stands what becomes of it: on its way, behind another one, surely not there with the reason, or that nobody knows', () => {
  assert.deepEqual([stateOf(saying('在吗', 'running'), true), stateOf(saying('在吗', 'running'), false)], [{ tone: 'plain', text: '正在送…' }, { tone: 'plain', text: '排队中，等上一条送到' }])
  assert.deepEqual(stateOf(saying('在吗', 'not_sent', '那台电脑现在没有连上'), false), { tone: 'danger', text: '没送到：那台电脑现在没有连上' })
  assert.deepEqual(stateOf(saying('在吗', 'unsure', '那台电脑断开了，不确定送到没有'), false), { tone: 'warn', text: '那台电脑断开了，不确定送到没有。先看一眼上面的对话：已经有这条就删掉它，没有就重试' })
  // Orca was closed while it was on its way: the worker says so without a word from the computer.
  const cut: Saying = { id: 'j', startedAt: 1, state: 'failed', work: { kind: 'say', id: 's1', text: '在吗' }, failure: { kind: 'unsure', text: 'Orca 在中途关掉了，不知道这件事做完没有' } }
  assert.match(stateOf(cut, false).text, /^不确定送到没有：Orca 在中途关掉了/, 'without an answer nobody knows either')
})

test('a message that arrived stands under the conversation until that shows it', () => {
  assert.deepEqual([sentNote({ state: 'working' }), sentNote({ state: 'idle' })], ['已送进会话。Claude 忙完手上这一步才会看到，正在做的不会停。', '已送进会话，等 Claude 回答。'])

  const turn = (id: string, by?: string): GivenTurn => ({ id, from: 'person', at: 1, text: '话', steps: [], ...(by && { by: { id: by, name: by } }) })
  const waiting: Sent[] = [{ text: '再补个测试', at: 1_000, after: 't2' }, { text: '第二句', at: 2_000, after: 't2' }]
  const left = (turns: GivenTurn[], now = 3_000) => stillSent(waiting, turns, 'ann', now).map(({ text }) => text)
  assert.deepEqual(left([turn('t1', 'ann'), turn('t2')]), ['再补个测试', '第二句'], 'what this person wrote before does not count')
  assert.deepEqual(left([turn('t1', 'ann'), turn('t2'), turn('t3', 'cat'), turn('t4')]), ['再补个测试', '第二句'], 'nor does what others write')
  assert.deepEqual(left([turn('t2'), turn('t3', 'ann')]), ['第二句'], 'each turn is one message')
  assert.deepEqual(left([turn('t2'), turn('t3', 'ann'), turn('t4', 'ann')]), [])
  assert.deepEqual(left([turn('t7', 'ann')]), ['第二句'], 'when the conversation has moved on past where it was, all of it is newer')
  assert.deepEqual(left([turn('t2')], 1_000 + 10 * 60_000), ['第二句'], 'nobody waits for ever')
})
