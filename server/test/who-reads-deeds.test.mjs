/**
 * What people do with a session is written down, and only those who may open that session now read it: an administrator no more than
 * anybody else. Once it is not shared any more, what it was called goes from there; that something was done stays.
 *
 * 小李 shares sessions, 小王 gets one, and 安 is the administrator.
 */
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { removeMember } from './removing.mjs'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer({ log: () => {} }, { started: false })
const TITLE = '谈薪水'

function rows(sql, file = 'team-sessions.db') {
  const data = new DatabaseSync(path.join(team.folder, file), { readOnly: true })
  try {
    return data.prepare(sql).all().map((row) => ({ ...row }))
  } finally {
    data.close()
  }
}
const written = () => rows('SELECT id, kind, session_id AS session, session_title AS title, text FROM deeds ORDER BY id')
const copies = () => readdirSync(team.folder).filter((name) => name.includes('before-titles') && name.endsWith('.db'))
/** All that somebody gets who asks for the record, by either way. */
const readBy = async (person) => [...await person.call('GET', '/api/deeds?limit=200'), ...await person.call('GET', '/api/log')]
const kindsOf = async (person, id) => (await person.call('GET', '/api/deeds?limit=200')).filter(({ sessionId }) => sessionId === id).map(({ name, kind, title }) => `${name} ${kind} ${title}`)

async function people() {
  await team.start()
  const an = await team.join('安', 'setup')
  const [li, wang] = [await team.join('小李', (await an.call('POST', '/api/invites')).code), await team.join('小王', (await an.call('POST', '/api/invites')).code)]
  for (const one of [li, wang]) one.hostId = (await one.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  return { an, li, wang }
}
const only = (person) => ({ visibility: 'people', role: 'view', grants: [{ userId: person.user.id, role: 'view' }] })
async function shares(li, access, title = TITLE) {
  const { id } = await li.call('POST', '/api/sessions', { hostId: li.hostId, sourceId: title, title, project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access })
  await li.call('PUT', `/api/sessions/${id}/items`, { hostId: li.hostId, items: [{ id: `${title} 1`, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text: '想谈一下' }] }], currentFrom: 0 })
  return id
}
/** 小王 looks into it, and goes on with it on their own computer. */
async function visits(wang, id) {
  await wang.call('GET', `/api/sessions/${id}/items`)
  await wang.call('POST', `/api/sessions/${id}/takeover`, { hostId: wang.hostId, sourceId: `copy of ${id}` })
}
async function saysNothing(person, id, why) {
  const all = JSON.stringify(await readBy(person))
  for (const word of [TITLE, id, 'takeover', 'view', '共享给']) assert.ok(!all.includes(word), `${why}: ${word} in ${all}`)
}

test('小李 shares with 小王 alone, who reads it and takes it over: the administrator is told nothing of it, by any way; whoever may open it reads all of it, once they are an administrator', async () => {
  const { an, li, wang } = await people()
  const id = await shares(li, only(wang))
  await visits(wang, id)
  await saysNothing(an, id, 'shared with 小王 alone')
  for (const person of [li, wang]) await assert.rejects(person.call('GET', '/api/deeds'), refused('forbidden'))
  for (const person of [li, wang]) await an.call('POST', `/api/users/${person.user.id}/promote`)
  const all = [`小王 takeover ${TITLE}`, `小王 view ${TITLE}`, `小李 share ${TITLE}`]
  assert.deepEqual([await kindsOf(li, id), await kindsOf(wang, id)], [all, all])
  await saysNothing(an, id, 'nor when others are administrators')

  await li.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' })
  assert.deepEqual(await kindsOf(an, id), [`小李 share ${TITLE}`, ...all], 'for the whole team, it is for 安 as well')
  await li.call('PATCH', `/api/sessions/${id}`, only(wang))
  await saysNothing(an, id, 'and not any more')
})

const ENDS = {
  '小李 stops sharing it': ({ li }, id) => li.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' }),
  '安 deletes it': ({ an }, id) => an.call('DELETE', `/api/sessions/${id}`),
  '小王, the only one it is shared with, is removed': ({ an, wang }) => removeMember(an, wang.user.id)
}
for (const [how, ends] of Object.entries(ENDS)) {
  test(`${how}: what it was called stands nowhere in the record any more, and not one row is gone`, async () => {
    const all = await people()
    const id = await shares(all.li, how.startsWith('安') ? { visibility: 'team', role: 'view' } : only(all.wang))
    await visits(all.wang, id)
    const before = written()
    assert.equal(before.filter(({ title }) => title === TITLE).length, 3)
    await ends(all, id)
    const after = written()
    assert.deepEqual(after.slice(0, before.length), before.map((row) => ({ ...row, title: null })))
    assert.ok(after.length > before.length && !JSON.stringify(after).includes(TITLE), JSON.stringify(after))
    await saysNothing(all.an, id, how)
    if (how.startsWith('安')) assert.equal((await all.an.call('GET', '/api/log'))[0].text, '删除了 小李 的一个会话', 'that an administrator did it, the others still read')
  })
}

