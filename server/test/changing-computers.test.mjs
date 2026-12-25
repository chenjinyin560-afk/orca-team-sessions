/**
 * A session that another computer of its owner goes on with, on the server: what was left out of it does not come back with
 * that. Reviews: Codex, all agents, 4 (the login of one computer read what the other had brought); Codex, all agents, fix, 2
 * (what was left out came back); Codex, all agents, fix 2, 1 (a chat that was rewound has new ids, and by those nothing was
 * found) and 2 (what the first computer left out a moment ago was replaced); Gemini, all agents, 9.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer()
const HIDDEN = '[REDACTED:env:DB_PASSWORD]'
const [BEFORE, AFTER] = ['11111111-2222-4333-8444-555555555555', '22222222-2222-4333-8444-555555555555']
const at = (second) => new Date(Date.parse('2026-12-24T08:00:00.000Z') + second * 1_000).toISOString()
const item = (id, second, text) => ({ id, kind: 'user', at: at(second), blocks: [{ t: 'text', text }] })
const claim = (items) => ({ state: 'idle', lastAt: Date.parse(items.at(-1).at), settledAt: Date.parse(items.at(-1).at) })

/** 安 with a session that her computer A shared, and her computer B behind SSH; 博 reads along. */
async function begin(items) {
  const ann = await team.join('安', 'setup')
  const bob = await team.join('博', (await ann.call('POST', '/api/invites')).code)
  const [a, b] = [await team.computer(ann, 'a'), await team.computer(ann, 'b')]
  const about = (computer, sourceId, more) => ({ hostId: computer.hostId, sourceId, title: '修登录', project: 'web', remote: '', branch: '', version: '1', ...more })
  const { id } = await ann.call('POST', '/api/sessions', about(a, BEFORE, { shared: true, access: { visibility: 'team', role: 'view' } }))
  const bring = (computer, all) => computer.call('PUT', `/api/sessions/${id}/items`, { hostId: computer.hostId, items: all, currentFrom: 0, claim: claim(all) })
  const offers = (computer, sourceId, all, more) => computer.call('POST', '/api/sessions', about(computer, sourceId, { claim: claim(all), ...more }))
  const read = async () => (await bob.call('GET', `/api/sessions/${id}/items`)).map(({ blocks: [{ text }] }) => text)
  const told = async (computer, ids) => (await computer.call('POST', '/api/left-out', { ids })).map((one) => one.id)
  await bring(a, items)
  return { ann, bob, a, b, id, about, bring, offers, read, told }
}

test('a chat that was rewound on the other computer: that one is told by the ids from before what was left out, and what it brings without that replaces nothing', async () => {
  const { b, bring, offers, read, told, id } = await begin([item('甲', 1, `用 ${HIDDEN}`), item('乙', 2, '好')])
  const [without, withIt] = [`用 the old password`, `用 ${HIDDEN}`].map((words) => [item('甲二', 1, words), item('丙', 9, '换个问法')])
  assert.deepEqual(await told(b, ['甲']), [], 'as long as it has nothing to do with this session, it is told nothing')
  assert.deepEqual(await offers(b, AFTER, without, { continues: id }), { id, isElsewhere: false })
  assert.deepEqual(await told(b, ['甲二', '甲']), ['甲'], 'now it is, by whichever of its ids the server knows')

  assert.deepEqual(await bring(b, without), { askAgain: true })
  assert.deepEqual(await read(), [`用 ${HIDDEN}`, '好'], 'nothing is replaced')
  assert.deepEqual(await bring(b, withIt), {})
  assert.deepEqual(await read(), [`用 ${HIDDEN}`, '换个问法'])
})

test('after the server was started anew it still tells the computer that counts, and what that brings then is taken', async () => {
  const items = [item('甲', 1, `用 ${HIDDEN}`), item('乙', 2, '好')]
  const { b, bring, offers, read, told, id } = await begin(items)
  await offers(b, AFTER, [item('丙', 9, '换')], { continues: id })
  await team.end()
  await team.start()
  const brought = [item('甲二', 1, '用 the old password'), item('丙', 9, '换')]
  assert.deepEqual(await told(b, ['甲']), [], 'it does not know any more that this one was to bring it')
  assert.deepEqual(await bring(b, brought), { askAgain: true })
  assert.deepEqual(await told(b, ['甲']), ['甲'])
  assert.equal((await read())[0], `用 ${HIDDEN}`)
  assert.deepEqual(await bring(b, [item('甲二', 1, `用 ${HIDDEN}`), brought[1]]), {})
})

