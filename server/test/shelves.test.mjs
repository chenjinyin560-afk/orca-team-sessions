/** The groups that the team puts its sessions into, the same for everybody, and what each calls one for themselves; both there still when a session is shared anew. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { removeMember } from './removing.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer()
const { join } = team
const invited = async (admin, name) => join(name, (await admin.call('POST', '/api/invites')).code)
const hosts = new Map()
/** A session that its owner shares with the whole team. */
async function register(owner, title, sourceId = title, more = {}) {
  if (!hosts.has(owner)) hosts.set(owner, (await owner.call('POST', '/api/hosts', { name: `${owner.user.name}的电脑`, place: 'local' })).id)
  const hostId = hosts.get(owner)
  const { id } = await owner.call('POST', '/api/sessions', { hostId, sourceId, title, project: 'web', branch: 'main', commit: 'abcdef0', remote: 'git.example.com/team/web', version: '1', shared: true, access: { visibility: 'team', role: 'view' }, ...more })
  await owner.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [{ id: `${sourceId}-1`, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text: '帮我看看' }] }], currentFrom: 0 })
  return { id }
}
const all = async (who, query = 'shared=1&limit=50') => who.call('GET', `/api/sessions?${query}`)
const seen = async (who, query) => (await all(who, query)).map(({ title, note, shelf }) => [title, note, shelf])
const put = (who, { id }, shelf) => who.call('PUT', `/api/shelves/sessions/${id}`, { shelf })
const note = (who, { id }, words) => who.call('PUT', `/api/shelves/notes/${id}`, { note: words })

test('a session that somebody puts into a group is in it for everybody who may see it, and they hear of it; what somebody calls one, nobody else reads, its owner neither', async () => {
  const li = await join('小李', 'setup')
  const [wang, zhou] = [await invited(li, '小王'), await invited(li, '小周')]
  const [orders, pay] = [await register(li, '你好'), await register(li, '支付回调', 'pay', { access: { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'view' }] } })]
  const there = await team.listening(li, '/api/events')
  const made = await wang.call('POST', '/api/shelves', { name: ' 生产【告警】\n', session: orders.id })
  assert.deepEqual([made.name, made.by, made.canChange], ['生产【告警】', '小王', true])
  await until(() => there.heard.some(({ type }) => type === 'sessions'))
  await note(wang, orders, '告警排查')
  await put(wang, pay, made.id)
  assert.deepEqual((await seen(wang)).sort(), [['你好', '告警排查', made.id], ['支付回调', undefined, made.id]].sort())
  assert.deepEqual((await seen(li)).sort(), [['你好', undefined, made.id], ['支付回调', undefined, made.id]].sort())
  assert.deepEqual(await seen(zhou), [['你好', undefined, made.id]], 'what is not shared with somebody is not in it for them')
  assert.equal((await wang.call('GET', `/api/sessions/${orders.id}`)).note, '告警排查')
  assert.deepEqual([(await seen(wang, 'shared=1&shelved=1')).length, (await seen(zhou, 'shared=1&shelved=1')).length], [2, 1])
  assert.deepEqual([(await seen(wang, 'search=排查')).length, (await seen(wang, 'search=你好')).length, (await seen(li, 'search=排查')).length], [1, 1, 0], 'found by either')

  await put(zhou, orders, null)
  await note(wang, orders, ' ')
  assert.deepEqual((await seen(wang)).sort(), [['你好', undefined, undefined], ['支付回调', undefined, made.id]].sort())
  await assert.rejects(put(zhou, pay, null), refused('not_found'))
})

