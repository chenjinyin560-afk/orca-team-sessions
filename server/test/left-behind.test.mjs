/**
 * What colleagues have waiting in 小李's Orca is not to go in once they may not write there any more, also where that Orca was away just then: it is taken
 * out as soon as it is there again. In whichever way a session goes from here, and nothing of 小李's own.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { pass } from '../clock.mjs'
import { queueScene } from './queue-scene.mjs'
import { removeMember } from './removing.mjs'
import { teamServer, until } from './team-server.mjs'

const team = teamServer({ log: console.error })
const { play } = queueScene(team)
const COMMAND = fileURLToPath(new URL('../clear-stored.mjs', import.meta.url))
const run = promisify(execFile)
const OURS = ['【小李】主人的']
const GONE = '这个会话不再共享给你，或者已经从服务器删掉'

/** 小王 and 小李 each have a message waiting there. `heard`: what 小王's plugin is told. */
async function waiting() {
  const its = await play()
  const { heard } = await team.listening(its.wang, '/api/events')
  await its.says(its.wang, '再跑一遍')
  await its.says(its.li, '主人的')
  await until(() => its.orca.cards.length === 2)
  const [{ id: card }] = its.orca.cards
  const fates = () => heard.filter(({ type, data }) => type === 'waited' && data.id === card).map(({ data }) => [data.fate, data.why])
  return { ...its, card, own: its.orca.cards[1].id, fates, told: () => heard.filter(({ type, data }) => type === 'notice' && data.text.includes('排着的话')).map(({ data }) => data.text), left: () => its.orca.cards.map(({ text }) => text) }
}

const WAYS = {
  '停止共享': [({ li, at }) => li.call('PATCH', at, { visibility: 'private' }), GONE],
  '主人从服务器删掉': [({ li, at }) => li.call('DELETE', at), GONE],
  '管理员删掉': [async ({ li, zhou, at }) => {
    await li.call('POST', `/api/users/${zhou.user.id}/promote`)
    await li.call('PATCH', at, { visibility: 'team', role: 'edit' })
    await zhou.call('DELETE', at)
  }, GONE],
  '清掉以前存下的': [async ({ id }) => {
    team.store.tables('').run(`UPDATE sessions SET visibility = 'private' WHERE id = ?`, id)
    await run(process.execPath, [COMMAND, 'delete', id.slice(0, 8), '--maybe-only-copy'], { env: { PATH: process.env.PATH, DATA: path.join(team.folder) } })
  }, GONE],
  '不再给他看': [({ li, zhou, at }) => li.call('PATCH', at, { visibility: 'people', role: 'view', grants: [{ userId: zhou.user.id, role: 'view' }] }), GONE],
  '改成只能看': [({ li, wang, at }) => li.call('PATCH', at, { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'view' }] }), '小李 已经改成只能看']
}

for (const [name, [ends, why]] of Object.entries(WAYS)) {
  for (const isAway of [true, false]) {
    test(`${name}, while that Orca is ${isAway ? 'away' : 'there'}: what 小王 has waiting is taken out, which both read, and 小李's own stays`, async () => {
      const its = await waiting()
      if (isAway) its.orcaGoes()
      await sleep(50)
      await ends(its)
      if (isAway) {
        await sleep(100)
        assert.equal(its.left().length, 2, 'nobody gets to that Orca')
        await its.orcaComes()
      }
      await until(() => its.left().length === 1 && its.fates().length > 0)
      assert.deepEqual([its.left(), its.orca.went, its.fates()], [OURS, [], [['withdrawn', why]]])
      await until(() => its.saidOfTakenOut().length > 0)
      assert.match(its.saidOfTakenOut().join('|'), /^小王 在.*里排着的话：撤掉了 1 条。$/)
    })
  }
}

test('it went in while that Orca was away, as the agent had come to it: 小王 hears that, and nothing is taken out', async () => {
  const its = await waiting()
  its.orcaGoes()
  await its.li.call('PATCH', its.at, { visibility: 'private' })
  its.goes(its.orca.cards[0])
  await its.orcaComes()
  await until(() => its.fates().length > 0)
  assert.deepEqual([its.fates(), its.left(), its.told()], [[['in', '']], OURS, ['你给 小李 排着的话，有一条没来得及撤，已经送进他的会话了。']])
})

