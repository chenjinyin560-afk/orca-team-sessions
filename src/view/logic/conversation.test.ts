import { assert, test } from 'orca/testing'
import { layOut, type Item } from '../../page'
import { PICTURE } from '../../protocol'
import type { Call, Page, SessionState } from '../../protocol'
import { type CallGroup, type Conversation, type GivenPage, type GivenTurn, isLong, nameOf, olderFrom, opened, REPLACED, shown, turnsOf, withNewest, withOlder } from './conversation'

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
  assert.deepEqual(exchange.said, { kind: 'person', id: 'bob', name: '博', isMe: false, parts: [{ kind: 'words', text: '修登录' }], isLong: false })
  assert.equal(exchange.answer?.text, '**改好了**')
  assert.deepEqual([exchange.process?.title, exchange.process?.failed], ['运行 1 条命令、读了 1 个文件', '1 步出错'])
  const [words, work] = exchange.process!.pieces
  assert.ok(words.kind === 'text' && words.text === '先看一下')
  assert.ok(work.kind === 'calls')
  assert.deepEqual([work.title, work.failed, work.unfinished], ['运行 1 条命令、读了 1 个文件', '1 步出错', ''])
  assert.deepEqual(work.calls.map(({ title, about, output, failed }) => [title, about, output, failed]), [['Read', 'src/a.ts', '内容', false], ['Bash（出错）', 'npm test', '失败', true]])
  assert.deepEqual(exchange.after, [])

  const { exchanges: [told] } = read(opened(layOut([says('讲讲'), replies('第一段'), replies('第二段')], false)))
  assert.deepEqual([told.process?.title, told.answer?.text], ['1 段说明', '第二段'], 'what it only said on the way is under how much that was')
})

test('why there is no answer stands under what the agent said and did until then, and not in the place of its last words', () => {
  const failed = (text: string): Item => ({ ...replies(text), failed: {} })
  const { exchanges: [exchange] } = read(opened(layOut([says('修登录'), replies('先看一下'), uses('a', 'Read', { file_path: 'a.ts' }), result('a', '内容'), failed('API Error: Connection refused (ECONNREFUSED)')], false)))
  assert.deepEqual([exchange.process, exchange.answer?.text, exchange.after.map(({ kind }) => kind)], [null, '先看一下', ['calls', 'failed']])
  const last = exchange.after.at(-1)!
  assert.ok(last.kind === 'failed')
  assert.deepEqual([last.why, last.owner, last.text], [{ why: 'refused', resetsAt: null }, '博', 'API Error: Connection refused (ECONNREFUSED)'])
})

test('where only Orca said why there is no answer, that stands at the end as if the conversation had it, and once', () => {
  const failed = (text: string): Item => ({ ...replies(text), failed: {} })
  const ended = { text: "You've hit your weekly limit", at: 5, resetsAt: 9 }
  const lastOf = (...items: Item[]) => shown(opened(layOut(items, false)), bobs(), 'ann', {}, ended).exchanges.map(({ after }) => after.map((piece) => piece.kind === 'failed' && [piece.text, piece.why.why, piece.why.resetsAt]))
  assert.deepEqual(lastOf(says('先前的'), replies('好了'), says('在吗')), [[], [[ended.text, 'limit', 9]]])
  assert.deepEqual(lastOf(says('在吗'), failed('Not logged in')), [[['Not logged in', 'signed_out', null]]])
})

test('a step that its owner refused with a reason is said to be that, and one without a reason only to have been stopped, to a colleague and to the owner; neither is among what was done', () => {
  const call = (name: string, refusal?: Call['refusal']): Call => ({ id: name, at: 1, name, about: 'x', input: 'x', output: 'The user doesn’t want …', failed: true, ...(refusal && { refusal }) })
  const [no, stopped] = [{ words: '先别改' }, { words: '' }]
  const turn = (calls: Call[]): GivenTurn => ({ id: 't', from: 'person', at: 1, text: '重启一下服务', steps: [{ kind: 'calls', calls }, { kind: 'text', at: 1, text: '（到这里被打断了）' }] })
  const process = (calls: Call[], mine = false) => shown(opened({ turns: [turn(calls)], before: null }), { ...bobs(), mine }, 'ann').exchanges[0].process!
  const ran: Call = { ...call('Read'), output: '内容', failed: false }
  assert.deepEqual([process([ran, call('Bash', no)]), process([ran, call('Bash', no)], true)].map(({ title, failed }) => [title, failed]), [['读了 1 个文件', '博没有同意 1 步'], ['读了 1 个文件', '你没有同意 1 步']])
  assert.deepEqual([process([call('Bash', stopped)]), process([call('Bash', stopped)], true)].map(({ title, failed }) => [title, failed]), [['', '博叫停了 1 步'], ['', '你叫停了 1 步']], 'Claude Code writes the same of Esc and of a no without a reason')
  const mixed = process([call('Bash'), call('Edit', no), call('AskUserQuestion', stopped), call('AskUserQuestion', { words: '先说说区别' }), call('Bash', stopped)])
  assert.deepEqual([mixed.title, mixed.failed], ['运行 1 条命令', '博没有同意 1 步，博没有回答 2 步，博叫停了 1 步，1 步出错'])
  const [group] = mixed.pieces
  assert.ok(group.kind === 'calls')
  assert.deepEqual(group.calls.slice(1).map(({ title, output }) => [title, output]), [
    ['Edit（博没有同意）', '博没有同意，这一步没有做。博说：先别改'], ['AskUserQuestion（博没有回答）', '博没有回答。'],
    ['AskUserQuestion（博没有回答）', '博没有回答。博说：先说说区别'], ['Bash（博叫停了）', '博叫停了，可能没有做，也可能做了一部分。']
  ])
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
  assert.deepEqual([person.process?.pieces.map((piece) => piece.kind === 'text' && piece.text), person.answer?.text], [['好'], '（到这里被打断了）'])
  assert.equal(JSON.stringify(read(opened(page))).includes(PICTURE), false, 'a picture is not a word')
})

