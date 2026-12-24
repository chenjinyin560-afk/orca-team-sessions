/** Leaving the team and coming back: who has the sessions meanwhile. */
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

let folder
let app
let store
/** What the server wrote to its log since it started. */
let logged
let server
/** 安 is the administrator. */
let ann
let people
let stop

const file = () => path.join(folder, 'team-sessions.db')
const refused = (code, words = /./) => (error) => error.code === code && words.test(error.message)
const run = promisify(execFile)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function start() {
  store = new Store(file())
  logged = []
  app = createApp({ store, setupCode: 'setup', log: (line) => logged.push(line) })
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

/** Shared with somebody who is not in the team any more: when its owner leaves, whoever takes over sees it, and nobody else. */
const SHARED = { visibility: 'people' }
const UNSHARED = { visibility: 'private' }
const forSome = (...people) => ({ visibility: 'people', grants: people.map(([{ user }, role = 'view']) => ({ userId: user.id, role })) })

/** A session of theirs with one sentence in it. */
async function sessionOf(person, said, access = SHARED) {
  person.hostId ??= (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const about = { hostId: person.hostId, sourceId: `source ${said}`, title: said, project: 'web', remote: '', branch: 'main', commit: '', version: '1' }
  const { id } = await person.call('POST', '/api/sessions', { ...about, shared: true, access })
  await person.call('PUT', `/api/sessions/${id}/items`, { items: [{ id: `item ${said}`, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: said }] }], currentFrom: 0 })
  return id
}

/** One that the team stores by itself, and that its owner never decided about; `keepFor` says that the team does. */
async function storedOf(person, said) {
  person.hostId ??= (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const about = { hostId: person.hostId, sourceId: `source ${said}`, title: said, project: `项目 ${said}`, remote: 'git.example.com/web', branch: 'main', commit: '', version: '1', usedAt: Date.now() }
  const { id } = await person.call('POST', '/api/sessions', about)
  await person.call('PUT', `/api/sessions/${id}/items`, { items: [{ id: `item ${said}`, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: said }] }], currentFrom: 0 })
  return id
}

const remove = (leaver, successor) => ann.call('POST', `/api/users/${leaver.user.id}/remove`, { successorId: successor.user.id })
const handOver = (leaver, successor) => ann.call('POST', `/api/users/${leaver.user.id}/hand-over`, { successorId: successor.user.id })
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

test('when the one who took over leaves, too, everything in their care goes on to the next', async () => {
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  const first = await sessionOf(eve, '叶的')
  await sessionOf(dan, '丹的')
  await sessionOf(bob, '博给丹看的', { visibility: 'people', grants: [{ userId: dan.user.id, role: 'edit' }] })
  await remove(eve, dan)
  assert.deepEqual(await titlesFor(dan), ['丹的', '博给丹看的', '叶的'].sort())
  assert.deepEqual([(await member(dan)).sessions, (await member(dan)).kept], [1, 1], 'both go on when they leave')

  await remove(dan, cat)
  assert.deepEqual(await titlesFor(cat), ['丹的', '叶的'], 'not what someone who is still here only let them see')
  assert.equal(await copy(cat, first), '叶的')
  assert.deepEqual(await titlesFor(bob), ['博给丹看的'])
  await assert.rejects(bob.call('GET', `/api/sessions/${first}/items`), refused('not_found'))
  assert.deepEqual([(await member(eve)).keeper, (await member(dan)).keeper, (await member(cat)).kept], ['晨', '晨', 2])

  const fay = await joinNew('菲')
  await sessionOf(cat, '晨的')
  await remove(cat, fay)
  assert.deepEqual(await titlesFor(fay), ['丹的', '叶的', '晨的'].sort())
  const seen = await fay.call('GET', `/api/sessions/${first}`)
  assert.deepEqual([seen.owner, seen.ownerLeft, seen.mine, seen.canEdit, 'keeperId' in seen], ['叶', true, false, false, false], 'whose it was stays visible, and looking and copying is all they can do')
  await assert.rejects(fay.call('PATCH', `/api/sessions/${first}`, { visibility: 'team' }), refused('forbidden'))
  await assert.rejects(fay.call('DELETE', `/api/sessions/${first}`), refused('forbidden'))
})

