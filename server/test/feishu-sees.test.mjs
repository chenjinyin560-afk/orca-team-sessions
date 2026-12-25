/**
 * Who hears of a defect. The team server cannot look into Feishu: it goes by what each person's own computer lists there.
 * Against: Codex 1, 4 and 9 of the first review of 飞书项目 (69-代码评审/feishu-project/codex.md), Gemini 2 and 14 (gemini.md),
 * Codex 2 of the last one (feishu-project-fix/codex.md); each test names its own.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { seenMark } from '../../host/feishu/seen-mark.mjs'
import { FIXER, LI, NEXT_SPRINT, SPACE, SPRINT, WANG, ZHOU } from '../../test/fake-meegle.mjs'
import { now, pass } from '../clock.mjs'
import { feishuTeam, HERE, MINUTE } from './feishu-team.mjs'
import { refused, teamServer } from './team-server.mjs'

const [HOUR, DAY] = [60 * MINUTE, 24 * 60 * MINUTE]
const team = teamServer({ log: console.error })
const play = feishuTeam(team)

/** 小李 and 小王 see one defect that was sent back just now; 小周 is in the team, and Feishu does not show it to them. */
async function hidden() {
  const number = play.put({ title: '客户名单能下载', hiddenFrom: [ZHOU] })
  await play.watch(play.li)
  await play.li.round()
  await play.wang.round()
  play.does(WANG, number, { to: '已修复' })
  play.does(WANG, number, { to: '重新打开' })
  await play.li.round()
  await play.wang.round()
  return number
}

/** An agent of 小李's is at a defect, in a session of theirs. `access`: whom they have shared that with. @returns what the server calls it */
async function works(number, mark, access) {
  const { link } = play.li
  const { id: hostId } = await link.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const shared = access && await link.call('POST', '/api/sessions', { hostId, sourceId: 'at-work', title: '修登录', project: 'web', shared: true, access })
  await play.li.call('work', { number, mark, agent: { kind: 'claude', name: 'Claude' }, sourceId: 'at-work', state: 'working' })
  return shared?.id
}
const WITH_ALL = { visibility: 'team', role: 'view' }

/** What 小周 can get out of the server about one defect, by every question that there is. */
async function known(number, mark = 'x') {
  const about = 'pit 12'
  await play.li.link.call('POST', '/api/feishu/project/made', { about, number, space: SPACE.key, iteration: SPRINT, title: '客户名单能下载', link: 'https://project.feishu.cn/demo/bug/detail/1', waits: [] })
  const [told, mine, work, [made]] = await Promise.all([
    play.hears(play.zhou), play.zhou.mine(), play.zhou.call('work/of', { defects: [{ number, mark }] }), play.zhou.link.call('GET', `/api/feishu/project/made?abouts=${encodeURIComponent(JSON.stringify([about]))}`)
  ])
  return { told, news: mine.news.length, work, title: made.title, state: made.state, waits: made.waits }
}
const NOTHING = { told: [], news: 0, work: [], title: '', state: '', waits: [] }

test('whoever names the number of a defect that Feishu does not show them hears nothing of it, whatever they say it is called (Codex 1, 9; Gemini 2)', async () => {
  const number = await hidden()
  const mark = seenMark(play.feishu.defect(number))
  await works(number, mark, WITH_ALL)
  await play.watch(play.zhou, { what: ['new', 'reopen', 'state', 'comment'] })
  assert.deepEqual(await known(number), NOTHING)
  const real = play.zhou.told(play.feishu.defect(number))
  const { defects: _, ...list } = play.zhou.list({ ...HERE })
  await play.zhou.begin()
  pass(5_000) // to the second, now has to be another moment than that of the last change
  // A made-up title at the right moment, the right title at a made-up moment, later as well as earlier, and all of them in one go.
  const lies = [{ ...real, title: '随便写的' }, { ...real, updatedAt: real.updatedAt - 1_000 }, { ...real, updatedAt: now() }]
  for (const defects of [...lies.map((one) => [one]), lies]) {
    const { toRead } = await play.zhou.lists([{ ...list, defects }])
    assert.deepEqual([toRead, await known(number)], [[], NOTHING])
  }
  // Nor does anything that they say of it reach those who see it.
  await play.zhou.changes([{ number, lease: 'x', upTo: {}, changes: [{ id: `${number} state 1 ${ZHOU}`, what: 'state', at: now(), by: { key: ZHOU, name: '小周' }, from: '', to: '假的' }] }])
  assert.deepEqual(await play.hears(play.li), ['1 reopen', '1 state'])
})

