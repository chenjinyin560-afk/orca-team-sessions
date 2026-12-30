/**
 * Whoever shares a session with the whole team says in the same dialog whether the agent that goes through sessions at night
 * may read it. The whole way, with a real program: what was said is there from the first moment on that the team sees the
 * session, stays when only other things are decided, and is told to its owner alone. The coordinator's decision of 12-24,
 * when what the panel says of privacy was held against the code.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computersOfOne, said, until } from './one-computer.mjs'

const all = computersOfOne()
const team = (more) => ({ visibility: 'team', role: 'view', grants: [], ...more })
const isRead = async (id, who = all.ann) => (await who.call('GET', `/api/knowledge/sessions/${id}`)).isRead
/** Which of 安's sessions could be read, and are, as her menus have it. */
const listed = async () => Object.fromEntries((await all.ann.call('GET', '/api/knowledge/reading')).sessions.map(({ id, isRead: is }) => [id, is]))

async function written(computer) {
  const id = crypto.randomUUID()
  await computer.write(id, said(id, `${id} 1`, null, '修登录', { cwd: computer.cwd }))
  return id
}

test('what is said as it is shared counts from the same moment on, and what was not said stays as it was', async (t) => {
  const a = await all.computer('at-night')
  const stop = new AbortController()
  t.after(() => stop.abort())
  const heard = { ann: [], bob: [] }
  for (const name of ['ann', 'bob']) await new Promise((resolve) => void all[name].listen('/api/events', ({ type, data }) => (type === 'connected' ? resolve() : type === 'knowledge.changed' && heard[name].push(data.about)), stop.signal))

  const kept = await written(a)
  const { sharedId } = await a.share(kept, team({ isRead: false }))
  assert.deepEqual([await isRead(sharedId), await listed()], [false, { [sharedId]: false }])
  await until(() => heard.ann.includes('reading'))
  assert.deepEqual(heard.bob, [], 'nobody else is told')
  await assert.rejects(isRead(sharedId, all.bob), ({ code }) => code === 'forbidden', 'nor when they ask')

  const patch = (access) => all.ann.call('PATCH', `/api/sessions/${sharedId}`, access)
  await patch(team({ role: 'edit' }))
  assert.equal(await isRead(sharedId), false, 'somebody only decided who may write into it')
  const bob = (await all.bob.call('GET', '/api/me')).id
  await patch({ visibility: 'people', role: 'view', grants: [{ userId: bob, role: 'view' }] })
  assert.deepEqual([await listed(), await isRead(sharedId)], [{}, false])
  await patch(team())
  assert.deepEqual(await listed(), { [sharedId]: false }, 'for the whole team again, it is still not read')
  await patch(team({ isRead: true }))
  assert.deepEqual(await listed(), { [sharedId]: true })

  const plain = await a.share(await written(a))
  assert.equal(await isRead(plain.sharedId), true, 'a program or a panel from before says nothing of it')
})

test('only a yes or a no counts', async () => {
  const a = await all.computer('at-night-odd')
  const { sharedId } = await a.share(await written(a), team({ isRead: false }))
  for (const odd of [null, 'true', 1, {}]) await all.ann.call('PATCH', `/api/sessions/${sharedId}`, team({ isRead: odd }))
  assert.equal(await isRead(sharedId), false)
})