/** As a server up to 0.2.0-beta.5 left it: the names of what is shared no longer stand there, in the older table as well. */
async function fromBefore() {
  const { an, li, wang } = await people()
  const [ended, shared] = [await shares(li, only(wang)), await shares(li, { visibility: 'team', role: 'view' }, '修登录')]
  await visits(wang, ended)
  await wang.call('GET', `/api/sessions/${shared}/items`)
  await li.call('PATCH', `/api/sessions/${ended}`, { visibility: 'private' })
  await team.end()
  const data = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  data.prepare('INSERT OR REPLACE INTO deeds SELECT id, at, user_id, kind, session_id, ?, text FROM deeds WHERE session_id = ?').run(TITLE, ended)
  data.prepare(`INSERT INTO deeds (at, user_id, kind, session_id, session_title, text) VALUES (?, ?, 'manage', ?, ?, ?)`).run(Date.now(), an.user.id, ended, TITLE, `删除了 小李 的会话「${TITLE}」`)
  data.prepare('INSERT INTO log (at, user_id, text) VALUES (?, ?, ?)').run(Date.now() - 1_000, an.user.id, `删除了 小李 的会话「${TITLE}」`)
  data.close()
  return { an, ended, shared, before: written() }
}

test('what an older server left there is put right at the first start: all data is copied before, not a row is gone, and the next start finds nothing to do', async () => {
  const { an, ended, shared, before } = await fromBefore()
  await team.start()
  const after = written()
  assert.deepEqual(after.filter(({ id }) => id <= before.at(-1).id), before.map((row) => (row.session === shared ? row : { ...row, title: null, text: row.text.replace(`「${TITLE}」`, '') })))
  assert.ok(!JSON.stringify([after, rows('SELECT * FROM log')]).includes(TITLE))
  assert.deepEqual([copies().length, rows(`SELECT count(*) AS count FROM deeds WHERE session_title = '${TITLE}'`, copies()[0])[0].count > 0], [1, true])
  await saysNothing({ call: async (...how) => (await an.call(...how)).filter(({ sessionId }) => sessionId !== shared) }, ended, 'after the update')
  assert.equal((await an.call('GET', '/api/log')).filter(({ text }) => text === '删除了 小李 的会话').length, 2)
  await team.end()
  await team.start()
  assert.deepEqual([written(), copies().length], [after, 1])
})

test('where that copy cannot be made, the server starts all the same, nothing is changed, also not when somebody is removed, and the administrator does not read it for that; the next start does it', async () => {
  const { an, ended, shared, before } = await fromBefore()
  const inTheWay = path.join(team.folder, 'team-sessions.half-a-copy', 'is a folder')
  mkdirSync(inTheWay, { recursive: true })
  await team.start()
  assert.deepEqual(written().slice(0, before.length), before)
  await saysNothing({ call: async (...how) => (await an.call(...how)).filter(({ sessionId }) => sessionId !== shared) }, ended, 'not cleaned yet')
  const zhou = await team.join('小周', (await an.call('POST', '/api/invites')).code)
  await removeMember(an, zhou.user.id)
  assert.deepEqual([written().slice(0, before.length), copies()], [before, []], 'there is no copy yet')
  await team.end()
  rmSync(path.dirname(inTheWay), { recursive: true })
  await team.start()
  assert.deepEqual([JSON.stringify(written()).includes(TITLE), copies().length], [false, 1])
})

test('names that look like something else: a colleague who is called like the session stays in the row, and one whose name reads like such a row has no copy made at each start', async () => {
  await team.start()
  const an = await team.join('安', 'setup')
  const [li, wang] = [await team.join('甲 的会话「乙', (await an.call('POST', '/api/invites')).code), await team.join(`「${TITLE}」`, (await an.call('POST', '/api/invites')).code)]
  li.hostId = (await li.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  await li.call('PATCH', `/api/sessions/${await shares(li, only(wang))}`, { visibility: 'private' })
  await an.call('DELETE', `/api/sessions/${await shares(li, { visibility: 'team', role: 'view' }, '修登录')}`)
  const before = written()
  assert.ok(before.some(({ title, text }) => title === null && text === `共享给 「${TITLE}」（能看）`), JSON.stringify(before))
  assert.ok(before.some(({ text }) => text === '删除了 甲 的会话「乙 的一个会话'))
  for (const _ of ['one start', 'and another']) {
    await team.end()
    await team.start()
    assert.deepEqual([written(), copies()], [before, []])
  }
})

test('somebody has a message go first while its owner stops sharing the session: that is written down, and not what it was called', async () => {
  const { li, wang } = await people()
  const session = team.store.getSession(await shares(li, only(wang)))
  await li.call('PATCH', `/api/sessions/${session.id}`, { visibility: 'private' })
  team.store.noteInQueue(session, wang.user.id, '让 小王 排着的一句先进')
  assert.deepEqual(written().at(-1), { ...written().at(-1), kind: 'queue', session: session.id, title: null, text: '让 小王 排着的一句先进' })
})
