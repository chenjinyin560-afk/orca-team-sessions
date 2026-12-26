/**
 * 订阅: what happens to this person's defects goes into the session that they chose for the iteration, by itself, once, one
 * defect after the other and while its agent rests; and the agent leaves its hands off, or begins, as they chose.
 * Against: Codex 6 and 12, Gemini 5, 13 and 15 of the first review of 飞书项目, Codex 1 and 8 of the last one.
 */
import { mock } from 'node:test'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { FIXER, LI, SPACE, SPRINT, WANG } from '../../../test/fake-meegle.mjs'
import { HandOver } from './hand-over'
import type { FeishuProject } from './project'
import type { Change, OwnPlace, SubEdit } from './protocol'
import { Subs, tellsAlong, toldHere } from './subs'
import { feishuHere, readyFrom, type Here } from './testing'

let here: Here
let project: FeishuProject
/** The team server, as far as it is asked here: one subscription, and what it is still to be told of. */
let server: { place: string; mode: string; isOn: boolean; news: Change[]; going: Set<string>; refuses: string[] }
const told = () => ({ subs: [{ id: 'sub-1', kind: 'session', isMine: true, on: server.isOn, mode: server.mode, place: server.place }], changes: [], readAt: null, isAwake: true, isOver: false, groups: null })
beforeEach(() => {
  passed = 0
  here = feishuHere()
  server = { place: '', mode: 'tell', isOn: true, news: [], going: new Set(), refuses: [] }
  here.server = (method, name, body) => {
    if (server.refuses.includes(body?.how ?? name)) throw Object.assign(new Error('连不上团队服务器'), { code: 'unreachable' })
    if (name === 'subs') {
      if (body.edit.place || body.edit.mode) server.going.clear()
      Object.assign(server, { ...(body.edit.place && { place: body.edit.place }), ...(body.edit.mode && { mode: body.edit.mode }), ...(body.edit.on !== undefined && { isOn: body.edit.on }) })
      return { subId: 'sub-1', told: told() }
    }
    if (name === 'told') return told()
    if (name === 'mine') {
      const news = server.isOn ? server.news.filter(({ id }) => !server.going.has(id)).map((change) => ({ change, subId: 'sub-1', space: SPACE.key, iteration: SPRINT, mode: server.mode, place: server.place })) : []
      return { following: server.isOn ? ['sub-1'] : [], news }
    }
    if (name === 'taken') {
      const isIts = server.isOn && body.place === server.place && body.mode === server.mode
      if (body.how === 'begins') {
        const isFirst = isIts && !server.going.has(body.changeId) && server.news.some(({ id }) => id === body.changeId)
        if (isFirst) server.going.add(body.changeId)
        return { isFirst }
      }
      if (body.how === 'still') return { isStill: isIts && server.going.has(body.changeId) }
      server.going.delete(body.changeId)
      if (!body.how || body.how === 'done') server.news = server.news.filter(({ id }) => id !== body.changeId)
      return { isFirst: true }
    }
    return []
  }
  project = here.begin()
})
afterEach(() => {
  mock.timers.reset()
  here.end()
})

const session = (sessionId: string): OwnPlace => ({ workspaceId: 'w1', agent: 'claude', agentName: 'Claude', sessionId, hostId: 'h1', title: `会话 ${sessionId}` })
const start = () => new Subs(here.given, project, new HandOver(here.given, project))
const choose = (subs: Subs, edit: SubEdit) => subs.setSub({ space: SPACE.key, iteration: SPRINT, name: '第一个迭代', id: 'sub-1', kind: 'session', edit })
/** 小王 sends one back, and the server tells of it. */
function sentBack(what: Change['what'] = 'reopen') {
  const number = here.feishu.put({ comments: [{ id: '1', by: WANG, at: Date.now(), text: '还是报错，看 @package.json', file: '', notified: [] }] })
  here.feishu.does(WANG, number, { to: '重新打开' })
  const change: Change = { id: `${number} ${what}`, number, title: here.feishu.defect(number).title, what, at: Date.now(), by: { key: WANG, name: '小王' }, from: '', to: '重新打开', waits: [{ key: LI, name: '小李' }], isDone: false, isMine: true, link: '' }
  server.news.push(change)
  return change
}
/** Into which session, and what it said. */
const went = () => here.handed.filter(({ send }) => send).map(({ into, words }): [string, string] => [(into as { session: { sessionId: string } }).session.sessionId, words])
const HANDS_OFF = /先不要动手：代码不改，飞书里也不写。用一两句话告诉我是什么情况就行。$/
const BEGINS = /先查原因，查清就修。修完停下来，说说改了什么、怎么测，等我看。$/
/** What stands under the session on the page of the iteration. */
const line = async (subs: Subs) => (await subs.told({ space: SPACE.key, iteration: SPRINT })).subs[0]
/** The clock goes on; what was to be done by then is done when it is looked at again. */
function later(ms: number): void {
  mock.timers.reset()
  passed += ms
  mock.timers.enable({ apis: ['Date'], now: Date.now() + passed })
}
let passed = 0
const kept = () => JSON.parse(here.kept.get('feishu.project.went') ?? '{}') as Record<string, { isIn: boolean }>

