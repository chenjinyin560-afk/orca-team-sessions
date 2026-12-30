/** Leaving the team, with which all that somebody shared goes from the server, and coming back. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { ServerLink } from '../../host/link.mjs'
import { createApp } from '../app.mjs'
import { Store } from '../store.mjs'
import { removeMember } from './removing.mjs'

let folder
let app
let store
let server
/** 安 is the administrator. */
let ann
let people
let stop
/** What the server writes into its log. */
let lines = []

const file = () => path.join(folder, 'team-sessions.db')
const refused = (code, words = /./) => (error) => error.code === code && words.test(error.message)
const run = promisify(execFile)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function start() {
  store = new Store(file())
  app = createApp({ store, setupCode: 'setup', log: (line) => lines.push(line) })
  // On a busy disk, writing to the database keeps this process busy for seconds. After that, a request can go out on a connection that the server is just ending for want of use.
  app.server.keepAliveTimeout = 0
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
  for (const person of people) person.server = server
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'team-leaving-'))
  people = []
  stop = new AbortController()
  await start()
  ann = await join('安', 'setup')
})

afterEach(async () => {
  stop.abort()
  await app.stop()
  rmSync(folder, { recursive: true })
})

async function join(name, code) {
  const { token } = await new ServerLink({ server }).call('POST', '/api/join', { name, code })
  const link = new ServerLink({ server, token })
  people.push(link)
  return Object.assign(link, { user: await link.call('GET', '/api/me') })
}

const joinNew = async (name) => join(name, (await ann.call('POST', '/api/invites')).code)

/** Nobody but its owner opens it: only a server from before could store such a one. */
const UNSHARED = { visibility: 'private' }
const forSome = (...people) => ({ visibility: 'people', grants: people.map(([{ user }, role = 'view']) => ({ userId: user.id, role })) })

/** A session of theirs with one sentence in it. */
async function sessionOf(person, said, access = UNSHARED) {
  person.hostId ??= (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const about = { hostId: person.hostId, sourceId: `source ${said}`, title: said, project: 'web', remote: '', branch: 'main', commit: '', version: '1' }
  const { id } = await person.call('POST', '/api/sessions', { ...about, shared: true, access: access === UNSHARED ? { visibility: 'team' } : access })
  await person.call('PUT', `/api/sessions/${id}/items`, { items: [{ id: `item ${said}`, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: said }] }], currentFrom: 0 })
  if (access === UNSHARED) store.setAccess(id, { ...UNSHARED, role: 'view', grants: [] })
  return id
}

/** One that a server from before had stored by itself, and that its owner never decided about. */
async function storedOf(person, said) {
  const id = await sessionOf(person, said)
  const other = new DatabaseSync(file())
  other.prepare('UPDATE sessions SET decided_at = NULL, project = ? WHERE id = ?').run(`项目 ${said}`, id)
  other.close()
  return id
}

const remove = (leaver) => removeMember(ann, leaver.user.id)
const titlesFor = async (person) => (await person.call('GET', '/api/sessions')).map(({ title }) => title).sort()
const member = async (person) => (await ann.call('GET', '/api/overview')).find(({ id }) => id === person.user.id)
const copy = async (person, id) => {
  const hostId = person.hostId ??= (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  return (await person.call('POST', `/api/sessions/${id}/takeover`, { hostId, sourceId: `copy of ${id}` })).items[0].blocks[0].text
}

/** What this person's Orca is told in words, from now on. What came while they were away, as that a session was shared with them, is told at once, and left out here. */
async function noticesFor(person) {
  const heard = []
  await new Promise((resolve) => void person.listen('/api/events', ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'notice') heard.push(data.text)
  }, stop.signal))
  const settled = async () => {
    await wait(100)
    return heard.splice(0)
  }
  await settled()
  return settled
}

