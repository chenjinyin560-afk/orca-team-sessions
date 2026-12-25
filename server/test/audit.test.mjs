/** What people did is written down in one list: who reads it, what it says and what it never says, and for how long it is kept. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { now, pass } from '../clock.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const DAY = 86_400_000
const HOUR = 3_600_000
const run = promisify(execFile)
const team = teamServer()
const { join } = team
const invite = async (admin) => (await admin.call('POST', '/api/invites')).code
const turn = (...how) => run(process.execPath, [fileURLToPath(new URL('../switch.mjs', import.meta.url)), ...how], { env: { DATA: team.folder } })
const item = (id, text) => ({ id, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text }] })

/** Someone shares a session from the Orca on their own computer, which then answers what the server asks it. */
async function share(owner, title, access = { visibility: 'team', role: 'edit' }) {
  owner.hostId ??= (await owner.call('POST', '/api/hosts', { name: `${owner.user.name}的电脑`, place: 'local' })).id
  owner.asked ??= (await team.listening(owner, `/api/hosts/${owner.hostId}/events`)).heard
  const { id } = await owner.call('POST', '/api/sessions', { hostId: owner.hostId, sourceId: title, title, project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access })
  await owner.call('PUT', `/api/sessions/${id}/items`, { hostId: owner.hostId, items: [item(`${title} 1`, '先跑测试')], currentFrom: 0 })
  return id
}

/** Writes into a session; the computer it is on types it. */
async function write(person, owner, id, text) {
  const sent = person.call('POST', `/api/sessions/${id}/messages`, { text })
  const { data } = await until(() => owner.asked.find((event) => event.type === 'call' && event.data.method === 'say' && event.data.params.text === text))
  await owner.call('POST', `/api/calls/${data.callId}`, { value: null })
  return sent
}

async function takeOver(person, id) {
  person.hostId ??= (await person.call('POST', '/api/hosts', { name: `${person.user.name}的电脑`, place: 'local' })).id
  await person.call('POST', `/api/sessions/${id}/takeover`, { hostId: person.hostId, sourceId: `copy of ${id}` })
}

/** This much time passes, with everyone using their login every month: one that nobody uses for 90 days is over. */
async function later(time, people) {
  for (let left = time; left > 0; left -= 30 * DAY) {
    pass(Math.min(left, 30 * DAY))
    for (const person of people) await person.call('GET', '/api/me')
  }
}

/** Without the codes by which these people came in: that they were made is written down as well. */
const withoutCodes = (deeds) => deeds.filter(({ text }) => text !== '生成了一个邀请码')
const deedsFor = async (admin, query = '') => withoutCodes(await admin.call('GET', `/api/deeds${query}`)).map(({ name, kind, title, text }) => [name, kind, title, text].filter((part) => part !== null).join(' '))

/** What stands in the data, the newest first, whoever may read it. @param {(row: { name: string, kind: string, session: string | null, title: string | null, text: string }) => any} [as] */
function writtenDown(as = ({ name, kind, title, text }) => [name, kind, title, text].filter((part) => part !== null).join(' ')) {
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const all = database.prepare('SELECT u.name, d.kind, d.session_id AS session, d.session_title AS title, d.text FROM deeds d JOIN users u ON u.id = d.user_id ORDER BY d.at DESC, d.id DESC').all()
  database.close()
  return withoutCodes(all).map(as)
}

test('whoever reads a colleague’s session, takes it over or writes into it is written down once for each: who, when and which session; what was said is not, only how much', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('小李', await invite(ann)), await join('小王', await invite(ann))]
  const before = now()
  const id = await share(bob, '修登录')
  const secret = '密码：hunter2hunter2，帮我看一下'

  await cat.call('GET', `/api/sessions/${id}/items`)
  await cat.call('GET', `/api/sessions/${id}/items`) // reading is noted once a day
  await takeOver(cat, id)
  await write(cat, bob, id, secret)
  await bob.call('GET', `/api/sessions/${id}/items`) // one's own session is not somebody else's
  await ann.call('POST', `/api/users/${cat.user.id}/promote`)

  const deeds = withoutCodes(await ann.call('GET', '/api/deeds'))
  assert.deepEqual(deeds.map(({ name, kind, sessionId, title, text }) => [name, kind, sessionId, title, text]), [
    ['安', 'manage', null, null, '把 小王 设为管理员'],
    ['小王', 'message', id, '修登录', `${secret.length} 个字`],
    ['小王', 'takeover', id, '修登录', ''],
    ['小王', 'view', id, '修登录', ''],
    ['小李', 'share', id, '修登录', '共享给 全团队（能看、能发话）']
  ], 'the newest first')
  assert.ok(deeds.every(({ at }) => at >= before && at <= now()))
  assert.deepEqual(Object.keys(deeds[0]).sort(), ['at', 'id', 'kind', 'name', 'sessionId', 'text', 'title'], 'and nothing of where anybody was')
  const all = JSON.stringify(deeds)
  for (const unsaid of ['hunter2', '帮我看一下', '先跑测试', '127.0.0.1', '::1']) assert.ok(!all.includes(unsaid), unsaid)
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const written = JSON.stringify(database.prepare('SELECT * FROM deeds').all())
  database.close()
  for (const unsaid of ['hunter2', '帮我看一下', '127.0.0.1']) assert.ok(!written.includes(unsaid), `not in the data file either: ${unsaid}`)

  assert.deepEqual(withoutCodes(await ann.call('GET', '/api/log')), [{ at: deeds[0].at, name: '安', text: '把 小王 设为管理员' }], 'what administrators did reads as it always has')
  assert.deepEqual(team.store.visitsOf(id).map(({ name, kind, at }) => [name, kind, at]), deeds.slice(1, -1).map(({ name, kind, at }) => [name, kind, at]), 'and so does who came to a session, for its owner: that he shared it is not among that')
})