test('只告诉我: what happened goes into the session, and it is said that nothing is to be done; nobody is told that an agent is at it', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const { number } = sentBack()
  await subs.heard()
  await subs.heard()
  const [[at, words], ...more] = went()
  assert.deepEqual([at, more, server.news, kept()], ['a', [], [], {}])
  assert.match(words, /^飞书里的缺陷 …0001 有动静：小王 退回来了，写在下面。/)
  assert.match(words, HANDS_OFF)
  const [{ about, along }] = here.handed
  assert.notEqual(about, `defect ${number}`, 'by that name others hear that it is being repaired')
  // What the tester wrote goes along as theirs, and is no word of this person's: `@package.json` would be a file else.
  assert.deepEqual(along?.map(({ kind, name }) => [kind, name]), [['defect', '…0001 正文、1 条评论'], ['said', '小王 说的']])
})

test('直接开始修: what was given to them or sent back is begun; what else happens is only told, and so is what is not with them any more', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  for (const [what, words] of [['new', BEGINS], ['reopen', BEGINS], ['state', HANDS_OFF], ['comment', HANDS_OFF]] as const) {
    sentBack(what)
    await subs.heard()
    later(6_000)
    assert.match(went().at(-1)![1], words, what)
  }
  assert.equal(went().length, 4)
  const [first, second] = [sentBack(), sentBack()]
  here.feishu.does(LI, first.number, { to: '已修复' })
  here.feishu.does(WANG, second.number, { roles: { [FIXER]: [WANG] } })
  await subs.heard()
  later(6_000)
  await subs.heard()
  assert.deepEqual(went().slice(4).map(([, words]) => HANDS_OFF.test(words)), [true, true], 'as Feishu says right then (Gemini 5)')
})

test('its agent is at work, or waits for its owner: nothing gets into the middle of that; then one defect after the other', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  sentBack()
  sentBack()
  for (const state of ['working', 'waiting', 'starting']) {
    here.states.a = state
    await subs.heard()
    assert.deepEqual([went(), (await line(subs)).notIn], [[], undefined], 'it only waits for its turn')
  }
  here.states.a = 'idle'
  await subs.heard()
  assert.equal(went().length, 1)
  await subs.heard()
  assert.equal(went().length, 1, 'its computer may not have noticed yet that it is at work')
  later(6_000)
  here.states.a = 'closed'
  await subs.heard()
  assert.deepEqual([went().length, server.news], [2, []], 'one that is closed is opened for it')
  subs.stop()
})

test('all that happened to one defect meanwhile goes in at once', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const first = sentBack()
  server.news.push({ ...first, id: `${first.number} comment`, what: 'comment' })
  await subs.heard()
  assert.equal(went().length, 1)
  assert.match(went()[0][1], /有动静：小王 退回来了；小王 写了评论，写在下面。/)
  assert.deepEqual([server.news, kept()], [[], {}])
})

test('another Orca of theirs has brought one of two things in meanwhile: only the other one is said (Codex 9 of the review of 订阅)', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const first = sentBack()
  server.news.push({ ...first, id: `${first.number} comment`, what: 'comment' })
  const { server: answers } = here
  here.server = (method, name, body) => {
    if (name === 'taken' && body.how === 'begins' && body.changeId === first.id) server.news = server.news.filter(({ id }) => id !== first.id)
    return answers(method, name, body)
  }
  await subs.heard()
  assert.equal(went().length, 1)
  assert.match(went()[0][1], /有动静：小王 写了评论，写在下面。/)
  assert.deepEqual([server.news, kept()], [[], {}])
})

