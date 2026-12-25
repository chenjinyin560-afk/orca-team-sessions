/** What the list of waiting messages says, and where a message goes that is moved. */
import { assert, test } from 'orca/testing'
import type { Queue, QueueEntry } from '../../protocol'
import { authorOf, besides, entriesOf, firstToGo, goesToQueue, headOf, isFolded, isTold, NO_QUEUE, noteOf, nowWords, placeWords, sendsNowOn, shownEntries, wentFirstWords, whyAllWait, wordsOf, type About } from './queue'

const ME = 'wang'
const entry = (id: string, more: Partial<QueueEntry> = {}): QueueEntry => ({ id, place: 'queue', by: { id: 'li', name: '小李' }, text: id, at: 1, may: [], ...more })
const own = (id: string, more: Partial<QueueEntry> = {}) => entry(id, { by: { id: ME, name: '小王' }, may: ['now', 'move', 'edit', 'delete'], ...more })
const listed = (entries: QueueEntry[], more: object = {}): Queue => ({ kind: 'listed', entries, paused: null, mayResume: false, wentFirst: [], ...more })
const theirs: About = { owner: '小李', mine: false, state: 'working' }
const mine: About = { ...theirs, mine: true }

test('folded, the list says how many wait; open, what it is; narrow, it is folded until somebody opens it', () => {
  const queue = listed([entry('a'), entry('b'), entry('c')])
  assert.deepEqual([headOf(queue, 3, true).title, headOf(queue, 3, false).title], ['3 条排队中', '排队的消息'])
  assert.deepEqual([isFolded(NO_QUEUE, 350), isFolded(NO_QUEUE, 700), isFolded(NO_QUEUE, 0)], [true, false, false])
  assert.deepEqual([isFolded({ ...NO_QUEUE, folded: false }, 350), isFolded({ ...NO_QUEUE, folded: true }, 700)], [false, true], 'whatever this person chose holds')
})

test('2 号: while the agent waits for its owner, the list says that all that is written waits until they are through, in a chat and in a terminal', () => {
  const [inChat, inTerminal] = [listed([entry('a')]), { kind: 'terminal' as const, entries: [] }]
  for (const queue of [inChat, inTerminal]) {
    assert.equal(whyAllWait(queue, { ...theirs, state: 'waiting' }), '智能体在等 小李 批准或者回答，处理完之前谁的话都送不进去')
    assert.equal(whyAllWait(queue, { ...mine, state: 'waiting' }), '智能体在等你批准或者回答，处理完之前谁的话都送不进去')
    assert.equal(whyAllWait(queue, { ...theirs, state: 'idle' }), '')
  }
  assert.deepEqual([whyAllWait(inChat, theirs), whyAllWait(inTerminal, theirs)], ['', '智能体在终端里干活，停下来以后按顺序送进去'], 'at work, a chat takes it at once')
})

test('why nothing goes in: the queue is paused, the owner’s Orca is away', () => {
  const paused = listed([entry('a')], { paused: 'stopped' })
  assert.deepEqual([headOf(paused, 1, true).paused, whyAllWait(paused, theirs)], ['已暂停：有人停止了智能体', '要 小李 点“继续”，才会接着送'])
  assert.equal(whyAllWait(listed([entry('a')], { paused: 'restarted', mayResume: true }), mine), '', 'whoever has the button needs no words')
  assert.equal(whyAllWait(listed([entry('a')], { away: true }), theirs), '小李 的 Orca 现在没连上，这是最后看到的样子。连上以后才能动')
})

test('each message says who wrote it and what holds it', () => {
  assert.deepEqual([own('a'), entry('b'), entry('c', { by: null, from: 'agent' }), entry('d', { by: null, from: 'automation' })].map((one) => authorOf(one, ME)), ['我', '小李', '别的智能体', '自动化'])
  const said = (more: Partial<QueueEntry>, about = theirs) => noteOf(entry('a', more), about)?.text
  assert.equal(said({}), undefined)
  assert.equal(said({ place: 'opening' }), '会话没开着，小李 的 Orca 正在打开它，开好就送')
  assert.equal(said({ place: 'way' }), '正在送过去…')
  assert.equal(said({ passed: { by: '小王', how: 'now' } }), '小王 让这条先走，智能体一能收就送')
  assert.equal(said({ passed: { by: '小王', how: 'front' } }), '小王 把这条移到了前面')
  assert.equal(said({ editedBy: '小周', passed: { by: '小王', how: 'front' } }), '小周 正在改这条，改完之前，它和后面的都先等着')
  assert.equal(said({ stuck: 'failed' }), '发送失败，不会自己再送')
  assert.equal(wordsOf(entry('a', { text: null }), theirs), '小李 在 Orca 里写的，送进去以后才看得到内容')
  assert.deepEqual([wentFirstWords({ by: '小王', of: null }), wentFirstWords({ by: '小李', of: '小王' })], ['小王 让自己的一条先走了', '小李 让 小王 的那条先走了'])
})

