/**
 * 交给同事, 接着做 and 交回, as the server keeps them, and what else people have to do with each other's sessions. Behind each
 * test stands what it guards, see circle-wishes.test.mjs.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { DAY, endAll, MINUTE, play, replied, said, SECOND } from './circle-play.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer()
const run = promisify(execFile)
afterEach(endAll)

const SECRET = 'Abc12345xyz'
const PRIVATE = { isStored: true, access: () => ({ visibility: 'private' }) }
/** 小李 is not the only administrator any more, and 小赵 is there to take over. */
async function mayLeave({ li, zhou }) {
  const zhao = await team.join('小赵', (await li.call('POST', '/api/invites')).code)
  await li.call('POST', `/api/users/${zhou.user.id}/promote`)
  const leaves = (who) => zhou.call('POST', `/api/users/${who.user.id}/remove`, { successorId: zhao.user.id })
  return { zhao, leaves }
}

test('from one to the other and back: each hears what the other did, and has the next step until it is done', async () => {
  const { li, wang, zhou, gives, passes, step, inbox, takes } = await play(team)
  const { id } = await gives(wang, '还差退款', ['分支 main'])
  const [asked] = await inbox(wang, 'pass')
  assert.deepEqual([asked.by.name, asked.quote, asked.about.pass], ['小李', '“还差退款”带着分支 main', id])
  await assert.rejects(gives(zhou), refused('passed', /已经交给 小王/), 'to one at a time')
  await takes(wang, id)
  assert.deepEqual([await inbox(wang, 'pass'), (await inbox(li, 'taken')).length], [[], 1])
  await assert.rejects(step(li, id, 'recall'), refused('over', /已经接手/))
  await step(li, id, 'poke')
  assert.equal((await inbox(wang, 'pass-due')).length, 1)
  await step(wang, id, 'give-back', { line: '退款好了', branch: 'fix/refund' })
  const [given] = await inbox(li, 'given')
  assert.deepEqual([given.quote, await inbox(wang, 'pass-due')], ['退款好了 分支 fix/refund', []])
  const [pass] = await passes(li)
  assert.deepEqual([pass.state, pass.line, pass.branch, pass.mine, pass.mayRecall, pass.back.name], ['given', '退款好了', 'fix/refund', true, true, '小李'])
  await step(li, id, 'accept')
  await step(li, id, 'accept') // its answer was lost, and it is said again
  assert.deepEqual([await passes(li), await passes(wang), await inbox(li, 'given')], [[], [], []])
})

// ----- 给他看，和收回 -----

test('a session that only its owner saw is opened with the hand-over, and closed with taking it back', async () => {
  // Guards: circle-fix #7 (the hand-over was gone, and the right stayed).
  const { li, wang, id, gives, step, passes, canOpen, inbox } = await play(team, PRIVATE)
  assert.equal(await canOpen(wang), false)
  const pass = await gives(wang)
  assert.equal(await canOpen(wang), true)
  assert.deepEqual(await step(li, pass.id, 'recall'), { stays: false })
  assert.deepEqual([await canOpen(wang), await passes(wang), await inbox(wang, 'pass')], [false, [], []])
  assert.equal((await li.call('GET', `/api/sessions/${id}`)).visibility, 'private', 'it is on the server still, as the team stores it')
})

test('what the owner decided since stays when a hand-over is taken back, however soon after it that was', async () => {
  // Guards: circle-fix #7 (two decisions in the same millisecond passed for one).
  const { li, wang, zhou, gives, step, onlyFor, canOpen, id } = await play(team, PRIVATE)
  const pass = await gives(wang)
  await onlyFor([wang, 'edit'], [zhou])
  assert.deepEqual(await step(li, pass.id, 'recall'), { stays: true })
  assert.deepEqual([(await wang.call('GET', `/api/sessions/${id}`)).canEdit, await canOpen(zhou)], [true, true])
})

