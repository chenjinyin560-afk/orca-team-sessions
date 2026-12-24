/**
 * The server takes passwords out once more where content arrives, and out of what it stored before: what it knows by
 * how it is written, and what it cannot know.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { needsOlder as needsReleased } from '../../test/released.mjs'
import { releasedServer } from './released-server.mjs'
import { teamServer, until } from './team-server.mjs'

const team = teamServer({}, { started: false })
const { onReleased, update, join, invite } = releasedServer(team)

const KEY = ['-----BEGIN OPENSSH PRIVATE KEY-----', 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAABlwAAAAdzc2gtcn', 'NhAAAAAwEAAQAAAYEAu1Kq', '-----END OPENSSH PRIVATE KEY-----'].join('\n')
/** What a program from before these rules lets through, as people write it. */
const SAID = `数据库密码：hunter2hunter2，令牌是 glpat-abcdefghijklmnopqrstu，私钥：\n${KEY}\n就这些 独角兽`
const SECRETS = ['hunter2hunter2', 'glpat-abcdefghijklmnopqrstu', 'b3BlbnNzaC1rZXktdjE', 'NhAAAAAwEAAQAAAYEAu1Kq', 'S3cretPass9', 'abcd1234efgh']
const said = (id, text) => ({ id, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text }] })
const ran = (id) => ({ id, kind: 'assistant', at: '2026-12-22T08:00:01.000Z', blocks: [{ t: 'use', id: `call ${id}`, name: 'Bash', input: { command: 'mysql -uroot -pS3cretPass9 shop', api_key: 'abcd1234efgh' } }] })

const about = (hostId, title) => ({ hostId, sourceId: title, title, project: 'web', branch: 'main', commit: '', remote: '', version: '1' })
const computerOf = async (person) => (person.hostId ??= (await person.call('POST', '/api/hosts', { name: `${person.user.name}的电脑`, place: 'local' })).id)

/** As the Orca on someone's own computer does it, with either server. */
async function share(owner, title, items) {
  const { id } = await owner.call('POST', '/api/sessions', { ...about(await computerOf(owner), title), shared: true, access: { visibility: 'team', role: 'view' } })
  await owner.call('PUT', `/api/sessions/${id}/items`, { hostId: owner.hostId, items, currentFrom: 0 })
  return id
}

/** All that someone gets to read of a session: what is said in it, and what the list says of it. */
async function allOf(reader, id) {
  const [items, listed] = [await reader.call('GET', `/api/sessions/${id}/items`), (await reader.call('GET', '/api/sessions')).find((session) => session.id === id)]
  return JSON.stringify({ items, listed })
}
const leaked = (text) => SECRETS.filter((secret) => text.includes(secret))
const found = async (reader, words) => (await reader.call('GET', `/api/sessions?search=${encodeURIComponent(words)}`)).map(({ id }) => id)
const inDatabase = (sql) => {
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  try {
    return database.prepare(sql).all()
  } finally {
    database.close()
  }
}

test('what a computer with an older program brings is cleaned once more, however it comes: all of a session, what is said next, a session handed in to be shared, and its title', async () => {
  await team.start()
  const ann = await team.join('安', 'setup')
  const bob = await team.join('小李', await invite(ann))

  const whole = await share(bob, '整份传的', [said('w1', SAID), ran('w2')])
  const grown = await share(bob, '接着说的', [said('g1', '先跑测试')])
  await bob.call('POST', `/api/sessions/${grown}/items`, { hostId: bob.hostId, changes: [{ item: said('g2', SAID), after: 'g1', reset: false }, { item: ran('g3'), after: 'g2', reset: false }] })
  await bob.call('PUT', `/api/sessions/${grown}/state`, { hostId: bob.hostId, state: 'idle', title: '改密码 密码：hunter2hunter2' })

  const remote = await team.computer(bob, '开发机')
  const { heard } = await team.listening(remote, `/api/hosts/${remote.hostId}/events`)
  const sharing = bob.call('POST', `/api/hosts/${remote.hostId}/call`, { method: 'share', params: { sessionId: 'handed in', access: { visibility: 'team', role: 'view' } } })
  const { data } = await until(() => heard.find((event) => event.type === 'call' && event.data.method === 'share'))
  await remote.call('POST', `/api/calls/${data.callId}/share`, { title: '交上来的 口令：hunter2hunter2', project: 'web', state: 'closed', items: [said('h1', SAID), ran('h2')], currentFrom: 0 })
  const { value: { sharedId: handedIn } } = await sharing

  for (const id of [whole, grown, handedIn]) {
    const all = await allOf(ann, id)
    assert.deepEqual(leaked(all), [], id)
    for (const kept of ['独角兽', '[REDACTED:password]', '[REDACTED:private-key]', 'mysql -uroot -p[REDACTED:password] shop']) assert.ok(all.includes(kept), `${kept} in ${id}`)
  }
  assert.deepEqual((await ann.call('GET', '/api/sessions')).map(({ title }) => title).sort(), ['交上来的 口令：[REDACTED:password]', '改密码 密码：[REDACTED:password]', '整份传的'])
  for (const secret of SECRETS) assert.deepEqual(await found(ann, secret), [], `nobody finds a session by ${secret}`)
  assert.deepEqual((await found(ann, '独角兽')).sort(), [whole, grown, handedIn].sort(), 'and everybody by what else was said')
  assert.deepEqual(leaked(JSON.stringify(inDatabase('SELECT * FROM items UNION ALL SELECT gist, title, null, null, null FROM sessions'))), [], 'nor is any of it in the data file')
})