test('whoever has a session in their care can open it from the list, and what was only for others stays so', async () => {
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  const id = await sessionOf(eve, '叶的')
  await sessionOf(eve, '给博的', { visibility: 'people', grants: [{ userId: bob.user.id, role: 'view' }] })
  const shown = async (person, where = '') => (await person.call('GET', `/api/sessions${where}`)).map(({ title, canOpen, canEdit, mine, preview }) => `${title} ${canOpen} ${canEdit} ${mine} ${preview?.text}`).sort()
  const both = ['叶的 true false false 叶的', '给博的 true false false 给博的'].sort()
  await remove(eve, dan)
  assert.deepEqual([await shown(dan), await shown(bob)], [both, [both.find((one) => one.startsWith('给博的'))]])
  await remove(dan, cat)
  assert.deepEqual(await shown(cat), both)
  await handOver(eve, bob)
  assert.deepEqual([await shown(bob), await shown(cat)], [both, []])
  const seen = await bob.call('GET', `/api/sessions/${id}`)
  assert.deepEqual([seen.canOpen, seen.preview.text, 'keeperId' in seen], [true, '叶的', false])
  assert.deepEqual(await shown(ann, '?everyones=1'), ['叶的 false false false undefined', '给博的 false false false undefined'].sort(), 'an administrator only learns that they exist')
})

test('whoever has a session in their care finds it by what was said in it, and nobody who had it before', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  const id = await sessionOf(eve, '叶的')
  const more = { id: 'more', kind: 'user', at: '2026-12-22T09:00:00.000Z', blocks: [{ t: 'text', text: '退款的回调还没有接' }] }
  await eve.call('POST', `/api/sessions/${id}/items`, { changes: [{ item: more, after: 'item 叶的', reset: false }] })
  const found = async (person, also = '') => (await person.call('GET', `/api/sessions?search=${encodeURIComponent('回调')}${also}`)).map(({ title, excerpt }) => `${title}：${excerpt}`)
  const there = ['叶的：退款的回调还没有接']
  assert.deepEqual([await found(eve), await found(dan)], [there, []])
  await remove(eve, dan)
  assert.deepEqual([await found(dan), await found(cat), await found(ann, '&everyones=1')], [there, [], []], 'nor an administrator, who only sees that it exists')
  await handOver(eve, cat)
  assert.deepEqual([await found(cat), await found(dan)], [there, []])
  const back = await join('', await codeFor(eve))
  assert.deepEqual([await found(back), await found(cat), await found(dan)], [there, there, []], 'whoever had it last may still look')
})