test('a hand-over is given with the right to read, and taken back with it, or neither: also when the disk is full in between', async () => {
  // Guards: circle-fix #3 and #7 (half of what belongs together was written down).
  const { li, wang, gives, step, passes, canOpen, breaks, inbox } = await play(team, PRIVATE)
  let mend = breaks('INSERT ON circle_passes')
  await assert.rejects(gives(wang))
  assert.deepEqual([await canOpen(wang), await inbox(wang)], [false, []], 'nothing was opened, and nobody was told')
  mend()
  const pass = await gives(wang)
  mend = breaks('DELETE ON grants')
  await assert.rejects(step(li, pass.id, 'recall'))
  assert.deepEqual([(await passes(li)).length, await canOpen(wang)], [1, true], 'it can be taken back once more')
  mend()
  assert.deepEqual(await step(li, pass.id, 'recall'), { stays: false })
  assert.equal(await canOpen(wang), false)
})

test('one that is only on the owner’s computer goes to the server with its rights and the hand-over, or not at all', async () => {
  // Guards: circle-fix #3 (it was open to a colleague, and there was no hand-over to take back).
  const { li, wang, hostId, about, pc, passes, breaks, inbox } = await play(team)
  pc.does.share = async ({ callId }) => {
    try {
      await li.call('POST', `/api/calls/${callId}/share`, { ...about, title: '只在本机', state: 'idle', items: [said('l1', '只在本机')], currentFrom: 0, removed: 0, changed: 0 })
    } catch (error) {
      return { error: { code: 'failed', message: error.message } }
    }
  }
  const give = async () => (await li.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId: 'claude-9', access: {
    visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'view' }], pass: { userId: wang.user.id, words: '还差退款', goes: [] }
  } } })).value
  const titles = async (person) => (await person.call('GET', '/api/sessions')).map(({ title }) => title)
  const mend = breaks('INSERT ON circle_passes')
  await assert.rejects(give())
  mend()
  assert.deepEqual([await titles(li), await titles(wang), await passes(li), await inbox(wang, 'pass')], [['修登录'], ['修登录'], [], []])
  const { sharedId, passId } = await give()
  assert.deepEqual((await passes(wang)).map(({ id, sessionId, words }) => [id, sessionId, words]), [[passId, sharedId, '还差退款']])
  assert.deepEqual((await inbox(wang, 'pass', 'shared')).filter(({ sessionId }) => sessionId === sharedId).map(({ kind }) => kind), ['pass'], 'that it is shared is not told besides')
})

test('no password gets to the other through any of the fields', async () => {
  // Guards: circle-fix #6 (what was pasted into 分支 went on as it was).
  const { li, wang, gives, step, passes, inbox, takes } = await play(team)
  const { id } = await gives(wang, `密码是 ${SECRET}`, [`分支 密码是 ${SECRET}`])
  await takes(wang, id)
  const all = async () => JSON.stringify([await passes(li), await passes(wang), await inbox(li), await inbox(wang)])
  assert.ok(!(await all()).includes(SECRET), await all())
  await step(wang, id, 'give-back', { line: `好了，密码是 ${SECRET}\u200b`, branch: `密码是 ${SECRET}` })
  assert.ok(!(await all()).includes(SECRET) && !(await all()).includes('\u200b'), await all())
})

// ----- 接着做：只有一份 -----

test('pressed at two computers: one makes the copy, and the other hears that, and then which one it is', async () => {
  // Guards: circle-fix #13 (two copies, and the last one that was noted counted).
  const { li, wang, gives, step, inbox } = await play(team)
  const laptop = await team.another(wang)
  const { id } = await gives(wang)
  const { permit } = await step(wang, id, 'take')
  assert.ok(permit)
  await assert.rejects(step(laptop, id, 'take'), refused('copying', /已经在复制了/))
  await assert.rejects(step(laptop, id, 'copy', { permit: 'made up', sourceId: 'mine' }), refused('copied'))
  await step(wang, id, 'copy', { permit, sourceId: 'copy-1' })
  const again = await step(laptop, id, 'take')
  assert.deepEqual([again.sourceId, 'permit' in again, (await inbox(li, 'taken')).length], ['copy-1', false, 1])
})