test('only an administrator reads all that people did: no other member, no computer’s login, and nobody without one', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('小李', await invite(ann))
  const remote = await team.computer(ann, '开发机')
  await assert.rejects(bob.call('GET', '/api/deeds'), refused('forbidden', /只有管理员/))
  await assert.rejects(remote.call('GET', '/api/deeds'), refused('forbidden'), 'not for the login of a computer, though it is an administrator’s')
  await assert.rejects(team.guest().call('GET', '/api/deeds'), refused('signed_out'))
  await assert.rejects(bob.call('GET', '/api/log'), refused('forbidden'))
})

test('its owner sees who took a session over, and when they did last, however many messages came since: one entry for each person and what they did', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat, dan] = [await join('小李', await invite(ann)), await join('小王', await invite(ann)), await join('丹', await invite(ann))]
  const id = await share(bob, '修登录')
  await takeOver(cat, id)
  pass(HOUR)
  await takeOver(cat, id)
  const last = now()
  pass(HOUR)
  for (let times = 1; times <= 31; times++) await write(dan, bob, id, `第 ${times} 条`)
  const visits = team.store.visitsOf(id)
  assert.deepEqual(visits.map(({ name, kind }) => [name, kind]), [['丹', 'message'], ['小王', 'takeover']])
  assert.ok(Math.abs(visits[1].at - last) < 60_000, 'the last time, not the first')
  assert.equal((await ann.call('GET', '/api/deeds')).filter(({ kind }) => kind === 'message').length, 31, 'the list for administrators has every one of them')
})

test('when a session is deleted, it stays written down who read it and who took it over, and not what it was called; nobody reads that any more', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('小李', await invite(ann)), await join('小王', await invite(ann))]
  const [stopped, deleted] = [await share(bob, '修登录'), await share(bob, '修支付')]
  for (const id of [stopped, deleted]) {
    await cat.call('GET', `/api/sessions/${id}/items`)
    await takeOver(cat, id)
  }
  await bob.call('PATCH', `/api/sessions/${stopped}`, { visibility: 'private' }) // not shared any more: it is gone from the server
  await ann.call('DELETE', `/api/sessions/${deleted}`)
  await assert.rejects(cat.call('GET', `/api/sessions/${stopped}`), refused('not_found'))

  const ended = '停止共享，从服务器删除，之前是 全团队（能看、能发话）'
  assert.deepEqual(await deedsFor(ann), ['安 manage 删除了 小李 的一个会话'])
  assert.deepEqual(writtenDown().slice(0, -2), [`安 share ${ended}`, '安 manage 删除了 小李 的一个会话', `小李 share ${ended}`, '小王 takeover ', '小王 view ', '小王 takeover ', '小王 view '])
  assert.deepEqual(writtenDown(({ session }) => session), [deleted, null, stopped, deleted, deleted, stopped, stopped, deleted, stopped], 'which session it was is still told apart')
  const again = await share(bob, '修登录')
  assert.deepEqual(team.store.visitsOf(again), [], 'shared anew, it is a session that nobody came to yet')
})

/** Of each time that somebody shared a session, or that this changed or ended: who, which one, and what was so from then on. The first comes first. */
const sharing = () => writtenDown(({ name, kind, title, text }) => kind === 'share' && `${name} ${title} ${text}`).filter(Boolean).reverse()

