/**
 * What goes from the team server into somebody's session, and who reads what for all: of two Orcas one does each thing,
 * once, for what was chosen last, and what was broken off is there again.
 * Against: Codex 6, 12 and 14 of the first review of 飞书项目, Gemini 5 and 15, Codex 1 and 8 of the last one; each test names its own.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FIXER, LI, NEXT_SPRINT, SPACE, SPRINT, WANG, ZHOU } from '../../test/fake-meegle.mjs'
import { now, pass } from '../clock.mjs'
import { feishuTeam, HERE, MINUTE } from './feishu-team.mjs'
import { refused, teamServer } from './team-server.mjs'

const play = feishuTeam(teamServer({ log: console.error }))

/** 小王 sends a defect of 小李's back, and 小李's session is to hear of it. @returns how each step is said */
async function sentBack(mode = 'fix') {
  const number = play.put()
  const subId = await play.watch(play.li, { mode })
  await play.li.round()
  play.does(WANG, number, { to: '重新打开' })
  await play.li.round()
  const [news] = (await play.li.mine()).news
  const take = (how, more = {}) => play.li.link.call('POST', '/api/feishu/project/taken', { subId, changeId: news.change.id, how, place: 'place-1', mode, ...more })
  const waits = async () => (await play.li.mine()).news.length
  return { number, subId, news, take, waits }
}

// Against: with a plugin of 0.2.0-beta.4 or before, nobody could open a session of their own any more once the server was a newer one.
test('what older plugins go through when they draw a session of its owner’s is there, though nothing comes in it any more', async () => {
  await sentBack()
  const { asked, closed, failed } = await play.li.mine()
  assert.deepEqual([asked, closed, failed], [[], [], []])
})

test('news says which session it is for and what is to be done there; whose turn it is stands with it (Codex 6, Gemini 5)', async () => {
  const { number, news } = await sentBack()
  assert.deepEqual([news.change.number, news.change.what, news.change.isMine, news.mode, news.place], [number, 'reopen', true, 'fix', 'place-1'])
  const other = play.put({ roles: { [FIXER]: [LI, WANG] } })
  await play.li.round()
  play.does(WANG, other, { to: '已修复' })
  await play.li.round()
  const theirs = (await play.li.mine()).news.find(({ change }) => change.number === other && change.what === 'state')
  assert.equal(theirs.change.isMine, false, 'it is with whoever tests it now')
})

test('of one that is given to somebody else besides, it is said to whom, and that it is theirs still (Codex 8 of the review of 订阅)', async () => {
  const number = play.put()
  await play.watch(play.li)
  await play.li.round()
  play.does(WANG, number, { roles: { [FIXER]: [LI, ZHOU] } })
  await play.li.round()
  const { change } = (await play.li.mine()).news.find((one) => one.change.what === 'new')
  assert.deepEqual([change.waits.map(({ name }) => name), change.isMine], [['小周'], true])
})

test('of two Orcas one brings it in; it is told once it is there, and not before (Codex 12)', async () => {
  const { take, waits } = await sentBack()
  assert.deepEqual([await take('begins'), await take('begins')], [{ isFirst: true }, { isFirst: false }])
  assert.equal(await waits(), 0, 'while it is on its way nobody else sees to it')
  assert.deepEqual(await take('done'), { isFirst: true })
  pass(20 * MINUTE)
  assert.deepEqual([await waits(), await take('begins')], [0, { isFirst: false }])
})

test('what was begun and never ended is there again after ten minutes, and at once when it is given back (Codex 12)', async () => {
  const { take, waits } = await sentBack()
  await take('begins')
  await take('back')
  assert.equal(await waits(), 1)
  await take('begins')
  pass(9 * MINUTE)
  assert.equal(await waits(), 0)
  pass(2 * MINUTE)
  assert.deepEqual([await waits(), await take('begins')], [1, { isFirst: true }])
})

test('once another session was chosen, or something else is to be done, what is on its way for the one before may not go in any more (Codex 6; Codex 1 of the last review)', async () => {
  const { subId, take } = await sentBack()
  const choose = (edit) => play.li.link.call('POST', '/api/feishu/project/subs', { ...HERE, id: subId, kind: 'session', edit })
  for (const [edit, now] of [[{ place: 'place-2' }, { place: 'place-2' }], [{ mode: 'tell' }, { place: 'place-2', mode: 'tell' }], [{ on: false }, null]]) {
    const before = { place: edit.place ? 'place-1' : 'place-2', mode: edit.on === false ? 'tell' : 'fix' }
    assert.deepEqual(await take('begins', before), { isFirst: true })
    assert.deepEqual(await take('still', before), { isStill: true })
    await choose(edit)
    assert.deepEqual([await take('still', before), await take('begins', before)], [{ isStill: false }, { isFirst: false }], JSON.stringify(edit))
    if (now) assert.deepEqual(await take('begins', { mode: 'fix', ...now }), { isFirst: true }, 'what was chosen now gets it')
    await take('back')
  }
})

test('nobody takes what is for somebody else, and what is not known any more is said to be so', async () => {
  const { subId, news } = await sentBack()
  const as = (who, changeId) => who.link.call('POST', '/api/feishu/project/taken', { subId, changeId })
  await assert.rejects(as(play.wang, news.change.id), refused('not_found'))
  await assert.rejects(as(play.li, 'no such change'), refused('not_found'))
})