test('重新交接 of a panel of 0.1.0 is answered, and nobody gets anything by it; 让他回来 is still offered there, and nothing warned of', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  await sessionOf(eve, '叶的')
  await remove(eve)
  assert.equal((await member(eve)).keeper, '')
  const toDan = await noticesFor(dan)
  await ann.call('POST', `/api/users/${eve.user.id}/hand-over`, { successorId: dan.user.id })
  await assert.rejects(dan.call('POST', `/api/users/${eve.user.id}/hand-over`, { successorId: dan.user.id }), refused('forbidden'))
  assert.deepEqual([await titlesFor(dan), await toDan()], [[], []])
})

test('86 号：how many sessions go with somebody is said to an administrator who is about to remove them, and of those that are not shared not even how many; at any other time they read of nobody how many it are', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  await storedOf(eve, '暗号甲')
  await sessionOf(eve, '暗号乙', UNSHARED)
  await sessionOf(eve, '叶共享的', forSome([dan]))
  const counted = async (person) => (await ann.call('GET', `/api/users/${person.user.id}/leaving`)).sessions
  await assert.rejects(dan.call('GET', `/api/users/${eve.user.id}/leaving`), refused('forbidden'))
  const said = await member(eve)
  assert.deepEqual([said.sessions, said.working, said.lastActive], [0, 0, null], 'what a panel from before shows is there, and says nothing')
  assert.deepEqual([await counted(eve), await counted(dan)], [1, 0])
  const [toEve, toDan] = [await noticesFor(eve), await noticesFor(dan)]
  await remove(eve)
  assert.deepEqual([await toEve(), await toDan()], [['管理员 安 把你移出了团队'], []])
  assert.equal(await counted(eve), 0)
  assert.ok((await ann.call('GET', '/api/log')).some(({ text }) => text === '移除了 叶，他共享的 1 个会话一起删掉了'))
  await assert.rejects(remove(eve), refused('bad_input', /还在团队里/), 'they have left already')
  await assert.rejects(remove(ann), refused('bad_input', /另一位/))
})

// Found by review of 12-24: the window of beta.4 says that these stay, and of beta.5 as well; what was pressed there deleted all of them.
test('86 号：whoever removes somebody with a plugin from before has read that these stay: nobody is removed, and they hear what to do; nor where it is more by now than they have read', async () => {
  const [eve, cat] = [await joinNew('叶'), await joinNew('晨')]
  await sessionOf(eve, '甲', forSome([cat]))
  const removing = (body) => ann.call('POST', `/api/users/${eve.user.id}/remove`, body)
  for (const [version, body] of [['0.1.0 to beta.4', { successorId: cat.user.id }], ['beta.5', undefined], ['beta.5', {}]]) await assert.rejects(removing(body), refused('old_plugin', /^先更新插件，再移除 叶。/), version)
  const goes = await ann.call('GET', `/api/users/${eve.user.id}/leaving`)
  assert.deepEqual(goes, { sessions: 1, bots: 0, hasSubs: false })
  await sessionOf(eve, '乙', forSome([cat]))
  await assert.rejects(removing({ goes }), refused('not_what_was_read', /刚刚变了/))
  assert.deepEqual([await titlesFor(cat), (await member(eve)).leftAt, (await eve.call('GET', '/api/me')).name], [['乙', '甲'].sort(), null, '叶'])
  assert.equal((await ann.call('GET', '/api/log')).some(({ text }) => text.startsWith('移除了')), false)
  await removing({ goes: { ...goes, sessions: 2 } })
  assert.deepEqual(await titlesFor(cat), [])
})

/** These people left while a server from before ran, which kept what they shared. */
async function removedByOlderServer(...leavers) {
  await app.stop()
  const old = new DatabaseSync(file())
  leavers.forEach(({ user }, at) => {
    old.prepare('UPDATE users SET left_at = ? WHERE id = ?').run(at + 1, user.id)
    old.prepare('DELETE FROM tokens WHERE user_id = ?').run(user.id)
  })
  old.close()
  await start()
}