test('since when a session was shared, with whom and what they may do there, and when that ended, is written down once for each change', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat, dan] = [await join('小李', await invite(ann)), await join('小王', await invite(ann)), await join('丹', await invite(ann))]
  await assert.rejects(share(bob, '自己留着的', { visibility: 'private' }), refused('for_nobody'))
  assert.deepEqual(sharing(), [], 'it is shared with nobody')

  // As it goes from the panel: the server asks his computer for the session, which hands in all of it.
  const access = { visibility: 'team', role: 'view', grants: [] }
  const isShared = bob.call('POST', `/api/hosts/${bob.hostId}/call`, { method: 'share', params: { sessionId: 'one', access } })
  const { data: { callId } } = await until(() => bob.asked.find(({ type, data }) => type === 'call' && data.method === 'share'))
  await bob.call('POST', `/api/calls/${callId}/share`, { title: '修登录', project: 'web', state: 'idle', items: [item('1', '先跑测试')], currentFrom: 0 })
  const { value: { sharedId: id } } = await isShared
  const set = (wanted, one = id) => bob.call('PATCH', `/api/sessions/${one}`, wanted)
  const some = { visibility: 'people', role: 'view', grants: [{ userId: cat.user.id, role: 'edit' }, { userId: dan.user.id, role: 'view' }] }
  for (const wanted of [some, some, { ...some, role: 'edit' }]) await set(wanted) // the last two change nothing: `role` is for the whole team
  const both = '丹（能看）、小王（能看、能发话）'
  const [first, second] = ['共享给 全团队（能看）', `共享给 ${both}，之前是 全团队（能看）`]
  assert.deepEqual(sharing(), [`小李 修登录 ${first}`, `小李 修登录 ${second}`])
  await set({ visibility: 'private' })
  const expected = [`小李 null ${first}`, `小李 null ${second}`, `小李 null 停止共享，从服务器删除，之前是 ${both}`]
  assert.deepEqual(sharing(), expected, 'and not any more what it was called')

  // Another one is deleted by an administrator.
  await ann.call('DELETE', `/api/sessions/${await share(bob, '修支付')}`)
  const all = '全团队（能看、能发话）'
  assert.deepEqual(sharing().slice(expected.length), [`小李 null 共享给 ${all}`, `安 null 停止共享，从服务器删除，之前是 ${all}`])
  assert.ok((await ann.call('GET', '/api/log')).every(({ text }) => !text.includes('共享给')), 'it is not among what administrators did')
  await assert.rejects(bob.call('GET', '/api/deeds'), refused('forbidden'))
})

test('nothing is shared without that being written down: when that fails, nobody can open the session', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('小李', await invite(ann))
  const cat = await join('小王', await invite(ann))
  const id = await share(bob, '修登录', { visibility: 'people', grants: [{ userId: cat.user.id, role: 'view' }] })
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  database.exec(`CREATE TRIGGER no_room BEFORE INSERT ON deeds BEGIN SELECT RAISE(ABORT, 'no room'); END`)
  database.close()
  await assert.rejects(bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' }), { status: 500 })
  assert.equal((await bob.call('GET', `/api/sessions/${id}`)).visibility, 'people')
  await assert.rejects(ann.call('GET', `/api/sessions/${id}`), refused('not_found'))
})

test('what people did is kept for 180 days, and nothing that is written down can be changed', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('小李', await invite(ann)), await join('小王', await invite(ann))]
  const id = await share(bob, '修登录')
  await cat.call('GET', `/api/sessions/${id}/items`)
  await ann.call('POST', `/api/users/${cat.user.id}/promote`)
  await later(100 * DAY, [ann, bob, cat])
  await cat.call('GET', `/api/sessions/${id}/items`)
  assert.deepEqual(await deedsFor(ann), ['小王 view 修登录 ', '安 manage 把 小王 设为管理员', '小王 view 修登录 ', '小李 share 修登录 共享给 全团队（能看、能发话）'])

  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  assert.throws(() => database.prepare(`UPDATE deeds SET text = '没有的事'`).run(), /not changed/)
  database.close()

  await later(80 * DAY - 2 * HOUR, [ann, bob, cat])
  assert.equal((await deedsFor(ann)).length, 4, 'a day short of 180, all of it is there')
  pass(3 * HOUR)
  assert.deepEqual(await deedsFor(ann), ['小王 view 修登录 '], 'what is older is gone')
  assert.deepEqual(await ann.call('GET', '/api/log'), [])
  assert.deepEqual(team.store.visitsOf(id).length, 1)
})

test('a long list is read in parts, each from where the one before ended', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('小李', await invite(ann))
  for (let times = 0; times < 4; times++) await ann.call('POST', `/api/users/${bob.user.id}/relogin`) // his invitation is one more
  const first = await ann.call('GET', '/api/deeds?limit=2')
  const second = await ann.call('GET', `/api/deeds?limit=2&before=${first.at(-1).id}`)
  const rest = await ann.call('GET', `/api/deeds?before=${second.at(-1).id}`)
  assert.deepEqual([first.length, second.length, rest.length], [2, 2, 1])
  assert.equal(new Set([...first, ...second, ...rest].map(({ id }) => id)).size, 5, 'none of them twice, and none left out')
})

test('with the block turned off, nobody reads the list, and what people do is written down all the same', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('小李', await invite(ann)), await join('小王', await invite(ann))]
  const id = await share(bob, '修登录')
  await turn('off', 'safety')
  await assert.rejects(ann.call('GET', '/api/deeds'), refused('no_route'))
  await cat.call('GET', `/api/sessions/${id}/items`)
  assert.deepEqual(team.store.visitsOf(id).map(({ name, kind }) => [name, kind]), [['小王', 'view']])
  await turn('on', 'safety')
  assert.deepEqual(await deedsFor(ann), ['小王 view 修登录 ', '小李 share 修登录 共享给 全团队（能看、能发话）'])
})
