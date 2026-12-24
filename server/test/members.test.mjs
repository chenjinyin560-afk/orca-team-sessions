/** What the members of a team get to know of each other. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { refused, teamServer, until } from './team-server.mjs'

const run = promisify(execFile)
const team = teamServer()
const { join } = team
const invite = async (admin) => (await admin.call('POST', '/api/invites')).code
const turn = (...how) => run(process.execPath, [fileURLToPath(new URL('../switch.mjs', import.meta.url)), ...how], { env: { DATA: team.folder } })

test('every member reads who is in the team, who is an administrator and who has a computer connected, and no more; an administrator reads the rest as before', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat, dan] = [await join('博', await invite(ann)), await join('晨', await invite(ann)), await join('丹', await invite(ann))]
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '博的电脑', place: 'local' })
  await team.listening(bob, `/api/hosts/${hostId}/events`) // the Orca on his own computer
  const remote = await team.computer(cat, '晨的开发机')
  const { id } = await bob.call('POST', '/api/sessions', {
    hostId, sourceId: 'one', title: '修登录', project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access: { visibility: 'private' }
  })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [{ id: '1', kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: '一' }] }], currentFrom: 0 })
  await ann.call('POST', `/api/users/${dan.user.id}/remove`, { successorId: ann.user.id })

  const about = (person, more) => ({ id: person.user.id, name: person.user.name, ...more })
  const members = [about(bob, { isAdmin: false, online: true }), about(ann, { isAdmin: true, online: false }), about(cat, { isAdmin: false, online: false })]
  for (const reader of [cat, bob, ann]) assert.deepEqual(await reader.call('GET', '/api/users'), members, 'the same for everyone, without who has left')
  await assert.rejects(remote.call('GET', '/api/users'), refused('forbidden'), 'not for the login of a computer')
  await assert.rejects(cat.call('GET', '/api/overview'), refused('forbidden'), 'how much each has here and when they were last there is not for members')

  const there = await team.listening(remote, `/api/hosts/${remote.hostId}/events`)
  const online = async () => Object.fromEntries((await bob.call('GET', '/api/users')).map(({ name, online }) => [name, online]))
  assert.deepEqual(await online(), { 博: true, 安: false, 晨: true }, 'a computer that is reached over SSH counts, too')
  await cat.call('DELETE', `/api/hosts/${remote.hostId}`)
  await until(() => there.ended)
  assert.deepEqual(await online(), { 博: true, 安: false, 晨: false })

  const overview = await ann.call('GET', '/api/overview')
  assert.deepEqual(overview.find(({ name }) => name === '博'), about(bob, { isAdmin: false, leftAt: null, sessions: 1, working: 0, lastActive: Date.parse('2026-12-22T08:00:00.000Z'), unshared: 1, kept: 0, keptUnshared: 0, keeper: null, connected: 1 }))
  assert.deepEqual(overview.map(({ name }) => name).sort(), ['丹', '博', '安', '晨'].sort(), 'with those who left')

  await turn('off', 'safety')
  assert.deepEqual(await cat.call('GET', '/api/users'), members.map(({ id, name }) => ({ id, name })), 'with the block turned off, only the names as before')
})

test('whoever has the members on screen hears when a colleague’s only computer connects, and when it goes away, though no session changes with that', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('博', await invite(ann)), await join('晨', await invite(ann))]
  const screen = await team.listening(bob, '/api/events')
  const told = () => screen.heard.filter(({ type }) => !['connected', 'call'].includes(type)).length // not what the server asks to know that he is there
  const online = async () => (await bob.call('GET', '/api/users')).find(({ name }) => name === '晨').online
  const remote = await team.computer(cat, '晨的开发机')
  const away = new AbortController()
  /** Whether he is told of anything once this is so. */
  const hears = async (what) => {
    const before = told()
    await what()
    return until(() => told() > before, 2_000).then(() => true, () => false)
  }
  try {
    const connected = await hears(async () => {
      await new Promise((resolve) => void remote.listen(`/api/hosts/${remote.hostId}/events`, ({ type }) => type === 'connected' && resolve(), away.signal))
      assert.equal(await online(), true, 'he reads so when he asks')
    })
    const gone = await hears(async () => {
      away.abort()
      await until(async () => !(await online()))
    })
    assert.deepEqual({ connected, gone }, { connected: true, gone: true })
  } finally {
    away.abort()
  }
})
