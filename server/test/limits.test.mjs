/** How much the server takes of one session, of one person, and of one person at the same time. */
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { test } from 'node:test'
import { LIMITS } from '../limits.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const KB = 1024
/** Small ones, for tests: a session of 20 KB, 50 KB for each person, and two requests of more than 5 KB at once. */
const team = teamServer({ limits: { sessionBytes: 20 * KB, personBytes: 50 * KB, uploadsAtOnce: 2, largeRequestBytes: 5 * KB } })
const { join } = team
const invite = async (admin) => (await admin.call('POST', '/api/invites')).code
/** Something that was said, of about this size as it is stored. */
const said = (id, bytes) => ({ id, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: `${id} ${'字'.repeat(Math.floor(bytes / 3))}` }] })

async function register(owner, title) {
  owner.hostId ??= (await owner.call('POST', '/api/hosts', { name: `${owner.user.name}的电脑`, place: 'local' })).id
  return (await owner.call('POST', '/api/sessions', { hostId: owner.hostId, sourceId: title, title, project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access: { visibility: 'team', role: 'view' } })).id
}
const bring = (owner, id, ...items) => owner.call('PUT', `/api/sessions/${id}/items`, { hostId: owner.hostId, items, currentFrom: 0 })
const add = (owner, id, item, after) => owner.call('POST', `/api/sessions/${id}/items`, { hostId: owner.hostId, changes: [{ item, after, reset: false }] })
const idsOf = async (reader, id) => (await reader.call('GET', `/api/sessions/${id}/items`)).map((item) => item.id)
const titles = async (reader) => (await reader.call('GET', '/api/sessions')).map(({ title }) => title).sort()

test('the numbers that a server starts with are in one place', () => {
  assert.deepEqual(LIMITS, { sessionBytes: 128 * KB * KB, personBytes: 5 * KB * KB * KB, uploadsAtOnce: 2, largeRequestBytes: KB * KB })
})

test('a session that is more than the server keeps of one is not stored, whether it comes at once or grows to that; its owner hears why, once, and the other sessions go on', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('小李', await invite(ann))
  const toBob = (await team.listening(bob, '/api/events')).heard
  const notices = () => toBob.filter(({ type }) => type === 'notice').map(({ data }) => data.text)

  const [large, growing, other] = [await register(bob, '太大的'), await register(bob, '越说越多'), await register(bob, '别的会话')]
  await assert.rejects(bring(bob, large, said('l1', 12 * KB), said('l2', 12 * KB)), refused('too_large', /^这个会话太大了：服务器上一个会话最多存 /))
  assert.deepEqual(await titles(ann), [], 'nothing of it is there')

  await bring(bob, growing, said('g1', 12 * KB))
  const tooMuch = refused('too_large', /^这个会话太大了/)
  await assert.rejects(add(bob, growing, said('g2', 12 * KB), 'g1'), tooMuch)
  await assert.rejects(add(bob, growing, said('g2', 12 * KB), 'g1'), tooMuch, 'its computer tries again')
  assert.deepEqual(await idsOf(ann, growing), ['g1'], 'what was there stays')
  await until(() => notices().length > 0)
  assert.deepEqual(notices(), ['「越说越多」新说的内容没有存到团队服务器，同事看到的停在之前：这个会话太大了：服务器上一个会话最多存 20 KB'], 'said once, with the number of this server')

  await bring(bob, other, said('o1', 12 * KB))
  await add(bob, other, said('o2', 2 * KB), 'o1')
  await add(bob, growing, said('g3', 2 * KB), 'g1')
  assert.deepEqual([await idsOf(ann, other), await idsOf(ann, growing)], [['o1', 'o2'], ['g1', 'g3']], 'what fits is taken, in this session and in the others')
})