test('what a computer cleaned itself stays as it brought it, and the computer still hears which items it left a password out of', async () => {
  await team.start()
  const ann = await team.join('安', 'setup')
  const clean = [said('c1', '连 [REDACTED:env:DB_PASSWORD] 就行，token=[REDACTED:secret]，密码：[REDACTED:password]'), said('c2', '路径是 {{PROJECT_ROOT}}/src/login.ts，分支 main，提交 0123456789abcdef0123456789abcdef01234567')]
  const id = await share(ann, '修登录', clean)
  assert.deepEqual((await ann.call('GET', `/api/sessions/${id}/items`)).map(({ seq, ...item }) => item), clean)
  assert.deepEqual(await ann.call('POST', '/api/left-out', { ids: ['c1', 'c2'] }), [{ id: 'c1', blocks: clean[0].blocks }])
})

test('a password in quotes with blanks in it, which an older program does not know, is taken out whole where it arrives', async () => {
  await team.start()
  const ann = await team.join('安', 'setup')
  const id = await share(ann, '部署', [said('q1', "sshpass -p 'tulip marble 42 window' ssh deploy@build.example.com"), said('q2', 'docker login -u ci -p "tulip marble 42 window" registry.example.com')])
  assert.deepEqual((await ann.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text), ["sshpass -p '[REDACTED:password]' ssh deploy@build.example.com", 'docker login -u ci -p "[REDACTED:password]" registry.example.com'])
})

test('a value from a project’s `.env` that an older program let through is nothing the server can know: it stays, and its owner sees which computer has the older program', async () => {
  await team.start()
  const ann = await team.join('安', 'setup')
  const remote = await team.computer(ann, '开发机')
  await team.listening(remote, `/api/hosts/${remote.hostId}/events?version=an-older-one`)
  const { id } = await ann.call('POST', '/api/sessions', { ...about(remote.hostId, '连数据库'), shared: true, access: { visibility: 'team', role: 'view' } })
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: remote.hostId, items: [said('e1', '用 Zq7mK2vX9pLw4n 连 prod-db，写成 DB_PASSWORD=Zq7mK2vX9pLw4n 就行')], currentFrom: 0 })

  const [{ blocks: [{ text }] }] = await ann.call('GET', `/api/sessions/${id}/items`)
  assert.equal(text, '用 Zq7mK2vX9pLw4n 连 prod-db，写成 DB_PASSWORD=[REDACTED:password] 就行', 'where it is called a password it goes; where it stands alone, only the computer that has the `.env` can tell')
  assert.deepEqual((await ann.call('GET', '/api/hosts')).map(({ name, online, outdated }) => [name, online, outdated]), [['开发机', true, true]], 'what the panel says “这台电脑上的程序是旧版” by')
})

test('after the update, what the released server stored is cleaned while the server runs, with the words that it is found by; so is what that server adds when the update is taken back for a while', needsReleased, async () => {
  const people = []
  const id = await onReleased(people, async (server) => {
    const ann = await join(server, '安', 'setup')
    const bob = await join(server, '小李', await invite(ann))
    people.push(ann, bob)
    const shared = await share(bob, '改密码 密码：hunter2hunter2', [said('o1', SAID), ran('o2'), said('o3', '然后跑测试')])
    assert.deepEqual([leaked(await allOf(ann, shared)).length, await found(ann, 'hunter2hunter2')], [SECRETS.length, [shared]], 'the released server keeps what it gets')
    return shared
  })
  const [ann, bob] = people
  const isClean = async () => leaked(await allOf(ann, id)).length === 0

  await update(people)
  assert.equal((await ann.call('GET', `/api/sessions/${id}/items`)).length, 3, 'it can be read from the first moment')
  await until(isClean)
  assert.deepEqual([await found(ann, 'hunter2hunter2'), await found(ann, 'S3cretPass9'), await found(ann, '独角兽'), await found(ann, '跑测试')], [[], [], [id], [id]])
  const session = (await ann.call('GET', '/api/sessions')).find((one) => one.id === id)
  assert.deepEqual([session.title, session.preview, session.messages], ['改密码 密码：[REDACTED:password]', { from: 'person', text: '然后跑测试' }, 3])
  assert.deepEqual(inDatabase('SELECT rules > 0 AS cleaned, up_to = (SELECT max(seq) FROM items) AS whole, bytes = (SELECT sum(length(CAST(json AS BLOB))) FROM items) AS measured FROM session_content').map(Object.values), [[1, 1, 1]], 'it is written down that all of it is clean, and how much it is')
  await team.end()

  await onReleased(people, async () => {
    await bob.call('POST', `/api/sessions/${id}/items`, { hostId: bob.hostId, changes: [{ item: said('o4', '新的口令：swordfish99x'), after: 'o3', reset: false }] })
    assert.deepEqual(await found(ann, 'swordfish99x'), [id])
  })
  await update(people)
  await until(async () => !(await allOf(ann, id)).includes('swordfish99x'))
  assert.deepEqual([await found(ann, 'swordfish99x'), await found(ann, '新的口令')], [[], [id]])
  assert.equal((await ann.call('GET', '/api/sessions')).find((one) => one.id === id).preview.text, '新的口令：[REDACTED:password]')
  await team.end()

  // A later release knows more ways in which a password is written: all that is stored is cleaned with those.
  inDatabase(`UPDATE items SET json = replace(json, '新的口令：[REDACTED:password]', '新的口令：swordfish99x')`)
  inDatabase('UPDATE session_content SET rules = rules - 1')
  await update(people)
  await until(async () => !(await allOf(ann, id)).includes('swordfish99x'))
})
