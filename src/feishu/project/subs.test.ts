/**
 * What goes into one of this person's sessions by itself: by what was chosen for it at one moment, only while it is their
 * turn, once, and never again by itself when nobody knows whether it got there.
 * Against: Codex 6 and 12, Gemini 5, 13 and 15 of the first review of 飞书项目, Codex 1 and 8 of the last one.
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { FIXER, LI, SPACE, SPRINT, WANG } from '../../../test/fake-meegle.mjs'
import { HandOver } from './hand-over'
import type { FeishuProject } from './project'
import type { Change, OwnPlace, SessionMode, SubEdit } from './protocol'
import { Subs } from './subs'
import { feishuHere, readyFrom, type Here } from './testing'

let here: Here
let project: FeishuProject
/** The team server, as far as it is asked here: one subscription, and what it is still to be told of. */
let server: { place: string; mode: SessionMode; isOn: boolean; news: Change[]; going: Set<string>; refuses: string[] }
const told = () => ({ subs: [{ id: 'sub-1', kind: 'session', isMine: true, on: server.isOn, mode: server.mode, place: server.place }], changes: [], readAt: null, isAwake: true, isOver: false, groups: null })
beforeEach(() => {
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
      return { following: server.isOn ? ['sub-1'] : [], news, asked: [], closed: [], failed: [] }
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
afterEach(() => here.end())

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
const went = () => here.handed.filter(({ send }) => send).map(({ into, words }) => [typeof into === 'object' && 'session' in into && into.session.sessionId, words])
const kept = () => JSON.parse(here.kept.get('feishu.project.went') ?? '{}') as Record<string, { isIn: boolean }>

test('one that is told only stands there; one that is to be repaired goes into its session, once, and the server hears that', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  sentBack()
  await subs.heard()
  assert.deepEqual([went(), (await subs.news()).map(({ session: at, isUnsure }) => [at?.sessionId, isUnsure])], [[], [['a', false]]])
  const other = start()
  await choose(other, { mode: 'fix', session: session('a') })
  await other.heard()
  await other.heard()
  assert.deepEqual(went(), [['a', '…0001 又退回来了，为什么写在下面。先查原因，查清就修。']])
  assert.deepEqual([await other.news(), kept()], [[], {}])
  // What the tester wrote goes along as theirs, and is no word of this person's: `@package.json` would be a file else.
  const [{ along }] = here.handed.filter(({ send }) => send)
  assert.deepEqual(along?.map(({ kind, name }) => [kind, name]), [['defect', '…0001 正文、1 条评论'], ['said', '小王 说的']])
})

test('it goes in only while it is this person’s turn, as Feishu says right then (Gemini 5)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  const [first, second, third] = [sentBack(), sentBack(), sentBack()]
  here.feishu.does(LI, first.number, { to: '已修复' })
  here.feishu.does(WANG, second.number, { roles: { [FIXER]: [WANG] } })
  here.feishu.does(LI, third.number, { to: '已关闭' })
  await subs.heard()
  assert.deepEqual([went(), (await subs.news()).length], [[], 3], 'all of it is still told')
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
})

test('it is chosen before anything has begun, or something else is to be done there: it goes by that', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  sentBack()
  here.meegle.mood('held workitem get')
  const looking = subs.heard()
  await here.until(() => here.meegle.waits())
  await choose(subs, { mode: 'tell', session: session('b') })
  here.meegle.mood()
  here.meegle.go()
  await looking
  await subs.heard()
  assert.deepEqual([went(), (await subs.news()).map(({ session: at, mode }) => [at?.sessionId, mode])], [[], [['b', 'tell']]])
})

test('Orca is closed in the middle: this person is told that it may be in there, and it never goes by itself again (Codex 8 of the last review, 12 of the first)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  const { id } = sentBack()
  here.into = () => new Promise(() => {})
  void subs.heard()
  await here.until(() => went().length === 1)
  assert.equal(kept()[`sub-1 ${id}`].isIn, false, 'it was written down before it went')
  // Ten minutes later the server tells of it again, to an Orca that was started anew.
  server.going.clear()
  here.into = (what) => readyFrom(what)
  const again = start()
  await again.heard()
  assert.deepEqual([went().length, (await again.news()).map(({ isUnsure }) => isUnsure)], [1, [true]])
  await again.takeNews({ subId: 'sub-1', changeId: id, doIt: false })
  assert.deepEqual([await again.news(), kept()], [[], {}])
})

test('nobody knows whether it got there, or it surely did not: the one is for this person to look at, the other can go again (Codex 8 of the last review)', async () => {
  for (const [state, isUnsure] of [['unsure', true], ['failed', false]] as const) {
    here.kept.delete('feishu.project.went')
    server.news = []
    const subs = start()
    await choose(subs, { on: true, mode: 'fix', session: session('a') })
    sentBack()
    here.into = (what) => readyFrom(what, { state, why: '…' })
    await subs.heard()
    assert.deepEqual((await subs.news()).map((one) => one.isUnsure), [isUnsure], state)
  }
})

test('it is in there and the server cannot be told: that is said with the next look, and it does not go twice (Codex 12)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  sentBack()
  server.refuses = ['taken']
  await subs.heard()
  assert.deepEqual([went().length, await subs.news()], [1, []])
  server.going.clear()
  server.refuses = []
  await start().heard()
  assert.deepEqual([went().length, server.news, kept()], [1, [], {}])
})

test('somebody presses 在这里修: it is in the box before it counts as dealt with; when it cannot be read, it stays (Codex 12, Gemini 13)', async () => {
  const subs = start()
  await choose(subs, { on: true, session: session('a') })
  const { id, number } = sentBack()
  here.meegle.mood('offline comment list')
  await assert.rejects(subs.takeNews({ subId: 'sub-1', changeId: id, doIt: true }))
  assert.deepEqual([here.handed, server.news.length], [[], 1])
  here.meegle.mood()
  const handing = await subs.takeNews({ subId: 'sub-1', changeId: id, doIt: true })
  assert.deepEqual([handing?.about, here.handed.length, here.handed[0].send, server.news.length], [`defect ${number}`, 1, undefined, 0])
})

test('a session that was chosen on another computer is not known here: nothing goes anywhere, and it is told (Codex 6)', async () => {
  const subs = start()
  await choose(subs, { on: true, mode: 'fix', session: session('a') })
  server.place = 'chosen on the other computer'
  sentBack()
  await subs.heard()
  assert.deepEqual([went(), (await subs.news()).map(({ session: at }) => at)], [[], [null]])
  const { subs: [line] } = await subs.told({ space: SPACE.key, iteration: SPRINT })
  assert.equal(line?.session, undefined)
})