test('a reading that comes late says nothing about how far somebody else has read (Codex 14)', async () => {
  const number = play.put()
  for (const who of [play.li, play.wang]) await play.watch(who)
  for (const who of [play.li, play.wang]) await who.round()
  play.does(WANG, number, { to: '已修复' })
  const { watched } = await play.li.begin()
  const [first] = (await play.li.lists(watched.map(play.li.list))).toRead
  const found = play.li.findOut(first)
  pass(6 * MINUTE) // 小李's computer took too long
  play.does(WANG, number, { to: '重新打开' })
  const next = (await play.wang.lists((await play.wang.begin()).watched.map(play.wang.list))).toRead
  assert.equal(next.length, 1)
  await play.li.changes([found])
  assert.deepEqual(await play.hears(play.li), ['1 state'], 'what it found is so all the same')
  // 小王's computer goes away without a word: whoever looks next reads what happened since.
  pass(6 * MINUTE)
  await play.li.round()
  assert.deepEqual(await play.hears(play.li), ['1 reopen', '1 state'])
})

test('when Feishu says that one is gone for this person, somebody else reads it at once', async () => {
  const number = play.put()
  for (const who of [play.li, play.wang]) await play.watch(who)
  for (const who of [play.li, play.wang]) await who.round()
  play.does(WANG, number, { to: '已修复' })
  const [{ lease }] = (await play.li.lists((await play.li.begin()).watched.map(play.li.list))).toRead
  await play.li.changes([{ number, lease, isGone: true }])
  assert.equal((await play.wang.round()).length, 1)
  assert.deepEqual([await play.hears(play.wang), await play.hears(play.li)], [['1 state'], []])
})

test('one can be turned off, or taken away with one press; it counts no more, and its session is free (Gemini 15)', async () => {
  const subId = await play.watch(play.li)
  const remove = () => play.li.link.call('POST', `/api/feishu/project/subs/${subId}/remove`)
  assert.deepEqual((await play.li.mine()).following, [subId])
  await play.watch(play.li, { on: false }, { id: subId })
  assert.deepEqual((await play.li.mine()).following, [])
  assert.equal((await remove()).subs.length, 0)
  await assert.rejects(remove(), refused('not_found'))
})

test('sixty are as many as one person has on; what is off, or of an iteration that is over, does not count (Gemini 15)', async () => {
  const ids = []
  for (let count = 0; count < 60; count++) ids.push(await play.watch(play.li, {}, { iteration: String(9_000 + count) }))
  await assert.rejects(play.watch(play.li), refused('too_many'))
  await play.li.link.call('POST', '/api/feishu/project/subs', { space: SPACE.key, iteration: '9000', id: ids[0], kind: 'session', edit: { on: false } })
  await play.watch(play.li)
  await assert.rejects(play.watch(play.li, {}, { iteration: NEXT_SPRINT }), refused('too_many'))
  play.feishu.change(({ iterations }) => { iterations.find(({ id }) => id === SPRINT).isDone = true })
  await play.li.begin()
  await play.li.lists([play.li.list(HERE)])
  await play.watch(play.li, {}, { iteration: NEXT_SPRINT })
  assert.equal((await play.li.mine()).following.includes(ids[0]), false)
})

test('the comments of one’s own defects are asked for with every look while a session of theirs waits for them; those of others, and of what nobody touched for a week, more seldom', async () => {
  const [own, others, old] = [play.put(), play.put({ roles: { [FIXER]: [WANG] } }), play.put({ updatedAt: now() - 8 * 24 * 60 * MINUTE })]
  await play.watch(play.li)
  await play.li.round()
  const asked = async (minutes) => {
    pass(minutes * MINUTE)
    return (await play.li.round()).filter(({ comments }) => comments !== null).map(({ number }) => number).toSorted()
  }
  assert.deepEqual(await asked(1), [own])
  assert.deepEqual(await asked(1), [own])
  assert.deepEqual(await asked(9), [own, others, old].toSorted())
  assert.deepEqual(await asked(1), [own])
  await play.watch(play.li, { on: false }, { id: (await play.li.toldIn(SPRINT, SPACE.key)).subs[0].id })
  assert.deepEqual(await asked(1), [], 'nobody waits for any')
})

test('several are given to 小李 between two looks: what came first is read first, and gets into the session first, also of two that came at the same moment', async () => {
  await play.watch(play.li)
  await play.li.round()
  const first = play.put()
  const at = now() + 2_000
  const [one, other] = [play.put({ updatedAt: at }), play.put({ updatedAt: at })]
  const { toRead } = await play.li.lists((await play.li.begin()).watched.map(play.li.list))
  assert.equal(toRead[0].number, first)
  // Two are read at once: which of them is there first says nothing.
  for (const each of toRead.toReversed()) await play.li.changes([play.li.findOut(each)])
  assert.deepEqual((await play.li.mine()).news.map(({ change }) => change.number), [first, one, other])
})

test('somebody has more open defects than are asked for in one look: each of them has its turn (Codex 15 of the review of 订阅)', async () => {
  const numbers = Array.from({ length: 45 }, () => play.put())
  await play.watch(play.li)
  await play.li.round()
  const asked = new Set()
  for (let look = 0; look < 2; look++) {
    pass(MINUTE)
    for (const { number } of await play.li.round()) asked.add(number)
  }
  assert.equal(asked.size, numbers.length)
})
