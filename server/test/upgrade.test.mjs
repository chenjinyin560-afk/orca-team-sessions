/** The server is updated on the data of the released one, taken back to that, and updated again: what becomes of the logins. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { needsOlder as needsReleased } from '../../test/released.mjs'
import { now, pass } from '../clock.mjs'
import { releasedServer } from './released-server.mjs'
import { refused, teamServer } from './team-server.mjs'

const DAY = 86_400_000
const team = teamServer({}, { started: false })
const { onReleased, update, join, invite, computer } = releasedServer(team)
/** What whoever runs the server does before the released one is started on its data; what it says. */
const stepBack = async () => (await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../step-back.mjs', import.meta.url))], { env: { DATA: team.folder } })).stdout

test('the logins that the released server made count from the day of the update: nobody is signed out then, and whoever does not use theirs is 90 days later', needsReleased, async () => {
  const people = []
  await onReleased(people, async (server) => {
    const ann = await join(server, '安', 'setup')
    const bob = await join(server, '博', await invite(ann))
    people.push(ann, bob, await computer(server, bob, '开发机'))
  })
  const [ann, bob, remote] = people
  pass(200 * DAY) // they were made long ago
  const updatedAt = now()
  await update(people)

  assert.deepEqual([(await ann.call('GET', '/api/me')).name, (await remote.call('GET', '/api/me')).name], ['安', '博'], 'nobody is signed out')
  const logins = await bob.call('GET', '/api/logins')
  assert.deepEqual(logins.map(({ kind, computer, current }) => [kind, computer, current]).sort(), [['app', null, true], ['host', '开发机', false]])
  assert.ok(logins.every(({ id, createdAt, usedAt }) => id.length >= 32 && createdAt < updatedAt - 199 * DAY && usedAt >= updatedAt), 'each counts as used on the day of the update')

  pass(89 * DAY)
  assert.equal((await bob.call('GET', '/api/logins')).length, 2, 'on day 89 all of them still work')
  pass(DAY + 1_000)
  await assert.rejects(ann.call('GET', '/api/me'), refused('signed_out', /登录已失效/))
  await assert.rejects(remote.call('GET', '/api/me'), refused('signed_out'))
  assert.deepEqual((await bob.call('GET', '/api/logins')).map(({ kind }) => kind), ['app'], 'his own was used the day before')
})

test('when the update is taken back for some days and made again, nothing fails: what the released server did to logins meanwhile holds, and those it made count from then', needsReleased, async () => {
  const people = []
  await update(people)
  const ann = await team.join('安', 'setup')
  const [bob, cat, eve, fay] = [await team.join('博', await invite(ann)), await team.join('晨', await invite(ann)), await team.join('叶', await invite(ann)), await team.join('菲', await invite(ann))]
  const [laptop, remote] = [await team.another(bob), await team.computer(bob, '开发机')]
  people.push(ann, bob, cat, eve, fay, laptop, remote)
  await team.end()

  await onReleased(people, async (server) => {
    assert.equal((await eve.call('GET', '/api/me')).name, '叶', 'whoever signed in with the newer server is still signed in')
    await laptop.call('POST', '/api/logout')
    await bob.call('DELETE', `/api/hosts/${remote.hostId}`)
    await ann.call('POST', `/api/users/${cat.user.id}/remove`, { successorId: bob.user.id })
    const again = await join(server, '叶', (await ann.call('POST', `/api/users/${eve.user.id}/relogin`)).code)
    people.push(again, await join(server, '丹', await invite(ann)), await computer(server, again, '叶的开发机'))
  })
  pass(5 * DAY)
  const updatedAt = now()
  await update(people)

  const [again, dan] = people.slice(-3)
  for (const gone of [laptop, remote, cat, eve]) await assert.rejects(gone.call('GET', '/api/me'), refused('signed_out'))
  assert.equal((await ann.call('GET', '/api/me')).name, '安')
  assert.deepEqual((await bob.call('GET', '/api/logins')).map(({ kind, current }) => [kind, current]), [['app', true]], 'what was signed out there is not listed')
  const made = await again.call('GET', '/api/logins')
  assert.deepEqual(made.map(({ kind, computer }) => [kind, computer]).sort(), [['app', null], ['host', '叶的开发机']])
  assert.ok(made.every(({ usedAt }) => usedAt >= updatedAt), 'what the released server made counts as used when the update is made again')
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const unlike = (one, other) => database.prepare(`SELECT count(*) AS rows FROM ${one} WHERE hash NOT IN (SELECT hash FROM ${other})`).get().rows
  assert.deepEqual([unlike('logins', 'tokens'), unlike('tokens', 'logins')], [0, 0], 'nothing is left of a login that is gone')
  database.close()

  pass(85 * DAY + 1_000)
  await assert.rejects(fay.call('GET', '/api/me'), refused('signed_out'), '90 days after she used hers last: making the update again gives nobody more time')
  assert.deepEqual([(await ann.call('GET', '/api/me')).name, (await dan.call('GET', '/api/me')).name], ['安', '丹'], 'those who came back then, and what was made meanwhile, have 5 more days')
})

/** A session with one sentence, as the Orca on its owner's own computer brings it, with either server. */
async function bring(owner, title, about) {
  owner.hostId ??= (await owner.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const { id } = await owner.call('POST', '/api/sessions', { hostId: owner.hostId, sourceId: title, title, project: 'web', usedAt: Date.now(), ...about })
  await owner.call('PUT', `/api/sessions/${id}/items`, { items: [{ id: title, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: title }] }], currentFrom: 0 })
  return id
}
const read = async (person, id) => (await person.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text).join()
const sharedWith = (...people) => ({ shared: true, access: { visibility: 'people', role: 'view', grants: people.map(({ user }) => ({ userId: user.id, role: 'view' })) } })