test('two who both have it on their list hear of it from each other, and of who works on it (Codex 9)', async () => {
  const number = await hidden()
  play.feishu.does(WANG, number, { hiddenFrom: [] })
  await play.zhou.round()
  assert.deepEqual(await play.hears(play.zhou), ['1 reopen', '1 state'])
  // Before a list has it, the very same state of it, read a moment ago, is as good: of an iteration that nobody watches there is no list.
  const other = play.put({ title: '另一张', iterations: [NEXT_SPRINT] })
  const mark = seenMark(play.feishu.defect(other))
  await works(other, mark, WITH_ALL)
  assert.deepEqual((await play.zhou.call('work/of', { defects: [{ number: other, mark }, { number: '10000999', mark }] })).map(({ who, agent, state }) => [who.name, agent.name, state]), [['小李', 'Claude', 'working']])
  assert.deepEqual(await play.zhou.call('work/of', { defects: [{ number: other, mark: seenMark({ ...play.feishu.defect(other), title: '猜的' }) }] }), [])
})

test('when Feishu does not let somebody in any more, they and the address that they set up hear nothing from then on (Codex 4)', async () => {
  const number = play.put()
  const to = await play.listen()
  await play.hook(play.zhou, to)
  for (const who of [play.li, play.zhou]) await who.round()
  play.does(WANG, number, { to: '已修复' })
  for (const who of [play.li, play.zhou]) await who.round()
  await play.sends()
  assert.equal(to.heard.length, 1)
  play.feishu.change(({ spaces: [space] }) => { space.members = [LI, WANG] })
  await play.zhou.round()
  play.does(WANG, number, { to: '重新打开' })
  await play.li.round()
  await play.sends(15)
  assert.deepEqual([to.heard.length, await play.hears(play.zhou)], [1, []])
  const [line] = (await play.zhou.toldIn(SPRINT, SPACE.key)).subs.filter(({ kind }) => kind === 'webhook')
  assert.match(line.failed.why, /小周 的电脑读不到这个迭代了/, 'and whoever looks reads why nothing comes')
})

test('what was read before somebody signed out and comes after it counts for nothing (Codex 2 of the last review)', async () => {
  const number = play.put()
  const to = await play.listen()
  await play.hook(play.li, to)
  const { watched } = await play.li.begin()
  const lists = watched.map(play.li.list)
  const { toRead } = await play.li.lists(lists)
  await play.wang.round()
  const old = play.li.login
  await play.li.leave()
  const as = (path, body) => play.li.link.call('POST', `/api/feishu/project/${path}`, { login: old, ...body })
  await assert.rejects(as('lists', { lists }), refused('feishu_left'))
  await assert.rejects(as('changes', { found: toRead.map(play.li.findOut) }), refused('feishu_left'))
  await assert.rejects(as('rounds', { me: { key: LI, name: '小李' } }), refused('feishu_left'), 'nor does that login begin again')
  play.does(WANG, number, { to: '已修复' })
  await play.wang.round()
  await play.sends()
  assert.deepEqual([to.heard.length, await play.hears(play.li)], [0, []])
  // Signed in anew it is all theirs again.
  await play.li.round()
  await play.sends()
  assert.deepEqual([to.heard.length, await play.hears(play.li)], [1, ['1 state']])
})

test('a login that nobody has begun with is none, and nobody can use that of somebody else (Codex 2 of the last review)', async () => {
  play.put()
  await play.watch(play.li)
  await assert.rejects(play.li.lists([play.li.list(HERE)]), refused('feishu_left'))
  await play.li.begin()
  play.zhou.login = play.li.login
  await assert.rejects(play.zhou.begin(), refused('feishu_left'))
  await assert.rejects(play.zhou.lists([play.zhou.list(HERE)]), refused('feishu_left'))
})