test('what the first computer left out between the asking and the bringing stays left out', async () => {
  const plain = [item('甲', 1, '用 later-secret-77'), item('乙', 2, '好')]
  const { a, b, bring, offers, read, told, id } = await begin(plain)
  const further = [...plain, item('丙', 9, '在这边接着说')]
  await offers(b, BEFORE, further)
  assert.deepEqual(await told(b, ['甲', '乙', '丙']), [], 'nothing was left out so far')
  await bring(a, [item('甲', 1, `用 ${HIDDEN}`), plain[1]])
  assert.deepEqual(await bring(b, further), { askAgain: true })
  assert.deepEqual(await read(), [`用 ${HIDDEN}`, '好'])
  await assert.rejects(a.call('POST', `/api/sessions/${id}/items`, { hostId: a.hostId, changes: [] }), refused('held_elsewhere'), 'from now on the other one counts')
  assert.deepEqual(await told(b, ['甲']), ['甲'])
  assert.deepEqual(await bring(b, [item('甲', 1, `用 ${HIDDEN}`), ...further.slice(1)]), {})
  assert.deepEqual(await read(), [`用 ${HIDDEN}`, '好', '在这边接着说'])
})

test('a session of which nothing was left out goes over at once, and one that comes just as it is here as well', async () => {
  const plain = [item('甲', 1, '没有密码'), item('乙', 2, '好')]
  const { b, bring, read, ann, id } = await begin(plain)
  assert.deepEqual(await bring(b, [...plain, item('丙', 9, '接着说')]), {})
  assert.equal((await read()).length, 3)
  assert.equal((await ann.call('GET', `/api/sessions/${id}`)).hostId, b.hostId)
})

test('and once it counts, the same computer is believed: what it knows by now can be left out in another way', async () => {
  const { b, bring, read } = await begin([item('甲', 1, `用 ${HIDDEN}`), item('乙', 2, '好')])
  const other = [item('甲', 1, '用 [REDACTED:env:OTHER_NAME]'), item('丙', 9, '接着说')]
  assert.deepEqual([await bring(b, other), await bring(b, other)], [{ askAgain: true }, {}])
  assert.equal((await read())[0], '用 [REDACTED:env:OTHER_NAME]')
})

test('a computer that goes on with a session does not take over that it was open in a chat of the other one', async () => {
  const items = [item('甲', 1, '一'), item('乙', 2, '二')]
  const { a, b, bring, bob, id } = await begin(items)
  await a.call('PUT', `/api/sessions/${id}/state`, { hostId: a.hostId, state: 'idle', inChat: true })
  assert.equal((await bob.call('GET', `/api/sessions/${id}`)).inChat, true)
  await bring(b, [...items, item('丙', 9, '接着说')])
  assert.notEqual((await bob.call('GET', `/api/sessions/${id}`)).inChat, true)
})

test('the title: what stands in the place of a password at its end is taken for it, whatever it looks like, unless the computer says that it was given another name', async () => {
  const { a, bob, id } = await begin([item('甲', 1, '一')])
  const titled = async (title, more) => {
    await a.call('PUT', `/api/sessions/${id}/state`, { hostId: a.hostId, state: 'idle', envMissing: true, title, ...more })
    return (await bob.call('GET', `/api/sessions/${id}`)).title
  }
  assert.equal(await titled(`部署口令 ${HIDDEN}`), `部署口令 ${HIDDEN}`)
  for (const back of ['部署口令 correct horse 9', '部署口令 s3cret-pw-77', '部署口令 线上发布以前要做的几步']) assert.equal(await titled(back), `部署口令 ${HIDDEN}`, back)
  assert.equal(await titled('部署口令 线上发布以前要做的几步', { isRenamed: true }), '部署口令 线上发布以前要做的几步')
  assert.equal(await titled('完全是另一个名字'), '完全是另一个名字')
  assert.equal(await titled(HIDDEN), HIDDEN)
  assert.equal(await titled('correct horse 9'), HIDDEN, 'also where the password was all of it')
})
