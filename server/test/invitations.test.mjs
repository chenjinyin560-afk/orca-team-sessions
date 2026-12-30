/**
 * An invitation lets in all who are to come, until it is over or called off; who came in by it, and what becomes of it when
 * whoever made it leaves. And that an administrator is a member like the others again. What the owner said on 12-24: ten
 * colleagues took ten invitations, somebody new was turned away because somebody else had been removed, and nobody who was
 * made an administrator could be anything else again.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { refused, teamServer, until } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const team = teamServer()
const { join } = team
const invite = (admin) => admin.call('POST', '/api/invites', { many: true })
const named = async (admin, name) => join(name, (await invite(admin)).code)
const promote = (admin, who) => admin.call('POST', `/api/users/${who.user.id}/promote`)
const demote = (admin, who) => admin.call('POST', `/api/users/${who.user.id}/demote`)
const remove = (admin, who, how) => removeMember(admin, who.user.id, how)
const relogin = async (admin, who) => (await admin.call('POST', `/api/users/${who.user.id}/relogin`)).code
const listed = async (admin) => (await admin.call('GET', '/api/invites')).map(({ by, joined }) => [by.name, ...joined.map(({ name }) => name)])
const logOf = async (admin) => (await admin.call('GET', '/api/log')).map(({ name, text }) => `${name} ${text}`)
const database = (work) => {
  const opened = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  try {
    return work(opened)
  } finally {
    opened.close()
  }
}

test('one invitation lets in all who have it, each as somebody of their own, also at the same moment; administrators read who came in by it, and by whom it was made', async () => {
  const ann = await join('安', 'setup')
  const { id, code } = await invite(ann)
  const [bob, cat] = await Promise.all([join('博', code), join('晨', code)])
  const dan = await join('丹', code)
  assert.equal(new Set([ann, bob, cat, dan].map(({ user }) => user.id)).size, 4)
  await assert.rejects(join('博', code), refused('name_taken'))
  const [one, ...more] = await ann.call('GET', '/api/invites')
  assert.deepEqual([one.id, one.by, one.joined.map(({ name }) => name).sort(), more], [id, { id: ann.user.id, name: '安' }, ['博', '晨', '丹'].sort(), []])
  assert.equal(one.until - one.at, 7 * 86_400_000)
  assert.ok(!JSON.stringify(one).includes(code), 'what lets people in is told once, to whoever made it')
  for (const ask of [() => bob.call('GET', '/api/invites'), () => bob.call('DELETE', `/api/invites/${id}`), () => invite(bob)]) await assert.rejects(ask(), refused('forbidden'))
})

test('a plugin from before asks for one: it works once, as is said there, and is listed nowhere', async () => {
  const ann = await join('安', 'setup')
  const made = await ann.call('POST', '/api/invites', { self: false })
  assert.equal('id' in made, false)
  await join('博', made.code)
  await assert.rejects(join('晨', made.code), refused('bad_code'))
  assert.deepEqual(await listed(ann), [])
})

test('one that is called off lets nobody in, whoever made it, and those who are in stay; what is called off already stays so', async () => {
  const ann = await join('安', 'setup')
  const [first, second] = [await invite(ann), await invite(ann)]
  const bob = await join('博', first.code)
  await promote(ann, bob)
  assert.deepEqual(await listed(bob), [['安'], ['安', '博']], 'the newest first')
  for (let times = 0; times < 2; times++) await bob.call('DELETE', `/api/invites/${first.id}`)
  await assert.rejects(join('晨', first.code), refused('bad_code', /过期、作废了。请发码给你的管理员再生成一个$/))
  assert.deepEqual([await listed(ann), (await bob.call('GET', '/api/me')).name], [[['安']], '博'])
  assert.deepEqual((await logOf(ann)).filter((line) => line.includes('作废')), ['博 作废了 安 发的邀请码'], 'once')
  await ann.call('DELETE', `/api/invites/${second.id}`)
  assert.equal((await logOf(ann))[0], '安 作废了自己发的邀请码')
  assert.deepEqual(await listed(ann), [])
})

test('after a week it is over and not listed; what is for oneself or for signing in again is not listed either, and works once', async () => {
  const ann = await join('安', 'setup')
  const bob = await named(ann, '博')
  const codes = [(await bob.call('POST', '/api/invites', { self: true })).code, await relogin(ann, bob)]
  assert.equal((await ann.call('GET', '/api/invites')).length, 1)
  for (const code of codes) {
    assert.equal((await join('', code)).user.id, bob.user.id)
    await assert.rejects(join('', code), refused('bad_code'))
  }
  const { code } = await invite(ann)
  database((db) => db.exec('UPDATE invitations SET expires_at = 1'))
  assert.deepEqual(await listed(ann), [])
  await assert.rejects(join('晨', code), refused('bad_code'))
})

test('somebody who is removed takes along what they made, unless it is to go on, and nothing of anybody else’s: whoever is on the way comes in', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat, dan] = [await named(ann, '博'), await named(ann, '晨'), await named(ann, '丹')]
  for (const { id } of await ann.call('GET', '/api/invites')) await ann.call('DELETE', `/api/invites/${id}`)
  for (const one of [bob, cat]) await promote(ann, one)
  const [anns, bobs, cats] = [await invite(ann), await invite(bob), await invite(cat)]
  const [byAnn, byBob] = [await relogin(ann, dan), await relogin(bob, ann)]

  await remove(ann, bob)
  await assert.rejects(join('新一', bobs.code), refused('bad_code'))
  await assert.rejects(join('', byBob), refused('bad_code'), 'nor does he sign in as an administrator by what he made for her')
  await remove(ann, cat, { keepsInvitations: true })
  await join('新二', cats.code)
  await join('新三', anns.code)
  assert.deepEqual(await listed(ann), [['晨', '新二'], ['安', '新三']])
  assert.equal((await join('', byAnn)).user.id, dan.user.id)
})

test('the one that somebody who is removed came in by goes with them, whoever made it, unless it is to go on: they have it still', async () => {
  const ann = await join('安', 'setup')
  const bob = await named(ann, '博')
  await promote(ann, bob)
  const [first, second, third] = [await invite(bob), await invite(bob), await invite(ann)]
  const [cat, dan, eve] = [await join('晨', first.code), await join('丹', second.code), await join('叶', second.code)]
  const heard = (await team.listening(bob, '/api/events')).heard

  await remove(ann, cat)
  await assert.rejects(join('换了名字', first.code), refused('bad_code'))
  assert.deepEqual((await logOf(ann)).slice(0, 2).sort(), ['安 作废了 博 发的邀请码，晨 是用它进来的', '安 移除了 晨'].sort())
  await until(() => heard.some(({ type, data }) => type === 'notice' && data.text === '管理员 安 作废了你发的一个邀请码，晨 是用它进来的。还没进来的人，要重新给一个'))
  await remove(ann, dan, { keepsWayIn: true })
  await join('新一', second.code)
  await join('新二', third.code)
  assert.equal((await eve.call('GET', '/api/me')).name, '叶', 'who came in by the same stays')
})

test('an invitation of a server from before lets in one, is not listed, and is void only with an administrator, as nobody knows who made it', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await named(ann, '博'), await named(ann, '晨')]
  await promote(ann, cat)
  const older = (code) => database((db) => db.prepare('INSERT INTO codes VALUES (?, ?, NULL, ?)').run(createHash('sha256').update(code).digest('hex'), 'invite', Date.now() + 86_400_000))
  for (const code of ['older-one', 'older-two']) older(code)
  assert.equal((await listed(ann)).length, 2)
  await remove(ann, bob)
  await join('丹', 'older-one')
  await assert.rejects(join('叶', 'older-one'), refused('bad_code'))
  await remove(ann, cat)
  await assert.rejects(join('叶', 'older-two'), refused('bad_code'))
})

test('who is no administrator any more is refused at once what only those do, is told, and stays in the team; nothing that they made for others to sign in with works', async () => {
  const ann = await join('安', 'setup')
  const bob = await named(ann, '博')
  await promote(ann, bob)
  const [theirs, forAnn] = [await invite(bob), await relogin(bob, ann)]
  const there = await team.listening(bob, '/api/events')
  await demote(ann, bob)
  await until(() => there.heard.filter(({ type }) => type === 'connected').length === 2) // their Orca comes back, and asks who it is
  assert.ok(there.heard.some(({ type, data }) => type === 'notice' && data.text === '管理员 安 取消了你的管理员身份'))
  assert.equal((await bob.call('GET', '/api/me')).isAdmin, false)
  for (const [method, where] of [['GET', '/api/overview'], ['GET', '/api/log'], ['GET', '/api/invites'], ['GET', '/api/settings/pages'], ['POST', '/api/invites'], ['POST', `/api/users/${ann.user.id}/demote`], ['POST', `/api/users/${ann.user.id}/remove`], ['DELETE', `/api/invites/${theirs.id}`]]) {
    await assert.rejects(bob.call(method, where), refused('forbidden'), `${method} ${where}`)
  }
  await assert.rejects(join('', forAnn), refused('bad_code'))
  await join('晨', theirs.code)
  assert.deepEqual([(await logOf(ann))[0], await listed(ann)], ['安 取消了 博 的管理员身份', [['博', '晨'], ['安', '博']]], 'whom they invited still comes in, and an administrator can end that')
  await demote(ann, bob) // so it is already
  assert.equal((await logOf(ann)).filter((line) => line.includes('取消了')).length, 1)
  await remove(ann, bob)
  await assert.rejects(join('丹', theirs.code), refused('bad_code'), 'when they leave, theirs goes though they were none any more')
})

test('somebody always looks after the team: the only administrator stays one, and can be none once there is another', async () => {
  const ann = await join('安', 'setup')
  const bob = await named(ann, '博')
  await assert.rejects(demote(ann, ann), refused('last_admin', /^你是唯一的管理员，.*先把另一位同事设为管理员$/))
  assert.equal((await ann.call('GET', '/api/me')).isAdmin, true)
  await promote(ann, bob)
  await demote(ann, ann)
  assert.deepEqual([(await ann.call('GET', '/api/me')).isAdmin, (await logOf(bob))[0]], [false, '安 不再当管理员'])
  await assert.rejects(demote(bob, bob), refused('last_admin'))
  await remove(bob, ann)
  await assert.rejects(demote(bob, ann), refused('bad_input'), 'who has left is none anyway')
})