test('what someone did not share stays closed when they leave: to whoever takes over, administrator or not, to the next one, and to both when its owner is back', async () => {
  await keepFor(0)
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  const never = await storedOf(eve, '暗号甲')
  const stopped = await storedOf(eve, '暗号乙')
  for (const visibility of ['team', 'private']) await eve.call('PATCH', `/api/sessions/${stopped}`, { visibility })
  const shared = await sessionOf(eve, '暗号丙')
  const titles = async (person, where) => (await person.call('GET', `/api/sessions?${where}`)).map(({ title, canOpen, preview }) => `${title} ${canOpen} ${preview?.text}`).sort()
  const open = '暗号丙 true 暗号丙'
  /** In every way in which one gets at a session. */
  const isClosedTo = async (person) => {
    person.hostId ??= (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
    for (const id of [never, stopped]) {
      const asked = [['GET', ''], ['GET', '/items'], ['POST', '/messages', { text: '在吗' }], ['POST', '/takeover', { hostId: person.hostId, sourceId: 'a copy' }], ['PATCH', '', { visibility: 'team' }]]
      for (const [method, what, body] of asked) await assert.rejects(person.call(method, `/api/sessions/${id}${what}`, body), refused('not_found'), `${method} ${what}`)
    }
  }
  /** Who has them now is told of nothing but what was shared, wherever they look. */
  const hasOnlyShared = async (person) => {
    await isClosedTo(person)
    assert.deepEqual([await titles(person, ''), await titles(person, `search=${encodeURIComponent('暗号')}`), await person.call('GET', '/api/projects')], [[open], [open], ['web']])
  }
  const existing = ['暗号丙 false undefined', '暗号乙 false undefined', '暗号甲 false undefined'].sort()

  await remove(eve, ann) // she chooses herself
  await hasOnlyShared(ann)
  assert.deepEqual(await titles(ann, 'everyones=1'), existing.with(existing.indexOf('暗号丙 false undefined'), open), 'as an administrator she sees that they exist, as before')

  await handOver(eve, dan)
  await hasOnlyShared(dan)
  await isClosedTo(ann)
  await remove(dan, cat)
  await hasOnlyShared(cat)

  const back = await join('', await codeFor(eve))
  await hasOnlyShared(cat)
  await isClosedTo(ann)
  assert.deepEqual(await titles(back, ''), [open, '暗号乙 true 暗号乙', '暗号甲 true 暗号甲'].sort())
  const seen = await Promise.all([never, stopped, shared].map((id) => back.call('GET', `/api/sessions/${id}`)))
  assert.deepEqual(seen.map(({ visibility, grants }) => [visibility, grants.map(({ name }) => name).join()]), [['private', ''], ['private', ''], ['people', '晨']])

  // What they say from now on is not followed live either.
  const heard = []
  await new Promise((resolve) => void cat.listen('/api/events', ({ type, data }) => (type === 'connected' ? resolve() : type === 'items' && heard.push(data.sessionId)), stop.signal))
  for (const id of [never, stopped, shared]) await back.call('PUT', `/api/sessions/${id}/items`, { items: [{ id: `later ${id}`, kind: 'user', at: '2026-12-22T09:00:00.000Z', blocks: [{ t: 'text', text: '暗号丁' }] }], currentFrom: 0 })
  while (heard.length === 0) await wait(10) // the shared one comes last
  assert.deepEqual(heard, [shared])
  await isClosedTo(cat)
})

test('how many sessions nobody will open is known before someone is removed, and is told to them and to whoever takes over, without a title', async () => {
  await keepFor(0)
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  await storedOf(eve, '暗号甲')
  await sessionOf(eve, '暗号乙', UNSHARED)
  await sessionOf(eve, '叶共享的')
  await sessionOf(dan, '丹共享的')
  const counted = async (person) => {
    const { sessions, unshared, kept, keptUnshared } = await member(person)
    return [sessions, unshared, kept, keptUnshared]
  }
  assert.deepEqual([await counted(eve), await counted(dan)], [[3, 2, 0, 0], [1, 0, 0, 0]])
  const [toEve, toDan, toCat, toBob] = [await noticesFor(eve), await noticesFor(dan), await noticesFor(cat), await noticesFor(bob)]
  await remove(eve, dan)
  assert.deepEqual([await toEve(), await toDan()], [
    ['管理员 安 把你移出了团队，你在服务器上的会话交给了 丹。没有共享的 2 个，谁都打不开，丹 和管理员也不行'],
    ['管理员 安 移除了 叶，叶 在服务器上的会话交给了你。没有共享的 2 个，谁都打不开，你和管理员也不行']
  ])
  assert.deepEqual([await counted(eve), await counted(dan)], [[3, 2, 0, 0], [1, 0, 3, 2]], 'what goes on with him when he leaves, too')
  await remove(dan, cat)
  assert.deepEqual([await toDan(), await toCat()], [
    ['管理员 安 把你移出了团队，你在服务器上的会话交给了 晨'],
    ['管理员 安 移除了 丹，丹 在服务器上的会话交给了你，包括 丹 以前接手的 3 个。没有共享的 2 个，谁都打不开，你和管理员也不行']
  ])
  await handOver(eve, bob)
  assert.deepEqual(await toBob(), ['管理员 安 把 叶 留下的会话交给了你。没有共享的 2 个，谁都打不开，你和管理员也不行'])
})

test('taking over takes nothing away from those a session was shared with', async () => {
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  await sessionOf(eve, '给全团队的', { visibility: 'team', role: 'edit' })
  await sessionOf(eve, '给博的', { visibility: 'people', grants: [{ userId: bob.user.id, role: 'view' }] })
  await remove(eve, dan)
  await remove(dan, cat)
  assert.deepEqual([await titlesFor(cat), await titlesFor(bob)], [['给全团队的', '给博的'].sort(), ['给全团队的', '给博的'].sort()])
  assert.equal((await cat.call('GET', '/api/sessions')).find(({ title }) => title === '给全团队的').canEdit, true, 'like everyone in the team')
})

test('sessions go to someone who is here, and an administrator can hand them over once more', async () => {
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  const id = await sessionOf(eve, '叶的')
  await remove(dan, cat)
  await assert.rejects(remove(eve, dan), refused('bad_input', /还在团队里/))
  await assert.rejects(handOver(eve, cat), refused('bad_input', /已经离开/))
  await remove(eve, cat)
  await assert.rejects(remove(eve, bob), refused('bad_input'), 'they have left already')
  await assert.rejects(handOver(eve, dan), refused('bad_input', /还在团队里/))
  await assert.rejects(bob.call('POST', `/api/users/${eve.user.id}/hand-over`, { successorId: bob.user.id }), refused('forbidden'))

  const [toCat, toBob] = [await noticesFor(cat), await noticesFor(bob)]
  await handOver(eve, bob)
  assert.deepEqual([await toCat(), await toBob()], [['管理员 安 把 叶 留下的会话从你这里转给了 博'], ['管理员 安 把 叶 留下的会话交给了你']])
  assert.deepEqual([await titlesFor(cat), await titlesFor(bob)], [[], ['叶的']])
  assert.equal(await copy(bob, id), '叶的')
  assert.equal((await member(eve)).keeper, '博')
  assert.equal((await ann.call('GET', '/api/log'))[0].text, '把 叶 留下的会话交给 博')

  const fay = await joinNew('菲')
  const toFay = await noticesFor(fay)
  await remove(bob, fay)
  assert.deepEqual(await toFay(), ['管理员 安 移除了 博，博 在服务器上的会话交给了你，包括 博 以前接手的 1 个'])
  await ann.call('DELETE', `/api/sessions/${id}`)
  assert.deepEqual(await toFay(), ['管理员 安 从服务器删除了 叶 留下的会话「叶的」'])
})

test('whoever is to carry on for someone who leaves hears of no sessions where there are none, and has every one of a hundred and more', async () => {
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  const [toEve, toDan, toCat] = [await noticesFor(eve), await noticesFor(dan), await noticesFor(cat)]
  await remove(eve, dan)
  assert.deepEqual([await toEve(), await toDan()], [['管理员 安 把你移出了团队'], ['管理员 安 移除了 叶。叶 在服务器上没有会话，没有要你接手的']])
  assert.deepEqual([(await member(eve)).keeper, (await member(dan)).kept], [null, 0])

  const MANY = 120
  await sessionOf(bob, '第 0 个')
  await Promise.all(Array.from({ length: MANY - 1 }, (_, at) => sessionOf(bob, `第 ${at + 1} 个`)))
  await remove(bob, dan)
  assert.deepEqual(await toDan(), ['管理员 安 移除了 博，博 在服务器上的会话交给了你'])
  assert.deepEqual([(await member(bob)).sessions, (await member(bob)).keeper, (await member(dan)).kept], [MANY, '丹', MANY])
  await remove(dan, cat)
  assert.deepEqual(await toCat(), [`管理员 安 移除了 丹，丹 在服务器上的会话交给了你，包括 丹 以前接手的 ${MANY} 个`])
  assert.deepEqual([(await member(bob)).keeper, (await member(dan)).keeper, (await member(cat)).kept], ['晨', null, MANY])
  const titles = (await cat.call('GET', `/api/sessions?limit=${MANY + 1}`)).map(({ title }) => title)
  assert.deepEqual(titles.sort(), Array.from({ length: MANY }, (_, at) => `第 ${at} 个`).sort())
})

const keepFor = (keepDays) => ann.call('PUT', '/api/rules', { repositories: ['git.example.com'], visibility: 'private', keepDays })
/** As if nobody had used, or shared, anything for this long. */
function letGetOld(days) {
  const other = new DatabaseSync(file())
  const then = Date.now() - days * 86_400_000
  other.prepare('UPDATE sessions SET updated_at = ?, decided_at = ? WHERE decided_at IS NOT NULL').run(then, then)
  other.prepare('UPDATE sessions SET updated_at = ?').run(then)
  other.close()
}

test('that a session was deleted for want of use, those hear who have it, or could see it from someone who left', async () => {
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  await sessionOf(eve, '叶的')
  await sessionOf(eve, '给博的', { visibility: 'people', grants: [{ userId: bob.user.id, role: 'view' }] })
  await sessionOf(cat, '晨的', { visibility: 'team' })
  await sessionOf(cat, '晨自己看的', UNSHARED)
  await sessionOf(eve, '叶没有共享的', UNSHARED)
  await remove(eve, dan)
  await remove(dan, cat)
  letGetOld(40)
  const { id: hostId } = await cat.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  await cat.call('POST', '/api/sessions', { hostId, sourceId: 'never arrived', title: '没传成的', project: 'web', remote: 'git.example.com/web', usedAt: Date.now() })
  await cat.call('POST', '/api/sessions', { hostId, sourceId: 'new', title: '新的', project: 'web', shared: true, access: { visibility: 'team' } })
  const [toAnn, toCat, toBob] = [await noticesFor(ann), await noticesFor(cat), await noticesFor(bob)]
  const aboutUse = (heard) => heard.filter((text) => text.includes('天没用，')).filter((text) => !text.startsWith('管理员')).sort()
  await keepFor(30)
  assert.deepEqual([aboutUse(await toAnn()), aboutUse(await toCat()), aboutUse(await toBob())], [
    [],
    ['你共享的会话「晨的」30 天没用，已经从服务器删除', '叶 留下的 2 个会话 30 天没用，已经从服务器删除：「叶的」「给博的」'],
    ['叶 留下的会话「给博的」30 天没用，已经从服务器删除']
  ])
  assert.deepEqual(await titlesFor(cat), [])
  assert.deepEqual(await ann.call('GET', '/api/sessions?everyones=1'), [], 'what 叶 had not shared is gone as well, and nobody read its title')
})

test('of many sessions that are deleted at once, one hears once', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  for (const said of ['一', '二', '三', '四', '五']) await sessionOf(eve, said)
  await remove(eve, dan)
  letGetOld(40)
  const toDan = await noticesFor(dan)
  await keepFor(30)
  const [text, ...more] = (await toDan()).filter((one) => !one.startsWith('管理员'))
  assert.match(text, /^叶 留下的 5 个会话 30 天没用，已经从服务器删除：(「.」){3}等$/)
  assert.deepEqual(more, [])
})