// Against: narrow, the list said “1 条排队中” of a message that Orca had given back, and its author waited for an answer.
test('one that came back does not wait: it is seen without a press, with why, and the next message stands behind nothing', () => {
  const back = own('a', { stuck: 'returned', whyStuck: 'launchFolderMissing' })
  const queue = listed([back])
  assert.equal(isFolded({ ...NO_QUEUE, value: queue }, 350), false)
  assert.deepEqual([headOf(queue, 1, false).title, headOf(queue, 1, true).title], ['没送进去的消息', '1 条没送进去'])
  assert.deepEqual([placeWords(queue, ME, '', 'closed'), placeWords(queue, ME, '再说一句', 'closed'), goesToQueue(queue, 'closed')], ['', '', false])
  assert.match(noteOf(back, { ...mine, agent: 'Claude' })!.text, /^没送进去，不会自己再送：这个会话的文件夹不在了.*点它的“在 Orca 里打开”/)
  assert.match(noteOf(back, { ...theirs, agent: 'Claude' })!.text, /^没送进去，不会自己再送：这个会话的文件夹不在了.* 小李 的 Orca 开不起它，话送不进去。可以接管一份/)
  assert.equal(noteOf(own('a', { stuck: 'returned' }), mine)!.text, '没送进去，不会自己再送', 'a server from before does not say why')
  const both = listed([back, own('b')])
  assert.deepEqual([isFolded({ ...NO_QUEUE, value: both }, 350), headOf(both, 2, false).title, goesToQueue(both, 'idle')], [false, '排队的消息', true])
})

test('the box says which place one’s own message has, and which one it would get', () => {
  const queue = listed([entry('a'), own('b'), entry('c'), own('d')])
  assert.equal(placeWords(queue, ME, '', 'working'), '你有 2 条在排，最前面的排在第 2 个。')
  assert.equal(placeWords(listed([entry('a'), entry('b'), own('c')]), ME, '', 'working'), '你的话排在第 3 个。')
  assert.equal(placeWords(queue, ME, '再说一句', 'working'), '发出去会排在第 5 个。')
  assert.equal(placeWords(listed([]), ME, '再说一句', 'working'), '发出去会排在第 1 个。')
  assert.equal(placeWords(listed([]), ME, '再说一句', 'idle'), '', 'it goes in at once')
  for (const other of [null, { kind: 'none' }, { kind: 'terminal', entries: [] }, listed([], { away: true })] as (Queue | null)[]) assert.equal(placeWords(other, ME, '话', 'working'), '', 'nobody knows')
})

test('the key that sends now is Orca’s own, and sends the first that this person may have go', () => {
  const key = { key: 'Enter', ctrlKey: true, metaKey: false, shiftKey: true, isComposing: false }
  assert.deepEqual([sendsNowOn(key), sendsNowOn({ ...key, shiftKey: false }), sendsNowOn({ ...key, ctrlKey: false }), sendsNowOn({ ...key, ctrlKey: false, metaKey: true }), sendsNowOn({ ...key, isComposing: true })], [true, false, false, true, false])
  assert.equal(firstToGo(listed([entry('a'), own('b'), own('c')])), 'b')
  assert.equal(firstToGo(listed([entry('a')])), null)
  assert.deepEqual([nowWords('working').label, nowWords('waiting').label, nowWords('idle').label], ['立即发送', '立即发送', '发送'])
})

test('a message is moved by one place, or onto the place of another one; past an end it stays', () => {
  const all = [own('a'), own('b'), own('c'), entry('way', { place: 'way' })]
  assert.deepEqual(besides(all, 'b', 'up'), { before: 'a' })
  assert.deepEqual(besides(all, 'b', 'down'), { after: 'c' })
  assert.deepEqual([besides(all, 'a', 'up'), besides(all, 'c', 'down'), besides(all, 'b', { on: 'b' }), besides(all, 'b', { on: 'way' }), besides(all, 'gone', 'up')], [null, null, null, null, null])
  assert.deepEqual([besides(all, 'a', { on: 'c' }), besides(all, 'c', { on: 'a' })], [{ after: 'c' }, { before: 'a' }])
  const both = [...all, own('s1', { place: 'stopped' }), own('s2', { place: 'stopped' })]
  assert.deepEqual([besides(both, 's2', 'up'), besides(both, 's1', 'up'), besides(both, 'c', 'down'), besides(both, 's2', { on: 'a' })], [{ before: 's1' }, null, null, null], 'what waits for the owner goes in behind all that waits in Orca')
})

test('what was just sent stands in one place: among those that wait, or in the conversation', () => {
  const me = { id: ME, name: '小王' }
  const job = (text: string) => ({ messageId: `job ${text}`, text, at: 5 })
  const way = own('w', { place: 'way', text: '一' })
  const shown = (queue: Queue, state: 'working' | 'idle', ...jobs: ReturnType<typeof job>[]) => shownEntries(queue, jobs, me, state).map(({ id }) => id)
  assert.deepEqual(shown(listed([entry('a')]), 'working', job('一')), ['a', 'job 一'], 'at once, before the server tells of it')
  assert.deepEqual(shown(listed([entry('a'), way]), 'working', job('一')), ['a', 'w'], 'and once')
  assert.deepEqual(shown(listed([way]), 'idle', job('一')), [], 'the agent rests: it is in the conversation')
  assert.deepEqual(shown(listed([entry('a'), way]), 'idle'), ['a', 'w'], 'a paused queue is one all the same')
  assert.deepEqual([goesToQueue({ kind: 'terminal', entries: [] }, 'working'), goesToQueue(null, 'working'), goesToQueue(listed([]), 'waiting')], [false, false, true])
})

test('only a queue that Orca tells of right now has something that can be done with it', () => {
  assert.deepEqual([isTold(listed([])), isTold(listed([], { away: true })), isTold({ kind: 'terminal', entries: [] }), isTold({ kind: 'none' }), isTold(null)], [true, false, false, false, false])
  assert.deepEqual([entriesOf(null), entriesOf({ kind: 'reading' })], [[], []])
})
