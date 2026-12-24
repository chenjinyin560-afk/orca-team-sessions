import { assert, test } from 'orca/testing'
import { layOut, type Item } from '../../page'
import { PICTURE } from '../../protocol'
import type { Page, SessionState } from '../../protocol'
import { type CallGroup, type Conversation, type GivenPage, type GivenTurn, olderFrom, opened, REPLACED, shown, turnsOf, withNewest, withOlder } from './conversation'

let seq = 0
const item = (kind: Item['kind'], ...blocks: Item['blocks']): Item => ({ seq: ++seq, id: `i${seq}`, kind, at: '2026-12-22T08:00:00.000Z', blocks })
const says = (text: string) => item('user', { t: 'text', text })
const replies = (text: string) => item('assistant', { t: 'text', text })
const uses = (id: string, name: string, input: Record<string, unknown>) => item('assistant', { t: 'use', id, name, input })
const result = (id: string, text: string, error = false) => item('user', { t: 'result', id, text, error })

const bobs = (state: SessionState = 'idle') => ({ ownerId: 'bob', owner: '博', mine: false, state })
const read = (conversation: Conversation, state?: SessionState) => shown(conversation, bobs(state), 'ann')
/** The page before what a conversation has, as the worker lays it out from all `items` of the session. */
const pageBefore = (conversation: Conversation, items: Item[]) => layOut(items.filter((one) => one.seq < olderFrom(conversation)!), false)
const worksIn = (conversation: Conversation, state?: SessionState) => read(conversation, state).exchanges.flatMap(({ process, after }) => [...(process?.pieces ?? []), ...after]).filter((piece): piece is CallGroup => piece.kind === 'calls')

test('shows what someone said, what the agent answered, and folded under what it was, what it did to get there', () => {
  const page = layOut([
    says('修登录'), replies('先看一下'), uses('a', 'Read', { file_path: 'src/a.ts' }), uses('b', 'Bash', { command: 'npm test' }),
    result('a', '内容'), result('b', '失败', true), replies('**改好了**')
  ], false)
  const { exchanges: [exchange], hasOlder, nothing } = read(opened(page))
  assert.deepEqual([hasOlder, nothing], [false, ''])
  assert.deepEqual(exchange.said, { kind: 'person', id: 'bob', name: '博', isMe: false, chip: '', parts: [{ kind: 'words', text: '修登录' }] })
  assert.equal(exchange.answer?.text, '**改好了**')
  assert.deepEqual([exchange.process?.title, exchange.process?.failed], ['运行 1 条命令、读了 1 个文件', '1 步出错'])
  const [words, work] = exchange.process!.pieces
  assert.deepEqual(words, { kind: 'text', text: '先看一下' })
  assert.ok(work.kind === 'calls')
  assert.deepEqual([work.title, work.failed, work.unfinished], ['运行 1 条命令、读了 1 个文件', '1 步出错', ''])
  assert.deepEqual(work.calls.map(({ title, about, output, failed }) => [title, about, output, failed]), [['Read', 'src/a.ts', '内容', false], ['Bash（出错）', 'npm test', '失败', true]])
  assert.deepEqual(exchange.after, [])

  const { exchanges: [told] } = read(opened(layOut([says('讲讲'), replies('第一段'), replies('第二段')], false)))
  assert.deepEqual([told.process?.title, told.answer?.text], ['1 段说明', '第二段'], 'what it only said on the way is under how much that was')
})

test('what a program sent, a summary and a picture each are shown as what they are', () => {
  const page = layOut([
    item('summary', { t: 'text', text: '摘要' }), { ...says('任务做完了'), auto: true },
    item('user', { t: 'text', text: '看这张图\n第二行' }, { t: 'image' }, { t: 'text', text: '还有这句' }), replies('好'), says('[Request interrupted by user]')
  ], false)
  const [summary, program, person] = read(opened(page)).exchanges
  assert.deepEqual(summary.said, { kind: 'summary', title: '之前的对话太长，已压缩成摘要', text: '摘要' })
  assert.deepEqual(program.said, { kind: 'program', title: '自动消息', text: '任务做完了' })
  assert.ok(person.said.kind === 'person')
  assert.deepEqual(person.said.parts, [{ kind: 'words', text: '看这张图\n第二行' }, { kind: 'picture' }, { kind: 'words', text: '还有这句' }])
  assert.deepEqual([person.process?.pieces, person.answer?.text], [[{ kind: 'text', text: '好' }], '（到这里被打断了）'])
  assert.equal(JSON.stringify(read(opened(page))).includes(PICTURE), false, 'a picture is not a word')
})

