/** 待办 of somebody a session was shared with: who has it there, how often, and until when. What it is called stands in it, so it is only for whoever may open that session. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { teamServer, until } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const team = teamServer({ log: console.error })
const IN_THEIRS = '把「修登录」共享给你'

/** 小李, an administrator, with a session that nobody else may open yet, and two colleagues. */
async function three() {
  const li = await team.join('小李', 'setup')
  const code = async () => (await li.call('POST', '/api/invites')).code
  const [wang, zhou] = [await team.join('小王', await code()), await team.join('小周', await code())]
  const { id: hostId } = await li.call('POST', '/api/hosts', { name: '小李的电脑', place: 'local' })
  /** As 小李 presses it in 共享: with whom, and what each may do. */
  const shares = async (...with_) => {
    const access = { visibility: 'people', role: 'view', grants: with_.map(([person, role = 'view']) => ({ userId: person.user.id, role })) }
    const { id } = await li.call('POST', '/api/sessions', { hostId, sourceId: 'claude-1', title: '修登录', project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access })
    await li.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [{ id: '1', kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text: '一' }] }], currentFrom: 0 })
    return id
  }
  const waits = async (person) => (await person.call('GET', '/api/session-circle/inbox')).map(({ by, text }) => `${by.name} ${text}`)
  return { li, wang, zhou, shares, waits }
}

test('小李 shares a session with 小王: that is in the 待办 of 小王 and of nobody else, and Orca says it once, however often 小李 changes what 小王 may do', async () => {
  const { li, wang, zhou, shares, waits } = await three()
  const { heard } = await team.listening(wang, '/api/events')
  const said = () => heard.filter(({ type }) => type === 'notice').map(({ data }) => data.text)
  const id = await shares([wang])
  await until(() => said().length > 0)
  assert.deepEqual([await waits(wang), await waits(zhou), await waits(li)], [[`小李 ${IN_THEIRS}`], [], []])
  for (const role of ['edit', 'view']) await li.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role }] })
  // What was told before this is there by now.
  await li.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', role: 'view', grants: [wang, zhou].map(({ user }) => ({ userId: user.id, role: 'view' })) })
  await until(async () => (await waits(zhou)).length === 1)
  assert.deepEqual([said(), await waits(wang)], [[`小李 ${IN_THEIRS}`], [`小李 ${IN_THEIRS}`]])
})

test('小王 opens it: it is no news any more, and goes from their 待办; it stays in that of 小周, who has not', async () => {
  const { wang, zhou, shares, waits } = await three()
  const id = await shares([wang], [zhou])
  await wang.call('GET', `/api/sessions/${id}/items`)
  assert.deepEqual([await waits(wang), await waits(zhou)], [[], [`小李 ${IN_THEIRS}`]])
})

test('小李 takes 小王 out again before they have looked at it, or stops sharing it at all: what it is called is not in their 待办 any more', async () => {
  const { li, wang, zhou, shares, waits } = await three()
  const id = await shares([wang], [zhou])
  await li.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', role: 'view', grants: [{ userId: zhou.user.id, role: 'view' }] })
  assert.deepEqual([await waits(wang), await waits(zhou)], [[], [`小李 ${IN_THEIRS}`]])
  await li.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  assert.deepEqual(await waits(zhou), [])
})

test('小王 is removed before they have looked at it, and comes back soon after: it is not shared with them any more, and nothing in their 待办 says what it is called', async () => {
  const { li, wang, shares, waits } = await three()
  await shares([wang])
  await removeMember(li, wang.user.id)
  const back = await team.join('', (await li.call('POST', `/api/users/${wang.user.id}/relogin`)).code)
  assert.deepEqual([(await back.call('GET', '/api/sessions')).length, await waits(back)], [0, []])
})