test('signing out on one computer takes nothing from the other one, and a word of it that comes late takes nothing from whoever signed in since', async () => {
  const number = play.put()
  await play.watch(play.li)
  const second = 'the-second-computer'
  const as = (login, path, body) => play.li.link.call('POST', `/api/feishu/project/${path}`, { login, ...body })
  const me = { key: LI, name: '小李' }
  await play.li.round()
  await as(second, 'rounds', { me })
  await as(second, 'lists', { lists: [play.li.list(HERE)] })
  await as(play.li.login, 'signed-out')
  play.does(WANG, number, { to: '已修复' })
  const { toRead } = await as(second, 'lists', { lists: [play.li.list(HERE)] })
  await as(second, 'changes', { found: toRead.map(play.li.findOut) })
  assert.deepEqual(await play.hears(play.li), ['1 state'])
})

test('whoever signs in as somebody else has to list everything themselves (Codex 4)', async () => {
  const number = play.put({ hiddenFrom: [ZHOU] })
  await play.watch(play.li)
  await play.li.round()
  play.does(WANG, number, { to: '已修复' })
  await play.li.round()
  assert.deepEqual(await play.hears(play.li), ['1 state'])
  // On 小李's computer somebody signs in to Feishu Project as 小周.
  await play.li.link.call('POST', '/api/feishu/project/rounds', { login: 'another', me: { key: ZHOU, name: '小周' } })
  assert.deepEqual(await play.hears(play.li), [])
})

test('that somebody has listed it lets them hear of it for a week', async () => {
  const number = play.put()
  await play.watch(play.li)
  for (const who of [play.li, play.wang]) await who.round()
  pass(6 * DAY)
  play.does(WANG, number, { to: '已修复' })
  await play.wang.round()
  assert.deepEqual(await play.hears(play.li), ['1 state'])
  pass(1.5 * DAY)
  play.does(WANG, number, { to: '重新打开' })
  await play.wang.round()
  assert.deepEqual(await play.hears(play.li), [])
  await play.li.round()
  assert.deepEqual(await play.hears(play.li), ['1 reopen'])
})

test('one that is not on somebody’s list any more is over for them; one that went to another iteration, or is in two, is not (Gemini 14)', async () => {
  const [gone, moved, both] = [play.put(), play.put(), play.put({ iterations: [SPRINT, NEXT_SPRINT] })]
  for (const iteration of [SPRINT, NEXT_SPRINT]) await play.watch(play.li, {}, { iteration })
  for (const who of [play.li, play.wang]) await who.round()
  play.feishu.does(WANG, gone, { hiddenFrom: [LI] })
  play.does(WANG, moved, { iterations: [NEXT_SPRINT] })
  pass(61 * MINUTE) // from then on a list is asked for as a whole again
  await play.li.round()
  for (const number of [gone, moved, both]) play.does(WANG, number, { to: '已修复' })
  await play.wang.round()
  await play.li.round()
  assert.deepEqual((await play.hears(play.li, NEXT_SPRINT)).toSorted(), ['2 state', '3 state'])
  assert.deepEqual(await play.hears(play.li, SPRINT), ['3 state'], 'the one that is in both is told in both')
})

test('a list that comes late does not write over what is known by now; when nobody else is there any more, whoever lists it is heard', async () => {
  const number = play.put()
  await play.watch(play.li)
  for (const who of [play.li, play.wang]) await who.round()
  const before = play.li.list(HERE)
  play.does(WANG, number, { to: '已修复' })
  play.does(WANG, number, { title: '改过的标题' })
  await play.wang.round()
  await play.li.begin()
  await play.li.lists([before])
  const [change] = (await play.wang.toldIn(SPRINT, SPACE.key)).changes
  assert.equal(change.title, '改过的标题')
  // 小周 was never there while it was as it is, and nobody else is there now.
  play.does(WANG, number, { to: '重新打开' })
  await play.zhou.round()
  assert.deepEqual(await play.hears(play.zhou), [])
  pass(2 * HOUR + MINUTE)
  await play.zhou.round()
  assert.deepEqual((await play.hears(play.zhou)).toSorted(), ['1 reopen', '1 state'], 'what its own computer finds is told')
  assert.equal(play.feishu.defect(number).roles[FIXER][0], LI)
})

