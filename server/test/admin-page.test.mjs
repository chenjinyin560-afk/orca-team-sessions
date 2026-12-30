/**
 * The page of administrators in a browser: who gets in, and that it shows of others' sessions no more than the administrator may open.
 *
 * 安 is the administrator; 小李 and 小王 are not.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { teamServer } from './team-server.mjs'

const MINUTE = 60_000
const team = teamServer({ log: () => {} })

/** What a browser that is at the page asks. `cookie`: '' for one that is not signed in. */
const asks = (cookie, path, { method = 'GET', origin = team.address, body } = {}) => fetch(`${team.address}/admin${path}`, {
  method, headers: { ...(cookie && { cookie }), ...(method !== 'GET' && { origin, 'content-type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) })
})
const passOf = async (person) => (await person.call('POST', '/api/admin-page/pass')).pass
const enters = (it, how) => asks('', '/enter', { method: 'POST', body: { pass: it }, ...how })
const cookieOf = (answer) => answer.headers.getSetCookie()[0]?.split(';')[0] ?? ''
const signsIn = async (person) => cookieOf(await enters(await passOf(person)))
const statusOf = async (...asked) => (await asks(...asked)).status
const changes = async (cookie, path, how = {}) => {
  const { once } = await (await asks(cookie, '/once')).json()
  return asks(cookie, path, { method: 'POST', ...how, body: { once, ...how.body } })
}

async function people() {
  const an = await team.join('安', 'setup')
  const [li, wang] = [await team.join('小李', (await an.call('POST', '/api/invites')).code), await team.join('小王', (await an.call('POST', '/api/invites')).code)]
  return { an, li, wang }
}

test('only administrators get in: a member gets no pass, whoever has no cookie reads nothing of the team, and it is over at once for whoever is no administrator any more or leaves the team', async () => {
  const { an, li } = await people()
  await assert.rejects(passOf(li), { code: 'forbidden' })
  const reads = ['/api/me', '/api/overview', '/api/invites', '/api/admin-page/now', '/api/admin-page/sharing', '/api/reports/kinds', '/api/reports/versions', '/api/feishu/bot/overview']
  for (const path of reads) assert.equal(await statusOf('', path), 401, path)
  const document = await asks('', '')
  assert.equal(document.status, 200)
  assert.ok(!(await document.text()).includes('小李'), 'the page itself says nothing of the team')
  assert.match(document.headers.get('content-security-policy'), /default-src 'none'.*script-src 'self'/)

  const cookie = await signsIn(an)
  for (const path of reads) assert.equal(await statusOf(cookie, path), 200, path)
  assert.equal((await fetch(`${team.address}/api/overview`, { headers: { cookie } })).status, 401, 'the cookie is for the page alone')

  await an.call('POST', `/api/users/${li.user.id}/promote`)
  const hers = await signsIn(li)
  assert.equal(await statusOf(hers, '/api/overview'), 200)
  assert.equal((await changes(cookie, `/api/users/${li.user.id}/demote`)).status, 200)
  assert.equal(await statusOf(hers, '/api/overview'), 401)
  await an.call('POST', `/api/users/${li.user.id}/promote`)
  assert.equal(await statusOf(hers, '/api/overview'), 401, 'nor does it work again later')
  const again = await signsIn(li)
  await li.call('POST', '/api/logout')
  assert.equal(await statusOf(again, '/api/overview'), 401)
})

test('a pass works once and for a minute, its cookie for eight hours, and what changes something has to come from the page itself, once for each change', async () => {
  const { an, li } = await people()
  const first = await passOf(an)
  const answer = await enters(first)
  assert.match(answer.headers.getSetCookie()[0], /; HttpOnly; SameSite=Strict$/)
  assert.equal((await enters(first)).status, 403)
  const late = await passOf(an)
  pass(MINUTE + 1)
  assert.equal((await enters(late)).status, 403)
  assert.match((await enters(await passOf(an), { origin: 'https://team.example.com' })).headers.getSetCookie()[0], /; Secure$/)

  const cookie = cookieOf(answer)
  const promote = `/api/users/${li.user.id}/promote`
  assert.equal(await statusOf(cookie, promote, { method: 'POST', body: {} }), 403, 'without what lets it do one thing')
  assert.equal((await changes(cookie, promote, { origin: 'https://elsewhere.example.com' })).status, 403)
  assert.equal((await an.call('GET', '/api/overview')).find(({ name }) => name === '小李').isAdmin, false)
  const { once } = await (await asks(cookie, '/once')).json()
  assert.deepEqual([await statusOf(cookie, promote, { method: 'POST', body: { once } }), await statusOf(cookie, promote, { method: 'POST', body: { once } })], [200, 403])

  pass(8 * 60 * MINUTE)
  assert.equal(await statusOf(cookie, '/api/me'), 401)
})

test('of what others share, the page shows only what the administrator may open: of anything else neither what it is called, nor that there is something, also once it is shared no longer', async () => {
  const { an, li, wang } = await people()
  li.hostId = (await li.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const shares = async (title, access) => {
    const { id } = await li.call('POST', '/api/sessions', { hostId: li.hostId, sourceId: title, title, project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access })
    await li.call('PUT', `/api/sessions/${id}/items`, { hostId: li.hostId, items: [{ id: `${title} 1`, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text: '想谈一下' }] }], currentFrom: 0 })
    return id
  }
  const [forWang, forAll] = [await shares('谈薪水', { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'view' }] }), await shares('修登录', { visibility: 'team', role: 'view' })]
  const cookie = await signsIn(an)
  const shown = async () => (await (await asks(cookie, '/api/admin-page/sharing')).json()).map(({ name, did, title, to }) => [name, did, title, to])
  assert.deepEqual(await shown(), [['小李', 'shared', '修登录', '全团队（能看）']])
  for (const id of [forWang, forAll]) await li.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  assert.deepEqual(await shown(), [['小李', 'stopped', null, '']], 'that one ended which 安 could open, and what it was called is gone')
})