test('what got old while the server did not run is not deleted before those with an Orca open are back, who then hear of it', async (t) => {
  const eve = await joinNew('叶')
  await sessionOf(eve, '叶共享的', { visibility: 'team' })
  await keepFor(30)
  await app.stop()
  letGetOld(40)
  t.mock.timers.enable({ apis: ['setInterval'] }) // the server looks every hour
  await start()
  assert.deepEqual(await titlesFor(eve), ['叶共享的'], 'nobody is connected yet who could hear of it')
  const toEve = await noticesFor(eve)
  t.mock.timers.tick(3_600_000)
  assert.deepEqual(await toEve(), ['你共享的会话「叶共享的」30 天没用，已经从服务器删除'])
  assert.deepEqual(await titlesFor(eve), [])
})

test('when what got old cannot be deleted, the server goes on, and deletes it when it looks the next time', async (t) => {
  const eve = await joinNew('叶')
  await sessionOf(eve, '叶共享的', { visibility: 'team' })
  await keepFor(30)
  await app.stop()
  letGetOld(40)
  t.mock.timers.enable({ apis: ['setInterval'] })
  await start()
  const toEve = await noticesFor(eve)
  // Nobody waits for an answer when the hour is up: what fails then would end the server for everyone.
  const full = t.mock.method(store, 'deleteSession', () => {
    throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR', errcode: 13 })
  })
  t.mock.timers.tick(3_600_000)
  assert.deepEqual([await titlesFor(eve), logged.map((line) => line.split('\n')[0])], [['叶共享的'], ['Error: database or disk is full']])
  full.mock.restore()
  t.mock.timers.tick(3_600_000)
  assert.deepEqual(await titlesFor(eve), [])
  assert.deepEqual((await toEve()).filter((text) => text.includes('天没用')), ['你共享的会话「叶共享的」30 天没用，已经从服务器删除'])
})