test('of every text it is known whether all of it is here: what was said, answered on the way and at the end, and what a step gave', () => {
  const [long, output] = ['长'.repeat(5_002), '出'.repeat(1_600)]
  const cutsIn = (words: string, gave: string) => {
    const { exchanges: [summary, person] } = read(opened(layOut([item('summary', { t: 'text', text: words }), says(words), replies(words), uses('a', 'Bash', { command: 'cat a' }), result('a', gave), replies(words)], false)))
    const [note, work] = person.process!.pieces
    assert.ok(summary.said.kind === 'summary' && person.said.kind === 'person' && note.kind === 'text' && work.kind === 'calls')
    return [summary.said.cut, person.said.cut, note.cut, work.calls[0].outputCut, person.answer?.cut]
  }
  assert.deepEqual(cutsIn(long, output), [{ left: 2 }, { left: 2 }, { left: 2 }, { left: 100 }, { left: 2 }])
  assert.deepEqual(cutsIn('短', '短'), [undefined, undefined, undefined, undefined, undefined])
})

test('says who wrote a message as its record does, also when they have left the team since', () => {
  const turn = (id: string, text: string, by?: GivenTurn['by']): GivenTurn => ({ id, from: 'person', at: 1, text, steps: [], ...(by && { by }) })
  const page = { before: null, turns: [turn('t3', '我也说一句', { id: 'ann', name: '安' }), turn('t2', '先跑测试', { id: 'cat', name: '陈' }), turn('t1', '【注意】这不是谁的名字')] }
  const said = (mine: boolean) => shown(opened(page), { ...bobs(), mine }, 'ann').exchanges.map(({ said: one }) => one.kind === 'person' && [one.id, one.name, one.isMe, one.chip, one.parts[0]])
  assert.deepEqual(said(false), [
    ['bob', '博', false, '', { kind: 'words', text: '【注意】这不是谁的名字' }],
    ['cat', '陈', false, '从团队会话发的', { kind: 'words', text: '先跑测试' }],
    ['ann', '安', true, '从团队会话发的', { kind: 'words', text: '我也说一句' }]
  ], 'nobody is looked up: 陈 may be gone from the team, and what the owner typed is theirs whatever it begins with')
  assert.deepEqual(said(true)[0], ['bob', '博', true, '', { kind: 'words', text: '【注意】这不是谁的名字' }], 'in one’s own session, what was typed there is one’s own')
})

test('pages that end anywhere in a turn read like the conversation in one piece, each step with its result', () => {
  const items = [
    says('跑测试'), uses('a', 'Bash', { command: 'npm test' }), result('a', '通过'), uses('b', 'Bash', { command: 'npm run lint' }), uses('c', 'Read', { path: 'a.ts' }),
    result('b', '干净'), result('c', '内容'), replies('都好了'), says('继续'), uses('d', 'Bash', { command: 'git status' }), result('d', '干净'), replies('提交了')
  ]
  const whole = read(opened(layOut(items, false)))
  for (let first = 1; first < items.length; first++) {
    const newest = opened(layOut(items.slice(first), true))
    const both = withOlder(newest, olderFrom(newest)!, pageBefore(newest, items))
    assert.ok(both !== 'replaced')
    assert.deepEqual(read(both), whole, `from ${first}`)
  }
  const newest = opened(layOut(items.slice(3), true))
  assert.equal(turnsOf(newest)[0].from, 'earlier', 'this page begins between two commands that follow each other')
  assert.deepEqual(read(newest).exchanges[0].said, { kind: 'earlier', title: '接着更早的内容', text: '' })
  const both = withOlder(newest, olderFrom(newest)!, pageBefore(newest, items)) as Conversation
  assert.deepEqual(worksIn(both).map(({ title, unfinished }) => [title, unfinished]), [['运行 2 条命令、读了 1 个文件', ''], ['运行 1 条命令', '']])
})