test('another session is chosen while one is on its way: it goes to that one, and not to the one before (Codex 1 of the last review)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  sentBack()
  here.into = async (what, claim) => {
    // It takes a while until the session is open. Meanwhile somebody chooses another one.
    if (went().length === 1) await choose(subs, { session: session('b') })
    try {
      await claim?.()
    } catch (error) {
      return readyFrom(what, { state: 'failed', why: (error as Error).message })
    }
    return readyFrom(what)
  }
  await subs.heard()
  await here.until(() => server.news.length === 0 && Object.keys(kept()).length === 0)
  assert.deepEqual(went().map(([at]) => at), ['a', 'b'])
  assert.ok(here.handed.some(({ about }) => about === 'dropped box-1'), 'what did not go in is not left in the box')
  sentBack()
  later(6_000)
  await subs.heard()
  assert.deepEqual(went().map(([at]) => at), ['a', 'b', 'b'])
})

test('it is turned off: nothing more goes in, also what is on its way just then', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  sentBack()
  here.into = async (what, claim) => {
    await choose(subs, { on: false })
    return claim!().then(() => readyFrom(what), (error: Error) => readyFrom(what, { state: 'failed', why: error.message }))
  }
  await subs.heard()
  await subs.heard()
  assert.deepEqual([went().length, server.news.length, kept()], [1, 1, {}], 'the one that did not get in')
  sentBack()
  later(6_000)
  await subs.heard()
  assert.equal(went().length, 1)
})

test('Orca is closed in the middle: this person reads that it may be in there, and it never goes by itself again (Codex 8 of the last review, 12 of the first)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  const { id, number } = sentBack()
  here.into = () => new Promise(() => {})
  void subs.heard()
  await here.until(() => went().length === 1)
  assert.equal(kept()[`sub-1 ${id}`].isIn, false, 'it was written down before it went')
  // Ten minutes later the server tells of it again, to an Orca that was started anew.
  server.going.clear()
  here.into = (what) => readyFrom(what)
  const again = start()
  await again.heard()
  assert.deepEqual([went().length, (await line(again)).notIn], [1, [{ number, title: '缺陷 01', isUnsure: true, why: '' }]])
  // 收到了: it is over.
  await again.settle({ subId: 'sub-1', number, again: false })
  assert.deepEqual([(await line(again)).notIn, kept(), server.news, went().length], [undefined, {}, [], 1])
})

test('nobody knows whether it got there: it goes once more when this person says that it is not in there', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const { number } = sentBack()
  here.into = (what) => readyFrom(what, { state: 'unsure', why: '…' })
  await subs.heard()
  await subs.heard()
  assert.deepEqual([went().length, (await line(subs)).notIn?.map(({ isUnsure }) => isUnsure)], [1, [true]])
  here.into = (what) => readyFrom(what)
  await subs.settle({ subId: 'sub-1', number, again: true })
  await here.until(() => server.news.length === 0)
  assert.deepEqual([went().length, (await line(subs)).notIn], [2, undefined])
})

// Guards: the fourth round of exploring (12-25), for what goes in by itself.
test('2 号: nobody knows whether it got there, and it comes out by itself: it is there, and nothing is asked any more; or it is not, and it goes in again; 再送一次 looks there first', async () => {
  for (const [became, isPressed, times] of [['in', false, 1], ['lost', false, 2], ['in', true, 1]] as const) {
    here.became = null
    const subs = start()
    await choose(subs, { on: true, session: session('a') })
    const { number } = sentBack()
    const before = went().length
    here.into = (what) => readyFrom(what, { state: 'unsure', why: '…' })
    await subs.heard()
    await subs.heard()
    assert.deepEqual([went().length - before, (await line(subs)).notIn?.map(({ isUnsure }) => isUnsure)], [1, [true]])
    here.into = (what) => readyFrom(what)
    here.became = became
    if (isPressed) await subs.settle({ subId: 'sub-1', number, again: true })
    await subs.heard()
    await here.until(() => server.news.length === 0)
    assert.deepEqual([went().length - before, (await line(subs)).notIn], [times, undefined], `${became} ${isPressed}`)
    subs.stop()
  }
})

test('it surely did not get in: why is said under the session, and it is tried again by itself, later each time', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const { number } = sentBack()
  here.into = (what) => readyFrom(what, { state: 'failed', why: '终端里正在问别的' })
  await subs.heard()
  await subs.heard()
  assert.deepEqual([went().length, (await line(subs)).notIn], [1, [{ number, title: '缺陷 01', isUnsure: false, why: '终端里正在问别的' }]])
  later(3 * 60_000)
  await subs.heard()
  later(3 * 60_000)
  await subs.heard()
  assert.equal(went().length, 2, 'the next time only after ten minutes')
  here.into = (what) => readyFrom(what)
  later(11 * 60_000)
  await subs.heard()
  assert.deepEqual([went().length, (await line(subs)).notIn, server.news], [3, undefined, []])
  subs.stop()
})