test('of 订阅 everybody reads only their own, and whoever names another one by its number, an administrator as well, hears that there is none; what happened today is as before', async () => {
  const number = play.put()
  const id = await play.hook(play.zhou, await play.listen())
  const session = await play.watch(play.zhou)
  await play.watch(play.wang)
  for (const who of [play.li, play.wang, play.zhou]) await who.round()
  play.does(WANG, number, { to: '已修复' })
  await play.li.round()
  const kinds = async (who) => (await who.toldIn(SPRINT, SPACE.key)).subs.map(({ kind }) => kind).toSorted()
  assert.deepEqual([await kinds(play.li), await kinds(play.wang), await kinds(play.zhou)], [[], ['session'], ['session', 'webhook']])
  for (const one of [id, session]) {
    for (const [method, path, body] of [['POST', 'subs', { ...HERE, id: one, kind: 'webhook', name: '', edit: { on: false } }], ['POST', `subs/${one}/try`], ['POST', `subs/${one}/again`], ['POST', `subs/${one}/remove`], ['GET', `subs/${one}/last`], ['GET', `subs/${one}/key`]]) {
      await assert.rejects(play.li.link.call(method, `/api/feishu/project/${path}`, body), refused('not_found'), path)
    }
  }
  assert.deepEqual([await play.hears(play.li), await kinds(play.zhou)], [['1 state'], ['session', 'webhook']])
})

test('a colleague has an address for the iteration already: one’s own is added beside it, and each of them hears what happens (Codex 17 of the review of the whole)', async () => {
  const number = play.put()
  const [theirs, own] = [await play.listen(), await play.listen()]
  await play.hook(play.zhou, theirs)
  assert.deepEqual((await play.wang.toldIn(SPRINT, SPACE.key)).subs, [])
  const id = await play.hook(play.wang, own)
  assert.deepEqual((await play.wang.toldIn(SPRINT, SPACE.key)).subs.map((sub) => sub.id), [id])
  for (const who of [play.wang, play.zhou]) await who.round()
  play.does(LI, number, { to: '已修复' })
  for (const who of [play.wang, play.zhou]) await who.round()
  await play.sends(2)
  assert.deepEqual([theirs, own].map(({ heard }) => heard.length), [1, 1])
})

test('43 号、7 号：an agent of 小李’s is at a defect in a session that is not shared: whatever a plugin says of it, nobody hears of it and nothing is kept, nor is what a server of before kept; shared with 小王, only 小王 sees it, and no longer than that', async () => {
  const number = play.put()
  const mark = seenMark(play.feishu.defect(number))
  const seen = async () => Promise.all([play.wang, play.zhou].map(async (who) => (await who.call('work/of', { defects: [{ number, mark }] })).map((one) => `${one.who.name} ${one.agent.name} ${one.state} ${one.title}`)))
  const inDatabase = (work) => {
    const db = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
    try {
      return work(db)
    } finally {
      db.close()
    }
  }
  const kept = () => inDatabase((db) => db.prepare('SELECT count(*) AS count FROM feishu_project_work').get().count)
  await works(number, mark)
  await play.li.call('work', { number, mark, agent: { kind: 'claude', name: 'Claude' }, state: 'working' }) // of one that has no name yet
  assert.deepEqual([await seen(), kept()], [[[], []], 0])

  await team.end()
  inDatabase((db) => db.prepare(`INSERT INTO feishu_project_work (number, user_id, mark, agent, source_id, state, at, said_at) VALUES (?, ?, ?, '{"kind":"claude","name":"Claude"}', 'at-work', 'working', ?, ?)`).run(number, play.li.user.id, mark, now(), now()))
  await team.start({ log: console.error })
  assert.deepEqual([await seen(), kept()], [[[], []], 0])

  const id = await works(number, mark, { visibility: 'people', role: 'view', grants: [{ userId: play.wang.user.id, role: 'view' }] })
  assert.deepEqual([await seen(), kept()], [[['小李 Claude working 修登录'], []], 1])
  await play.li.link.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  assert.deepEqual(await seen(), [[], []])
  pass(MINUTE)
  assert.equal(kept(), 0)
})