/** Makes the database what the server of 2e34475 would have left behind after these people left. */
async function removedByOlderServer(...steps) {
  await app.stop()
  new Store(file()).close()
  const old = new DatabaseSync(file())
  old.exec('DROP INDEX IF EXISTS sessions_by_keeper')
  if (old.prepare('PRAGMA table_info(sessions)').all().some(({ name }) => name === 'keeper_id')) old.exec('ALTER TABLE sessions DROP COLUMN keeper_id')
  steps.forEach(([leaver, successor], at) => {
    old.prepare('UPDATE users SET left_at = ? WHERE id = ?').run(at + 1, leaver.user.id)
    old.prepare('DELETE FROM tokens WHERE user_id = ?').run(leaver.user.id)
    old.prepare(`INSERT INTO grants SELECT id, ?, 'view' FROM sessions WHERE owner_id = ? ON CONFLICT DO NOTHING`).run(successor.user.id, leaver.user.id)
    old.prepare(`UPDATE sessions SET visibility = 'people' WHERE owner_id = ? AND visibility = 'private'`).run(leaver.user.id)
    old.prepare('INSERT INTO log VALUES (?, ?, ?)').run(at + 1, ann.user.id, `移除了 ${leaver.user.name}，会话交给 ${successor.user.name}`)
  })
  old.close()
  await start()
}

test('a database from before anyone was responsible: who that is follows from what was written down', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  const id = await sessionOf(eve, '叶的', { visibility: 'people', grants: [{ userId: dan.user.id, role: 'view' }, { userId: cat.user.id, role: 'view' }] })
  await removedByOlderServer([eve, dan])
  assert.deepEqual([(await member(eve)).keeper, (await member(dan)).kept, (await member(cat)).kept], ['丹', 1, 0], 'cat may see it, but did not get it')
  await remove(dan, cat)
  assert.equal((await member(eve)).keeper, '晨')
  assert.equal(await copy(cat, id), '叶的')
})

test('sessions that an older server left with nobody are pointed out, and can be handed over', async () => {
  const [eve, dan, cat, gus] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('古')]
  const id = await sessionOf(eve, '叶的', forSome([ann]))
  await sessionOf(gus, '古的')
  await removedByOlderServer([eve, dan], [dan, cat], [gus, cat])
  assert.deepEqual([(await member(eve)).keeper, (await member(eve)).sessions, (await member(gus)).keeper], [null, 1, '晨'])
  await assert.rejects(cat.call('GET', `/api/sessions/${id}/items`), refused('not_found'), 'nobody decided that')
  await handOver(eve, cat)
  assert.deepEqual([(await member(eve)).keeper, await copy(cat, id)], ['晨', '叶的'])

  const unknown = await joinNew('无')
  await sessionOf(unknown, '无的')
  await removedByOlderServer([unknown, cat])
  await app.stop()
  const old = new DatabaseSync(file())
  old.exec('DELETE FROM log; UPDATE sessions SET keeper_id = NULL')
  old.close()
  await start()
  assert.equal((await member(unknown)).keeper, null, 'without a record it is not guessed')
  await handOver(unknown, cat)
  assert.equal((await member(unknown)).keeper, '晨')
})