test('all sessions of one person together have a limit, too; what is deleted makes room, and nobody else is held up', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('小李', await invite(ann))
  const [one, two, three] = [await register(bob, '一'), await register(bob, '二'), await register(bob, '三')]
  await bring(bob, one, said('a', 18 * KB))
  await bring(bob, two, said('b', 18 * KB))
  const full = refused('too_large', /^你存在团队服务器上的会话加起来超过了 .*腾出地方以后就能存$/)
  await assert.rejects(bring(bob, three, said('c', 18 * KB)), full)
  await bring(bob, three, said('c', 10 * KB))
  await assert.rejects(add(bob, three, said('d', 6 * KB), 'c'), full, 'growing counts as well')
  assert.deepEqual(await idsOf(ann, three), ['c'])

  const hers = await register(ann, '安的')
  await bring(ann, hers, said('e', 18 * KB))
  assert.deepEqual(await titles(ann), ['一', '三', '二', '安的'])

  await bob.call('DELETE', `/api/sessions/${one}`)
  await add(bob, three, said('d', 6 * KB), 'c')
  assert.deepEqual(await idsOf(ann, three), ['c', 'd'])
  await bring(bob, two, said('b', 2 * KB))
  await add(bob, three, said('f', 2 * KB), 'd')
  assert.deepEqual(await idsOf(ann, three), ['c', 'd', 'f'], 'a session that is brought anew counts as what it is now')
})

/** A request that stops before its last byte, like a long upload on its way. `finish` sends that, and gives the answer. */
function begun(person, method, where, body) {
  const data = Buffer.from(JSON.stringify(body))
  const sending = request(person.server + where, { method, headers: { authorization: `Bearer ${person.token}`, 'content-type': 'application/json', 'content-length': data.length } })
  const answer = new Promise((resolve, reject) => {
    sending.on('error', reject).on('response', (response) => {
      let text = ''
      response.setEncoding('utf8').on('data', (part) => (text += part)).on('end', () => resolve({ status: response.statusCode, ...JSON.parse(text) }))
    })
  })
  sending.write(data.subarray(0, -1))
  return { finish: () => (sending.end(data.subarray(-1)), answer) }
}

test('of one person, the server takes in two large requests at the same time: a third is told to wait, small ones and other people are not, and when one is done the next is taken', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('小李', await invite(ann))
  const ids = [await register(bob, '一'), await register(bob, '二'), await register(bob, '三')]
  const whole = (id) => ['PUT', `/api/sessions/${id}/items`, { hostId: bob.hostId, items: [said(`in ${id}`, 8 * KB)], currentFrom: 0 }]
  const [first, second] = [begun(bob, ...whole(ids[0])), begun(bob, ...whole(ids[1]))]

  const third = () => bob.call(...whole(ids[2])).then(() => 'taken', ({ status, code, message }) => `${status} ${code} ${message}`)
  await until(async () => (await third()).startsWith('429'))
  assert.equal(await third(), '429 too_many 你同时在上传的会话太多了，服务器一次最多收同一个人的 2 个。等前面的传完再试；自动存的会话会自己再试')
  await bob.call('PUT', `/api/sessions/${ids[2]}/items`, { hostId: bob.hostId, items: [said('small', KB)], currentFrom: 0 })
  const hers = await register(ann, '安的')
  await bring(ann, hers, said('e', 8 * KB))

  assert.deepEqual([(await first.finish()).status, await third()], [200, 'taken'], 'with one of the two done, there is room for the third')
  assert.equal((await second.finish()).status, 200)
  assert.deepEqual(await Promise.all(ids.map((id) => idsOf(ann, id))), ids.map((id) => [`in ${id}`]))

  // A request that is refused, for its size or for anything else, makes room as well.
  for (let times = 0; times < 3; times++) await assert.rejects(bob.call('PUT', `/api/sessions/${ids[0]}/items`, { hostId: bob.hostId, items: [said('x', 30 * KB)], currentFrom: 0 }), refused('too_large'))
  for (let times = 0; times < 3; times++) await assert.rejects(bob.call('PUT', '/api/sessions/nowhere/items', { hostId: bob.hostId, items: [said('x', 8 * KB)], currentFrom: 0 }), refused('not_found'))
  assert.equal(await third(), 'taken')
})