/** All that is said in any table of the database, but for the list of what people did. */
function wordsStored() {
  const db = new DatabaseSync(file(), { readOnly: true })
  const tables = db.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT IN ('deeds', 'log') AND name NOT LIKE 'sqlite_%'`).all()
  const rows = (name) => {
    const all = db.prepare(`SELECT * FROM "${name}"`)
    all.setReadBigInts(true) // some numbers there are larger than one here can be
    return JSON.stringify(all.all(), (_, value) => (typeof value === 'bigint' ? String(value) : value))
  }
  const all = tables.map(({ name }) => rows(name)).join('\n')
  db.close()
  return all
}

// What the owner said on 12-25: 共享的会话一起移除.
test('86 号：what somebody shared is deleted as they are removed, and nothing of it is left on the server; everybody who had it hears so at once; what others share stays, and so does what nobody had shared, which nobody can open', async () => {
  const [eve, cat, bob] = [await joinNew('叶'), await joinNew('晨'), await joinNew('博')]
  const ids = [await sessionOf(eve, '暗号甲', { visibility: 'team', role: 'edit' }), await sessionOf(eve, '暗号乙', forSome([bob]))]
  const stored = await storedOf(eve, '暗号丙')
  const others = await sessionOf(bob, '博的', { visibility: 'team' })
  const taken = await copy(bob, ids[1])
  assert.equal(taken, '暗号乙')
  const told = { cat: 0, bob: 0 }
  for (const [name, person] of Object.entries({ cat, bob })) await new Promise((resolve) => void person.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : type === 'sessions' && told[name]++), stop.signal))
  assert.ok(wordsStored().includes('暗号甲'))

  await remove(eve)
  await wait(100)
  assert.ok(told.cat > 0 && told.bob > 0, 'whoever has them on screen reads the lists anew')
  assert.deepEqual([await titlesFor(cat), await titlesFor(bob), await titlesFor(ann)], [['博的'], ['博的'], ['博的']])
  for (const person of [ann, bob, cat]) for (const id of [...ids, stored]) for (const what of ['', '/items']) await assert.rejects(person.call('GET', `/api/sessions/${id}${what}`), refused('not_found'))
  assert.deepEqual(await bob.call('GET', `/api/sessions?search=${encodeURIComponent('暗号')}`), [])
  assert.equal(/暗号[甲乙]/.test(wordsStored()), false, 'also what is found by its words is gone')
  assert.ok(wordsStored().includes('暗号丙'))
  assert.ok((await ann.call('GET', '/api/log')).some(({ text }) => text === '移除了 叶，他共享的 2 个会话一起删掉了'))
  assert.equal((await cat.call('GET', `/api/sessions/${others}`)).title, '博的')
})

test('86 号：they come back: nothing of what they had shared is there again, and they share it anew if they want to', async () => {
  const [eve, cat] = [await joinNew('叶'), await joinNew('晨')]
  await sessionOf(eve, '给晨的', forSome([cat]))
  await remove(eve)
  const back = await join('', await codeFor(eve))
  const told = []
  await new Promise((resolve) => void back.listen(`/api/hosts/${eve.hostId}/events`, ({ type, data }) => {
    if (type !== 'sessions') return
    told.push(data.sessions)
    resolve()
  }, stop.signal))
  assert.deepEqual([await titlesFor(back), await titlesFor(cat), told], [[], [], [[]]], 'their computer is told that nothing of theirs is here, so it brings nothing')
  back.hostId = eve.hostId
  await sessionOf(back, '给晨的', forSome([cat]))
  assert.deepEqual(await titlesFor(cat), ['给晨的'])
})

test('86 号：anything of it does not work: nothing is done, they are in the team still with all that they share, and their Orca is not let go', async () => {
  const [eve, cat] = [await joinNew('叶'), await joinNew('晨')]
  await sessionOf(eve, '甲', forSome([cat]))
  await sessionOf(eve, '乙', forSome([cat]))
  const heard = []
  await new Promise((resolve) => void eve.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : heard.push(type)), stop.signal))
  const { deleteSession } = store
  let times = 0
  store.deleteSession = (...given) => {
    if (++times === 2) throw new Error('the disk is full')
    return deleteSession.apply(store, given)
  }
  await assert.rejects(remove(eve))
  store.deleteSession = deleteSession
  await wait(100)
  assert.deepEqual([await titlesFor(cat), (await eve.call('GET', '/api/me')).name, (await member(eve)).leftAt, heard], [['乙', '甲'].sort(), '叶', null, []])
  assert.equal((await ann.call('GET', '/api/log')).some(({ text }) => text.startsWith('移除了')), false)
  await remove(eve)
  assert.deepEqual(await titlesFor(cat), [])
})

// Decided on 12-24, after a review: the versions before had said that it stays, and nobody had agreed to more.
test('86 号：what people left behind who were removed while a server from before ran stays as this one starts: whoever could open it still does', async () => {
  const [eve, cat, dan] = [await joinNew('叶'), await joinNew('晨'), await joinNew('丹')]
  await sessionOf(eve, '给全团队的', { visibility: 'team' })
  await sessionOf(eve, '给晨的', forSome([cat]))
  lines = []
  await removedByOlderServer(eve)
  assert.deepEqual([await titlesFor(cat), await titlesFor(dan), lines], [['给全团队的', '给晨的'].sort(), ['给全团队的'], []])
})

const codeFor = async (person) => (await ann.call('POST', `/api/users/${person.user.id}/relogin`)).code
const promote = (person) => ann.call('POST', `/api/users/${person.user.id}/promote`)

/**
 * Asks for something, and says what for only when `finish` is called: until then the server knows who asks, and waits for the rest.
 * @returns {Promise<() => Promise<{ status: number, code?: string, reason?: string }>>} `finish`
 */
async function beginToAsk(person, where, body) {
  const heard = once(app.server, 'request')
  const asking = request(server + where, { method: 'POST', headers: { authorization: `Bearer ${person.token}`, 'content-type': 'application/json' } })
  const answered = once(asking, 'response').then(async ([response]) => ({ status: response.statusCode, ...JSON.parse((await response.toArray()).join('')) }))
  asking.flushHeaders()
  await heard
  return () => {
    asking.end(JSON.stringify(body))
    return answered
  }
}

test('of two administrators who remove each other at the same moment, one stays', async () => {
  const dan = await joinNew('丹')
  await promote(dan)
  const removing = (admin, other) => beginToAsk(admin, `/api/users/${other.user.id}/remove`, { goes: { sessions: 0, bots: 0, hasSubs: false } })
  const [byAnn, byDan] = [await removing(ann, dan), await removing(dan, ann)]
  const answers = await Promise.all([byAnn(), byDan()])
  const [done, refusal] = answers.toSorted((one, other) => one.status - other.status)
  assert.deepEqual([done.status, refusal.status, refusal.code, refusal.reason], [200, 401, 'signed_out', 'removed'], 'whoever was removed meanwhile removes nobody')
  const [stays, left] = answers[0] === done ? [ann, dan] : [dan, ann]
  const team = await stays.call('GET', '/api/overview')
  assert.deepEqual(team.filter(({ isAdmin, leftAt }) => isAdmin && !leftAt).map(({ id }) => id), [stays.user.id])
  assert.ok(team.find(({ id }) => id === left.user.id).leftAt > 0)
})

test('a name that belongs to someone who left is refused with what to do about it, and the invitation still works', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  await remove(eve)
  const { code } = await ann.call('POST', '/api/invites')
  await assert.rejects(join('叶', code), refused('name_taken', /以前有人用过，那位同事已经离开.*让他回来/))
  await assert.rejects(join('丹', code), refused('name_taken', /已经有人用了.*重新登录码/))
  const other = await join('叶子', code)
  assert.notEqual(other.user.id, eve.user.id)
  assert.deepEqual(await titlesFor(other), [])
})

test('someone who left comes back as who they were, and as a member like any other', async () => {
  const [eve, cat] = [await joinNew('叶'), await joinNew('晨')]
  await sessionOf(eve, '叶给晨的', forSome([cat]))
  await promote(eve)
  const saved = (await eve.call('POST', '/api/invites', { self: true })).code
  await remove(eve)
  await assert.rejects(cat.call('POST', `/api/users/${eve.user.id}/relogin`), refused('forbidden'))
  await assert.rejects(ann.call('POST', '/api/users/nobody/relogin'), refused('bad_input'))
  await assert.rejects(promote(eve), refused('bad_input'))

  const toCat = await noticesFor(cat)
  const code = await codeFor(eve)
  assert.ok((await member(eve)).leftAt > 0, 'having a code is not using it')
  const back = await join('随便填', code)
  assert.deepEqual(back.user, { id: eve.user.id, name: '叶', isAdmin: false })
  const log = (await ann.call('GET', '/api/log')).map(({ name, text }) => name + text)
  assert.deepEqual(['安让 叶 回来，生成了登录码', '叶回到了团队'].map((line) => log.includes(line)), [true, true])
  await assert.rejects(eve.call('GET', '/api/me'), refused('signed_out'), 'logins from before stay ended')
  for (const old of [saved, code]) await assert.rejects(join('叶', old), refused('bad_code'))

  assert.deepEqual([await titlesFor(back), await titlesFor(cat), await toCat()], [[], [], []])
  assert.equal((await member(back)).leftAt, null)
  await remove(back) // they can leave again
  assert.ok((await member(back)).leftAt > 0)
})

test('what others shared with just them is over for someone who leaves, and stays so when they come back', async () => {
  const [eve, gus, dan, bob] = [await joinNew('叶'), await joinNew('古'), await joinNew('丹'), await joinNew('博')]
  const id = await sessionOf(bob, '博给几个人的', { visibility: 'people', grants: [eve, gus, dan].map(({ user }) => ({ userId: user.id, role: 'edit' })) })
  await sessionOf(bob, '全团队的', { visibility: 'team', role: 'view' })
  const sharedWith = async () => (await bob.call('GET', `/api/sessions/${id}`)).grants.map(({ name, role }) => `${name} ${role}`).sort()
  assert.deepEqual(await sharedWith(), ['丹 edit', '古 edit', '叶 edit'].sort())
  await remove(eve)
  assert.deepEqual(await sharedWith(), ['丹 edit', '古 edit'].sort(), 'its owner sees who can still open it')
  await removedByOlderServer(gus)
  assert.deepEqual(await sharedWith(), ['丹 edit'], 'also for whoever left while the server was an older one')

  for (const leaver of [eve, gus]) {
    const back = await join('', await codeFor(leaver))
    assert.deepEqual(await titlesFor(back), ['全团队的'], 'like everyone in the team')
    for (const what of ['', '/items']) await assert.rejects(back.call('GET', `/api/sessions/${id}${what}`), refused('not_found'))
    await assert.rejects(back.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' }), refused('not_found'))
  }
  assert.deepEqual(await sharedWith(), ['丹 edit'])
  await bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', grants: [{ userId: eve.user.id, role: 'view' }] })
  assert.deepEqual([await sharedWith(), (await bob.call('GET', '/api/sessions')).length], [['叶 view'], 2], 'until its owner shares it with them again')
})

test('whoever has the members on screen sees at once who came, who left, and who has what', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  await sessionOf(eve, '叶的')
  let told = []
  await new Promise((resolve) => void ann.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : told.push(type)), stop.signal))
  /** Whether she was told of a change because of this. */
  const hears = async (what) => {
    told = []
    const result = await what()
    for (let times = 0; times < 100 && !told.includes('sessions'); times++) await wait(10)
    return [told.includes('sessions'), result]
  }
  assert.equal((await hears(() => joinNew('菲')))[0], true)
  assert.equal((await hears(() => promote(dan)))[0], true)
  assert.equal((await hears(() => remove(eve)))[0], true)
  const code = await codeFor(eve)
  const [isTold, back] = await hears(() => join('', code))
  assert.equal(isTold, true)
  const { code: own } = await back.call('POST', '/api/invites', { self: true })
  assert.equal((await hears(() => join('', own)))[0], false, 'one more login is nothing to see')
})

test('whoever has the team’s sessions on screen, administrator or not, hears who came and left, and that the sessions of whoever left are gone', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  await sessionOf(eve, '全团队的', { visibility: 'team', role: 'view' })
  let told = []
  await new Promise((resolve) => void cat.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : told.push(type)), stop.signal))
  /** What her list has to choose from under “whose sessions” once she was told of this, and whose it says the session is. */
  const shows = async (what) => {
    told = []
    await what()
    for (let times = 0; times < 200 && !told.includes('sessions'); times++) await wait(10)
    assert.equal(told.includes('sessions'), true, `${what}`)
    const [people, sessions] = [await cat.call('GET', '/api/users'), await cat.call('GET', '/api/sessions')]
    return `${people.map(({ name }) => name).sort().join()}：${sessions.map(({ owner }) => owner).join()}`
  }
  const names = (...people) => people.sort().join()
  assert.equal(await shows(() => joinNew('菲')), `${names('安', '叶', '丹', '晨', '菲')}：叶`)
  assert.equal(await shows(() => remove(eve)), `${names('安', '丹', '晨', '菲')}：`)
  const code = await codeFor(eve)
  assert.equal(await shows(() => join('', code)), `${names('安', '叶', '丹', '晨', '菲')}：`)
})

test('a login that ended because someone was removed says so, beside the code that older programs know', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  const { code } = await eve.call('POST', '/api/host-codes')
  const computer = new ServerLink({ server, token: (await new ServerLink({ server }).call('POST', '/api/host-login', { code, name: '远程', place: 'ssh:x' })).token })
  const answerTo = async (link, where = '/api/me') => {
    const response = await fetch(server + where, { headers: { authorization: `Bearer ${link.token}` } })
    return [response.status, await response.json()]
  }
  const removed = [401, { code: 'signed_out', message: '你已经被移出这个团队。如果是误操作，请联系管理员', reason: 'removed' }]
  const ended = [401, { code: 'signed_out', message: '登录已失效，需要重新加入' }]
  await remove(eve)
  assert.deepEqual([await answerTo(eve), await answerTo(eve, '/api/events'), await answerTo(computer)], [removed, removed, removed])
  await app.stop()
  await start()
  assert.deepEqual(await answerTo(eve), removed, 'also after the server started again')
  assert.deepEqual(await answerTo({ token: 'wrong' }), ended)

  const back = await join('', await codeFor(eve))
  assert.deepEqual([await answerTo(eve), await answerTo(computer)], [ended, ended], 'they are in the team, but these are over')
  await back.call('POST', '/api/logout')
  assert.deepEqual(await answerTo(back), ended)
})

test('someone who left while the server was an older one comes back the same way', async () => {
  const eve = await joinNew('叶')
  await sessionOf(eve, '叶的', forSome([ann]))
  await removedByOlderServer(eve)
  const back = await join('叶', await codeFor(eve))
  assert.deepEqual([back.user, await titlesFor(back)], [{ id: eve.user.id, name: '叶', isAdmin: false }, ['叶的']], 'what that server kept is theirs again')
})

test('a code for coming back is no way in for an administrator who has to leave', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  await promote(dan)
  await remove(eve)
  const { code } = await dan.call('POST', `/api/users/${eve.user.id}/relogin`)
  await remove(dan)
  await assert.rejects(join('叶', code), refused('bad_code'))
  assert.equal((await join('叶', await codeFor(eve))).user.id, eve.user.id, 'another one works')
})

test('no code that someone who has to leave made works once they are gone; what others made, for themselves or for a colleague, does', async () => {
  const [dan, eve, cat] = [await joinNew('丹'), await joinNew('叶'), await joinNew('晨')]
  await promote(dan)
  const signIn = (code) => new ServerLink({ server }).call('POST', '/api/host-login', { code, name: '远程', place: 'ssh:x' })
  const ownCodes = async (person) => [(await person.call('POST', '/api/invites', { self: true })).code, (await person.call('POST', '/api/host-codes')).code]
  const relogin = (admin) => admin.call('POST', `/api/users/${eve.user.id}/relogin`).then(({ code }) => code)
  const [danJoins, danConnects] = await ownCodes(dan)
  const byDan = [(await dan.call('POST', '/api/invites', { many: true })).code, await relogin(dan)]
  const byAnn = [(await ann.call('POST', '/api/invites', { many: true })).code, await relogin(ann)]
  const [eveJoins, eveConnects] = await ownCodes(eve)
  await remove(dan)
  for (const code of [danJoins, ...byDan]) await assert.rejects(join('谁', code), refused('bad_code'))
  await assert.rejects(signIn(danConnects), refused('bad_code'))
  assert.equal((await eve.call('GET', '/api/me')).name, '叶', 'nobody signed her out')
  assert.equal((await join('', eveJoins)).user.id, eve.user.id, 'what others made for themselves is only theirs')
  await signIn(eveConnects)
  assert.equal((await join('路上的人', byAnn[0])).user.name, '路上的人')

  await join('', await codeFor(dan))
  for (const code of byDan) await assert.rejects(join('谁', code), refused('bad_code'), 'nor when they come back')
  assert.equal((await join('', byAnn[1])).user.id, eve.user.id)
})

test('the command on the server gives the same codes, while the server runs', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  await promote(eve)
  await remove(eve)
  const relogin = async (name, data = folder) => (await run(process.execPath, [fileURLToPath(new URL('../relogin.mjs', import.meta.url)), ...(name ? [name] : [])], { env: { DATA: data } })).stdout.trim()
  const said = await relogin('叶')
  assert.match(said, /^叶 已经离开团队，用这个邀请码可以回来，回来后先是普通成员（1 小时内有效）：[0-9a-f]{20}$/)
  const back = await join('', said.slice(-20))
  assert.deepEqual([back.user, await titlesFor(back)], [{ id: eve.user.id, name: '叶', isAdmin: false }, []])

  const lost = await relogin('安')
  assert.match(lost, /^安 重新登录的邀请码（1 小时内有效）：[0-9a-f]{20}$/)
  const again = await join('', lost.slice(-20))
  assert.deepEqual(again.user, ann.user, 'still the administrator')
  await assert.rejects(ann.call('GET', '/api/me'), refused('signed_out'))
  const [inTime, tooLate] = [(await relogin('安')).slice(-20), (await relogin('丹')).slice(-20)]
  const now = Date.now
  const later = async (minutes, code) => {
    Date.now = () => now() + minutes * 60_000
    return join('', code).finally(() => {
      Date.now = now
    })
  }
  assert.deepEqual((await later(59, inTime)).user, ann.user)
  await assert.rejects(later(61, tooLate), refused('bad_code'), 'it says an hour')
  assert.match(await relogin('没有的人'), /没有找到「没有的人」/)
  assert.match(await relogin(), /用法/)
  await assert.rejects(relogin('安', path.join(folder, 'elsewhere')), /没有找到 .*DATA 要和服务器用的一样/)
})