test('whoever got someone’s sessions from an older server does not have them any more once they are handed over to somebody else', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  const id = await sessionOf(eve, '叶的', forSome([ann]))
  await removedByOlderServer([eve, dan])
  assert.equal(await copy(dan, id), '叶的')
  await handOver(eve, cat)
  assert.equal(await copy(cat, id), '叶的')
  assert.deepEqual(await titlesFor(dan), [], 'as when this server had given them to him')
  await assert.rejects(dan.call('GET', `/api/sessions/${id}/items`), refused('not_found'))
})

test('whoever got someone’s sessions from an older server still has what its owner let them write into, when they are handed over to somebody else', async () => {
  const [eve, dan, cat, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('博')]
  await sessionOf(eve, '叶让丹写的', { visibility: 'people', grants: [{ userId: dan.user.id, role: 'edit' }, { userId: bob.user.id, role: 'view' }] })
  await sessionOf(eve, '叶给博看的', { visibility: 'people', grants: [{ userId: bob.user.id, role: 'view' }] })
  await removedByOlderServer([eve, dan])
  assert.deepEqual([await titlesFor(dan), await titlesFor(bob)], [['叶让丹写的', '叶给博看的'].sort(), ['叶让丹写的', '叶给博看的'].sort()])
  await handOver(eve, cat)
  assert.deepEqual([await titlesFor(dan), await titlesFor(bob)], [['叶让丹写的'], ['叶让丹写的', '叶给博看的'].sort()], 'that he may write says that its owner shared it with him; nobody else loses anything')
})

test('what an older server let whoever took over open, though it was not shared, is closed after the update; so is what a server before this one did when its owner came back', async () => {
  await keepFor(0)
  const [eve, dan, bob] = [await joinNew('叶'), await joinNew('丹'), await joinNew('博')]
  const never = await storedOf(eve, '从没共享过')
  const stopped = await storedOf(eve, '停止了共享')
  for (const visibility of ['team', 'private']) await eve.call('PATCH', `/api/sessions/${stopped}`, { visibility })
  await sessionOf(eve, '只给丹看的', forSome([dan]))
  await sessionOf(eve, '给博看的', forSome([bob]))
  await sessionOf(eve, '丹能写的', forSome([dan, 'edit']))
  await removedByOlderServer([eve, dan])
  const isClosed = async (id) => {
    for (const what of ['', '/items']) for (const person of [dan, ann]) await assert.rejects(person.call('GET', `/api/sessions/${id}${what}`), refused('not_found'))
  }
  for (const when of ['the update', 'the next start']) {
    assert.deepEqual([await titlesFor(dan), await titlesFor(bob)], [['丹能写的', '给博看的'].sort(), ['给博看的']], `${when}: of what is only for him to read, there is no telling whether its owner shared it`)
    for (const id of [never, stopped]) await isClosed(id)
    assert.deepEqual([(await member(eve)).unshared, (await member(dan)).keptUnshared], [3, 3], when)
    await app.stop()
    await start()
  }

  const back = await join('', await codeFor(eve))
  await app.stop()
  // As the server before this one left it: whoever had taken over was on the list of what nobody had ever decided about.
  const old = new DatabaseSync(file())
  old.prepare(`UPDATE sessions SET visibility = 'people' WHERE id = ?`).run(never)
  old.prepare(`INSERT INTO grants VALUES (?, ?, 'view')`).run(never, dan.user.id)
  old.close()
  await start()
  await isClosed(never)
  const { visibility, grants } = await back.call('GET', `/api/sessions/${never}`)
  assert.deepEqual([visibility, grants], ['private', []])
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
  const [dan, cat] = [await joinNew('丹'), await joinNew('晨')]
  await promote(dan)
  const removing = (admin, other) => beginToAsk(admin, `/api/users/${other.user.id}/remove`, { successorId: cat.user.id })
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
  await remove(eve, dan)
  const { code } = await ann.call('POST', '/api/invites')
  await assert.rejects(join('叶', code), refused('name_taken', /以前有人用过，那位同事已经离开.*让他回来/))
  await assert.rejects(join('丹', code), refused('name_taken', /已经有人用了.*重新登录码/))
  const other = await join('叶子', code)
  assert.notEqual(other.user.id, eve.user.id)
  assert.deepEqual(await titlesFor(other), [])
})