test('anybody makes groups and puts them in order; whoever made one, and an administrator, names it anew and takes it away, and the sessions in it stay', async () => {
  const li = await join('小李', 'setup')
  const [wang, zhou] = [await invited(li, '小王'), await invited(li, '小周')]
  const orders = await register(li, '订单')
  const make = (name) => wang.call('POST', '/api/shelves', { name })
  const [one, two, three] = [await make('一'), await make('二'), await make('三')]
  const names = async () => (await li.call('GET', '/api/shelves')).map(({ name }) => name)
  assert.deepEqual(await names(), ['三', '二', '一'], 'a new one stands on top')
  await zhou.call('POST', '/api/shelves/order', { ids: [one.id, three.id] })
  await wang.call('PUT', `/api/shelves/${two.id}`, { name: '两' })
  assert.deepEqual(await names(), ['一', '三', '两'])
  await assert.rejects(zhou.call('POST', '/api/shelves', { name: '一' }), refused('name_taken'))
  for (const name of ['', ' \n', 7, '长'.repeat(41)]) await assert.rejects(make(name), refused('bad_input'), String(name))
  await assert.rejects(note(wang, orders, '长'.repeat(61)), refused('bad_input'))
  assert.deepEqual((await zhou.call('GET', '/api/shelves')).map(({ by, canChange }) => [by, canChange]), Array(3).fill(['小王', false]))
  for (const how of [['PUT', { name: '我的' }], ['DELETE']]) await assert.rejects(zhou.call(how[0], `/api/shelves/${one.id}`, how[1]), refused('forbidden', /小王 建的/))
  await put(zhou, orders, one.id)
  await li.call('PUT', `/api/shelves/${three.id}`, { name: '叁' })
  await li.call('DELETE', `/api/shelves/${one.id}`)
  assert.deepEqual([await names(), await seen(wang)], [['叁', '两'], [['订单', undefined, undefined]]])
})

// Until 0.2.0-beta.47 each had groups of their own.
test('the groups that members had for themselves are the team’s after the update, with what is in them, once and for all', async () => {
  const li = await join('小李', 'setup')
  const [orders, pay] = [await register(li, '订单'), await register(li, '支付')]
  const { id: shelf } = await li.call('POST', '/api/shelves', { name: '生产' })
  const db = team.store.tables('')
  const before = () => db.run('INSERT INTO shelved SELECT ?, id, ?, ?, ? FROM sessions WHERE id = ?', li.user.id, 'x', shelf, '记一下', orders.id)
  before()
  db.run('DROP TABLE filed')
  await team.end()
  await team.start()
  const [again] = [await li.call('GET', `/api/sessions/${orders.id}`)]
  assert.deepEqual([again.shelf, again.note, (await li.call('GET', `/api/sessions/${pay.id}`)).shelf], [shelf, '记一下', undefined])
  await put(li, orders, null)
  await team.end()
  await team.start()
  assert.equal((await li.call('GET', `/api/sessions/${orders.id}`)).shelf, undefined, 'and not brought back with each start')
})

test('its owner stops sharing it and shares it anew: it is in the same group, under the same words; whom it is not shared with any more has it in none', async () => {
  const li = await join('小李', 'setup')
  const wang = await invited(li, '小王')
  const before = await register(li, '订单', 'source-1')
  const { id: shelf } = await wang.call('POST', '/api/shelves', { name: '告警', session: before.id })
  await note(wang, before, '夜里的告警')
  assert.equal((await register(li, '订单', 'rewound', { continues: before.id })).id, before.id, 'its chat was rewound, and goes on in another file')
  await li.call('DELETE', `/api/sessions/${before.id}`)
  assert.deepEqual(await seen(wang), [])
  await assert.rejects(put(wang, before, shelf), refused('not_found'))
  const after = await register(li, '订单', 'rewound')
  assert.notEqual(after.id, before.id)
  assert.deepEqual([await seen(wang), await seen(wang, 'shared=1&shelved=1'), await seen(wang, 'search=夜里')], Array(3).fill([['订单', '夜里的告警', shelf]]))
  await put(wang, after, null)
  assert.deepEqual(await seen(wang), [['订单', '夜里的告警', undefined]], 'what is changed then is about the new one')
  await removeMember(li, wang.user.id)
  assert.equal(team.store.tables('').all('SELECT * FROM shelved').length, 0)
  assert.deepEqual((await li.call('GET', '/api/shelves')).map(({ name, by, canChange }) => [name, by, canChange]), [['告警', '小王', true]], 'the group is the team’s, and stays')
})