test('offers no older page where there is none, and says so where nothing was said at all', () => {
  const full = layOut(Array.from({ length: 80 }, (_, at) => (at % 2 ? replies('答') : says('问'))), false)
  assert.deepEqual([read(opened(full)).hasOlder, olderFrom(opened(full))], [false, null], 'a session of exactly one page ends there')
  assert.deepEqual(read(opened({ turns: [], before: null })), { hasOlder: false, exchanges: [], nothing: '这个会话还没有对话内容。' })
  assert.deepEqual(read(opened({ turns: [], before: 7 })), { hasOlder: true, exchanges: [], nothing: '' }, 'what is on an older page was said')
})

test('an answer about an older page counts once, and only where the conversation still ends', () => {
  const items = [says('一'), replies('1'), says('二'), replies('2'), says('三'), replies('3')]
  const newest = opened(layOut(items.slice(4), true))
  const asked = olderFrom(newest)!
  const middle: Page = layOut(items.slice(2, 4), true)
  const two = withOlder(newest, asked, middle) as Conversation
  assert.deepEqual(turnsOf(two).map(({ text }) => text), ['二', '三'])
  assert.equal(withOlder(two, asked, middle), two, 'whoever pressed twice gets the page once')
  const three = withOlder(two, olderFrom(two)!, layOut(items.slice(0, 2), false)) as Conversation
  assert.deepEqual([turnsOf(three).map(({ text }) => text), olderFrom(three), read(three).hasOlder], [['一', '二', '三'], null, false])
})

test('the newest page is shown as it is now; older ones stay only while they still end where it begins', () => {
  const items = [says('一'), replies('1'), says('二'), uses('a', 'Bash', { command: 'sleep 9' })]
  const newest = opened(layOut(items.slice(2), true))
  const both = withOlder(newest, olderFrom(newest)!, pageBefore(newest, items)) as Conversation
  const done = [...items, result('a', '好了'), replies('2')]
  const grown = withNewest(both, layOut(done.slice(2), true))
  assert.deepEqual(turnsOf(grown).map(({ text }) => text), ['一', '二'], 'more was said, and the page still begins where it did')
  assert.equal(read(grown).exchanges[1].answer?.text, '2')

  const moved = withNewest(grown, layOut(done.slice(4), true))
  assert.deepEqual(turnsOf(moved).map(({ from }) => from), ['earlier'], 'what lies between would be a guess, so nothing is put before it')
  assert.ok(read(moved).hasOlder, 'the older ones can be asked for again from here')
  assert.equal(withOlder(moved, olderFrom(newest)!, pageBefore(newest, items)), moved, 'a page that was asked for before that came too late')
})

test('does not end in an empty page when the server has the conversation anew', () => {
  const items = [says('一'), replies('1'), says('二'), replies('2')]
  const newest = opened(layOut(items.slice(2), true))
  // Uploaded anew, every item has a higher number than any before: nothing is before the old ones.
  const nothing: GivenPage = layOut([], false)
  assert.equal(withOlder(newest, olderFrom(newest)!, nothing), 'replaced')
  assert.match(REPLACED, /重新传了一遍，现在看到的是最新的一页。要看更早的，再点“更早的对话”/, 'its reader is told why they are at the end again')
  const anew = items.map((one) => ({ ...one, seq: ++seq }))
  const again = opened(layOut(anew.slice(2), true))
  assert.ok(read(again).hasOlder, 'read again from its newest page, it leads on')
  const old = withOlder(newest, olderFrom(newest)!, pageBefore(newest, items)) as Conversation
  assert.deepEqual(withNewest(old, layOut(anew.slice(2), true)), again, 'and pages of its old words do not stay before the new ones')
  assert.deepEqual(turnsOf(withOlder(again, olderFrom(again)!, pageBefore(again, anew)) as Conversation).map(({ text }) => text), ['一', '二'])
})

test('a step without a result still goes on at the end of an open session, and has none anywhere else', () => {
  const page = layOut([says('一'), uses('a', 'Bash', { command: 'make' }), says('二'), uses('b', 'Bash', { command: 'npm test' }), result('b', 'ok'), uses('c', 'Read', { path: 'a.ts' })], false)
  const notes = (state: SessionState) => worksIn(opened(page), state).map(({ title, unfinished }) => [title, unfinished])
  assert.deepEqual(notes('working'), [['', '运行 1 条命令，没有结果'], ['运行 1 条命令', '']], 'what it is at is said under the conversation, not in it')
  assert.deepEqual(notes('closed'), [['', '运行 1 条命令，没有结果'], ['运行 1 条命令', '读了 1 个文件，没有结果']])
})
