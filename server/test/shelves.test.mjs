/** Groups of their own that somebody puts the team's sessions into, and what they call one: for them alone, and there still when a session is shared anew. */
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

test('whoever puts a session into a group of theirs, or calls it something, reads that in every list, and nobody else does, its owner neither', async () => {
  const li = await join('小李', 'setup')
  const wang = await invited(li, '小王')
  const [orders, pay] = [await register(li, '你好'), await register(li, '支付回调')]
  const there = await team.listening(wang, '/api/events')
  const made = await wang.call('POST', '/api/shelves', { name: ' 生产【告警】\n', session: orders.id })
  assert.equal(made.name, '生产【告警】')
  await note(wang, orders, '告警排查')
  await until(() => there.heard.filter(({ type }) => type === 'sessions').length > 1)
  assert.deepEqual((await seen(wang)).sort(), [['你好', '告警排查', made.id], ['支付回调', undefined, undefined]].sort())
  assert.deepEqual([(await seen(li)).flat().filter(Boolean).sort(), await li.call('GET', '/api/shelves')], [['你好', '支付回调'].sort(), []])
  assert.equal((await wang.call('GET', `/api/sessions/${orders.id}`)).note, '告警排查')
  assert.deepEqual([(await seen(wang, 'shared=1&shelved=1')).length, (await seen(li, 'shared=1&shelved=1')).length], [1, 0])
  assert.deepEqual([(await seen(wang, 'search=排查')).length, (await seen(wang, 'search=你好')).length, (await seen(li, 'search=排查')).length], [1, 1, 0], 'found by either')

  await put(wang, pay, made.id)
  await put(wang, orders, null)
  await note(wang, orders, ' ')
  assert.deepEqual((await seen(wang)).sort(), [['你好', undefined, undefined], ['支付回调', undefined, made.id]].sort())
})

test('groups are named, put in another order and taken away by whoever has them; the sessions in one stay', async () => {
  const li = await join('小李', 'setup')
  const wang = await invited(li, '小王')
  const orders = await register(li, '订单')
  const make = (name) => wang.call('POST', '/api/shelves', { name })
  const [one, two, three] = [await make('一'), await make('二'), await make('三')]
  const names = async () => (await wang.call('GET', '/api/shelves')).map(({ name }) => name)
  assert.deepEqual(await names(), ['三', '二', '一'], 'a new one stands on top')
  await wang.call('POST', '/api/shelves/order', { ids: [one.id, three.id] })
  await wang.call('PUT', `/api/shelves/${two.id}`, { name: '两' })
  assert.deepEqual(await names(), ['一', '三', '两'])
  await assert.rejects(make('一'), refused('name_taken'))
  for (const name of ['', ' \n', 7, '长'.repeat(41)]) await assert.rejects(make(name), refused('bad_input'), String(name))
  await assert.rejects(note(wang, orders, '长'.repeat(61)), refused('bad_input'))
  await assert.rejects(li.call('PUT', `/api/shelves/${one.id}`, { name: '我的' }), refused('not_found'))
  await assert.rejects(put(li, orders, one.id), refused('not_found'))
  await put(wang, orders, one.id)
  await wang.call('DELETE', `/api/shelves/${one.id}`)
  assert.deepEqual([await names(), await seen(wang)], [['三', '两'], [['订单', undefined, undefined]]])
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
  assert.equal(team.store.tables('').all('SELECT * FROM shelved').length + team.store.tables('').all('SELECT * FROM shelves').length, 0)
})