test('it is in there and the server cannot be told: that is said with the next look, and it does not go twice (Codex 12)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  sentBack()
  server.refuses = ['taken']
  await subs.heard()
  assert.equal(went().length, 1)
  server.going.clear()
  server.refuses = []
  await start().heard()
  assert.deepEqual([went().length, server.news, kept()], [1, [], {}])
})

test('a session that was chosen on another computer is not known here: the Orca there brings it in, and nothing is done here (Codex 6)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  server.place = 'chosen on the other computer'
  sentBack()
  await subs.heard()
  const own = await line(subs)
  assert.deepEqual([went(), own.session, own.notIn, server.news.length], [[], undefined, undefined, 1])
})

test('the team server is of a version before: what was chosen there and is not known here counts as 只告诉我, and goes in as that (Codex 13 of the review of 订阅)', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  server.mode = 'queue'
  assert.equal((await line(subs)).mode, 'tell')
  sentBack()
  await subs.heard()
  assert.match(went()[0][1], HANDS_OFF)
  assert.deepEqual(server.news, [])
})

test('the answer of the server is lost after it took the session that was chosen: this computer knows it all the same, and brings in what comes; one that the server never heard of changes nothing (Codex 11 of the review of 订阅)', async () => {
  const subs = start()
  const { server: answers } = here
  here.server = (method, name, body) => {
    answers(method, name, body)
    throw Object.assign(new Error('没等到团队服务器的回答'), { code: 'unreachable' })
  }
  await assert.rejects(choose(subs, { on: true, session: session('a') }))
  here.server = answers
  sentBack()
  const again = start()
  await again.heard()
  assert.deepEqual([went().map(([at]) => at), (await line(again)).session?.sessionId], [['a'], 'a'])
  server.refuses = ['subs']
  await assert.rejects(choose(again, { session: session('b') }))
  server.refuses = []
  sentBack()
  later(6_000)
  await again.heard()
  assert.deepEqual(went().map(([at]) => at), ['a', 'a'])
})

test('it is in the session, and that cannot be written down: it does not go a second time, and this person reads that it may be in there (Codex 10 of the review of 订阅)', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const { number } = sentBack()
  const { storage } = here.given.orca
  const { set } = storage
  storage.set = async (key, value) => {
    if (key === 'feishu.project.went' && Object.values(value as Record<string, { isIn: boolean }>).some(({ isIn }) => isIn)) throw new Error('磁盘满了')
    return set.call(storage, key, value)
  }
  await subs.heard()
  server.going.clear()
  later(3 * 60_000)
  await subs.heard()
  assert.deepEqual([went().length, (await line(subs)).notIn?.map(({ number: one, isUnsure }) => [one, isUnsure])], [1, [[number, true]]])
})

test('a team server of before gives what colleagues have subscribed to as well: that goes no further', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const { server: answers } = here
  here.server = (method, name, body) => (name !== 'told' ? answers(method, name, body) : { ...told(), subs: [...told().subs, { id: 'sub-2', kind: 'session', isMine: false, who: { id: 'zhou', name: '小周' }, on: true, mode: 'tell' }, { id: 'sub-3', kind: 'webhook', isMine: false, who: { id: 'zhou', name: '小周' }, on: true, mode: 'tell' }] })
  assert.deepEqual((await subs.told({ space: SPACE.key, iteration: SPRINT })).subs.map(({ id }) => id), ['sub-1'])
})

// Against: after 回溯到此处 the agent goes on in another session, and what happens to the defects went on being for the one from before.
test('the chat of the session that is told was rewound: from then on the one that it is by now is told; another agent’s that is called the same is not', async () => {
  const subs = start()
  await choose(subs, { session: session('a') })
  assert.equal(await tellsAlong(here.given.orca, 'codex:a', 'codex:b'), false)
  assert.equal(await tellsAlong(here.given.orca, 'a', 'b'), true)
  assert.deepEqual([await toldHere(here.given.orca), (await subs.following()).map(({ sourceId }) => sourceId)], [['b'], ['b']])
  assert.equal(await tellsAlong(here.given.orca, 'a', 'c'), false, 'nothing hangs on that one any more')
})
