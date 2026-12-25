/**
 * A session is on the server because its owner shares it, and for no other reason. The owner on 2026-12-24: “只有本人点了共享，会话才上传。”
 * Until then administrators could name repositories of which all sessions were stored, and what was stored so can still be in the data.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { refused, teamServer, until } from './team-server.mjs'

const logged = []
const team = teamServer({ log: (line) => logged.push(line) }, { started: false })

const [TITLE, WORDS] = ['斑马的计划', '长颈鹿说了一句话']
const item = (id, text = WORDS) => ({ id, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text }] })
const about = (hostId, sourceId) => ({ hostId, sourceId, title: TITLE, project: 'web', branch: 'zebra-branch', commit: 'abcdef0', remote: 'git.example.com/team/web', version: '1' })
const ALL = { visibility: 'team', role: 'view' }

const file = () => path.join(team.folder, 'team-sessions.db')
/** Everything that stands in the data, table for table, and what the server wrote to its log. */
function allThatIsThere() {
  const data = new DatabaseSync(file(), { readOnly: true })
  const tables = data.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'words%'`).all().map(({ name }) => name)
  const all = tables.map((name) => `${name} ${JSON.stringify(data.prepare(`SELECT * FROM "${name}"`).all())}`).join('\n')
  const found = data.prepare('SELECT count(*) AS count FROM words WHERE words MATCH ?').get('"长颈鹿"').count
  data.close()
  return `${all}\n${logged.join('\n')}\nwords ${found}`
}
function change(sql, ...params) {
  const data = new DatabaseSync(file())
  data.prepare(sql).run(...params)
  data.close()
}

async function people() {
  await team.start()
  logged.length = 0
  const ann = await team.join('安', 'setup')
  const bob = await team.join('博', (await ann.call('POST', '/api/invites')).code)
  const { id: hostId } = await bob.call('POST', '/api/hosts', { name: '博的电脑', place: 'local' })
  return { ann, bob, hostId }
}
async function shares(bob, hostId, sourceId, access = ALL) {
  const { id } = await bob.call('POST', '/api/sessions', { ...about(hostId, sourceId), shared: true, access })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [item(`${sourceId}-1`)], currentFrom: 0 })
  return id
}
const ids = async (person, query = '') => (await person.call('GET', `/api/sessions${query}`)).map(({ id }) => id)

test('what nobody shares is not taken in, whatever a computer says of it, and not a word of it is written down', async () => {
  const { ann, bob, hostId } = await people()
  await assert.rejects(ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'team', keepDays: 0 }), refused('gone', /只有本人点了“共享”/))
  assert.deepEqual(await ann.call('GET', '/api/rules'), { repositories: [], visibility: 'private', keepDays: 0 }, 'a panel from before reads that nothing is stored by itself')
  const { heard } = await team.listening(bob, `/api/hosts/${hostId}/events`)
  for (const shared of [false, true]) {
    assert.equal((await bob.call('POST', '/api/sessions', { ...about(hostId, 'own'), shared, claim: { lastAt: Date.now(), settledAt: Date.now(), state: 'idle' } })).id, null, 'nor when it says that it is shared, and not with whom')
  }
  for (const access of [{ visibility: 'private' }, { visibility: 'people', grants: [] }]) await assert.rejects(bob.call('POST', '/api/sessions', { ...about(hostId, 'own'), shared: true, access }), refused('for_nobody'))
  assert.deepEqual((await until(() => heard.find(({ type }) => type === 'rules'))).data.repositories, [], 'and a program from before that it has to bring nothing')
  assert.doesNotMatch(allThatIsThere(), /斑马|zebra|长颈鹿|"own"/)
  assert.match(allThatIsThere(), /words 0$/)
})

test('what is shared with one colleague is not in any list of an administrator’s, however a panel from before asks for it, nor is its project (items 7 and 20)', async () => {
  const { ann, bob, hostId } = await people()
  const cat = await team.join('晨', (await ann.call('POST', '/api/invites')).code)
  const id = await shares(bob, hostId, 'for cat', { visibility: 'people', role: 'view', grants: [{ userId: cat.user.id, role: 'view' }] })
  assert.deepEqual([await ids(cat), await ids(bob)], [[id], [id]])
  for (const query of ['', '?everyones=1', '?everyones=1&shared=1', '?everyones=1&running=1', `?everyones=1&search=${encodeURIComponent(TITLE)}`]) assert.deepEqual(await ids(ann, query), [], query)
  assert.deepEqual([await ann.call('GET', '/api/projects'), await cat.call('GET', '/api/projects')], [[], ['web']])
  for (const [method, what] of [['GET', ''], ['GET', '/items'], ['DELETE', '']]) await assert.rejects(ann.call(method, `/api/sessions/${id}${what}`), refused('not_found'))
})

/** SQLite keeps what the search goes by in tables of its own: whether these words of plain letters stand there. */
function isInIndex(words) {
  const data = new DatabaseSync(file(), { readOnly: true })
  const blocks = data.prepare('SELECT block FROM words_data').all().map(({ block }) => Buffer.from(block).toString('latin1'))
  data.close()
  return blocks.some((block) => block.includes(words))
}

test('it is there from when its owner shares it, and gone once they stop, also from what the search goes by; what others share is found as before', async () => {
  const { ann, bob, hostId } = await people()
  const other = await shares(ann, (await ann.call('POST', '/api/hosts', { name: '安的电脑', place: 'local' })).id, 'other')
  for (const again of ['first', 'second']) {
    const zebra = await shares(bob, hostId, `zebra ${again}`)
    await bob.call('POST', `/api/sessions/${zebra}/items`, { hostId, changes: [{ item: item('later', `zebraword${again}`), after: `zebra ${again}-1` }] })
    assert.equal(isInIndex(`zebraword${again}`), true, 'that it would be seen')
    await bob.call('DELETE', `/api/sessions/${zebra}`)
    await until(() => !isInIndex('zebraword'), 20_000)
    assert.deepEqual(await ids(bob, `?search=${encodeURIComponent('长颈鹿')}`), [other], again)
  }
  const id = await shares(bob, hostId, 'one')
  assert.deepEqual((await ids(ann)).toSorted(), [id, other].toSorted())
  await bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  assert.deepEqual([await ids(ann), await ids(bob)], [[other], [other]])
  await ann.call('DELETE', `/api/sessions/${other}`)
  for (const [method, what, body] of [['PUT', 'items', { items: [item('one-1')], currentFrom: 0 }], ['POST', 'items', { changes: [{ item: item('one-2'), after: 'one-1' }] }], ['PUT', 'state', { state: 'idle', title: TITLE }]]) {
    await assert.rejects(bob.call(method, `/api/sessions/${id}/${what}`, { hostId, ...body }), refused('not_found'))
  }
  assert.equal((await bob.call('POST', '/api/sessions', { ...about(hostId, 'one'), shared: false })).id, null, 'nor does it come back by itself')
  const all = allThatIsThere()
  assert.doesNotMatch(all.replace(/^deeds .*$/m, ''), /斑马|zebra|长颈鹿/)
  assert.match(all, /words 0$/)
})

test('what the team had stored by itself, or a bot of theirs had brought for nobody, is its owner’s alone, is not kept up to date, and stays until they delete it', async () => {
  const { ann, bob, hostId } = await people()
  const [stored, opened, brought, chosen] = [await shares(bob, hostId, 'stored'), await shares(bob, hostId, 'opened'), await shares(bob, hostId, 'brought'), await shares(bob, hostId, 'chosen')]
  await team.end()
  // The rule had stored one for its owner alone, and another one for the whole team: nobody decided about either.
  change(`UPDATE sessions SET visibility = 'private', decided_at = NULL WHERE id = ?`, stored)
  change('UPDATE sessions SET decided_at = NULL WHERE id = ?', opened)
  change(`UPDATE sessions SET visibility = 'people' WHERE id = ?`, brought) // the bot shared it with some people, and named none
  change(`INSERT INTO rules VALUES (1, ?) ON CONFLICT DO UPDATE SET json = excluded.json`, JSON.stringify({ repositories: ['git.example.com/team'], visibility: 'team', keepDays: 1 }))
  change('UPDATE sessions SET updated_at = 1')
  await team.start()
  assert.deepEqual([await ids(ann), await ids(ann, '?everyones=1')], [[chosen], [chosen]], 'an administrator reads not even what it is called')
  for (const id of [stored, opened, brought]) {
    await assert.rejects(ann.call('GET', `/api/sessions/${id}`), refused('not_found'))
    await assert.rejects(ann.call('DELETE', `/api/sessions/${id}`), refused('not_found'))
    await assert.rejects(bob.call('POST', `/api/sessions/${id}/items`, { hostId, changes: [{ item: item('new', '后来的话'), after: null }] }), refused('not_found'))
    assert.equal((await bob.call('GET', `/api/sessions/${id}/items`)).length, 1, 'they can still read it: there may be no other copy')
  }
  assert.deepEqual(await ann.call('GET', `/api/users/${bob.user.id}/leaving`), { sessions: 1, bots: 0, hasSubs: false }, 'nor how many there are')
  const { heard } = await team.listening(bob, `/api/hosts/${hostId}/events`)
  const told = await until(() => heard.find(({ type }) => type === 'sessions'))
  assert.deepEqual(told.data.sessions.map(({ sharedId }) => sharedId), [chosen])
  assert.deepEqual((await ids(bob)).toSorted(), [stored, opened, brought, chosen].toSorted(), 'nothing is deleted for its age any more')
  for (const id of [stored, brought]) await bob.call('DELETE', `/api/sessions/${id}?ifPrivate=1`)
  await assert.rejects(bob.call('DELETE', `/api/sessions/${chosen}?ifPrivate=1`), refused('shared_meanwhile'))
  await bob.call('PATCH', `/api/sessions/${opened}`, { visibility: 'people', role: 'view', grants: [{ userId: ann.user.id, role: 'view' }] })
  assert.deepEqual([(await ids(ann)).toSorted(), (await ids(bob)).toSorted()], [[opened, chosen].toSorted(), [opened, chosen].toSorted()], 'shared by its owner, it is like any other')
})

test('a draft that an agent behind SSH writes passes through to the Orca of its person: not a word of it is written down, nor when that Orca refuses it (item 7)', async () => {
  const { bob } = await people()
  const box = await team.computer(bob, 'box')
  let answer = { value: { ok: true, value: WORDS } }
  void bob.listen('/api/events', ({ type, data }) => {
    if (type === 'call') void bob.call('POST', `/api/calls/${data.callId}`, data.method === 'ping' ? { value: null } : answer).catch(() => {})
  }, AbortSignal.timeout(60_000)).catch(() => {})
  const draft = () => box.call('POST', '/api/cli/ask', { name: 'cli.draft', input: { text: WORDS }, from: { sessions: [{ agent: 'claude', id: 'own' }] } })
  assert.deepEqual((await until(() => draft().catch(() => null))).answer, answer.value)
  answer = { error: { code: 'failed', message: `没放好：${WORDS}` } }
  await assert.rejects(draft())
  assert.doesNotMatch(allThatIsThere(), /长颈鹿|"own"/)
})

test('a program from before shares in steps: what it brings meanwhile is taken, and when that does not work out, nothing of it stays', async () => {
  const { ann, bob, hostId } = await people()
  const box = await team.computer(bob, 'box')
  let isBroken = false
  void box.listen(`/api/hosts/${box.hostId}/events`, async ({ type, data }) => {
    if (type !== 'call' || data.method !== 'share') return
    const { sessionId, access } = data.params
    const { id } = await box.call('POST', '/api/sessions', { ...about(box.hostId, sessionId), shared: true })
    await box.call('PUT', `/api/sessions/${id}/items`, { hostId: box.hostId, items: [item(`${sessionId}-1`)], currentFrom: 0 })
    if (isBroken) return void await box.call('POST', `/api/calls/${data.callId}`, { error: { code: 'failed', message: '断了' } })
    await box.call('POST', '/api/sessions', { ...about(box.hostId, sessionId), shared: true, access })
    await box.call('POST', `/api/calls/${data.callId}`, { value: { sharedId: id, removed: 0, changed: 0 } })
  }, AbortSignal.timeout(60_000)).catch(() => {})
  const share = (sessionId) => bob.call('POST', `/api/hosts/${box.hostId}/call`, { method: 'share', params: { sessionId, access: ALL } })
  await team.listening(ann, '/api/events')
  const { value } = await share('old one')
  assert.deepEqual(await ids(ann), [value.sharedId])
  isBroken = true
  await assert.rejects(share('old two'), /没有共享成功/)
  assert.deepEqual(await ids(bob), [value.sharedId])
  assert.doesNotMatch(allThatIsThere(), /old two/)
  assert.ok(hostId)
})