test('whoever got the sessions of someone who left can still open those that were shared when the update is taken back, and no other', needsReleased, async () => {
  const people = []
  await update(people)
  const ann = await team.join('安', 'setup')
  const [bob, cat] = [await team.join('博', await invite(ann)), await team.join('晨', await invite(ann))]
  people.push(ann, bob, cat)
  const id = await bring(cat, '晨共享的', sharedWith(ann))
  const own = await bring(cat, '晨自己的', { shared: true, access: { visibility: 'private' } })
  await ann.call('POST', `/api/users/${cat.user.id}/remove`, { successorId: bob.user.id })
  const hasOnlyShared = async () => {
    assert.equal(await read(bob, id), '晨共享的')
    await assert.rejects(read(bob, own), refused('not_found'))
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map(({ title }) => title), ['晨共享的'])
  }
  await hasOnlyShared()
  await team.end()

  // The released server knows nobody who has a session but by a row among those it was shared with: the README says to run this first.
  assert.match(await stepBack(), /留下的 1 个会话/)
  await onReleased(people, hasOnlyShared)

  await update(people)
  await hasOnlyShared()
  await ann.call('POST', `/api/users/${cat.user.id}/hand-over`, { successorId: ann.user.id })
  await assert.rejects(read(bob, id), refused('not_found'), 'what was written for the released server ends with the update: whoever had the sessions does not keep them')
})

test('what the released server let whoever took over open is closed by the update where its owner had not shared it', needsReleased, async () => {
  const people = []
  const { never, stopped, shared } = await onReleased(people, async (server) => {
    const ann = await join(server, '安', 'setup')
    const [bob, cat] = [await join(server, '博', await invite(ann)), await join(server, '晨', await invite(ann))]
    people.push(ann, bob, cat)
    await ann.call('PUT', '/api/rules', { repositories: ['git.example.com'], visibility: 'private', keepDays: 0 })
    const stored = { remote: 'git.example.com/web' }
    const ids = { never: await bring(cat, '从没共享过', stored), stopped: await bring(cat, '停止了共享', stored), shared: await bring(cat, '晨共享的', sharedWith(ann)) }
    for (const visibility of ['team', 'private']) await cat.call('PATCH', `/api/sessions/${ids.stopped}`, { visibility })
    await ann.call('POST', `/api/users/${cat.user.id}/remove`, { successorId: bob.user.id })
    assert.deepEqual([await read(bob, ids.never), await read(bob, ids.stopped)], ['从没共享过', '停止了共享'], 'there, he gets all of them')
    return ids
  })
  const [ann, bob, cat] = people
  for (const start of ['the update', 'the next start']) {
    await update(people)
    assert.deepEqual([await read(bob, shared), (await bob.call('GET', '/api/sessions')).map(({ title }) => title)], ['晨共享的', ['晨共享的']], start)
    for (const id of [never, stopped]) for (const person of [ann, bob]) await assert.rejects(read(person, id), refused('not_found'), start)
    const { sessions, unshared, keeper } = (await ann.call('GET', '/api/overview')).find(({ id }) => id === cat.user.id)
    assert.deepEqual([sessions, unshared, keeper], [3, 2, '博'], start)
    await team.end()
  }
})