test('it is taken once there is a copy: until then whoever gave it hears nothing, sees that somebody is about to, and can take it back', async () => {
  // Guards: the review of all functions, 会话 #3 (the computer went away, there was no copy, and it was said to be taken for good).
  const { li, wang, gives, step, passes, inbox, later } = await play(team)
  const { id } = await gives(wang)
  const seen = async () => {
    const [{ state, isTaking = false }] = await passes(li)
    return [state, isTaking, (await inbox(li, 'taken')).length, (await inbox(wang, 'pass')).length]
  }
  const { permit } = await step(wang, id, 'take')
  assert.deepEqual(await seen(), ['sent', true, 0, 1])
  await later(10 * MINUTE + SECOND)
  assert.deepEqual(await seen(), ['sent', false, 0, 1], 'nobody heard of that computer again')
  await step(wang, id, 'copy', { permit, begins: true })
  assert.deepEqual(await seen(), ['taken', false, 1, 0])
  await assert.rejects(step(li, id, 'recall'), refused('over', /已经接手/))
  await step(wang, id, 'copy', { permit }) // the agent ended at once
  assert.deepEqual(await seen(), ['sent', false, 0, 1])

  const again = await step(wang, id, 'take')
  await step(li, id, 'recall')
  await assert.rejects(step(wang, id, 'copy', { permit: again.permit, sourceId: 'too late' }), refused('not_found'), 'and is not opened')
  assert.deepEqual([await passes(wang), await inbox(wang, 'pass')], [[], []])
})

test('a copy that came to nothing leaves the way free; one that nobody heard of again does so after ten minutes, and the late one is not opened any more', async () => {
  // Guards: circle-fix2 #7 (the first was open, and the second made another): it is noted before it is opened, so the first one hears that it comes too late.
  const { wang, gives, step, later } = await play(team)
  const laptop = await team.another(wang)
  const { id } = await gives(wang)
  const first = await step(wang, id, 'take')
  await step(wang, id, 'copy', { permit: first.permit })
  const second = await step(wang, id, 'take')
  assert.notEqual(second.permit, first.permit)
  await later(10 * MINUTE + SECOND)
  const { permit } = await step(laptop, id, 'take')
  assert.ok(permit)
  await assert.rejects(step(wang, id, 'copy', { permit: second.permit, sourceId: 'too late' }), refused('copied', /另一台电脑已经接着做了/))
  await step(laptop, id, 'copy', { permit, sourceId: 'copy-2' })
  assert.equal((await step(wang, id, 'take')).sourceId, 'copy-2')
})

test('the computer that has the leave and could not say what became of its copy begins again at once, and with the same leave', async () => {
  // Guards: what writing flow-circle.test.ts turned up (its own leave kept it waiting for ten minutes).
  const { wang, gives, step } = await play(team)
  const { id } = await gives(wang)
  const [here, there] = [{ computer: 'h1' }, { computer: 'h2' }]
  const { permit } = await step(wang, id, 'take', here)
  assert.equal((await step(wang, id, 'take', here)).permit, permit)
  await assert.rejects(step(wang, id, 'take', there), refused('copying'))
  await assert.rejects(step(wang, id, 'take'), refused('copying'), 'nor for one that does not say which it is')
})

test('an agent that began anew has no name yet: from its beginning on no other computer makes a copy, however long that takes', async () => {
  // Guards: circle-fix2 #7, where which session it is cannot be said before.
  const { wang, gives, step, later } = await play(team)
  const laptop = await team.another(wang)
  const { id } = await gives(wang)
  const { permit } = await step(wang, id, 'take')
  await step(wang, id, 'copy', { permit, begins: true })
  await later(DAY)
  await assert.rejects(step(laptop, id, 'take'), refused('begun', /用“复制会话”再开一份/), 'and it says what else can be done')
  await step(wang, id, 'copy', { permit, sourceId: 'codex:late' })
  assert.equal((await step(laptop, id, 'take')).sourceId, 'codex:late')
})

test('whoever cannot do it says so: what was opened for it is closed again, and its owner has their words to give it to somebody else', async () => {
  // Guards: gemini #4 (the right to read stayed for good).
  const { li, wang, gives, step, canOpen, inbox } = await play(team, PRIVATE)
  const { id } = await gives(wang)
  await step(wang, id, 'refuse')
  const [told] = await inbox(li, 'pass-refused')
  assert.deepEqual([await canOpen(wang), told.about], [false, { words: '还差退款', mayPass: true }])
})

