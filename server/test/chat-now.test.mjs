/** What the chat of a session's owner says that its files do not: asked for while somebody looks, told to them alone, and gone with the session. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer()
const { join } = team

test('whoever has a session on their screen hears from its owner’s Orca how long each turn was, and the words being written; nobody else does, and only its owner’s computers may tell', async () => {
  const li = await join('小李', 'setup')
  const [wang, zhou] = [await join('小王', (await li.call('POST', '/api/invites')).code), await join('小周', (await li.call('POST', '/api/invites')).code)]
  const { id: hostId } = await li.call('POST', '/api/hosts', { name: '小李的电脑', place: 'local' })
  const { id } = await li.call('POST', '/api/sessions', { hostId, sourceId: 'one', title: '订单', project: 'web', branch: 'main', commit: 'abcdef0', remote: '', version: '1', shared: true, access: { visibility: 'team', role: 'view' } })
  const at = `/api/chat-now/${id}`
  const [owner, looks, other] = [await team.listening(li, '/api/events'), await team.listening(wang, '/api/events'), await team.listening(zhou, '/api/events')]

  assert.deepEqual(await wang.call('GET', at), { turns: [], saying: null }, 'nobody has said anything yet')
  const asked = await until(() => owner.heard.find(({ data }) => data.method === 'chat-now.follow'))
  assert.deepEqual([asked.data.params.hostId, asked.data.params.sessionId, asked.data.params.sharedId], [hostId, 'one', id])
  await li.call('POST', `/api/calls/${asked.data.callId}`, { value: { kind: 'chat', turns: [{ from: 1000, to: 9000, how: 'success', more: 'x' }, { from: 'x' }], saying: { at: 1000, text: '好' } } })
  const said = () => looks.heard.filter(({ type }) => type === 'chat-now.said').map(({ data }) => data)
  await until(() => said().length === 1)
  const turns = [{ from: 1000, to: 9000, how: 'success' }]
  assert.deepEqual(said(), [{ sessionId: id, turns, saying: { at: 1000, text: '好' } }])
  await li.call('PUT', at, { hostId, saying: { at: 1000, text: '好的' } })
  await until(() => said().length === 2)
  assert.deepEqual(said()[1], { sessionId: id, saying: { at: 1000, text: '好的' } }, 'the turns are the same')
  assert.deepEqual(await wang.call('GET', at), { turns, saying: { at: 1000, text: '好的' } })
  assert.equal(other.heard.some(({ type }) => type === 'chat-now.said'), false)

  await assert.rejects(wang.call('PUT', at, { hostId, saying: { at: 1, text: '假的' } }), refused('forbidden'))
  await assert.rejects(li.call('PUT', at, { hostId: 'another', saying: null }), refused('elsewhere'))
  await li.call('PUT', `/api/sessions/${id}/access`, { visibility: 'private', role: 'view', grants: [] }).catch(() => {})
  await li.call('DELETE', `/api/sessions/${id}`)
  await assert.rejects(wang.call('GET', at), refused('not_found'))
  await assert.rejects(li.call('PUT', at, { hostId, saying: null }), refused('not_found'))
})