test('someone who left comes back as who they were, and their own sessions are theirs again', async () => {
  const [eve, dan, cat, gus] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨'), await joinNew('古')]
  await sessionOf(gus, '古的')
  await remove(gus, eve)
  const own = await sessionOf(eve, '叶自己的')
  await sessionOf(eve, '全团队的', { visibility: 'team', role: 'view' })
  await promote(eve)
  const saved = (await eve.call('POST', '/api/invites', { self: true })).code
  await remove(eve, dan)
  await remove(dan, cat)
  await assert.rejects(cat.call('POST', `/api/users/${eve.user.id}/relogin`), refused('forbidden'))
  await assert.rejects(ann.call('POST', '/api/users/nobody/relogin'), refused('bad_input'))
  await assert.rejects(promote(eve), refused('bad_input'))

  const toCat = await noticesFor(cat)
  const code = await codeFor(eve)
  assert.ok((await member(eve)).leftAt > 0, 'having a code is not using it')
  const back = await join('随便填', code)
  assert.deepEqual(back.user, { id: eve.user.id, name: '叶', isAdmin: false })
  assert.deepEqual(await toCat(), ['叶 回到了团队，之前交给你的会话现在由 叶 自己负责，共享过的你仍然能看'])
  const log = (await ann.call('GET', '/api/log')).map(({ name, text }) => name + text)
  assert.deepEqual(['安让 叶 回来，生成了登录码', '叶回到了团队'].map((line) => log.includes(line)), [true, true])
  await assert.rejects(eve.call('GET', '/api/me'), refused('signed_out'), 'logins from before stay ended')
  for (const old of [saved, code]) await assert.rejects(join('叶', old), refused('bad_code'))

  assert.deepEqual(await titlesFor(back), ['全团队的', '叶自己的'].sort(), 'what they had got from others is with whoever has it now')
  assert.deepEqual(await titlesFor(cat), ['全团队的', '古的', '叶自己的'].sort())
  assert.deepEqual([(await member(back)).leftAt, (await member(back)).keeper, (await member(cat)).kept], [null, null, 1])
  const seen = await back.call('GET', `/api/sessions/${own}`)
  assert.deepEqual([seen.mine, seen.ownerLeft, seen.visibility, seen.grants.map(({ name, role }) => `${name} ${role}`)], [true, false, 'people', ['晨 view']], 'they see who else can look')

  await back.call('PATCH', `/api/sessions/${own}`, { visibility: 'people', role: 'view', grants: [] })
  await assert.rejects(cat.call('GET', `/api/sessions/${own}`), refused('not_found'), 'and decide about it')
  const fay = await joinNew('菲')
  await remove(back, fay)
  assert.deepEqual(await titlesFor(fay), ['全团队的', '叶自己的'].sort(), 'they can leave again')
})

test('what others shared with just them is over for someone who leaves, and stays so when they come back', async () => {
  const [eve, gus, dan, bob] = [await joinNew('叶'), await joinNew('古'), await joinNew('丹'), await joinNew('博')]
  const id = await sessionOf(bob, '博给几个人的', { visibility: 'people', grants: [eve, gus, dan].map(({ user }) => ({ userId: user.id, role: 'edit' })) })
  await sessionOf(bob, '全团队的', { visibility: 'team', role: 'view' })
  const sharedWith = async () => (await bob.call('GET', `/api/sessions/${id}`)).grants.map(({ name, role }) => `${name} ${role}`).sort()
  assert.deepEqual(await sharedWith(), ['丹 edit', '古 edit', '叶 edit'].sort())
  await remove(eve, dan)
  assert.deepEqual(await sharedWith(), ['丹 edit', '古 edit'].sort(), 'its owner sees who can still open it')
  await removedByOlderServer([gus, dan])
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
  let days = 1_000
  /** What she was told because of this: until the next thing that everyone hears of. */
  const hears = async (what) => {
    told = []
    const result = await what()
    await keepFor(++days)
    while (!told.includes('notice')) await wait(10)
    return [told.includes('sessions'), result]
  }
  assert.equal((await hears(() => joinNew('菲')))[0], true)
  assert.equal((await hears(() => promote(dan)))[0], true)
  assert.equal((await hears(() => remove(eve, dan)))[0], true)
  assert.equal((await hears(() => handOver(eve, cat)))[0], true)
  const code = await codeFor(eve)
  const [isTold, back] = await hears(() => join('', code))
  assert.equal(isTold, true)
  const { code: own } = await back.call('POST', '/api/invites', { self: true })
  assert.equal((await hears(() => join('', own)))[0], false, 'one more login is nothing to see')
})