test('whoever may not open the session any more reads of the hand-over only what they were given', async () => {
  // Guards: gemini #4, its second half (the title as it is now, of a session that is not shared any more).
  const { li, wang, zhou, at, hostId, gives, step, passes, onlyFor } = await play(team)
  const { id } = await gives(wang)
  const { permit } = await step(wang, id, 'take')
  await step(wang, id, 'copy', { permit, begins: true })
  await onlyFor([zhou])
  await li.call('PUT', `${at}/state`, { hostId, state: 'idle', title: '新的标题' })
  assert.deepEqual([(await passes(wang))[0].title, (await passes(li))[0].title], ['修登录', '新的标题'])
  await assert.rejects(step(wang, id, 'take'), refused('closed'))
  await step(wang, id, 'give-back', { line: '好了' })
  assert.equal((await passes(li))[0].line, '好了', 'they worked in a copy of their own, and can give it back')
})

// ----- 会话从服务器删掉 -----

test('the owner stops sharing, and the server has the session no longer: what a colleague goes on with is given back all the same, and read', async () => {
  // Guards: the review of all functions, 会话 #2 (交回 was gone for the one, and the result for the other).
  const { li, wang, gives, step, passes, shares, takes, inbox, later } = await play(team)
  const { id } = await gives(wang)
  await takes(wang, id)
  await step(li, id, 'poke')
  const stream = await team.listening(wang, '/api/events')
  const notices = () => stream.heard.filter(({ type }) => type === 'notice').map(({ data }) => data.text)
  await until(() => notices().some((text) => text.includes('做得怎么样了')))
  const before = notices()
  await shares({ visibility: 'private' })
  assert.deepEqual(await li.call('GET', '/api/sessions'), [], 'it is gone from the server')
  assert.deepEqual((await passes(wang)).map(({ state, isGone, title, sourceId }) => [state, isGone, title, sourceId]), [['taken', true, '修登录', 'copy-1']])
  assert.deepEqual([(await inbox(wang, 'pass-due')).map(({ sessionId }) => sessionId), notices()], [[null], before], 'and nobody is told a second time')
  await later(3 * DAY + MINUTE)
  assert.equal((await inbox(li, 'pass-quiet')).length, 1)
  await step(wang, id, 'give-back', { line: '退款好了', branch: 'fix/refund' })
  assert.deepEqual((await inbox(li, 'given')).map(({ text, quote }) => [text, quote]), [['交回了「修登录」', '退款好了 分支 fix/refund']])
  await step(li, id, 'accept')
  assert.deepEqual([await passes(li), await passes(wang), await inbox(li)], [[], [], []])
})

test('what came back before the session went from the server is still there to be read; what nobody had begun with goes with it', async () => {
  const { li, wang, gives, step, passes, shares, takes, inbox } = await play(team)
  const { id } = await gives(wang)
  await takes(wang, id)
  await step(wang, id, 'give-back', { line: '退款好了' })
  await shares({ visibility: 'private' })
  assert.deepEqual([(await inbox(li, 'given')).map(({ quote }) => quote), (await passes(li)).map(({ line, isGone }) => [line, isGone])], [['退款好了'], [['退款好了', true]]])
})

test('nobody had begun with it when the session went from the server: the hand-over goes with it', async () => {
  const { li, wang, gives, passes, shares, inbox } = await play(team)
  await gives(wang)
  await shares({ visibility: 'private' })
  assert.deepEqual([await passes(li), await passes(wang), await inbox(wang)], [[], [], []])
})

test('the owner leaves after the session went from the server: nobody waits for what comes of it any more', async () => {
  const on = await play(team)
  const { leaves } = await mayLeave(on)
  const { id } = await on.gives(on.wang)
  await on.takes(on.wang, id)
  await on.shares({ visibility: 'private' })
  await leaves(on.li)
  assert.deepEqual([await on.passes(on.wang), await on.inbox(on.wang)], [[], []])
})