test('shared anew before that Orca is there again: what waited from before is taken out, and what 小王 writes from then on is not', async () => {
  const its = await waiting()
  const { li, wang, zhou, hostId, orca } = its
  its.orcaGoes()
  await li.call('PATCH', its.at, { visibility: 'private' })
  const access = { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'edit' }, { userId: zhou.user.id, role: 'view' }] }
  const { id } = await li.call('POST', '/api/sessions', { hostId, sourceId: 'claude-1', title: '修登录', project: 'web', branch: 'main', commit: 'abc', remote: '', version: '1', shared: true, access })
  assert.notEqual(id, its.id)
  await its.orcaComes()
  await until(() => its.left().length === 1)
  await wang.call('POST', `/api/sessions/${id}/messages`, { text: '又共享以后的' })
  await until(() => orca.cards.length === 2)
  its.orcaGoes()
  await its.orcaComes()
  await sleep(500)
  assert.deepEqual([its.left(), orca.went], [[...OURS, '【小王】又共享以后的'], []])
})

test('the server was started anew between the two: it is noted all the same', async () => {
  const its = await waiting()
  its.orcaGoes()
  await its.li.call('PATCH', its.at, { visibility: 'private' })
  await its.serverRestarts()
  await until(() => its.left().length === 1)
  assert.deepEqual([its.left(), its.orca.went], [OURS, []])
  await until(async () => !team.store.tables('').all('SELECT card FROM queue_left').some((row) => row.card === its.card))
})

test('小李 is removed, and a session of his that is not shared any more stays on the server: what 小王 has waiting in it since then is noted for his Orca as well', async () => {
  const its = await waiting()
  const { li, zhou, id, card, hostId } = its
  its.orcaGoes()
  await li.call('POST', `/api/users/${zhou.user.id}/promote`)
  team.store.tables('').run(`UPDATE sessions SET visibility = 'private' WHERE id = ?`, id) // as a server from before did it, which kept it
  await removeMember(zhou, li.user.id)
  assert.equal(team.store.getSession(id)?.id, id, 'it is not deleted with him')
  assert.deepEqual(await li.call('GET', '/api/queues/left'), [{ id: card, hostId, sessionId: 'claude-1' }])
})

// Guards: in real Orca, 小李 read of his own two sentences that nobody knew whether they had arrived, while they waited there, and went in later. Sent again, they are there twice.
const STOPS = { '停止共享': ({ li, at }) => li.call('PATCH', at, { visibility: 'private' }), '从服务器删掉': ({ li, at }) => li.call('DELETE', at) }
for (const [name, ends] of Object.entries(STOPS)) {
  test(`小李 has one computer that is connected all the time, and a sentence of his own waits there. ${name}: his plugin is told that it waits still, and then that it went in`, async () => {
    const its = await waiting()
    const { li, wang, orca, own, card, fatesOf } = its
    await ends(its)
    await until(() => its.left().length === 1)
    assert.deepEqual(await fatesOf(li, own), [{ fate: 'waits', why: '' }])
    assert.deepEqual((await fatesOf(wang, own))[0].fate, 'unknown', 'nobody else learns of it')
    assert.deepEqual(await fatesOf(wang, card), [{ fate: 'withdrawn', why: GONE }])
    its.goes(orca.cards[0])
    assert.deepEqual([await fatesOf(li, own), await fatesOf(li, own)], [[{ fate: 'in', why: '' }], [{ fate: 'in', why: '' }]], 'also when the first answer did not get there')
    assert.deepEqual([orca.went, team.store.tables('').all('SELECT card FROM queue_left')], [OURS, []], 'and nothing is kept of it')
  })
}

test('the same with that computer away as it stops being shared: what he has waiting there waits, as far as anybody knows; taken out by himself, there is nothing to say of it', async () => {
  const its = await waiting()
  const { li, orca, own, fatesOf } = its
  its.orcaGoes()
  await li.call('PATCH', its.at, { visibility: 'private' })
  assert.deepEqual(await fatesOf(li, own), [{ fate: 'waits', why: '' }])
  await its.orcaComes()
  await until(() => its.left().length === 1)
  assert.deepEqual(await fatesOf(li, own), [{ fate: 'waits', why: '' }])
  Object.assign(orca, { cards: [], fates: { ...orca.fates, [own]: 'withdrawn' } })
  assert.deepEqual(await fatesOf(li, own), [{ fate: 'withdrawn', why: '' }])
})

test('what is noted of a session that is gone holds names alone, and goes by itself where that Orca never comes again', async () => {
  const its = await waiting()
  its.orcaGoes()
  await its.li.call('PATCH', its.at, { visibility: 'private' })
  const rows = () => team.store.tables('').all('SELECT * FROM queue_left')
  assert.deepEqual([rows().length, Object.keys(rows()[0]).toSorted()], [2, ['at', 'card', 'host_id', 'owner_id', 'session_id', 'source_id', 'user_id']])
  assert.ok(!/修登录|再跑一遍|主人的/.test(JSON.stringify(rows())), JSON.stringify(rows()))
  await team.end()
  pass(31 * 86_400_000)
  try {
    await team.start()
    assert.deepEqual(rows(), [])
  } finally {
    pass(-31 * 86_400_000)
  }
})