test('whoever has the team’s sessions on screen, administrator or not, hears who came and left, and whose sessions there are then', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  await sessionOf(eve, '全团队的', { visibility: 'team', role: 'view' })
  let told = []
  await new Promise((resolve) => void cat.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : told.push(type)), stop.signal))
  let days = 2_000
  /** What her list has to choose from under “whose sessions” once she was told of this, and whose it says the session is. */
  const shows = async (what) => {
    told = []
    await what()
    await keepFor(++days) // everyone hears of that
    while (!told.includes('notice')) await wait(10)
    assert.equal(told.includes('sessions'), true, `${what}`)
    const [people, [session]] = [await cat.call('GET', '/api/users'), await cat.call('GET', '/api/sessions')]
    return `${people.map(({ name }) => name).sort().join()}：${session.owner}${session.ownerLeft ? '，已离开' : ''}`
  }
  const names = (...people) => people.sort().join()
  assert.equal(await shows(() => joinNew('菲')), `${names('安', '叶', '丹', '晨', '菲')}：叶`)
  assert.equal(await shows(() => remove(eve, dan)), `${names('安', '丹', '晨', '菲')}：叶，已离开`)
  assert.equal(await shows(() => handOver(eve, cat)), `${names('安', '丹', '晨', '菲')}：叶，已离开`)
  const code = await codeFor(eve)
  assert.equal(await shows(() => join('', code)), `${names('安', '叶', '丹', '晨', '菲')}：叶`)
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
  await remove(eve, dan)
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

test('someone who left before anyone was responsible comes back the same way', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  const id = await sessionOf(eve, '叶的', forSome([ann]))
  await removedByOlderServer([eve, dan])
  const back = await join('叶', await codeFor(eve))
  assert.deepEqual([(await back.call('GET', `/api/sessions/${id}`)).mine, await titlesFor(dan)], [true, ['叶的']])
})

test('what was not shared is its owner’s alone when they come back, also when their computer brings everything again', async () => {
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com'], visibility: 'private', keepDays: 0 })
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  const { id: hostId } = await eve.call('POST', '/api/hosts', { name: '电脑', place: 'local' })
  const items = [{ id: 'same', kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: '你好' }] }]
  const ids = []
  for (const sourceId of ['original', 'copy']) {
    const { id } = await eve.call('POST', '/api/sessions', { hostId, sourceId, title: sourceId, project: 'web', remote: 'git.example.com/web', usedAt: Date.now() })
    await eve.call('PUT', `/api/sessions/${id}/items`, { items, currentFrom: 0 })
    ids.push(id)
  }
  await remove(eve, dan)
  const back = await join('叶', await codeFor(eve))
  await back.call('PUT', `/api/sessions/${ids[1]}/items`, { items, currentFrom: 0 })
  for (const id of ids) assert.equal((await back.call('GET', `/api/sessions/${id}`)).visibility, 'private')
  assert.deepEqual(await titlesFor(dan), [])
})

test('a code for coming back is no way in for an administrator who has to leave', async () => {
  const [eve, dan, cat] = [await joinNew('叶'), await joinNew('丹'), await joinNew('晨')]
  await promote(dan)
  await remove(eve, cat)
  const { code } = await dan.call('POST', `/api/users/${eve.user.id}/relogin`)
  await remove(dan, cat)
  await assert.rejects(join('叶', code), refused('bad_code'))
  assert.equal((await join('叶', await codeFor(eve))).user.id, eve.user.id, 'another one works')
})

test('no code that someone who has to leave made, or may know, works once they are gone', async () => {
  const [dan, eve, cat] = [await joinNew('丹'), await joinNew('叶'), await joinNew('晨')]
  await promote(dan)
  const signIn = (code) => new ServerLink({ server }).call('POST', '/api/host-login', { code, name: '远程', place: 'ssh:x' })
  const ownCodes = async (person) => [(await person.call('POST', '/api/invites', { self: true })).code, (await person.call('POST', '/api/host-codes')).code]
  const relogin = (admin) => admin.call('POST', `/api/users/${eve.user.id}/relogin`).then(({ code }) => code)
  const [danJoins, danConnects] = await ownCodes(dan)
  const forOthers = [(await dan.call('POST', '/api/invites')).code, await relogin(dan), (await ann.call('POST', '/api/invites')).code, await relogin(ann)]
  const [eveJoins, eveConnects] = await ownCodes(eve)
  await remove(dan, cat)
  for (const code of [danJoins, ...forOthers]) await assert.rejects(join('谁', code), refused('bad_code'))
  await assert.rejects(signIn(danConnects), refused('bad_code'))
  assert.equal((await eve.call('GET', '/api/me')).name, '叶', 'nobody signed her out')
  assert.equal((await join('', eveJoins)).user.id, eve.user.id, 'what others made for themselves is only theirs')
  await signIn(eveConnects)

  await join('', await codeFor(dan))
  for (const code of forOthers) await assert.rejects(join('谁', code), refused('bad_code'), 'nor when they come back')
  assert.equal((await join('', await relogin(ann))).user.id, eve.user.id, 'a new one does')
})

test('the command on the server gives the same codes, while the server runs', async () => {
  const [eve, dan] = [await joinNew('叶'), await joinNew('丹')]
  await promote(eve)
  await remove(eve, dan)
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