test('the hand-overs of a server from before are all there, and do not go with their sessions from then on', async () => {
  const { li, wang, gives, takes, passes, shares, serverStartsAnew } = await play(team)
  const { id } = await gives(wang)
  await takes(wang, id)
  await team.end()
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  const { sql } = database.prepare(`SELECT sql FROM sqlite_master WHERE name = 'circle_passes'`).get()
  database.exec(`ALTER TABLE circle_passes RENAME TO now; ${sql.replace('session_id TEXT NOT NULL UNIQUE', 'session_id TEXT NOT NULL UNIQUE REFERENCES sessions ON DELETE CASCADE')};
    INSERT INTO circle_passes SELECT * FROM now; DROP TABLE now;`)
  assert.equal(database.prepare(`PRAGMA foreign_key_list(circle_passes)`).all().filter(({ table }) => table === 'sessions').length, 1)
  database.close()
  await team.start()
  assert.deepEqual((await passes(li)).map((one) => [one.id, one.state, one.words]), [[id, 'taken', '还差退款']])
  await shares({ visibility: 'private' })
  assert.deepEqual((await passes(wang)).map((one) => [one.id, one.isGone]), [[id, true]])
  await serverStartsAnew()
  assert.equal((await passes(wang)).length, 1)
})

// ----- 离职 -----

test('the owner has left: whoever has the session in their care hears what comes of it, and can neither take it back nor change who sees it', async () => {
  // Guards: circle-fix #1 (they could take others' rights away, and delete the session from the server).
  const on = await play(team, PRIVATE)
  const { li, wang, id, gives, step, passes, canOpen, inbox, takes } = on
  const { zhao, leaves } = await mayLeave(on)
  const pass = await gives(wang)
  await leaves(li)
  const [kept] = await passes(zhao)
  assert.deepEqual([kept.mine, kept.mayRecall, kept.from.name, kept.back.name], [true, false, '小李', '小赵'])
  await assert.rejects(step(zhao, pass.id, 'recall'), refused('not_found'))
  for (const [method, body] of [['PATCH', { visibility: 'private' }], ['DELETE']]) await assert.rejects(zhao.call(method, `/api/sessions/${id}`, body), refused('forbidden'), method)
  assert.equal(await canOpen(wang), true)
  await takes(wang, pass.id)
  await step(wang, pass.id, 'give-back', { line: '退款好了' })
  assert.deepEqual((await inbox(zhao, 'given')).map(({ quote }) => quote), ['退款好了'])
  await step(zhao, pass.id, 'accept')
  assert.deepEqual(await passes(zhao), [])
})

test('what came back before the owner left is told to whoever has the session in their care then', async () => {
  const on = await play(team)
  const { zhao, leaves } = await mayLeave(on)
  const { id } = await on.gives(on.wang)
  await on.takes(on.wang, id)
  await on.step(on.wang, id, 'give-back', { line: '退款好了' })
  await leaves(on.li)
  assert.deepEqual((await on.inbox(zhao, 'given')).map(({ quote }) => quote), ['退款好了'])
})

test('the owner stopped sharing before they left: whoever has the session in their care reads nothing of its hand-over', async () => {
  // Guards: circle-fix2 #1 (title, words and branch of a session that they may not open).
  const on = await play(team, { isStored: true })
  const { li, wang, gives, step, shares, passes, inbox, takes } = on
  const { zhao, leaves } = await mayLeave(on)
  const { id } = await gives(wang, '别告诉别人')
  await takes(wang, id)
  await step(wang, id, 'give-back', { line: '好了', branch: 'fix/secret' })
  await shares({ visibility: 'private' })
  await leaves(li)
  assert.deepEqual([await passes(zhao), await inbox(zhao)], [[], []])
  for (const which of ['poke', 'accept']) assert.deepEqual(await step(zhao, id, which).then((value) => value, ({ code }) => code), which === 'accept' ? {} : 'not_found')
})

test('the colleague has left: what they gave back stays, and what they had not done goes back to its owner with the words', async () => {
  const on = await play(team)
  const { li, wang, gives, step, passes, inbox, takes } = on
  const { leaves } = await mayLeave(on)
  const { id } = await gives(wang)
  await takes(wang, id)
  await step(wang, id, 'give-back', { line: '退款好了' })
  await leaves(wang)
  assert.deepEqual([(await passes(li)).map(({ line }) => line), (await inbox(li, 'given')).length], [['退款好了'], 1])
})

test('the colleague has left before they gave anything back: its owner hears that, and can give it to somebody else', async () => {
  const on = await play(team)
  const { li, wang, zhou, gives, step, passes, inbox, takes } = on
  const { leaves } = await mayLeave(on)
  const { id } = await gives(wang)
  await takes(wang, id)
  await leaves(wang)
  assert.deepEqual([await passes(li), (await inbox(li, 'pass-refused')).map(({ about }) => about)], [[], [{ words: '还差退款', mayPass: true }]])
  assert.equal((await gives(zhou)).to.name, '小周')
})