test('of every text it is known whether all of it is here: what was said, answered on the way and at the end, and what a step gave', () => {
  const [long, output] = ['长'.repeat(5_002), '出'.repeat(1_600)]
  const cutsIn = (words: string, gave: string) => {
    const items = [item('summary', { t: 'text', text: words }), says(words), replies(words), uses('a', 'Bash', { command: 'cat a' }), result('a', gave), replies(words)]
    const { exchanges: [summary, person] } = read(opened(layOut(items, false)))
    const [note, work] = person.process!.pieces
    assert.ok(summary.said.kind === 'summary' && person.said.kind === 'person' && note.kind === 'text' && work.kind === 'calls')
    // Each says where the rest is to be had, too.
    const of = (nth: number, block: number | null = 0) => ({ seq: items[nth].seq, item: items[nth].id, block })
    const cuts = [summary.said.cut, person.said.cut, note.cut, work.calls[0].outputCut, person.answer?.cut]
    const places = [of(0, null), of(1, null), of(2), of(4), of(5)]
    for (const [nth, cut] of cuts.entries()) if (cut) assert.deepEqual([cut.lost, cut.of], [0, places[nth]])
    return cuts.map((cut) => cut?.left)
  }
  assert.deepEqual(cutsIn(long, output), [2, 2, 2, 100, 2])
  assert.deepEqual(cutsIn('短', '短'), [undefined, undefined, undefined, undefined, undefined])
})

test('says who wrote a message as its record does, also when they have left the team since', () => {
  const turn = (id: string, text: string, by?: GivenTurn['by']): GivenTurn => ({ id, from: 'person', at: 1, text, steps: [], ...(by && { by }) })
  const page = { before: null, turns: [turn('t3', '我也说一句', { id: 'ann', name: '安' }), turn('t2', '先跑测试', { id: 'cat', name: '陈' }), turn('t1', '【注意】这不是谁的名字')] }
  const said = (mine: boolean) => shown(opened(page), { ...bobs(), mine }, 'ann').exchanges.map(({ said: one }) => one.kind === 'person' && [one.id, one.name, one.isMe, one.parts[0]])
  assert.deepEqual(said(false), [
    ['bob', '博', false, { kind: 'words', text: '【注意】这不是谁的名字' }],
    ['cat', '陈', false, { kind: 'words', text: '先跑测试' }],
    ['ann', '安', true, { kind: 'words', text: '我也说一句' }]
  ], 'nobody is looked up: 陈 may be gone from the team, and what the owner typed is theirs whatever it begins with')
  assert.deepEqual(said(true)[0], ['bob', '博', true, { kind: 'words', text: '【注意】这不是谁的名字' }], 'in one’s own session, what was typed there is one’s own')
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
  assert.match(REPLACED, /重新传了一遍，现在看到的是最新的一页。要看更早的，往上翻/, 'its reader is told why they are at the end again')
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

test('all of a text stands in the place of its beginning once it was asked for and has come', () => {
  const [words, output] = ['长'.repeat(5_002), '出'.repeat(1_600)]
  const items = [says(words), uses('a', 'Bash', { command: 'cat a' }), result('a', output), replies('好')]
  const conversation = opened(layOut(items, false))
  const cuts = (wholes = {}) => {
    const [{ said, process }] = shown(conversation, bobs(), 'ann', wholes).exchanges
    const [work] = process!.pieces
    assert.ok(said.kind === 'person' && said.parts[0].kind === 'words' && work.kind === 'calls')
    return [[said.parts[0].text.length, said.cut?.left], [work.calls[0].output.length, work.calls[0].outputCut?.left]]
  }
  assert.deepEqual(cuts(), [[5_000, 2], [1_500, 100]])
  const at = (nth: number, block: number | null) => nameOf({ seq: items[nth].seq, item: items[nth].id, block })
  const come = (text: string) => ({ value: { text }, reading: false, failure: null })
  assert.deepEqual(cuts({ [at(0, null)]: come(words), [at(2, 0)]: { value: null, reading: true, failure: null } }), [[5_002, undefined], [1_500, 100]], 'what is on its way changes nothing yet')
  assert.deepEqual(cuts({ [at(2, 0)]: come(output) }), [[5_000, 2], [1_600, undefined]])
})

test('many words are more than six hundred letters or eight lines, as in Orca’s chat', () => {
  assert.deepEqual([isLong('字'.repeat(600)), isLong('字'.repeat(601)), isLong('一\n'.repeat(7)), isLong('一\n'.repeat(8))], [false, true, false, true])
})