test('nobody does anything for a day: each hears it once more, and once', async () => {
  const { li, wang, gives, later, inbox, step, passes } = await play(team)
  const { id } = await gives(wang)
  for (let times = 0; times < 3; times++) await later(DAY + MINUTE)
  assert.deepEqual([(await inbox(li, 'pass-quiet')).length, (await inbox(wang, 'pass')).length], [1, 1])
  await step(li, id, 'poke')
  assert.deepEqual([await inbox(li, 'pass-quiet'), (await passes(li))[0].isPoked], [[], true])
})

// ----- 别的人和人之间的事 -----

test('two questions of the same person are answered at once: each has a row, and a place of its own to go to', async () => {
  // Guards: circle-fix #15 (the second took the place of the first), gemini #15 (somebody else's words passed for theirs).
  const { wang, says, brings, is, inbox } = await play(team, { access: (one) => ({ visibility: 'people', role: 'view', grants: [{ userId: one.user.id, role: 'edit' }] }) })
  await says(wang, '登录好了吗')
  await says(wang, '退款呢')
  const [first, own, second] = ['08:02', '08:03', '08:04'].map((time) => `2026-12-24T${time}:00.000Z`)
  await brings([said('1', '登录为什么失败'), said('2', '【小王】登录好了吗', { at: first }), said('3', '退款呢', { at: own }), said('4', '【小王】退款呢', { at: second }), replied('5', '都好了', '2026-12-24T08:05:00.000Z')])
  await is('idle')
  const rows = await until(async () => {
    const all = await inbox(wang, 'answered')
    return all.length === 2 && all
  })
  assert.deepEqual(rows.map(({ about }) => about.at).sort(), [Date.parse(first), Date.parse(second)], 'and not where the owner asked the same')
  assert.deepEqual(rows.map(({ quote }) => quote), ['都好了', '都好了'])
})

test('nobody is asked about a session that they may not open: not even its title gets to them', async () => {
  // Guards: gemini #5.
  const { wang, zhou, id, inbox } = await play(team)
  const stream = await team.listening(zhou, '/api/events')
  await assert.rejects(wang.call('POST', `/api/session-circle/people/${zhou.user.id}/words`, { text: '这个你看过吗', sessionId: id }), refused('not_open_to_them'))
  assert.deepEqual([await inbox(zhou), stream.heard.filter(({ type }) => type === 'notice')], [[], []])
})

test('让他能发话 of somebody who may not open the session any more, as on a page that is still as it was before that: it gives them nothing back', async () => {
  // Guards: the review of all functions, 会话 #1 (the access that the owner had taken back was there again, with the right to write).
  const { li, wang, zhou, circle, onlyFor, canOpen, id, inbox } = await play(team)
  await onlyFor([wang], [zhou])
  await onlyFor([zhou])
  for (const role of ['edit', 'view']) await assert.rejects(li.call('PUT', `${circle}/people/${wang.user.id}`, { role }), refused('not_open_to_them', /小王 现在看不到这个会话，权限没有改/), role)
  assert.deepEqual([await canOpen(wang), await inbox(wang)], [false, []])
  await li.call('PUT', `${circle}/people/${zhou.user.id}`, { role: 'edit' })
  assert.equal((await zhou.call('GET', `/api/sessions/${id}`)).canEdit, true, 'whoever may open it is let write as before')
})

test('while the block is turned off nobody is told anything by it, and what it kept is there again after that', async () => {
  // Guards: gemini #13.
  const { li, wang, zhou, gives, onlyFor, later, inbox, passes } = await play(team)
  await gives(wang)
  const turn = (how) => run(process.execPath, [fileURLToPath(new URL('../switch.mjs', import.meta.url)), how, 'session-circle'], { env: { DATA: team.folder } })
  await turn('off')
  await assert.rejects(passes(wang), refused('no_route'))
  await onlyFor([wang], [zhou])
  await later(DAY + MINUTE)
  await turn('on')
  assert.deepEqual([await inbox(zhou), (await inbox(li)).map(({ kind }) => kind), (await passes(wang)).length], [[], [], 1])
})
