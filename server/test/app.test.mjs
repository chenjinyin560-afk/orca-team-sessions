import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { mayHaveArrived, ServerLink } from '../../host/link.mjs'
import { recordFolder } from '../../host/record-file.mjs'
import { createApp } from '../app.mjs'
import { Store } from '../store.mjs'

const store = new Store(':memory:')
/** What the server wrote to its log. */
const logged = []
const app = createApp({ store, setupCode: 'setup', log: (line) => logged.push(line) })
const stop = new AbortController()
let server
let ann
let bob
let cat

const guest = () => new ServerLink({ server })
const refused = (code) => (error) => error.code === code
const item = (id, text) => ({ id, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text }] })

async function join(name, code) {
  const { token } = await guest().call('POST', '/api/join', { name, code })
  const link = new ServerLink({ server, token })
  return Object.assign(link, { user: await link.call('GET', '/api/me') })
}

async function computerOf(person) {
  const { id } = await person.call('POST', '/api/hosts', { name: `${person.user.name} 的电脑`, place: 'local' })
  return id
}

async function shareAs(person, fields = {}) {
  const hostId = person.hostId ??= await computerOf(person)
  const { id } = await person.call('POST', '/api/sessions', {
    hostId, sourceId: `source-${Math.random()}`, title: '修登录', project: 'web', branch: 'main', commit: 'abc', remote: 'git.example.com/web', version: '1',
    shared: true, access: { visibility: 'team', role: 'view', ...fields }
  })
  await person.call('PUT', `/api/sessions/${id}/items`, { items: [item('1', '一'), item('2', '二')], currentFrom: 0 })
  return id
}

before(async () => {
  // Some tests keep this process busy for seconds. After that, a request can go out on a connection that the server is just ending for want of use.
  app.server.keepAliveTimeout = 0
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
  ann = await join('安', 'setup')
  bob = await join('博', (await ann.call('POST', '/api/invites')).code)
  cat = await join('晨', (await ann.call('POST', '/api/invites')).code)
})

after(async () => {
  stop.abort()
  await app.stop()
})

test('joining needs a code that works once, and only the first person is the administrator', async () => {
  assert.equal(ann.user.isAdmin, true)
  assert.equal(bob.user.isAdmin, false)
  const { code } = await ann.call('POST', '/api/invites')
  assert.match(code, /^[0-9a-f]{20}$/, 'nothing that a command line could take for an option')
  await assert.rejects(guest().call('POST', '/api/join', { name: '丁', code: 'setup' }), refused('bad_code'))
  await join('丁', code)
  await assert.rejects(guest().call('POST', '/api/join', { name: '戊', code }), refused('bad_code'))
  await assert.rejects(bob.call('POST', '/api/invites'), refused('forbidden'))
  await assert.rejects(new ServerLink({ server, token: 'wrong' }).call('GET', '/api/me'), refused('signed_out'))
})

test('of two people who use the same invitation at the same moment, one gets in', async () => {
  const { code } = await ann.call('POST', '/api/invites')
  const members = async () => (await ann.call('GET', '/api/users')).length
  const before = await members()
  const results = await Promise.allSettled(['同时一', '同时二'].map((name) => join(name, code)))
  assert.deepEqual(results.map(({ reason }) => reason?.code ?? 'in').sort(), ['bad_code', 'in'])
  assert.equal(await members(), before + 1)
})

/** Does `work` as if this much time had passed. */
async function later(time, work) {
  const now = Date.now
  Date.now = () => now() + time
  try {
    return await work()
  } finally {
    Date.now = now
  }
}

test('a code works until its time is up: a week to join, an hour to sign in again, five minutes to connect a computer', async () => {
  const late = await join('来得晚的人', (await ann.call('POST', '/api/invites')).code)
  const [WEEK, MINUTE] = [7 * 86_400_000, 60_000]
  const kinds = {
    'to connect a computer': [5 * MINUTE, () => late.call('POST', '/api/host-codes'), (code) => guest().call('POST', '/api/host-login', { code, name: '远程', place: 'ssh:late' })],
    'to join': [WEEK, () => ann.call('POST', '/api/invites'), (code) => join('快过期才来的人', code)],
    'to join from another computer': [WEEK, () => bob.call('POST', '/api/invites', { self: true }), (code) => join('', code)],
    'to sign in again': [60 * MINUTE, () => ann.call('POST', `/api/users/${late.user.id}/relogin`), (code) => join('', code)]
  }
  for (const [name, [lifetime, make, use]] of Object.entries(kinds)) {
    const { code: over } = await make()
    await later(lifetime + 1_000, () => assert.rejects(use(over), refused('bad_code'), name))
    const { code } = await make()
    await later(lifetime - 10_000, () => use(code))
  }
})

test('the same person can join from a second computer, and leave one of them', async () => {
  const { code } = await bob.call('POST', '/api/invites', { self: true })
  const again = await join('随便写', code)
  assert.deepEqual(again.user, bob.user)
  await again.call('POST', '/api/logout')
  await assert.rejects(again.call('GET', '/api/me'), refused('signed_out'))
  assert.equal((await bob.call('GET', '/api/me')).id, bob.user.id)
})

test('the whole team can read a team session, but not change it or write into it', async () => {
  const id = await shareAs(ann)
  const seen = (await bob.call('GET', '/api/sessions')).find((session) => session.id === id)
  assert.deepEqual([seen.owner, seen.mine, seen.canEdit, seen.sourceId], ['安', false, false, undefined])
  assert.equal((await bob.call('GET', `/api/sessions/${id}/items`)).length, 2)
  await assert.rejects(bob.call('POST', `/api/sessions/${id}/messages`, { text: '你好' }), refused('forbidden'))
  await assert.rejects(bob.call('PUT', `/api/sessions/${id}/items`, { items: [], currentFrom: 0 }), refused('forbidden'))
  await assert.rejects(bob.call('DELETE', `/api/sessions/${id}`), refused('forbidden'))
  const about = async (person) => {
    const { visits, grants } = await person.call('GET', `/api/sessions/${id}`)
    return [visits?.map(({ name, kind }) => `${name} ${kind}`), grants]
  }
  assert.deepEqual([await about(ann), await about(bob)], [[['博 view'], []], [undefined, undefined]], 'who came, and who may come, is for its owner to know')
})

test('a session for some people stays hidden from the others', async () => {
  const id = await shareAs(ann, { visibility: 'people' })
  await assert.rejects(bob.call('GET', `/api/sessions/${id}/items`), refused('not_found'))
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', role: 'view', grants: [{ userId: bob.user.id, role: 'edit' }] })
  const session = (await bob.call('GET', '/api/sessions')).find((one) => one.id === id)
  assert.equal(session.canEdit, true)
  assert.equal((await cat.call('GET', '/api/sessions')).some((one) => one.id === id), false)
  const own = (await ann.call('GET', '/api/sessions')).find((one) => one.id === id)
  assert.deepEqual([own.grants, session.grants], [[{ userId: bob.user.id, name: '博', role: 'edit' }], undefined], 'its owner reads in the list who may do what, and nobody else does')
  await assert.rejects(cat.call('POST', `/api/sessions/${id}/takeover`, { hostId: await computerOf(cat), sourceId: 'x' }), refused('not_found'))
})

/**
 * Whatever this person's Orca hears of sessions and rules, from now on. Since sessions that are shared with somebody by name
 * are told to them, also what came while they were away, there is that besides: circle-passes.test.mjs is about it, and it is left out here.
 */
async function hearing(person, until = stop.signal) {
  const heard = []
  const isBesides = ({ type, data }) => type === 'session-circle.inbox' || (type === 'notice' && !data.text.startsWith('管理员 '))
  await new Promise((resolve) => void person.listen('/api/events', (event) => {
    if (event.type === 'connected') return resolve()
    if (!isBesides(event)) heard.push({ type: event.type, ...event.data })
  }, until))
  return heard
}

test('whoever deletes what they alone can see does not delete what they shared from elsewhere meanwhile (the first review of matrix-gaps, 4)', async () => {
  const id = await shareAs(ann, { visibility: 'private' })
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' }) // in another window
  await assert.rejects(ann.call('DELETE', `/api/sessions/${id}?ifPrivate=1`), (error) => error.code === 'shared_meanwhile' && error.message === '它刚在别处共享给了同事。看一眼现在谁能看，再决定')
  assert.equal((await bob.call('GET', `/api/sessions/${id}`)).title, '修登录')
  await ann.call('DELETE', `/api/sessions/${id}`)
  await assert.rejects(ann.call('GET', `/api/sessions/${id}`), refused('not_found'))
})

test('of a session for some people, only they hear that something changed', async () => {
  const id = await shareAs(ann, { visibility: 'people', grants: [{ userId: bob.user.id, role: 'view' }] })
  const [toBob, toCat] = [await hearing(bob), await hearing(cat)]
  await ann.call('POST', `/api/sessions/${id}/items`, { changes: [{ item: item('3', '三'), after: '2', reset: false }] })
  await ann.call('PUT', `/api/sessions/${id}/items`, { items: [item('1', '一')], currentFrom: 0 })
  await ann.call('PUT', `/api/sessions/${id}/state`, { hostId: ann.hostId, state: 'working' })
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', role: 'view', grants: [{ userId: bob.user.id, role: 'edit' }] })
  await ann.call('DELETE', `/api/sessions/${id}`)
  await setRules({ keepDays: 3_000 }) // everyone hears of that
  const isRule = ({ type }) => type === 'notice'
  while (![toBob, toCat].every((heard) => heard.some(isRule))) await wait(10)
  assert.deepEqual(toCat.map(({ type }) => type), ['notice'])
  assert.deepEqual(toBob.map(({ type }) => type), ['items', 'sessions', 'items', 'sessions', 'sessions', 'sessions', 'notice'])
  await setRules()
})

test('the owner of a session hears that somebody opened it, as often as that is noted, and nobody else does', async () => {
  const id = await shareAs(ann)
  const close = new AbortController()
  const [toAnn, toCat] = [await hearing(ann, close.signal), await hearing(cat, close.signal)]
  for (let times = 0; times < 2; times++) await bob.call('GET', `/api/sessions/${id}/items`)
  await ann.call('GET', `/api/sessions/${id}/items`)
  await setRules({ keepDays: 3_000 }) // everyone hears of that
  while (![toAnn, toCat].every((heard) => heard.some(({ type }) => type === 'notice'))) await wait(10)
  assert.deepEqual([toAnn, toCat].map((heard) => heard.map(({ type }) => type)), [['sessions', 'notice'], ['notice']])
  close.abort() // other tests are about an owner whose Orca is closed
  await setRules()
})

test('each of those a session is shared with may do what its owner chose for them', async () => {
  const owner = await join('分别给权限的人', (await ann.call('POST', '/api/invites')).code)
  const id = await shareAs(owner, { visibility: 'people', grants: [{ userId: bob.user.id, role: 'view' }, { userId: cat.user.id, role: 'edit' }] })
  const typed = []
  await new Promise((resolve) => void owner.listen(`/api/hosts/${owner.hostId}/events`, ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type !== 'call') return
    if (data.method === 'say') typed.push(data.params.from)
    void owner.call('POST', `/api/calls/${data.callId}`, { value: null })
  }, stop.signal))
  const canEdit = async (person) => (await person.call('GET', `/api/sessions/${id}`)).canEdit
  const write = (person) => person.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' })
  assert.deepEqual([await canEdit(bob), await canEdit(cat)], [false, true])
  await assert.rejects(write(bob), refused('forbidden'))
  await assert.rejects(write(ann), { code: 'not_found', message: '没有找到，可能已经停止共享' }, 'it was never shared with her, administrator or not')
  assert.deepEqual(await write(cat), { repeated: false })
  assert.deepEqual(typed, ['晨'], 'the computer is asked for nobody else')
  assert.deepEqual((await owner.call('GET', `/api/sessions/${id}`)).visits.map(({ name, kind }) => `${name} ${kind}`), ['晨 message'])
})

test('follows a conversation: additions, a rewind, a compaction, and a gap', async () => {
  const id = await shareAs(ann)
  const change = (...changes) => ann.call('POST', `/api/sessions/${id}/items`, { changes })
  const texts = async () => (await bob.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text)
  await change({ item: item('3', '三'), after: '2', reset: false })
  assert.deepEqual(await texts(), ['一', '二', '三'])
  await change({ item: item('4', '重问'), after: '1', reset: false })
  assert.deepEqual(await texts(), ['一', '重问'])
  await change({ item: item('5', '摘要'), after: null, reset: true })
  assert.deepEqual(await texts(), ['一', '重问', '摘要'], 'earlier messages stay readable')
  const { items } = await bob.call('POST', `/api/sessions/${id}/takeover`, { hostId: await computerOf(bob), sourceId: 'taken' })
  assert.deepEqual(items.map((one) => one.id), ['5'], 'a takeover continues from the summary')
  await assert.rejects(change({ item: item('9', '九'), after: 'missing', reset: false }), refused('out_of_sync'))
})

test('whoever reads an older part of a session goes on from there when its computer brings all of it again', async () => {
  const id = await shareAs(ann)
  const said = Array.from({ length: 10 }, (_, at) => item(`p${at}`, `第 ${at} 句${at === 3 ? '，用 hunter2 连' : ''}`)) // from a `.env`, as the server cannot know it
  const bring = (items, currentFrom = 0) => ann.call('PUT', `/api/sessions/${id}/items`, { items, currentFrom })
  /** Four items as the panel asks for them: the newest, or those before the oldest of the page it has. */
  const page = async (before) => {
    const items = await bob.call('GET', `/api/sessions/${id}/items?limit=4${before ? `&before=${before}` : ''}`)
    return { texts: items.map(({ blocks }) => blocks[0].text).join(), before: items[0]?.seq }
  }
  const finds = async (words) => (await idsSeenBy(bob, `?search=${encodeURIComponent(words)}`)).includes(id)
  await bring(said)
  const newest = await page()
  assert.equal(newest.texts, '第 6 句,第 7 句,第 8 句,第 9 句')

  await bring([...said, item('p10', '第 10 句')])
  assert.equal((await page(newest.before)).texts, '第 2 句,第 3 句，用 hunter2 连,第 4 句,第 5 句', 'the same again, and more')
  await bring(said.map((one) => (one.id === 'p3' ? item('p3', '第 3 句，密码去掉了') : one)), 8)
  const older = await page(newest.before)
  assert.equal(older.texts, '第 2 句,第 3 句，密码去掉了,第 4 句,第 5 句', 'cleaned anew: what it is now, where it was')
  assert.equal((await page(older.before)).texts, '第 0 句,第 1 句')
  assert.equal((await page()).texts, '第 6 句,第 7 句,第 8 句,第 9 句', 'what came after is gone')
  assert.deepEqual([await finds('密码去掉了'), await finds('hunter2'), await finds('第 10 句')], [true, false, false], 'and it is found by what it says now, and by nothing else')
  const { items: current } = await bob.call('POST', `/api/sessions/${id}/takeover`, { hostId: bob.hostId ??= await computerOf(bob), sourceId: crypto.randomUUID() })
  assert.deepEqual(current.map((one) => one.id), ['p8', 'p9'], 'what the agent still has in mind is told anew, too')

  await bring([...said.slice(0, 6), item('q6', '换了说法'), item('q7', '接着说')])
  assert.equal((await page(newest.before)).texts, '第 2 句,第 3 句，用 hunter2 连,第 4 句,第 5 句', 'another conversation from some point on: what is before stays in its place')
  assert.equal((await page()).texts, '第 4 句,第 5 句,换了说法,接着说')
  assert.equal((await bob.call('GET', `/api/sessions/${id}`)).messages, 8)
})

/** A computer that is asked to share: `next()` is the request, once it is there; `hand` answers it with a session. */
async function sharingComputerOf(person) {
  const hostId = await computerOf(person)
  const requests = []
  await new Promise((resolve) => void person.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'call') requests.push(data)
  }, stop.signal))
  return {
    hostId,
    /** What the owner hears in the end. */
    ask: (sessionId, access = { visibility: 'team', role: 'view' }) => {
      const answer = person.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId, access } }).then(({ value }) => value)
      answer.catch(() => {})
      return answer
    },
    next: async () => {
      while (requests.length === 0) await new Promise((resolve) => setTimeout(resolve, 10))
      return requests.shift()
    },
    settle: (sessionId, access = { visibility: 'team', role: 'view' }) => person.call('POST', `/api/hosts/${hostId}/settle-share`, { sessionId, access }),
    hand: ({ callId }, fields = {}, by = person) => by.call('POST', `/api/calls/${callId}/share`, {
      title: '修登录', project: 'web', remote: '', branch: 'main', commit: '', version: '1', state: 'idle',
      items: [item('1', '一')], currentFrom: 0, removed: 3, changed: 2, ...fields
    })
  }
}
const ownBySource = async (person, sourceId) => (await person.call('GET', '/api/sessions')).find((session) => session.sourceId === sourceId)

test('a session is shared with everything about it at once', async () => {
  const computer = await sharingComputerOf(ann)
  const answer = computer.ask('at once', { visibility: 'people', role: 'view', grants: [{ userId: bob.user.id, role: 'edit' }] })
  const request = await computer.next()
  assert.equal(request.params.atOnce, true)
  const { sharedId } = await computer.hand(request)
  assert.deepEqual(await answer, { sharedId, removed: 3, changed: 2 }, 'its owner does not have to wait for the computer to say so')
  for (const [counted, heard] of [
    [{ changed: 2, unpushed: 3, pushed: 'never' }, { changed: 2, unpushed: 3, pushed: 'never' }],
    [{ changed: null, unpushed: null, pushed: null }, { changed: null, unpushed: null, pushed: null }], // what the computer could not count is not none
    [{ changed: 0, unpushed: 5, pushed: '<b>' }, { changed: 0, unpushed: 5, pushed: null }]
  ]) {
    const again = computer.ask(`counted ${JSON.stringify(counted)}`)
    const { sharedId: id } = await computer.hand(await computer.next(), counted)
    assert.deepEqual(await again, { sharedId: id, removed: 3, ...heard })
  }
  const seen = (await bob.call('GET', '/api/sessions')).find(({ id }) => id === sharedId)
  assert.deepEqual([seen.title, seen.state, seen.messages, seen.canEdit], ['修登录', 'idle', 1, true])
  assert.equal((await cat.call('GET', '/api/sessions')).some(({ id }) => id === sharedId), false)
  await assert.rejects(computer.hand(request), refused('not_asked'), 'once')
  assert.equal(await computer.settle('at once').then(({ sharedId: id }) => id), null, 'shared, but not like that')
  const told = []
  await new Promise((resolve) => void bob.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : told.push(type)), stop.signal))
  computer.ask('at once', { visibility: 'people', role: 'view', grants: [{ userId: cat.user.id, role: 'view' }] })
  await computer.hand(await computer.next())
  while (told.length === 0) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal((await bob.call('GET', '/api/sessions')).some(({ id }) => id === sharedId), false, 'and hears of it')
  assert.equal((await computer.settle('at once', { visibility: 'people', role: 'view', grants: [{ userId: cat.user.id, role: 'view' }] })).sharedId, sharedId)
})

test('sharing what is not a session leaves nothing behind', async () => {
  const computer = await sharingComputerOf(ann)
  await setRules()
  const collected = { hostId: computer.hostId, project: 'pay', remote: 'git.example.com/team/pay' }
  const [removed, kept] = [await register(ann, { ...collected, sourceId: 'removed before' }), await register(ann, { ...collected, sourceId: 'kept' })]
  await put(ann, kept, item('1', '一'), item('2', '二'))
  await ann.call('DELETE', `/api/sessions/${removed}`)
  for (const sessionId of ['never there', 'removed before', 'kept']) {
    computer.ask(sessionId)
    const request = await computer.next()
    for (const bad of [{ items: [] }, { items: 'x' }, { items: [item('1', '一'), { id: '2' }] }, { items: [item('1', '一'), null] }, { state: 'x' }, { title: '' }]) await assert.rejects(computer.hand(request, bad))
    assert.equal((await computer.settle(sessionId)).sharedId, null)
  }
  assert.deepEqual([await ownBySource(ann, 'never there'), await ownBySource(ann, 'removed before')], [undefined, undefined])
  assert.equal(await register(ann, { ...collected, sourceId: 'removed before' }), null, 'removed is still removed')
  const { id, visibility, messages } = await ownBySource(ann, 'kept')
  assert.deepEqual([id, visibility, messages], [kept, 'private', 2])
  await setRules({ repositories: [] })
})

test('a session is taken in only while its owner waits for it, and only from their computer', async () => {
  const computer = await sharingComputerOf(ann)
  const answer = computer.ask('too late')
  const request = await computer.next()
  await assert.rejects(computer.hand(request, {}, bob), refused('forbidden'))
  await assert.rejects(bob.call('POST', `/api/hosts/${computer.hostId}/settle-share`, { sessionId: 'too late', access: { visibility: 'team' } }), refused('no_host'))
  assert.equal((await computer.settle('too late')).sharedId, null)
  await assert.rejects(answer, { code: 'not_shared', message: '没有共享成功：上传太慢或者中途断了。可以再试一次' })
  await assert.rejects(computer.hand(request), refused('not_asked'), 'what was said about it stays true')
  assert.equal(await ownBySource(ann, 'too late'), undefined)

  const failing = computer.ask('failing')
  const { callId } = await computer.next()
  await ann.call('POST', `/api/calls/${callId}`, { error: { code: 'failed', message: '没有找到这个会话的文件' } })
  await assert.rejects(failing, { message: '没有共享成功：没有找到这个会话的文件' })
  await assert.rejects(computer.hand({ callId }), refused('not_asked'))
})

test('what its owner decides while a session is uploaded counts', async () => {
  const computer = await sharingComputerOf(ann)
  await setRules()
  const about = { hostId: computer.hostId, project: 'pay', remote: 'git.example.com/team/pay' }
  const decisions = {
    'removed meanwhile': [(id) => ann.call('DELETE', `/api/sessions/${id}`), '上传时这个会话被删除了', undefined],
    'private meanwhile': [(id) => ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' }), '上传时这个会话的共享设置又改了，以后来改的为准', 'private']
  }
  for (const [sourceId, [decide, why, visibility]] of Object.entries(decisions)) {
    const id = await register(ann, { ...about, sourceId })
    await put(ann, id, item('1', '一'))
    const answer = computer.ask(sourceId)
    const request = await computer.next()
    await collect(bob, { sourceId }) // the same name on someone else's computer
    await bob.call('DELETE', `/api/sessions/${(await ownBySource(bob, sourceId)).id}`)
    await decide(id)
    await assert.rejects(computer.hand(request), refused('not_asked'))
    await assert.rejects(answer, { message: `没有共享成功：${why}` })
    assert.equal((await ownBySource(ann, sourceId))?.visibility, visibility)
  }
  await setRules({ repositories: [] })
})

test('of two requests to share the same session, what its owner asked for last counts, whichever computer is done first', async () => {
  const owner = await join('问了两次', (await ann.call('POST', '/api/invites')).code)
  const [slow, fast] = [await sharingComputerOf(owner), await sharingComputerOf(owner)] // the session is on both of them
  const first = slow.ask('on two computers', { visibility: 'team', role: 'edit' })
  const early = await slow.next()
  const last = fast.ask('on two computers', { visibility: 'people', role: 'view', grants: [{ userId: bob.user.id, role: 'view' }] })
  const { sharedId } = await fast.hand(await fast.next())
  assert.equal((await last).sharedId, sharedId, 'the owner hears that it is shared with bob')
  await slow.hand(early).catch(() => {}) // the first computer is done only now
  await first.catch(() => {})
  const { visibility, role, grants } = await owner.call('GET', `/api/sessions/${sharedId}`)
  assert.deepEqual([visibility, role, grants.map(({ name }) => name)], ['people', 'view', ['博']], 'not what was asked for before that')
  assert.equal((await idsSeenBy(cat)).includes(sharedId), false)
})

test('a computer hears what was left out only of what it has itself, and only of its owner’s sessions', async () => {
  const id = await shareAs(ann, { role: 'edit' })
  await put(ann, id, item('1', '没有密码'), item('2', '用 [REDACTED:env:DB_PASSWORD] 连'), item('3', '用 [REDACTED:password] 连'))
  const loginOf = async (name) => {
    const { code } = await ann.call('POST', '/api/host-codes')
    const link = new ServerLink({ server: ann.server, token: (await guest().call('POST', '/api/host-login', { code, name, place: `ssh:${name}` })).token })
    return Object.assign(link, { hostId: (await link.call('POST', '/api/hosts', { name, place: `ssh:${name}` })).id })
  }
  const [computer, other] = [await loginOf('left out'), await loginOf('has nothing of it')]
  const leftOut = async (link, ids) => (await link.call('POST', '/api/left-out', { ids })).map((one) => one.id)
  assert.deepEqual([await leftOut(ann, ['1', '2', '3', '4']), await leftOut(computer, ['2'])], [['2'], []], 'the login of a computer hears of what that computer counts for, and this one is on another')
  await computer.call('PUT', `/api/sessions/${id}/items`, { hostId: computer.hostId, items: [item('1', '没有密码'), item('2', '用 [REDACTED:env:DB_PASSWORD] 连'), item('3', '用 [REDACTED:password] 连')], currentFrom: 0, claim: { lastAt: Date.parse(item().at) + 1_000, settledAt: Date.parse(item().at) + 1_000, state: 'idle' } })
  for (const link of [ann, computer]) assert.deepEqual([await leftOut(link, ['1', '2', '3', '4']), await leftOut(link, ['1', id]), await leftOut(link, [])], [['2'], [], []])
  assert.deepEqual(await leftOut(other, ['2']), [], 'nor does another computer of hers')
  assert.deepEqual(await leftOut(bob, ['1', '2', '3']), [])
  await assert.rejects(computer.call('POST', '/api/left-out', {}), refused('bad_input'))
  await assert.rejects(computer.call('GET', `/api/sessions/${id}/items`), refused('forbidden'))

  // An older program cut a text wherever it was too long: of the marker, only a beginning can be left. Such an item is one of them.
  /** A result as that program left it: its first 2,000 characters, the last of them these. */
  const cut = (id, end) => ({ ...item(id, ''), blocks: [{ t: 'result', id: `call ${id}`, text: `${'长'.repeat(2_000 - end.length)}${end}` }] })
  const noted = (text) => `${text}\n…（太长，后面 7 个字没有共享）`
  const halves = [cut('5', '[REDACTED:env'), cut('6', '['), item('7', noted('用 [REDACTED:en'))]
  const others = [cut('8', '[REDACTED:pass'), cut('9', '长'), item('10', '到 [REDACTED:env 为止'), item('11', noted('用 [RELEASE'))]
  await computer.call('PUT', `/api/sessions/${id}/items`, { hostId: computer.hostId, items: [item('2', '用 [REDACTED:env:DB_PASSWORD] 连'), ...halves, ...others], currentFrom: 0 })
  assert.deepEqual(await leftOut(computer, ['2', '5', '6', '7', '8', '9', '10', '11']), ['2', '5', '6', '7'])
})

test('what was left out of an item stays out when a program that did not ask first brings all of the session again', async () => {
  const id = await shareAs(ann, { role: 'edit' })
  const texts = async () => (await bob.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text)
  await put(ann, id, item('1', '开始'), item('2', '用 [REDACTED:env:DB_PASSWORD] 连'), item('3', '用 [REDACTED:password] 连'))
  // As the released program does it: it says nothing of what its content counts for, and reads one item more out of the same file.
  await put(ann, id, item('0', '多读出的一条'), item('1', '开始'), item('2', '用 zebraquartz7731x 连'), item('3', '怎么写的都认得出'), item('4', '接着说'))
  assert.deepEqual(await texts(), ['多读出的一条', '开始', '用 [REDACTED:env:DB_PASSWORD] 连', '怎么写的都认得出', '接着说'], 'only what the computer with the `.env` could tell')
  assert.deepEqual(await bob.call('GET', '/api/sessions?search=zebraquartz7731x'), [], 'nor is it found by that')
  // A program that asked first brings such an item as it is here, or with more left out.
  const claim = { lastAt: Date.parse(item().at), settledAt: Date.parse(item().at), state: 'closed' }
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: ann.hostId, items: [item('1', '开始'), item('2', '用 [REDACTED:env:DB_PASSWORD] 连 [REDACTED:env:API_KEY]')], currentFrom: 0, claim })
  assert.deepEqual(await texts(), ['开始', '用 [REDACTED:env:DB_PASSWORD] 连 [REDACTED:env:API_KEY]'])

  // The title is the first thing that was said, as long as nobody gave the session another one.
  const title = async () => (await bob.call('GET', `/api/sessions/${id}`)).title
  const report = (fields) => ann.call('PUT', `/api/sessions/${id}/state`, { hostId: ann.hostId, state: 'idle', ...fields })
  await report({ title: '用 [REDACTED:env:DB_PASSWORD] 连', envMissing: false })
  await report({ title: '用 zebraquartz7731x 连' }) // the released program does not say whether a `.env` was missing, either
  assert.equal(await title(), '用 [REDACTED:env:DB_PASSWORD] 连')
  await report({ title: '连数据库', envMissing: false })
  await report({ title: '连上了' })
  assert.equal(await title(), '连上了', 'a title that nothing was left out of is whatever the computer that counts says')

  // Programs before this one could leave only the beginning of a marker, where they cut a result or a title.
  await put(ann, id, item('5', '用 [REDACTED:e'), item('6', '数组是 [1, 2]'))
  await put(ann, id, item('5', '用 zebraquartz7731x 连'), item('6', '数组是 [1, 2, 3]'))
  await report({ title: '用 [REDACTED:env', envMissing: false })
  await report({ title: '用 zebraquartz7731x 连' })
  assert.deepEqual([await texts(), await title()], [['用 [REDACTED:e', '数组是 [1, 2, 3]'], '用 [REDACTED:env'])
})

test('a title gets no password back that was left out of it, from a computer that does not know it any more; another title counts', async () => {
  const id = await shareAs(ann, { role: 'view' })
  const report = (title) => ann.call('PUT', `/api/sessions/${id}/state`, { hostId: ann.hostId, state: 'idle', title, envMissing: false })
  const [marker, password] = ['[REDACTED:env:DB_PASSWORD]', 'zebraquartz7731x']
  const long = '后面还有很多很多很多很多很多很多很多很多很多很多的字'
  const cut = (title) => title.slice(0, 60)
  for (const [known, again, others] of [
    [`连 ${marker} 的库`, `连 ${password} 的库`, [`连 ${marker} 的库，第二次`, '连生产的库', '修登录']],
    [marker, password, ['修登录']],
    [`${password.slice(0, 3)} ${marker} 和 ${marker}`, `${password.slice(0, 3)} ${password} 和 ${marker}`, ['zeb']],
    [cut(`连 ${marker} 的库${long}`), cut(`连 ${password} 的库${long}`), ['连']],
    [cut(`${'长'.repeat(45)} ${marker}`), cut(`${'长'.repeat(45)} ${password}`), ['长'.repeat(45)]],
    [`用 [REDACTED:e`, `用 ${password}`, ['用 一下']]
  ]) {
    await report('别的')
    await report(known)
    await report(again)
    assert.equal((await ann.call('GET', `/api/sessions/${id}`)).title, known, again)
    for (const other of others) {
      await report(known)
      await report(other)
      assert.equal((await ann.call('GET', `/api/sessions/${id}`)).title, other, `${known} -> ${other}`)
    }
  }
})

test('a computer that does not know a session’s title yet can say whether it is open', async () => {
  const id = await shareAs(ann)
  const hostId = await computerOf(ann)
  await put(ann, id, item('1', '一'))
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [item('1', '一'), { ...item('2', '二'), at: new Date().toISOString() }], currentFrom: 0 })
  const { title } = await ann.call('GET', `/api/sessions/${id}`)
  await ann.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'working' })
  const now = await ann.call('GET', `/api/sessions/${id}`)
  assert.deepEqual([now.title, now.state, now.envMissing], [title, 'working', false])
  const envMissing = async (fields) => {
    await ann.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'idle', ...fields })
    return (await ann.call('GET', `/api/sessions/${id}`)).envMissing
  }
  assert.deepEqual([await envMissing({ envMissing: true }), await envMissing({}), await envMissing({ envMissing: false })], [true, true, false], 'nor whether passwords may be left in it')
  await assert.rejects(ann.call('PUT', `/api/sessions/${id}/state`, { hostId, state: 'idle', title: '' }), refused('bad_input'))
})

test('a session counts as taken over once the computer has written it', async () => {
  const id = await shareAs(ann)
  const taker = await join('接手的人', (await ann.call('POST', '/api/invites')).code)
  const hostId = await computerOf(taker)
  let write
  await new Promise((resolve) => void taker.listen(`/api/hosts/${hostId}/events`, async ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type !== 'call' || data.method !== 'takeover') return // the server asks every 20 seconds whether it is there
    await taker.call('POST', `/api/sessions/${data.params.sharedId}/takeover`, { hostId, sourceId: crypto.randomUUID() }).catch(() => {})
    await taker.call('POST', `/api/calls/${data.callId}`, await write())
  }, stop.signal))
  const takeOver = (sharedId) => taker.call('POST', `/api/hosts/${hostId}/call`, { method: 'takeover', params: { sharedId, cwd: '/x' } })
  const takeovers = async () => (await ann.call('GET', `/api/sessions/${id}`)).visits.filter(({ kind }) => kind === 'takeover').length

  write = () => ({ error: { code: 'failed', message: '磁盘满了' } })
  await assert.rejects(takeOver(id), /磁盘满了/)
  assert.equal(await takeovers(), 0)
  write = async () => {
    assert.equal(await takeovers(), 0, 'not yet')
    return { value: { sessionId: 'new', warnings: [] } }
  }
  assert.deepEqual((await takeOver(id)).value, { sessionId: 'new', warnings: [] })
  assert.equal(await takeovers(), 1)

  const hidden = await shareAs(ann, { visibility: 'people', grants: [] })
  await assert.rejects(takeOver(hidden), refused('not_found'), 'no owner hears of someone who may not even see it')
  const brief = await shareAs(ann)
  write = async () => {
    await ann.call('DELETE', `/api/sessions/${brief}`)
    return { value: { sessionId: 'kept', warnings: [] } }
  }
  assert.equal((await takeOver(brief)).value.sessionId, 'kept', 'removed meanwhile, but the copy is there')
})

test('content that a computer fetched was seen, though nobody hears whether it was written there', async () => {
  const id = await shareAs(ann)
  const taker = await join('没回音的人', (await ann.call('POST', '/api/invites')).code)
  const hostId = await computerOf(taker)
  const leaving = new AbortController()
  const told = []
  await new Promise((resolve) => void ann.listen('/api/events', ({ type, data }) => (type === 'connected' ? resolve() : type === 'notice' && told.push(data.text)), AbortSignal.any([stop.signal, leaving.signal])))
  await new Promise((resolve) => void taker.listen(`/api/hosts/${hostId}/events`, async ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type !== 'call' || data.method !== 'takeover') return
    await taker.call('POST', `/api/sessions/${id}/takeover`, { hostId, sourceId: crypto.randomUUID() })
    leaving.abort()
  }, AbortSignal.any([stop.signal, leaving.signal])))
  await assert.rejects(taker.call('POST', `/api/hosts/${hostId}/call`, { method: 'takeover', params: { sharedId: id, cwd: '/x' } }), { code: 'timeout' })
  assert.deepEqual((await ann.call('GET', `/api/sessions/${id}`)).visits.map(({ name, kind }) => `${name} ${kind}`), ['没回音的人 view'])
  assert.deepEqual(told.filter((text) => text.includes('没回音的人')), [], 'it may not be there')
})

test('whoever is removed while their computer copies a session gets no more of it, and does not wait for the copy', async () => {
  const id = await shareAs(ann)
  const toAnn = await noticesFor(ann)
  /** Removed once their computer was asked for the copy: before it fetched what is in the session, or after. */
  const removedWhileCopying = async (name, { hasFetched }) => {
    const taker = await join(name, (await ann.call('POST', '/api/invites')).code)
    const hostId = await computerOf(taker)
    const fetched = Promise.withResolvers()
    await new Promise((resolve) => void taker.listen(`/api/hosts/${hostId}/events`, async ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type !== 'call' || data.method !== 'takeover') return
      const fetch = () => taker.call('POST', `/api/sessions/${id}/takeover`, { hostId, sourceId: crypto.randomUUID() }).then(({ items }) => `${items.length} items`, ({ code, reason }) => `${code} ${reason}`)
      const before = hasFetched ? await fetch() : 'not asked'
      await ann.call('POST', `/api/users/${taker.user.id}/remove`, { successorId: bob.user.id })
      const written = await taker.call('POST', `/api/calls/${data.callId}`, { value: { sessionId: 'new', warnings: [] } }).then(() => 'taken', ({ code, reason }) => `${code} ${reason}`)
      fetched.resolve([before, await fetch(), written])
    }, stop.signal))
    const askedAt = Date.now()
    const copying = await taker.call('POST', `/api/hosts/${hostId}/call`, { method: 'takeover', params: { sharedId: id, cwd: '/x' } }).then(() => 'copied', ({ status, code, message }) => `${status} ${code} ${message}`)
    assert.ok(Date.now() - askedAt < 5_000, 'the server would wait for 50 seconds')
    return [copying, ...await fetched.promise]
  }
  const over = 'signed_out removed'
  assert.deepEqual(await removedWhileCopying('复制到一半被移除的人', { hasFetched: false }), ['422 timeout 那台电脑断开了，不确定这一步做完没有', 'not asked', over, over])
  assert.deepEqual(await removedWhileCopying('拿到内容后被移除的人', { hasFetched: true }), ['422 timeout 那台电脑断开了，不确定这一步做完没有', '2 items', over, over])
  assert.deepEqual((await ann.call('GET', `/api/sessions/${id}`)).visits.map(({ name, kind }) => `${name} ${kind}`), ['拿到内容后被移除的人 view'], 'the owner sees who has what was in it')
  assert.deepEqual((await toAnn.settled()).filter((text) => text.includes('复制了')), [], 'whether the copy was written, nobody heard')
  toAnn.close()
})

/** Before a colleague's message goes in, their Orca is asked what waits in the chat of the session, as its owner can have stopped the agent there. This one is in no chat. */
const NO_CHAT = { value: { kind: 'none' } }

test('a message goes to the owner’s computer; a closed session is opened by their Orca first', async () => {
  const id = await shareAs(ann, { role: 'edit' })
  const asked = []
  let isClosed = true
  const answerWith = (link, channel) => (event) => {
    if (event.type !== 'call') return
    if (event.data.method === 'queue.follow') return void link.call('POST', `/api/calls/${event.data.callId}`, NO_CHAT)
    asked.push([channel, event.data.method, event.data.params])
    if (channel === 'plugin') isClosed = false
    void link.call('POST', `/api/calls/${event.data.callId}`, isClosed ? { error: { code: 'closed', message: '没打开' } } : { value: null })
  }
  const connected = (link, path, onEvent) => new Promise((resolve) => {
    void link.listen(path, (event) => (event.type === 'connected' ? resolve() : onEvent(event)), stop.signal)
  })
  await assert.rejects(bob.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' }), refused('offline'))
  await connected(ann, `/api/hosts/${ann.hostId}/events`, answerWith(ann, 'computer'))
  await assert.rejects(bob.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' }), refused('closed'))
  await connected(ann, '/api/events', answerWith(ann, 'plugin'))
  await bob.call('POST', `/api/sessions/${id}/messages`, { text: '跑一下\u001b[31m测试\u0003\n谢谢' })
  assert.deepEqual(asked.slice(-3).map(([channel, method]) => `${channel} ${method}`), ['computer say', 'plugin open', 'computer say'])
  const { from, text } = asked.at(-1)[2]
  assert.deepEqual([from, text], ['博', '跑一下[31m测试\n谢谢'], 'without control characters')
})

/**
 * Someone new whose computer and Orcas are connected, with a session that is closed until an Orca
 * opens it. `opens` are what their Orcas do, the newest last; each returns an answer.
 */
async function closedSession(name, ...opens) {
  const owner = await join(name, (await ann.call('POST', '/api/invites')).code)
  const id = await shareAs(owner, { role: 'edit' })
  const seen = { id, owner, asked: [], typed: [], isOpen: false, refuses: { code: 'closed', message: '没打开' } }
  const listen = async (link, path, answer) => {
    await new Promise((resolve) => void link.listen(path, async ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type === 'call') await link.call('POST', `/api/calls/${data.callId}`, await answer(data))
    }, stop.signal))
  }
  await listen(owner, `/api/hosts/${owner.hostId}/events`, ({ params }) => {
    seen.asked.push('say')
    if (!seen.isOpen) return { error: seen.refuses }
    seen.typed.push(`${params.from}：${params.text}`)
    return { value: null }
  })
  for (const [at, open] of opens.entries()) {
    const orca = await join('x', (await owner.call('POST', '/api/invites', { self: true })).code)
    await listen(orca, '/api/events', ({ method }) => {
      if (method === 'queue.follow') return NO_CHAT
      seen.asked.push(`open ${at}`)
      return open(seen)
    })
  }
  return seen
}
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time))
const opensAfter = (time) => async (seen) => {
  await wait(time)
  seen.isOpen = true
  return { value: null }
}
const send = (person, id, text) => person.call('POST', `/api/sessions/${id}/messages`, { text })

test('a closed session is opened once, however many write to it at the same time', async () => {
  const seen = await closedSession('己', opensAfter(300))
  const first = [send(bob, seen.id, '一'), send(cat, seen.id, '二')]
  await wait(150)
  await Promise.all([...first, send(bob, seen.id, '三')])
  assert.deepEqual(seen.asked.filter((what) => what !== 'say'), ['open 0'])
  assert.deepEqual([...seen.typed].sort(), ['博：一', '博：三', '晨：二'], 'each once, and signed')
  assert.equal(seen.typed.at(-1), '博：三', 'one that came while it was being opened does not overtake the others')
  seen.isOpen = false
  await send(bob, seen.id, '四')
  assert.equal(seen.asked.filter((what) => what !== 'say').length, 2, 'closed again, opened again')
})

test('a message has something to read in it and an end; one that has not is refused in words, and no computer hears of it', async () => {
  const seen = await closedSession('收长消息的人')
  seen.isOpen = true
  const refusedWith = (words) => (error) => error.status === 400 && error.code === 'bad_input' && error.message === words
  for (const text of ['', '  \n ', '\u0001\u001b\u0007', undefined, 7]) await assert.rejects(send(bob, seen.id, text), refusedWith('消息里没有字，写点什么再发'), JSON.stringify(text))
  await assert.rejects(send(bob, seen.id, '长'.repeat(20_001)), refusedWith('消息太长了：有 20001 个字，最多 20000 个，请分成几条发'))
  assert.deepEqual(seen.asked, [])
  const [long, longest] = ['一万个字的消息。'.repeat(1_250), '长'.repeat(20_000)]
  for (const text of [long, longest]) await send(bob, seen.id, text)
  assert.deepEqual(seen.typed, [`博：${long}`, `博：${longest}`], 'all of it, as it was written')
})

test('when a session cannot be opened, everyone who waits for it hears why, and the next message tries again', async () => {
  let fails = true
  const seen = await closedSession('庚', async (seen) => {
    await wait(200)
    return fails ? { error: { code: 'failed', message: '它所在的工作区不在对方的 Orca 里' } } : opensAfter(0)(seen)
  })
  const results = await Promise.allSettled([send(bob, seen.id, '一'), send(cat, seen.id, '二')])
  assert.deepEqual(results.map(({ reason }) => reason?.message), Array(2).fill('它所在的工作区不在对方的 Orca 里'))
  assert.deepEqual(seen.asked, ['say', 'say', 'open 0'])
  fails = false
  await send(cat, seen.id, '三')
  assert.deepEqual(seen.typed, ['晨：三'])
})

test('sessions are opened independently of each other', async () => {
  const [slow, quick] = [await closedSession('辛', opensAfter(600)), await closedSession('壬', opensAfter(0))]
  const waiting = send(bob, slow.id, '一')
  await send(bob, quick.id, '二')
  assert.deepEqual([slow.typed, quick.typed], [[], ['博：二']])
  await waiting
})

test('no second Orca is asked to open what the first one opened, though it is not ready yet', async () => {
  const starting = { code: 'busy', message: '这个会话现在收不了消息，稍后再发一次' }
  const notReady = (seen) => {
    seen.refuses = starting // Claude Code is there from now on, and takes nothing yet
    return { error: { code: 'not_ready', message: '已经打开，还没有准备好' } }
  }
  const seen = await closedSession('癸', opensAfter(0), notReady)
  await assert.rejects(send(bob, seen.id, '在吗'), (error) => error.code === 'not_ready' && error.message === '已经打开，还没有准备好')
  assert.deepEqual(seen.asked, ['say', 'open 1'])
  await assert.rejects(send(bob, seen.id, '在吗'), starting)
  assert.deepEqual(seen.asked, ['say', 'open 1', 'say'], 'nor is it opened once more for the next message: its computer does not say that it is closed')
})

test('nobody can use, answer for, or listen to someone else’s computer', async () => {
  const hostId = await computerOf(ann)
  await assert.rejects(bob.call('POST', `/api/hosts/${hostId}/call`, { method: 'sessions.list' }), refused('no_host'))
  await assert.rejects(bob.call('POST', '/api/sessions', { hostId, sourceId: 's', title: 't', project: 'p' }), refused('no_host'))
  const { token } = await guest().call('POST', '/api/host-login', { code: (await bob.call('POST', '/api/host-codes')).code, name: '远程', place: 'ssh:x' })
  const computer = new ServerLink({ server, token })
  await assert.rejects(computer.call('POST', '/api/invites'), refused('forbidden'), 'a computer’s login cannot act as the person')
  const shared = await shareAs(ann)
  for (const what of ['', `/${shared}`, `/${shared}/items`]) await assert.rejects(computer.call('GET', `/api/sessions${what}`), refused('forbidden'))
  const { id: own } = await computer.call('POST', '/api/hosts', { name: '远程', place: 'ssh:x' })
  assert.equal((await computer.call('POST', '/api/hosts', { id: await computerOf(bob), name: '另一台', place: 'ssh:x' })).id, own, 'it stays the one it is for')
  await assert.rejects(computer.call('POST', '/api/sessions', { hostId: bob.hostId ??= await computerOf(bob), sourceId: 's', title: 't', project: 'p' }), refused('no_host'))
  await assert.rejects(computer.call('POST', `/api/sessions/${shared}/takeover`, { hostId: own, sourceId: 'x' }), refused('forbidden'), 'nobody asked it to')
  await assert.rejects(ann.call('DELETE', `/api/hosts/${own}`), refused('no_host'))
  await bob.call('DELETE', `/api/hosts/${own}`)
  await assert.rejects(computer.call('POST', '/api/hosts', { name: '远程', place: 'ssh:x' }), refused('signed_out'), 'disconnected is disconnected')
  await assert.rejects(ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'say', params: {} }), refused('bad_input'))
})

test('of each computer it is said when its login was made: one that signs in anew is told by that from one that is only there again', async () => {
  const mine = async (id) => (await ann.call('GET', '/api/hosts')).find((one) => one.id === id)
  const id = await computerOf(ann)
  const { joinedAt } = await mine(id)
  assert.ok(Math.abs(Date.now() - joinedAt) < 60_000, String(joinedAt))
  await ann.call('POST', '/api/hosts', { id, name: '电脑', place: 'local' })
  assert.equal((await mine(id)).joinedAt, joinedAt, 'started anew, with the same login')
  await new Promise((resolve) => setTimeout(resolve, 5))
  const { token } = await guest().call('POST', '/api/join', { code: (await ann.call('POST', '/api/invites', { self: true })).code })
  await new ServerLink({ server, token }).call('POST', '/api/hosts', { id, name: '电脑', place: 'local' })
  assert.ok((await mine(id)).joinedAt > joinedAt)
})

test('a computer’s login does not decide that a session is shared, nor with whom, but carries out what its owner asks for right now', async () => {
  const id = await shareAs(bob, { visibility: 'people', grants: [] })
  const { sourceId } = await bob.call('GET', `/api/sessions/${id}`)
  const { token } = await guest().call('POST', '/api/host-login', { code: (await bob.call('POST', '/api/host-codes')).code, name: '开发机', place: 'ssh:decides' })
  const box = new ServerLink({ server, token })
  const { id: hostId } = await box.call('POST', '/api/hosts', { name: '开发机', place: 'ssh:decides' })
  const all = { visibility: 'team', role: 'edit', grants: [] }
  const about = { hostId, title: '修登录', project: 'web' }
  const access = async (one) => {
    const { visibility, role, grants } = await bob.call('GET', `/api/sessions/${one}`)
    return [visibility, role, grants.map(({ name }) => name).join()]
  }
  for (const request of [['PATCH', `/api/sessions/${id}`, all], ['DELETE', `/api/sessions/${id}`]]) await assert.rejects(box.call(...request), refused('forbidden'))
  for (const one of [sourceId, 'nobody shared it']) await assert.rejects(box.call('POST', '/api/sessions', { ...about, sourceId: one, shared: true, access: all }), refused('forbidden'), one)
  assert.deepEqual(await access(id), ['people', 'view', ''])
  const unwanted = await shareAs(bob)
  const { sourceId: removed } = await bob.call('GET', `/api/sessions/${unwanted}`)
  await bob.call('DELETE', `/api/sessions/${unwanted}`)
  await assert.rejects(box.call('POST', '/api/sessions', { ...about, sourceId: removed, shared: true }), refused('forbidden'), 'what its owner removed for good does not come back as shared just now')

  const asked = []
  await new Promise((resolve) => void box.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => (type === 'connected' ? resolve() : type === 'call' && asked.push(data)), stop.signal))
  const sharing = bob.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId: 'in steps', access: { visibility: 'people', role: 'view', grants: [{ userId: cat.user.id, role: 'view' }] } } })
  while (asked.length === 0) await wait(10)
  const say = (fields) => box.call('POST', '/api/sessions', { ...about, sourceId: 'in steps', shared: true, ...fields }) // as older programs do it
  const { id: sharedId } = await say()
  await box.call('PUT', `/api/sessions/${sharedId}/items`, { hostId, items: [item('1', '一')], currentFrom: 0 })
  await assert.rejects(say({ sourceId, access: all }), refused('forbidden'), 'its owner asked for another one')
  await say({ access: all })
  assert.deepEqual(await access(sharedId), ['people', 'view', '晨'], 'what the owner chose counts, not what the computer says')
  await box.call('POST', `/api/calls/${asked[0].callId}`, { value: { sharedId, removed: 0, changed: 0 } })
  await sharing
  for (const fields of [{}, { access: all }]) await assert.rejects(say(fields), refused('forbidden'), 'it is done')
  assert.deepEqual([await access(id), await access(sharedId)], [['people', 'view', ''], ['people', 'view', '晨']])
})

const register = async (person, fields = {}) => {
  const hostId = person.hostId ??= await computerOf(person)
  const about = { hostId, sourceId: 'source', title: '修支付', project: 'pay', remote: 'git.example.com/team/pay', branch: 'main', commit: 'abc', version: '1', usedAt: Date.now(), ...fields }
  return (await person.call('POST', '/api/sessions', about)).id
}
const put = (person, id, ...items) => person.call('PUT', `/api/sessions/${id}/items`, { items, currentFrom: 0 })
/** Registers a session, and brings a sentence of its own. */
const collect = async (person, fields) => {
  const id = await register(person, fields)
  await put(person, id, item(`in ${fields.sourceId}`, '一'))
  return id
}
const setRules = (rules) => ann.call('PUT', '/api/rules', { repositories: ['https://git.example.com/team/'], visibility: 'private', keepDays: 0, ...rules })
const idsSeenBy = async (person, query = '') => (await person.call('GET', `/api/sessions${query}`)).map(({ id }) => id)

test('collected sessions are their owner’s alone; an administrator only sees that they exist', async () => {
  await assert.rejects(bob.call('PUT', '/api/rules', { repositories: [], visibility: 'team', keepDays: 0 }), refused('forbidden'))
  assert.deepEqual((await setRules()).repositories, ['git.example.com/team'])
  const id = await register(bob, { sourceId: 'mine' })
  await put(bob, id, item('1', '支付回调超时'))
  assert.ok((await idsSeenBy(bob)).includes(id))
  assert.ok(![...await idsSeenBy(cat), ...await idsSeenBy(cat, '?everyones=1'), ...await idsSeenBy(ann)].includes(id))
  const listed = (await ann.call('GET', '/api/sessions?everyones=1')).find((session) => session.id === id)
  assert.deepEqual([listed.title, listed.owner, listed.canOpen], ['修支付', '博', false])
  await assert.rejects(ann.call('GET', `/api/sessions/${id}/items`), refused('not_found'))
  assert.ok(!(await idsSeenBy(ann, `?everyones=1&search=${encodeURIComponent('回调')}`)).includes(id), 'searching does not give away what is in it')
  await setRules({ visibility: 'team' })
  const open = await collect(bob, { sourceId: 'open to all' })
  const seen = await idsSeenBy(cat)
  assert.deepEqual([seen.includes(open), seen.includes(id)], [true, false], 'a new rule does not open what was there before')
  await setRules()
})

test('finds sessions by any part of what was said, by file and by command', async () => {
  const id = await register(bob, { sourceId: 'search' })
  const call = { id: '2', kind: 'assistant', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'use', id: 'c', name: 'Edit', input: { file_path: '{{PROJECT_ROOT}}/src/refund_worker.ts' } }] }
  await put(bob, id, item('1', '退款任务会重复执行，先看 RetryPolicy'), call, item('3', '这句稍后被撤回'))
  const search = async (words) => (await bob.call('GET', `/api/sessions?search=${encodeURIComponent(words)}`)).find((session) => session.id === id)
  for (const words of ['重复', '任务会重', '款', 'retrypol', '执行 RETRY', 'refund_worker.ts', '修支付']) assert.ok(await search(words), words)
  for (const words of ['重任', 'policy2', '重复 没有这个词', '"', '* OR']) assert.equal(await search(words), undefined, words)
  assert.match((await search('重复')).excerpt, /退款任务会重复执行/)
  assert.equal((await search('refund_worker.ts')).excerpt, './src/refund_worker.ts', 'as people read it everywhere else, not as it is stored')
  await bob.call('POST', `/api/sessions/${id}/items`, { changes: [{ item: item('4', '换个说法'), after: '2', reset: false }] })
  assert.equal(await search('撤回'), undefined, 'what was rewound is not found any more')
})

test('signs and emoji among the words do no harm to a search, nor does a very long one, and none is taken for any letter', async () => {
  const ids = {}
  for (const [name, title, said] of [['marked', '成功率 100% 的 a_b 方案', '发布成功 🎉，成功率 100%，变量叫 a_b'], ['plain', '成功率 1000 的 axb 方案', '发布了 1000 次 axb']]) {
    ids[name] = await register(bob, { sourceId: `signs ${name}`, title })
    await put(bob, ids[name], item('1', said))
  }
  const found = async (words) => {
    const sessions = await idsSeenBy(bob, `?search=${encodeURIComponent(words)}`)
    return Object.keys(ids).filter((name) => sessions.includes(ids[name])).join()
  }
  for (const words of ['100%', 'a_b', '%', '_', '成功率 ，', '发布 - 成功率']) assert.equal(await found(words), 'marked', words)
  for (const words of ['发布 🎉', '🎉 发布', '（发布）']) assert.equal(await found(words), 'marked,plain', `${words}: what SQLite keeps no words of is not looked for in what was said`)
  assert.equal(await found('axb - 1000'), 'plain')
  const [long, many] = ['x'.repeat(5_000), Array.from({ length: 300 }, (_, at) => `词${at}`).join(' ')]
  for (const words of ['！？', '...', '🎉', '"', '* OR', long, many, '字'.repeat(1_500)]) assert.equal(await found(words), '', words.slice(0, 20))
  const page = '贴进来找的一整页报错。'.repeat(450)
  ids.pasted = await register(bob, { sourceId: 'signs pasted', title: '报错' })
  await put(bob, ids.pasted, item('1', `先看这个：${page}就这些`))
  assert.equal(await found(page), 'pasted', 'a page of text that someone pastes is looked for like anything else')
  const [{ excerpt }] = await bob.call('GET', `/api/sessions?search=${encodeURIComponent(page)}`)
  assert.equal(excerpt, `先看这个：${page.slice(0, 80)}…`, 'and the passage shown is where it begins, not all of the page')
})

test('of what is very long, the beginning can be searched for: 20,000 characters of a message, and 300 of a command', async () => {
  const id = await register(bob, { sourceId: 'search long' })
  const command = `./deploy.sh --first-flag ${'x'.repeat(300)} --last-flag`
  const ran = { id: '2', kind: 'assistant', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'use', id: 'c', name: 'Bash', input: { description: '跑上线脚本', command } }] }
  await put(bob, id, item('1', `开头的暗号甲 ${'啊'.repeat(20_000)} 结尾的暗号乙`), ran)
  const finds = async (...all) => Promise.all(all.map(async (words) => (await idsSeenBy(bob, `?search=${encodeURIComponent(words)}`)).includes(id)))
  assert.deepEqual(await finds('暗号甲', 'deploy.sh', 'first-flag', '跑上线脚本'), [true, true, true, true])
  // Meant so: the words of every message are kept a second time to be found, and what is that long is seldom what people wrote.
  assert.deepEqual(await finds('暗号乙', 'last-flag'), [false, false])
})

test('narrows the list down by person, project and state', async () => {
  const id = await collect(bob, { sourceId: 'filter', project: 'only-here' })
  await bob.call('PUT', `/api/sessions/${id}/state`, { hostId: bob.hostId, state: 'working', title: '新标题', branch: 'fix', commit: 'def' })
  assert.deepEqual(await idsSeenBy(bob, '?project=only-here&running=1'), [id])
  assert.deepEqual(await idsSeenBy(bob, `?project=only-here&ownerId=${ann.user.id}`), [])
  const { title, branch } = await bob.call('GET', `/api/sessions/${id}`)
  assert.deepEqual([title, branch], ['新标题', 'fix'])
  assert.ok((await bob.call('GET', '/api/projects')).includes('only-here'))
  assert.deepEqual(await idsSeenBy(bob, '?limit=2'), (await idsSeenBy(bob)).slice(0, 2))
  await bob.call('PUT', `/api/sessions/${id}/state`, { hostId: bob.hostId, state: 'closed' })
  assert.deepEqual([await idsSeenBy(bob, '?project=only-here&running=1'), await idsSeenBy(bob, '?project=only-here')], [[], [id]], 'closed is not running, and still there')
})

test('what its owner removes stays away until they share it; what only got old can come back', async () => {
  const id = await register(bob, { sourceId: 'gone' })
  await put(bob, id, item('1', '不想留在服务器上'))
  await assert.rejects(cat.call('DELETE', `/api/sessions/${id}`), refused('not_found'))
  await bob.call('DELETE', `/api/sessions/${id}`)
  assert.equal(await register(bob, { sourceId: 'gone' }), null)
  assert.ok(await register(bob, { sourceId: 'gone', shared: true, access: { visibility: 'team' } }))

  const old = await register(bob, { sourceId: 'old' })
  await put(bob, old, { ...item('1', '很久以前'), at: '2020-01-01T00:00:00.000Z' })
  await setRules({ keepDays: 365 })
  assert.ok(!(await idsSeenBy(bob)).includes(old))
  assert.equal(await register(bob, { sourceId: 'old', usedAt: Date.parse('2020-01-01') }), null, 'not before it is used again')
  await setRules({ keepDays: 365, visibility: 'team' })
  const back = await collect(bob, { sourceId: 'old' })
  assert.deepEqual([(await idsSeenBy(bob)).includes(back), (await idsSeenBy(cat)).includes(back)], [true, false], 'and as private as it was')
  await setRules()
})

test('stopping to share keeps a collected session private, and removes any other', async () => {
  const stopSharing = (id) => ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  const [collected, other] = [await shareAs(ann, {}), await shareAs(ann, {})]
  for (const id of [collected, other]) await put(ann, id, item('1', '只在这两个会话里说过的暗语'))
  const found = async (person) => {
    const ids = await idsSeenBy(person, `?search=${encodeURIComponent('暗语')}`)
    return [ids.includes(collected), ids.includes(other)]
  }
  assert.deepEqual(await found(bob), [true, true])
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/web'], visibility: 'private', keepDays: 0 })
  await stopSharing(collected)
  await setRules()
  await stopSharing(other)
  assert.ok(!(await idsSeenBy(bob)).includes(collected))
  const mine = await idsSeenBy(ann)
  assert.deepEqual([mine.includes(collected), mine.includes(other)], [true, false])
  assert.deepEqual([await found(bob), await found(ann)], [[false, false], [true, false]], 'nor is it found by what was said in it')
})

test('whoever reads a session hears when its owner stops sharing it, or deletes it, and cannot read on', async () => {
  const ended = {
    'kept for its owner, as it is collected': async (id) => {
      await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/web'], visibility: 'private', keepDays: 0 })
      await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
      await setRules()
    },
    'removed, as it is not': (id) => ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' }),
    deleted: (id) => ann.call('DELETE', `/api/sessions/${id}`)
  }
  const heard = await hearing(bob)
  for (const [how, end] of Object.entries(ended)) {
    const id = await shareAs(ann)
    assert.equal((await bob.call('GET', `/api/sessions/${id}/items`)).length, 2)
    heard.length = 0
    await end(id)
    while (!heard.some(({ type, ownerId }) => type === 'sessions' && ownerId === ann.user.id)) await wait(10)
    for (const what of ['', '/items']) await assert.rejects(bob.call('GET', `/api/sessions/${id}${what}`), { code: 'not_found', message: '没有找到，可能已经停止共享' }, how)
    assert.equal((await idsSeenBy(ann)).includes(id), how.startsWith('kept'), how)
  }
})

test('when someone leaves, a colleague carries on with the sessions that they shared, and with no other', async () => {
  const eve = await join('叶', (await ann.call('POST', '/api/invites')).code)
  const open = (await ann.call('POST', '/api/invites')).code
  const [again, computer] = [(await eve.call('POST', '/api/invites', { self: true })).code, (await eve.call('POST', '/api/host-codes')).code]
  const id = await register(eve, { sourceId: 'handed over', shared: true, access: { visibility: 'people', grants: [{ userId: ann.user.id, role: 'view' }] } })
  await put(eve, id, item('1', '做到一半'))
  const own = await collect(eve, { sourceId: 'never shared' })
  await assert.rejects(bob.call('POST', `/api/users/${eve.user.id}/remove`, { successorId: bob.user.id }), refused('forbidden'))
  await assert.rejects(ann.call('POST', `/api/users/${eve.user.id}/remove`, { successorId: eve.user.id }), refused('bad_input'))
  await ann.call('POST', `/api/users/${eve.user.id}/remove`, { successorId: cat.user.id })
  await assert.rejects(eve.call('GET', '/api/me'), refused('signed_out'))
  await assert.rejects(join('叶', again), refused('bad_code'), 'codes from before do not let them back in')
  await assert.rejects(guest().call('POST', '/api/host-login', { code: computer }), refused('bad_code'))
  await assert.rejects(join('假名', open), refused('bad_code'), 'nor does an invitation they may know')
  assert.equal((await ann.call('GET', '/api/users')).some((user) => user.id === eve.user.id), false)
  const { items } = await cat.call('POST', `/api/sessions/${id}/takeover`, { hostId: await computerOf(cat), sourceId: 'carried on' })
  assert.equal(items[0].blocks[0].text, '做到一半')
  await assert.rejects(cat.call('POST', `/api/sessions/${own}/takeover`, { hostId: await computerOf(cat), sourceId: 'not hers' }), refused('not_found'))
  assert.deepEqual([(await idsSeenBy(cat)).includes(id), (await idsSeenBy(cat)).includes(own)], [true, false])
  assert.ok(!(await idsSeenBy(bob)).includes(id))
  const overview = (await ann.call('GET', '/api/overview')).find((person) => person.id === eve.user.id)
  assert.deepEqual([overview.sessions, overview.unshared, overview.leftAt > 0], [2, 1, true])
})

test('a lost login is restored by an administrator, but not behind that person’s back', async () => {
  const dan = await join('丹', (await ann.call('POST', '/api/invites')).code)
  /** What only administrators do or see, asked for with this login. */
  const asAdministrator = (link) => [
    ...['relogin', 'promote'].map((what) => () => link.call('POST', `/api/users/${dan.user.id}/${what}`)),
    ...['/api/overview', '/api/log'].map((where) => () => link.call('GET', where))
  ]
  for (const ask of asAdministrator(bob)) await assert.rejects(ask(), { status: 403, code: 'forbidden', message: '只有管理员能做这件事' })
  const computer = await guest().call('POST', '/api/host-login', { code: (await ann.call('POST', '/api/host-codes')).code, name: '管理员的电脑', place: 'ssh:admin' })
  for (const ask of asAdministrator(new ServerLink({ server, token: computer.token }))) await assert.rejects(ask(), refused('forbidden'), 'nor does the login of an administrator’s computer')
  assert.equal((await ann.call('GET', '/api/overview')).find(({ id }) => id === dan.user.id).isAdmin, false)
  const saved = (await dan.call('POST', '/api/invites', { self: true })).code
  const { token } = await guest().call('POST', '/api/host-login', { code: (await dan.call('POST', '/api/host-codes')).code, name: '旧电脑', place: 'ssh:y' })
  const { code } = await ann.call('POST', `/api/users/${dan.user.id}/relogin`)
  const back = await join('随便', code)
  assert.equal(back.user.id, dan.user.id)
  for (const login of [dan, new ServerLink({ server, token })]) await assert.rejects(login.call('GET', '/api/me'), refused('signed_out'), 'they notice')
  await assert.rejects(join('丹', saved), refused('bad_code'), 'nothing from before works')
  await ann.call('POST', `/api/users/${dan.user.id}/promote`)
  const log = (await back.call('GET', '/api/log')).map(({ name, text }) => name + text)
  assert.ok(log.includes('安给 丹 生成了重新登录的邀请码') && log.includes('安把 丹 设为管理员'))
})

/** What this person's Orca is told in words, from now on; it stays connected until `close`. What came while they were away is told at once, and left out here. */
async function noticesFor(person) {
  const [heard, close] = [[], new AbortController()]
  await new Promise((resolve) => void person.listen('/api/events', ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'notice') heard.push(data.text)
  }, AbortSignal.any([stop.signal, close.signal])))
  const settled = async () => {
    await new Promise((resolve) => setTimeout(resolve, 100))
    return heard.splice(0)
  }
  await settled()
  return { settled, close: () => close.abort() }
}
const newLog = async (work) => {
  await new Promise((resolve) => setTimeout(resolve, 5)) // what came before is older than this
  const since = Date.now()
  await work()
  return (await ann.call('GET', '/api/log')).filter(({ at }) => at >= since).map(({ name, text }) => name + text)
}

test('an owner hears that an administrator deleted their session, and it is written down', async () => {
  const [own, collected] = [await shareAs(bob), await register(bob, { sourceId: 'kept private', title: '记账' })]
  const [toBob, toCat] = [await noticesFor(bob), await noticesFor(cat)]
  await assert.rejects(cat.call('DELETE', `/api/sessions/${own}`), refused('forbidden'))
  assert.deepEqual(await newLog(() => ann.call('DELETE', `/api/sessions/${own}`)), ['安删除了 博 的会话「修登录」'])
  assert.deepEqual(await toBob.settled(), ['管理员 安 从服务器删除了你共享的会话「修登录」。你电脑上的不受影响；以后不会自动存，要再给别人看可以重新共享'])
  await ann.call('DELETE', `/api/sessions/${collected}`)
  assert.deepEqual(await toBob.settled(), ['管理员 安 从服务器删除了你的会话「记账」。你电脑上的不受影响；以后不会自动存，要再给别人看可以重新共享'], 'it was not shared')
  assert.deepEqual(await toCat.settled(), [], 'it is not theirs')
  assert.equal(await register(bob, { sourceId: 'kept private', title: '记账' }), null, 'and it is not collected again, as he was told')

  const mine = await shareAs(bob)
  assert.deepEqual(await newLog(() => bob.call('DELETE', `/api/sessions/${mine}`)), [])
  const anns = await shareAs(ann)
  assert.deepEqual(await newLog(() => ann.call('DELETE', `/api/sessions/${anns}`)), [], 'administrators have sessions of their own')
  assert.deepEqual(await toBob.settled(), [], 'nobody is told what they did themselves')
  toBob.close()
  toCat.close()

  const unseen = await shareAs(bob)
  await ann.call('DELETE', `/api/sessions/${unseen}`)
  assert.ok(!(await idsSeenBy(bob)).includes(unseen), 'also while they are away')
})

test('whatever an administrator does to someone, that person hears it', async () => {
  const [fay, gus] = [await join('菲', (await ann.call('POST', '/api/invites')).code), await join('古', (await ann.call('POST', '/api/invites')).code)]
  const id = await collect(fay, { sourceId: 'left behind', title: '半成品', shared: true, access: { visibility: 'team', role: 'view' } })
  const own = await collect(fay, { sourceId: 'left behind, too', title: '自己记的' })
  let toFay = await noticesFor(fay)
  const toGus = await noticesFor(gus)
  await ann.call('POST', `/api/users/${fay.user.id}/relogin`)
  assert.deepEqual(await toFay.settled(), ['管理员 安 给你生成了重新登录的邀请码。用了它，你现在的登录都会失效；如果你没有要过，请问一下 安'])
  await ann.call('POST', `/api/users/${fay.user.id}/promote`)
  assert.deepEqual(await toFay.settled(), ['管理员 安 把你设为管理员'], 'before it has to connect again')
  toFay.close()
  toFay = await noticesFor(fay)
  await ann.call('POST', `/api/users/${fay.user.id}/remove`, { successorId: gus.user.id })
  assert.deepEqual(await toFay.settled(), ['管理员 安 把你移出了团队，你在服务器上的会话交给了 古。没有共享的 1 个，谁都打不开，古 和管理员也不行'])
  assert.deepEqual(await toGus.settled(), ['管理员 安 移除了 菲，菲 在服务器上的会话交给了你。没有共享的 1 个，谁都打不开，你和管理员也不行'])
  await ann.call('DELETE', `/api/sessions/${id}`)
  assert.deepEqual(await toGus.settled(), ['管理员 安 从服务器删除了 菲 留下的会话「半成品」'], 'the one who has it now')
  await ann.call('DELETE', `/api/sessions/${own}`)
  assert.deepEqual(await toGus.settled(), [], 'nor does anybody read there what one was called that was not shared')
  toGus.close()
})

test('a name that is taken does not use up the invitation', async () => {
  const { code } = await ann.call('POST', '/api/invites')
  await assert.rejects(join('博', code), refused('name_taken'))
  assert.equal((await join('小【博】', code)).user.name, '小博')
})

test('a name has something to read in it, on one line, and nothing that cannot be seen', async () => {
  const { code } = await ann.call('POST', '/api/invites')
  for (const name of ['【】', '【 】', '︻︼', ' \n ', '\u200b', '\u3164', '\u2800', '\ufe0f', '\u202e【\u200d】\ufeff', undefined, 7]) {
    await assert.rejects(guest().call('POST', '/api/join', { name, code }), (error) => error.code === 'bad_input' && /名字里至少要有一个字/.test(error.message), JSON.stringify(name))
  }
  await assert.rejects(join('长'.repeat(41), code), (error) => error.code === 'bad_input' && /最多 40 个字/.test(error.message))
  for (const name of ['安\u200b', '\u202e安', '【安】', ' 安\n', '安\u0000\ufe0f']) await assert.rejects(join(name, code), refused('name_taken'), JSON.stringify(name))
  assert.equal((await join('长\n名\t 字\u3000\u200b Ａ1', code)).user.name, '长 名 字 A1', 'and the code still works')
})

test('a name is as long as it looks, and an emoji in it stays what it is', async () => {
  const joinAs = async (name) => (await join(name, (await ann.call('POST', '/api/invites')).code)).user.name
  const [farmer, couple] = ['\u{1f469}\u200d\u{1f33e}', '\u{1f469}\u200d\u2764\ufe0f\u200d\u{1f468}']
  /** The flag of Scotland: a black flag, and letters that are not seen. */
  const flag = '\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}'
  for (const one of ['长', '\u{20bb7}', '\u{1f600}', '\u{1f44d}\u{1f3fd}', farmer, flag]) {
    assert.equal(await joinAs(one.repeat(40)), one.repeat(40))
    await assert.rejects(joinAs(one.repeat(41)), (error) => error.code === 'bad_input' && /最多 40 个字/.test(error.message))
  }
  for (const name of [`小${farmer}`, `小${couple}田`, `小${flag}`]) {
    assert.equal(await joinAs(name), name)
    await assert.rejects(joinAs(`\u200d${name}\u200d`), refused('name_taken'))
  }
  assert.equal(await joinAs('心\u2764\ufe0f'), '心\u2764')
  await assert.rejects(joinAs('心\u2764'), refused('name_taken'), 'it looks the same')
  await assert.rejects(joinAs(`长${'\u0301'.repeat(40)}`), refused('bad_input'), 'nobody’s name covers the lines around it')
})

test('a name does not matter where someone already has one', async () => {
  const self = (await bob.call('POST', '/api/invites', { self: true })).code
  assert.equal((await join('【】', self)).user.id, bob.user.id)
  const dora = await join('朵', (await ann.call('POST', '/api/invites')).code)
  const { code } = await ann.call('POST', `/api/users/${dora.user.id}/relogin`)
  assert.equal((await join('', code)).user.name, '朵')
})

test('a name from before there were rules for them is recognised, too', () => {
  const store = new Store(':memory:')
  const [hidden, plain] = [store.addUser('博\u200b', false), store.addUser('博', false)]
  const wide = store.addUser('安（外包）', false)
  assert.deepEqual([store.findUserByName('博').id, store.findUserByName('博\u200b').id], [plain, hidden], 'the very same one first')
  assert.deepEqual(['安(外包)', '安（外包）'].map((name) => store.findUserByName(name)?.id), [wide, wide])
  assert.equal(store.findUserByName('晨'), undefined)
  store.close()
})

test('what someone takes over stays theirs, even where sessions are open to the whole team', async () => {
  const id = await shareAs(ann, { visibility: 'people', grants: [{ userId: bob.user.id, role: 'view' }] })
  await setRules({ visibility: 'team' })
  await bob.call('POST', `/api/sessions/${id}/takeover`, { hostId: bob.hostId ??= await computerOf(bob), sourceId: 'from ann' })
  const taken = await collect(bob, { sourceId: 'from ann' })
  const branched = await collect(bob, { sourceId: 'its branch', copiedFrom: 'from ann' })
  const seen = await idsSeenBy(cat)
  assert.deepEqual([(await idsSeenBy(bob)).includes(taken), seen.includes(taken), seen.includes(branched)], [true, false, false])
  await setRules()
})

test('a session that nothing was brought of yet cannot be taken over, and nobody is noted as having come', async () => {
  const id = await register(bob, { sourceId: 'nothing yet', shared: true, access: { visibility: 'team', role: 'view' } })
  const takeOver = cat.call('POST', `/api/sessions/${id}/takeover`, { hostId: await computerOf(cat), sourceId: 'of nothing' })
  await assert.rejects(takeOver, { status: 409, code: 'empty', message: '这个会话还没有内容' })
  assert.deepEqual((await bob.call('GET', `/api/sessions/${id}`)).visits, [])
})

test('takes no more of a session once it is neither shared nor collected', async () => {
  const id = await register(bob, { sourceId: 'un-named' })
  await setRules({ repositories: [] })
  assert.equal(await register(bob, { sourceId: 'un-named' }), null)
  await register(bob, { sourceId: 'shared anyway', shared: true, access: { visibility: 'team' } })
  assert.ok(await register(bob, { sourceId: 'shared anyway' }))
  await setRules()
  assert.equal(await register(bob, { sourceId: 'un-named' }), id)
})

test('asks the newest Orca first, then the others, and none that has gone', async () => {
  const eve = await join('依', (await ann.call('POST', '/api/invites')).code)
  const id = await shareAs(eve, { role: 'edit' })
  const asked = []
  const listen = async (path, name, answer) => {
    const link = path === '/api/events' ? await join('x', (await eve.call('POST', '/api/invites', { self: true })).code) : eve
    await new Promise((resolve) => void link.listen(path, (event) => {
      if (event.type === 'connected') resolve()
      if (event.type !== 'call') return
      const isLook = event.data.method === 'queue.follow'
      if (!isLook) asked.push(name)
      void link.call('POST', `/api/calls/${event.data.callId}`, isLook ? NO_CHAT : answer(event.data.method))
    }, stop.signal))
  }
  let opened = false
  const no = () => ({ error: { code: 'failed', message: '不行' } })
  await listen(`/api/hosts/${eve.hostId}/events`, 'computer', () => (opened ? { value: null } : { error: { code: 'closed', message: '没打开' } }))
  await listen('/api/events', 'old', () => {
    opened = true
    return { value: null }
  })
  await listen('/api/events', 'new', no)
  await bob.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' })
  assert.deepEqual(asked, ['computer', 'new', 'old', 'computer'])
})

test('says what a new rule means for everyone, and writes it down', async () => {
  await setRules({ repositories: [], keepDays: 3 })
  assert.match((await ann.call('GET', '/api/log'))[0].text, /不自动集中任何仓库。服务器上的会话，3 天没用就删除，共享的也一样/)
  const toBob = await noticesFor(bob)
  await setRules()
  assert.deepEqual(await toBob.settled(), ['管理员 安 改了自动集中：git.example.com/team 里的会话会存到团队服务器，刚存上来时内容只有本人能看，管理员还看得到标题、分支和在不在运行。服务器上的会话一直留着'], 'and who sees what of his')
  toBob.close()
})

test('of what administrators did, the last fifty things are shown, the newest first', async () => {
  const [FIRST, SHOWN] = [1_001, 50]
  for (let days = FIRST; days <= FIRST + SHOWN; days++) {
    await setRules({ keepDays: days })
    if (days === FIRST || days === FIRST + SHOWN - 1) await new Promise((resolve) => setTimeout(resolve, 5)) // the first is older than all, and the last newer
  }
  const log = await ann.call('GET', '/api/log')
  const daysIn = ({ text }) => Number(/，(\d+) 天没用就删除/.exec(text)?.[1])
  assert.deepEqual(log.map(daysIn).sort((one, other) => one - other), Array.from({ length: SHOWN }, (_, at) => FIRST + 1 + at), 'all but the first of 51')
  assert.deepEqual(log.map(({ at }) => at), log.map(({ at }) => at).sort((one, other) => other - one))
  assert.deepEqual([daysIn(log[0]), log[0].name], [FIRST + SHOWN, '安'])
  await setRules()
})

test('sessions are kept for a whole number of days, ten years at most, or for good; whatever else is given changes nothing', async () => {
  for (const keepDays of [3_650, 0]) assert.equal((await setRules({ keepDays })).keepDays, keepDays)
  const rules = await ann.call('GET', '/api/rules')
  for (const keepDays of [3_651, -1, 1.5, '30', '', null, undefined]) {
    await assert.rejects(setRules({ repositories: [], visibility: 'team', keepDays }), { status: 400, code: 'bad_input', message: '天数要在 0 到 3650 之间，要一直留着就填 0' }, JSON.stringify(keepDays))
  }
  assert.deepEqual(await ann.call('GET', '/api/rules'), rules)
})

test('reads little from strangers, and nothing that is not what it should be', async () => {
  await assert.rejects(guest().call('POST', '/api/join', { name: 'x'.repeat(20_000), code: 'x' }), refused('too_large'))
  await assert.rejects(ann.call('POST', '/api/hosts', null), refused('bad_input'))
  await assert.rejects(ann.call('PUT', `/api/sessions/${await shareAs(ann)}/items`, { items: 'x', currentFrom: 0 }), refused('bad_input'))
})

test('whoever sends more than the server takes hears that every time, and never that the server cannot be reached; what is no JSON is refused as that', async () => {
  const LIMIT = 1_000_000 // 128 MB otherwise
  const small = createApp({ store: new Store(':memory:'), setupCode: 'setup', maxBody: LIMIT })
  await new Promise((resolve) => small.server.listen(0, '127.0.0.1', resolve))
  try {
    const address = `http://127.0.0.1:${small.server.address().port}`
    const stranger = new ServerLink({ server: address })
    const eve = new ServerLink({ server: address, token: (await stranger.call('POST', '/api/join', { name: '叶', code: 'setup' })).token })
    /** What they hear who send this much, a few times: with a part of it unread, the answer used to get lost every fifth time or so. */
    const heard = async (link, where, size) => {
      const codes = new Set()
      for (let times = 0; times < 8; times++) codes.add(await link.call('POST', where, { name: 'x'.repeat(size), place: 'local' }).then(() => 'taken', ({ status, code }) => `${status} ${code}`))
      return [...codes].join()
    }
    assert.equal(await heard(eve, '/api/hosts', LIMIT - 100), '400 bad_input', 'read, though no computer has such a name')
    for (const size of [LIMIT, 3 * LIMIT, 5 * LIMIT]) assert.equal(await heard(eve, '/api/hosts', size), '413 too_large', `${size}`)
    for (const size of [100_000, LIMIT, 5 * LIMIT]) assert.equal(await heard(stranger, '/api/join', size), '413 too_large', `${size} from a stranger`)

    const send = async (body, authorization) => {
      const response = await fetch(`${address}/api/${authorization ? 'hosts' : 'join'}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(authorization && { authorization }) }, body })
      return [response.status, await response.json()]
    }
    const noJson = [400, { code: 'bad_json', message: '请求内容不是 JSON' }]
    assert.deepEqual([await send('{"name": "半句'), await send('name=x', `Bearer ${eve.token}`)], [noJson, noJson])
    assert.equal((await send('"只有一句话"', `Bearer ${eve.token}`))[1].code, 'bad_input', 'JSON, but nothing with a name in it')
  } finally {
    await small.stop()
  }
})

test('when the server itself fails, people read that it did and not how, which is in its log; programs get the code for what may have been done', async (t) => {
  const failing = t.mock.method(store, 'getRules', () => {
    throw Object.assign(new Error('no such column: nope'), { code: 'ERR_SQLITE_ERROR', errcode: 1 })
  })
  logged.length = 0
  const response = await fetch(`${server}/api/rules`, { headers: { authorization: `Bearer ${ann.token}` } })
  assert.deepEqual([response.status, await response.json()], [500, { code: 'error', message: '服务器内部出错了' }])
  assert.deepEqual(logged.map((line) => /^GET \/api\/rules: Error: no such column: nope\n +at /.test(line)), [true], 'with where it happened')
  const failure = await ann.call('GET', '/api/rules').catch((error) => error)
  assert.equal(mayHaveArrived(failure), true, 'a message can be in its session by then')
  await ann.call('GET', '/api/rules?search=zebrawords').catch(() => {})
  assert.match(logged.at(-1), /^GET \/api\/rules\?…: Error/, 'what somebody looked for is theirs, and not in the log')

  failing.mock.mockImplementation(() => {
    throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR', errcode: 13 })
  })
  const full = { status: 500, code: 'error', message: '团队服务器的磁盘满了，现在存不了新内容。请联系管理员腾出空间，之后再试一次' }
  await assert.rejects(ann.call('GET', '/api/rules'), full, 'the one failure that somebody can do something about')
  assert.match(logged.at(-1), /^GET \/api\/rules: Error: database or disk is full\n/)
})

test('any text arrives, also with characters that some programs take for the end of a line', async () => {
  const heard = new Promise((resolve) => void cat.listen('/api/events', ({ type, data }) => type === 'notice' && data.text.startsWith('管理员 ') && resolve(data.text), stop.signal)) // and not what came while she was away
  await new Promise((resolve) => setTimeout(resolve, 200))
  await setRules({ repositories: ['git.example.com/a\u2028b'] })
  assert.match(await heard, /a\u2028b/)
  await setRules()
})

test('a copy that does not say so is still recognised by its messages', async () => {
  const original = await register(bob, { sourceId: 'hidden original' })
  await put(bob, original, item('same-1', '只给自己看的'))
  await setRules({ visibility: 'team' })
  const copy = await register(bob, { sourceId: 'silent copy' })
  await put(bob, copy, item('same-1', '只给自己看的'), item('same-2', '接着说'))
  assert.ok(!(await idsSeenBy(cat)).includes(copy))
  await bob.call('PATCH', `/api/sessions/${copy}`, { visibility: 'team', role: 'view' })
  await put(bob, copy, item('same-1', '只给自己看的'), item('same-3', '共享以后'))
  assert.ok((await idsSeenBy(cat)).includes(copy), 'its owner has decided')
  await setRules()
})

/** What an agent is told that goes on from a record, as far as it matters here. */
const GO_ON = `Continue work.\n[安] 别告诉别人，支付要下线\n${path.join(recordFolder(), 'pay-1a2b3c4d-5e6f.md')}`

test('a session that goes on from a record is its owner’s alone, also when its program does not say so, and from when it got that on', async () => {
  await setRules({ visibility: 'team' })
  const begun = await register(bob, { sourceId: 'goes on' })
  await put(bob, begun, item('g1', GO_ON))
  const named = await register(bob, { sourceId: 'says so', copiedFrom: 'pay-1a2b3c4d-5e6f.md' })
  await put(bob, named, item('n1', '一'))
  assert.deepEqual([begun, named].map((id) => store.getSession(id).visibility), ['private', 'private'])

  // It was one like any other until its owner gave it the prompt.
  const later = await collect(bob, { sourceId: 'goes on later' })
  assert.ok((await idsSeenBy(cat)).includes(later))
  const heard = await hearing(cat)
  await bob.call('POST', `/api/sessions/${later}/items`, { changes: [{ item: item('l1', GO_ON), after: 'in goes on later' }] })
  for (const end = Date.now() + 5_000; Date.now() < end && heard.length === 0;) await wait(10)
  assert.deepEqual(heard, [{ type: 'sessions', ownerId: bob.user.id }], 'and nothing of what is said in it since')
  assert.deepEqual((await bob.call('GET', `/api/sessions/${later}/items`)).map(({ id }) => id), ['in goes on later', 'l1'])
  // On another computer of his it is the same one, also for a program that does not say what it is.
  const { id: laptop } = await bob.call('POST', '/api/hosts', { name: '笔记本', place: 'ssh:laptop' })
  assert.equal(await register(bob, { hostId: laptop, sourceId: 'goes on later' }), later)

  for (const id of [begun, named, later]) {
    assert.ok(![...await idsSeenBy(cat), ...await idsSeenBy(cat, `?search=${encodeURIComponent('下线')}`), ...await idsSeenBy(ann, `?everyones=1&search=${encodeURIComponent('下线')}`)].includes(id))
    for (const person of [cat, ann]) for (const what of ['', '/items']) await assert.rejects(person.call('GET', `/api/sessions/${id}${what}`), refused('not_found'))
    const listed = (await ann.call('GET', '/api/sessions?everyones=1')).find((session) => session.id === id)
    assert.deepEqual([listed.title, listed.canOpen, 'preview' in listed], ['修支付', false, false], 'an administrator sees that there is one')
  }
  await bob.call('PATCH', `/api/sessions/${later}`, { visibility: 'team', role: 'view' })
  await bob.call('POST', `/api/sessions/${later}/items`, { changes: [{ item: item('l2', GO_ON), after: 'l1' }] })
  await put(bob, later, item('l3', GO_ON))
  assert.ok((await idsSeenBy(cat)).includes(later), 'its owner has decided')
  await setRules()
})

test('of the sessions that everybody could open before the server knew which of them go on from a record, those are hidden when it starts', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-store-'))
  try {
    const file = path.join(folder, 'team.db')
    const first = new Store(file)
    const owner = first.addUser('安', true)
    const add = (sourceId, ...words) => {
      const id = first.saveSession(owner, { hostId: 'h', sourceId, title: sourceId, project: 'web', remote: '', branch: '', commit: '', version: '1', usedAt: Date.now() }, { collected: true, shared: false, since: 0, visibility: 'team' })
      first.replaceItems(id, words.map((text, at) => ({ ...item(`${sourceId} ${at}`, text), ...(text.startsWith('agent') && { kind: 'assistant' }) })), 0)
      return id
    }
    const ids = [add('一开始就是', GO_ON), add('后来才是', '在吗', GO_ON, '接着说'), add('主人决定过', GO_ON), add('别的', '一'), add('只是提到', '看看 orca-team-sessions 的 hand-offs', `agent: ${GO_ON}`)]
    first.setAccess(ids[2], { visibility: 'team', role: 'view', grants: [] })
    first.close()
    for (const again of [1, 2]) {
      const store = new Store(file)
      const now = ids.map((id) => store.getSession(id).visibility)
      store.close()
      assert.deepEqual(now, ['private', 'private', 'team', 'team', 'team'], `opened ${again}`)
    }
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('an old session that is shared stays for as long as any other', async () => {
  const old = await register(bob, { sourceId: 'old but shared', shared: true })
  await put(bob, old, { ...item('1', '很久以前'), at: '2020-01-01T00:00:00.000Z' })
  assert.ok(!(await idsSeenBy(cat)).includes(old), 'nobody sees it before it is all there')
  await register(bob, { sourceId: 'old but shared', shared: true, access: { visibility: 'team', role: 'view' } })
  await setRules({ keepDays: 30 })
  assert.ok((await idsSeenBy(cat)).includes(old))
  await setRules()
})

test('a compaction that two programs report stands there once', async () => {
  const id = await shareAs(ann)
  const summary = { changes: [{ item: { ...item('s', '摘要'), kind: 'summary' }, after: null, reset: true }] }
  for (const again of [1, 2]) await ann.call('POST', `/api/sessions/${id}/items`, summary, { again })
  assert.deepEqual((await bob.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text), ['一', '二', '摘要'])
})

const at = '2026-12-22T08:00:00.000Z'
const reply = (id, ...blocks) => ({ id, kind: 'assistant', at, mid: `m${id}`, model: 'claude-opus', blocks })
const answer = (id, call) => ({ id, kind: 'user', at, blocks: [{ t: 'result', id: call, text: '好了' }] })
/** Adds items one after the other to a session that ends with item `2`, as `shareAs` leaves it. */
const adder = (person, id) => {
  let after = '2'
  return async (...items) => {
    const changes = items.map((item, i) => ({ item, after: items[i - 1]?.id ?? after, reset: false }))
    after = items.at(-1).id
    await person.call('POST', `/api/sessions/${id}/items`, { changes })
  }
}
const gistFor = async (person, id) => {
  const { preview, model, messages, doing } = await person.call('GET', `/api/sessions/${id}`)
  const listed = (await person.call('GET', '/api/sessions')).find((session) => session.id === id)
  assert.deepEqual({ preview, model, messages, doing }, { preview: listed.preview, model: listed.model, messages: listed.messages, doing: listed.doing })
  return { preview, model, messages, doing }
}
const setState = (person, id, state, more = {}) => person.call('PUT', `/api/sessions/${id}/state`, { hostId: person.hostId, state, title: '修登录', ...more })

test('a session says what was said last, by whom, and how much there is', async () => {
  const id = await shareAs(ann)
  const add = adder(ann, id)
  assert.deepEqual(await gistFor(bob, id), { preview: { from: 'person', text: '二' }, model: '', messages: 2, doing: null })
  await add(reply('3', { t: 'text', text: '改好了 {{PROJECT_ROOT}}/src/a.ts，\n\n  还有 {{HOME}}/notes' }), answer('4', 'x'))
  assert.deepEqual(await gistFor(bob, id), { preview: { from: 'agent', text: '改好了 ./src/a.ts， 还有 ~/notes' }, model: 'claude-opus', messages: 4, doing: null })
  await add({ ...item('5', '后台任务做完了'), auto: true }, { ...item('6', '前面的摘要'), kind: 'summary' }, item('7', '[Request interrupted by user]'))
  assert.equal((await gistFor(bob, id)).preview.from, 'agent', 'what programs wrote is not what anyone said')
  await add(item('8', '长'.repeat(500)))
  assert.deepEqual((await gistFor(bob, id)).preview, { from: 'person', text: '长'.repeat(200) })
  await ann.call('POST', `/api/sessions/${id}/items`, { changes: [{ item: item('9', '换个说法'), after: '1', reset: false }] })
  assert.deepEqual(await gistFor(bob, id), { preview: { from: 'person', text: '换个说法' }, model: '', messages: 2, doing: null }, 'after a rewind')
})

test('what was said last is still known after many steps without a word', async () => {
  const id = await shareAs(ann)
  const add = adder(ann, id)
  const step = (name) => [reply(`r${name}`, { t: 'use', id: `c${name}`, name: 'Read', input: {} }), answer(`a${name}`, `c${name}`)]
  const steps = Array.from({ length: 100 }, (_, at) => step(at))
  for (const one of steps) await add(...one)
  const expected = { preview: { from: 'person', text: '二' }, model: 'claude-opus', messages: 202, doing: null }
  assert.deepEqual(await gistFor(bob, id), expected)
  const other = await shareAs(ann)
  await put(ann, other, item('1', '一'), item('2', '二'), ...steps.flat())
  assert.deepEqual(await gistFor(bob, other), expected, 'also when all of it comes at once')
})

test('a compaction does not change what was said last, nor how much there is to read', async () => {
  const summary = { ...item('s', '摘要'), kind: 'summary' }
  const call = (id) => reply(id, { t: 'use', id: `c${id}`, name: 'Read', input: {} })
  const said = reply('3', { t: 'text', text: '改好了' })
  const expected = { preview: { from: 'agent', text: '改好了' }, model: 'claude-opus', messages: 5, doing: null }
  const id = await shareAs(ann)
  await setState(ann, id, 'working')
  await adder(ann, id)(said, call('4'))
  await ann.call('POST', `/api/sessions/${id}/items`, { changes: [{ item: summary, after: null, reset: true }] })
  assert.deepEqual(await gistFor(bob, id), expected, 'and what was open before is not what it is doing now')
  const steps = Array.from({ length: 80 }, (_, at) => answer(`a${at}`, 'x'))
  await ann.call('POST', `/api/sessions/${id}/items`, { changes: steps.map((step, at) => ({ item: step, after: steps[at - 1]?.id ?? 's', reset: false })) })
  assert.deepEqual(await gistFor(bob, id), { ...expected, messages: 85 }, 'long after it')

  const other = await shareAs(ann)
  await setState(ann, other, 'working')
  const items = [item('1', '一'), item('2', '二'), said, call('4'), summary]
  await ann.call('PUT', `/api/sessions/${other}/items`, { items, currentFrom: 4 })
  assert.deepEqual(await gistFor(bob, other), expected, 'also when all of it comes at once')
  await ann.call('PUT', `/api/sessions/${other}/items`, { items: [...items, call('5')], currentFrom: 4 })
  assert.equal((await gistFor(bob, other)).doing.name, 'Read')
})

test('a running session says which step it is at', async () => {
  const id = await shareAs(ann)
  const add = adder(ann, id)
  const doing = async () => (await gistFor(bob, id)).doing
  const read = { t: 'use', id: 'c1', name: 'Read', input: { file_path: '{{PROJECT_ROOT}}/src/a.ts' } }
  const runs = { t: 'use', id: 'c2', name: 'Bash', input: { description: '跑测试', command: 'pnpm test \\\n  --watch' } }
  await add(reply('3', read), { ...reply('4', runs), mid: 'm3' })
  for (const state of ['closed', 'starting', 'idle']) {
    await setState(ann, id, state)
    assert.equal(await doing(), null, `nothing runs while it is ${state}`)
  }
  for (const state of ['working', 'waiting']) {
    await setState(ann, id, state)
    assert.deepEqual(await doing(), { name: 'Read', about: './src/a.ts', at: Date.parse(at) }, 'the first one of two in one message: its owner is asked about that')
  }
  const later = '2026-12-22T08:10:00.000Z'
  await add({ ...answer('5', 'c1'), at: later })
  assert.deepEqual(await doing(), { name: 'Bash', about: 'pnpm test \\ --watch', at: Date.parse(later) }, 'then the other one, whose turn came with that')
  await setState(ann, id, 'closed')
  assert.equal(await doing(), null)
  await setState(ann, id, 'working')
  await add(answer('6', 'c2'))
  assert.equal(await doing(), null)
  await add(reply('7', { ...read, id: 'c3' }), { ...item('7a', '后台任务做完了'), auto: true })
  assert.equal((await doing())?.name, 'Read', 'what a program says meanwhile does not end the step')
  await add(item('8', '继续'))
  assert.equal(await doing(), null, 'a step that was cut off is not what it is doing now')
  await add(reply('9', { t: 'text', text: '好' }))
  assert.equal(await doing(), null)
})

test('since when a session waits is told by the clock here, however far that of its computer is from it', async () => {
  const id = await shareAs(ann)
  await setState(ann, id, 'waiting')
  const minutes = 60_000
  const runs = (one, call, there) => ({ ...reply(one, { t: 'use', id: call, name: 'Bash', input: { command: 'make' } }), at: new Date(there - 5 * minutes).toISOString() })
  const waited = async () => Math.round((Date.now() - (await gistFor(bob, id)).doing.at) / minutes)
  for (const off of [-120, 180]) {
    const there = Date.now() + off * minutes
    await ann.call('PUT', `/api/sessions/${id}/items`, { items: [item('1', '一'), item('2', '二'), runs('3', 'c1', there)], currentFrom: 0, sentAt: there })
    assert.equal(await waited(), 5, 'all of it at once')
    await ann.call('POST', `/api/sessions/${id}/items`, { changes: [{ item: item('4', '换一个'), after: '2' }, { item: runs('5', 'c2', there), after: '4' }], sentAt: there })
    assert.equal(await waited(), 5, 'what was said since')
  }
  assert.equal('behind' in await bob.call('GET', `/api/sessions/${id}`), false)
})

test('whoever may write into a session is told whether its agent asks the owner first, as long as it is open and its computer says so; nobody else is', async () => {
  const id = await shareAs(ann, { visibility: 'people', grants: [{ userId: bob.user.id, role: 'edit' }, { userId: cat.user.id, role: 'view' }] })
  const told = async () => [
    (await bob.call('GET', '/api/sessions')).find((session) => session.id === id).mode, (await bob.call('GET', `/api/sessions/${id}`)).mode,
    'mode' in await cat.call('GET', `/api/sessions/${id}`)
  ]
  await setState(ann, id, 'idle', { mode: 'bypassPermissions' })
  assert.deepEqual(await told(), ['bypassPermissions', 'bypassPermissions', false])
  await setState(ann, id, 'closed', { mode: 'bypassPermissions' })
  assert.deepEqual(await told(), [undefined, undefined, false], 'Orca opens it as it is set by then')
  await setState(ann, id, 'working', { mode: 'default' })
  await setState(ann, id, 'working')
  assert.deepEqual(await told(), [undefined, undefined, false], 'a program from before says nothing of that, and what another one said is over')
})

test('a session whose agent asks its owner something says what it asks and what can be chosen', async () => {
  const id = await shareAs(ann)
  await setState(ann, id, 'waiting')
  const asks = (input) => reply('3', { t: 'use', id: 'c1', name: 'AskUserQuestion', input })
  const questions = [{ question: `用方案一\n还是方案二？${'长'.repeat(400)}`, header: '方案', multiSelect: false, options: [{ label: '方案一', description: '快' }, { label: `${'长'.repeat(59)}🎉`, description: '稳' }] }, { question: '改 {{PROJECT_ROOT}}/a.ts 吗？' }]
  await adder(ann, id)(asks({ questions }))
  const { doing } = await gistFor(bob, id)
  assert.deepEqual([doing.name, doing.asks.map(({ text }) => [text.slice(0, 11), text.length]), doing.asks.map(({ options }) => options)], ['AskUserQuestion', [['用方案一 还是方案二？', 300], ['改 ./a.ts 吗？', 11]], [['方案一', '长'.repeat(59)], []]], 'cut between whole characters')
  const other = await shareAs(ann)
  await setState(ann, other, 'waiting')
  await put(ann, other, item('1', '一'), asks({ questions: [null, 'x'] }))
  assert.deepEqual((await gistFor(bob, other)).doing.asks, [{ text: '', options: [] }, { text: '', options: [] }], 'whatever a program brings, the list is there')
})

test('an administrator does not see what was said in a session that is not shared', async () => {
  const id = await register(bob, { sourceId: 'whispered' })
  await put(bob, id, item('1', '先别告诉别人'), reply('2', { t: 'use', id: 'c', name: 'Bash', input: { command: 'ls' } }))
  await setState(bob, id, 'working')
  const listed = (await ann.call('GET', '/api/sessions?everyones=1')).find((session) => session.id === id)
  assert.equal(listed.canOpen, false)
  assert.deepEqual([listed.title, listed.branch, listed.state], ['修登录', 'main', 'working'], 'as everyone is told when the rule is changed')
  assert.deepEqual(Object.keys(listed).sort(), [
    'id', 'agent', 'owner', 'ownerId', 'ownerLeft', 'title', 'project', 'remote', 'branch', 'commit', 'state', 'visibility', 'role', 'createdAt', 'updatedAt', 'messages', 'model', 'mine', 'canOpen', 'canEdit'
  ].sort(), 'whatever is added to this, the README has to say: “管理员看得到的是这些”')
  assert.equal((await gistFor(bob, id)).preview.text, '先别告诉别人')
})

test('opens a database from before sessions had a gist, and fills it in', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-store-'))
  try {
    const file = path.join(folder, 'team.db')
    const first = new Store(file)
    const owner = first.addUser('安', true)
    const about = { hostId: 'h', sourceId: 's', title: '旧的', project: 'web', remote: '', branch: '', commit: '', version: '1' }
    const id = first.saveSession(owner, about, { shared: true })
    first.replaceItems(id, [item('1', '以前说的话')], 0)
    first.close()
    const old = new DatabaseSync(file)
    old.exec('ALTER TABLE sessions DROP COLUMN gist')
    old.close()
    for (const again of [1, 2]) {
      const store = new Store(file)
      const { title, preview, messages } = store.getSession(id)
      store.close()
      assert.deepEqual([title, preview, messages], ['旧的', { from: 'person', text: '以前说的话' }, 1], `opened ${again}`)
    }
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('an update of the database that ended after its first step is finished when the server starts again', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-store-'))
  try {
    const file = path.join(folder, 'team.db')
    const first = new Store(file)
    const [owner, other] = [first.addUser('安', true), first.addUser('博', false)]
    const about = (sourceId) => ({ hostId: 'h', sourceId, title: sourceId, project: 'web', remote: '', branch: '', commit: '', version: '1' })
    const id = first.saveSession(owner, about('旧的'), { shared: true })
    first.replaceItems(id, [item('1', '以前说的话')], 0)
    first.setAccess(id, { visibility: 'people', role: 'view', grants: [{ userId: other, role: 'edit' }] })
    first.close()
    // What the released server left, and then only the first thing that this one does to it: there is a place for gists, and nothing in it.
    const old = new DatabaseSync(file)
    old.exec('DROP INDEX sessions_by_keeper; DROP TABLE continued; DROP TABLE host_programs')
    for (const column of ['gist', 'lost', 'env_missing', 'keeper_id', 'lost_at', 'mode']) old.exec(`ALTER TABLE sessions DROP COLUMN ${column}`)
    old.exec('ALTER TABLE sessions ADD COLUMN gist TEXT')
    old.close()
    for (const again of [1, 2]) {
      const store = new Store(file)
      const { title, preview, messages, envMissing, keeperId } = store.getSession(id)
      assert.deepEqual([title, preview, messages, envMissing, keeperId], ['旧的', { from: 'person', text: '以前说的话' }, 1, false, owner], `opened ${again}`)
      assert.deepEqual([store.roleOf(other, store.getSession(id)), store.listSessions({ me: other, search: '以前', limit: 10 }).map((session) => session.id)], ['edit', [id]])
      assert.deepEqual([store.hostsOf(owner), store.overview().map(({ name, sessions, kept }) => [name, sessions, kept])], [[], [['安', 1, 0], ['博', 0, 0]]], 'what only this server keeps can be asked for')
      // What is taken off for good keeps its copies away; of what a chat went on from, which only this server notes, a copy is collected.
      const collecting = { collected: true, shared: false, since: 0, visibility: 'team' }
      const copyOf = (name) => store.saveSession(owner, { ...about(`${name} 的副本 ${again}`), copiedFrom: `${name} ${again}`, usedAt: Date.now() }, collecting)
      const gone = store.saveSession(owner, about(`再也不要 ${again}`), { shared: true })
      store.deleteSession(store.getSession(gone), { forGood: true })
      assert.equal(copyOf('再也不要'), null)
      store.continueAs(store.saveSession(owner, about(`回退以前 ${again}`), { shared: true }), `回退以后 ${again}`)
      assert.ok(copyOf('回退以前'))
      store.close()
    }
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('of a computer that was gone before the server noted when, only what the session was at is said', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-store-'))
  try {
    const file = path.join(folder, 'team.db')
    const first = new Store(file)
    const owner = first.addUser('安', true)
    const hostId = first.saveHost({ id: null, userId: owner, name: '电脑', place: 'local' })
    const id = first.saveSession(owner, { hostId, sourceId: 's', title: '旧的', project: 'web', remote: '', branch: '', commit: '', version: '1' }, { shared: true })
    first.setState(id, { state: 'working', title: '旧的', branch: '', commit: '' })
    first.loseSessions()
    first.close()
    const old = new DatabaseSync(file)
    old.exec('ALTER TABLE sessions DROP COLUMN lost_at')
    old.close()
    const store = new Store(file)
    store.loseSessions() // as at every start
    const { state, lastState, ...about } = store.getSession(id)
    assert.deepEqual([state, lastState, 'lostAt' in about], ['closed', 'working', false])
    store.close()
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('what its owner took off for good while the server was the released one stays away as a copy, too', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-store-'))
  try {
    const file = path.join(folder, 'team.db')
    const first = new Store(file)
    const owner = first.addUser('安', true)
    first.close()
    // All that the released server notes when a session is deleted for good: its `deleteSession` writes these two rows, and it has no other table for it.
    const old = new DatabaseSync(file)
    old.exec('DROP TABLE continued')
    old.prepare('INSERT INTO removed VALUES (?, ?)').run(owner, '再也不要')
    old.prepare('INSERT INTO starts_private VALUES (?, ?)').run(owner, '再也不要')
    old.close()
    const store = new Store(file)
    const about = (sourceId, copiedFrom = null) => ({ hostId: 'h', sourceId, copiedFrom, title: sourceId, project: 'web', remote: '', branch: '', commit: '', version: '1', usedAt: Date.now() })
    const collecting = { collected: true, shared: false, since: 0, visibility: 'team' }
    assert.equal(store.saveSession(owner, about('再也不要'), collecting), null)
    assert.equal(store.saveSession(owner, about('回退重问', '再也不要'), collecting), null, 'the file that its chat goes on in once it is rewound')
    assert.ok(store.saveSession(owner, about('回退重问', '再也不要'), { shared: true }), 'which its owner can share')
    store.close()
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('what its owner took off for good on the released server stays away, too, when its chat is rewound after the update', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-store-'))
  try {
    const file = path.join(folder, 'team.db')
    const first = new Store(file)
    const owner = first.addUser('安', true)
    first.close()
    // What the released server leaves when its owner takes a session off for good: a row in `removed`, the only place it knows.
    const old = new DatabaseSync(file)
    old.exec('DROP TABLE continued')
    old.prepare('INSERT INTO removed VALUES (?, ?)').run(owner, '再也不要')
    old.close()
    const store = new Store(file)
    const about = (sourceId, copiedFrom = null) => ({ hostId: 'h', sourceId, copiedFrom, title: sourceId, project: 'web', remote: '', branch: '', commit: '', version: '1', usedAt: Date.now() })
    const collected = { collected: true, shared: false, since: 0, visibility: 'private' }
    try {
      assert.equal(store.saveSession(owner, about('再也不要'), collected), null, 'the file it was in stays away')
      assert.ok(store.saveSession(owner, about('别的会话回退后的文件', '别的会话'), collected), 'the chat of any other session is collected when it is rewound')
      assert.equal(store.saveSession(owner, about('回退后的文件', '再也不要'), collected), null, 'and so does the file that its chat goes on in when it is rewound')
    } finally {
      store.close()
    }
  } finally {
    rmSync(folder, { recursive: true })
  }
})

test('shows what is there after an older server ran on the same database, which knows nothing of gists', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-store-'))
  try {
    const file = path.join(folder, 'team.db')
    const first = new Store(file)
    const owner = first.addUser('安', true)
    const step = (id) => ({ id, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'result', id: 'x', text: 'ok' }] })
    const reply = { id: 'r', kind: 'assistant', model: 'claude-opus-5-6', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: '做完了' }] }
    const add = (sourceId, items = [item('1', '以前说的话')]) => {
      const id = first.saveSession(owner, { hostId: 'h', sourceId, title: sourceId, project: 'web', remote: '', branch: '', commit: '', version: '1' }, { shared: true })
      if (items.length > 0) first.replaceItems(id, items, 0)
      return id
    }
    const ids = { same: add('same'), more: add('more'), other: add('other'), fewer: add('fewer', [item('1', '一'), item('2', '二')]), quiet: add('quiet'), fresh: add('fresh', []), empty: add('empty', []) }
    first.close()

    const old = new DatabaseSync(file)
    const write = (id, ...items) => items.forEach((one) => old.prepare('INSERT INTO items (session_id, id, current, json) VALUES (?, ?, 1, ?)').run(id, one.id, JSON.stringify(one)))
    const forget = (id, one) => old.prepare('DELETE FROM items WHERE session_id = ? AND id = ?').run(id, one)
    write(ids.more, item('2', '后来说的'))
    forget(ids.other, '1')
    write(ids.other, item('1', '换了一句')) // just as many
    forget(ids.fewer, '1') // the newest is the same
    write(ids.quiet, item('2', '开始干活'), reply, ...Array.from({ length: 150 }, (_, at) => step(`s${at}`)))
    write(ids.fresh, item('1', '新共享的'))
    old.close()

    for (const again of [1, 2]) {
      const store = new Store(file)
      const shown = Object.fromEntries(Object.entries(ids).map(([name, id]) => {
        const { preview, model, messages, ...rest } = store.getSession(id)
        assert.equal('upTo' in rest, false)
        return [name, [preview?.text ?? null, messages, model]]
      }))
      store.close()
      assert.deepEqual(shown, {
        same: ['以前说的话', 1, ''], more: ['后来说的', 2, ''], other: ['换了一句', 1, ''], fewer: ['二', 1, ''], quiet: ['做完了', 153, 'claude-opus-5-6'], fresh: ['新共享的', 1, ''], empty: [null, 0, '']
      }, `opened ${again}`)
    }
  } finally {
    rmSync(folder, { recursive: true })
  }
})

/** Someone with two computers, and a session that is shared from the first one; what is said there is said at these hours. */
async function twoComputers(name, ...hours) {
  const owner = await join(name, (await ann.call('POST', '/api/invites')).code)
  const [first, second] = [owner.hostId = await computerOf(owner), await computerOf(owner)]
  const streams = new Map()
  const listen = async (hostId, link = owner, onEvent = () => {}) => {
    const stream = new AbortController()
    streams.set(hostId, stream)
    await new Promise((resolve) => void link.listen(`/api/hosts/${hostId}/events`, (event) => {
      if (event.type === 'connected') resolve()
      onEvent(event)
    }, AbortSignal.any([stop.signal, stream.signal])))
  }
  await listen(first)
  const id = await register(owner, { sourceId: 'on both', shared: true, access: { visibility: 'team', role: 'edit' } })
  const said = (...hours) => hours.map((hour) => ({ ...item(`at ${hour}`, `${hour} 点`), at: `2026-12-22T0${hour}:00:00.000Z` }))
  const claim = (hours, state, settled = hours) => ({ lastAt: Date.parse(said(...hours).at(-1).at), settledAt: settled.length > 0 ? Date.parse(said(...settled).at(-1).at) : 0, state })
  const report = (hostId, state) => owner.call('PUT', `/api/sessions/${id}/state`, { hostId, state, title: '修支付' })
  const put = (hostId, hours, fields = {}) => owner.call('PUT', `/api/sessions/${id}/items`, { hostId, items: said(...hours), currentFrom: 0, ...fields })
  await put(first, hours)
  await report(first, 'idle')
  return {
    owner, id, first, second, listen, said, claim, report, put,
    away: async (hostId) => {
      streams.get(hostId).abort()
      while ((await owner.call('GET', '/api/hosts')).find((host) => host.id === hostId).online) await wait(10)
    },
    add: (hostId, hour, after) => owner.call('POST', `/api/sessions/${id}/items`, { hostId, changes: [{ item: said(hour)[0], after: `at ${after}`, reset: false }] }),
    now: async () => {
      const { hostId, state } = await owner.call('GET', `/api/sessions/${id}`)
      const items = await bob.call('GET', `/api/sessions/${id}/items`)
      return `${items.map((one) => one.id.slice(3)).join()} ${state} ${hostId === first ? 'first' : hostId === second ? 'second' : 'other'}`
    }
  }
}

test('one computer counts for a session: an older copy, or one that is as old, changes nothing', async () => {
  const { second, first, claim, put, add, report, now, owner, listen } = await twoComputers('子', 1, 2, 3)
  await listen(second)
  for (const [hours, state] of [[[1], 'closed'], [[1], 'working'], [[1, 2, 3], 'closed'], [[1, 2, 3], 'idle']]) {
    const { isElsewhere } = await owner.call('POST', '/api/sessions', { hostId: second, sourceId: 'on both', title: 't', project: 'pay', claim: claim(hours, state) })
    assert.equal(isElsewhere, true, 'it hears so before it uploads anything')
    await assert.rejects(put(second, hours, { claim: claim(hours, state) }), refused('held_elsewhere'))
  }
  await assert.rejects(report(second, 'closed'), refused('held_elsewhere'))
  await assert.rejects(add(second, 4, 3), refused('held_elsewhere'), 'and it is not told to upload everything')
  assert.equal(await now(), '1,2,3 idle first')
  await add(first, 4, 3)
  await put(first, [1, 2])
  assert.equal(await now(), '1,2 idle first', 'the one that counts can go back')
})

test('the computer where the last thing was said counts from then on, all at once', async () => {
  const { second, first, claim, put, add, report, now, listen } = await twoComputers('丑', 1, 2)
  await listen(second)
  await assert.rejects(put(second, [1, 2, 3], { claim: claim([1, 2, 3], 'idle', [1, 2]) }), refused('held_elsewhere'), 'just said: the first one may be about to bring it')
  await put(second, [1, 3], { claim: claim([1, 3], 'working') })
  assert.equal(await now(), '1,3 working second')
  await assert.rejects(report(first, 'closed'), refused('held_elsewhere'))
  await assert.rejects(add(first, 4, 2), refused('held_elsewhere'))
  assert.equal(await now(), '1,3 working second')
  await put(first, [1, 2, 4], { claim: claim([1, 2, 4], 'closed') })
  assert.equal(await now(), '1,2,4 closed first')
})

test('with the same content, the computer counts that is there, or has the session open', async () => {
  const { second, first, claim, put, report, now, listen, away } = await twoComputers('寅', 1, 2)
  await listen(second)
  await report(first, 'closed')
  await assert.rejects(put(second, [1], { claim: claim([1], 'idle') }), refused('held_elsewhere'))
  await put(second, [1, 2], { claim: claim([1, 2], 'idle', []) })
  assert.equal(await now(), '1,2 idle second')
  await away(second)
  await assert.rejects(put(first, [1], { claim: claim([1], 'idle') }), refused('held_elsewhere'), 'older stays older')
  await put(first, [1, 2], { claim: claim([1, 2], 'closed') })
  assert.equal(await now(), '1,2 closed first')
})

test('a computer that has the session open hears when it was closed on the one that counts, and may count then', async () => {
  const { owner, second, claim, put, report, first, now, listen } = await twoComputers('寅二', 1, 2)
  let told = 0
  await listen(second, owner, ({ type }) => type === 'sessions' && told++)
  while (told === 0) await wait(10) // as everyone who connects does
  const hears = async (what) => {
    const before = told
    await what()
    await wait(100)
    return told - before
  }
  const refusedWith = (hours, state) => assert.rejects(put(second, hours, { claim: claim(hours, state) }), refused('held_elsewhere'))
  await refusedWith([1], 'idle')
  await refusedWith([1, 2], 'closed')
  assert.equal(await hears(() => report(first, 'closed')), 0, 'it would not count then either')
  await report(first, 'idle')
  await refusedWith([1, 2], 'idle')
  assert.equal(await hears(() => report(first, 'working')), 0)
  assert.equal(await hears(() => report(first, 'closed')), 1)
  assert.equal(await hears(() => report(first, 'closed')), 0, 'once')
  await put(second, [1, 2], { claim: claim([1, 2], 'idle') })
  assert.equal(await now(), '1,2 idle second')
})

test('programs that do not say which computer they are on are known by the connection they have', async () => {
  const { owner, id, second, put, now, said } = await twoComputers('卯', 1, 2)
  const orca = await join('x', (await owner.call('POST', '/api/invites', { self: true })).code)
  await new Promise((resolve) => void orca.listen(`/api/hosts/${second}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  const { token } = await guest().call('POST', '/api/host-login', { code: (await owner.call('POST', '/api/host-codes')).code, name: '远程', place: 'ssh:x' })
  const box = new ServerLink({ server, token })
  const upload = (link, ...hours) => link.call('PUT', `/api/sessions/${id}/items`, { items: said(...hours), currentFrom: 0 })
  for (const link of [orca, box]) await assert.rejects(upload(link, 1), refused('held_elsewhere'))
  assert.equal(await now(), '1,2 idle first')
  await upload(orca, 1, 3)
  assert.equal(await now(), '1,3 closed second')
  await upload(box, 1, 4)
  assert.equal(await now(), '1,4 closed other')
  await put(undefined, [1, 5])
  assert.equal(await now(), '1,5 closed first')
})

test('sharing from a computer that does not count shares what is there from the one that does', async () => {
  const { owner, id, now, claim, said } = await twoComputers('辰', 1, 2)
  const computer = await sharingComputerOf(owner)
  computer.ask('on both', { visibility: 'team', role: 'view' })
  assert.deepEqual(await computer.hand(await computer.next(), { items: said(1), claim: claim([1], 'closed') }), { sharedId: id, isElsewhere: true })
  assert.equal(await now(), '1,2 idle first')
  assert.equal((await bob.call('GET', `/api/sessions/${id}`)).canEdit, false, 'its owner decided that')
  computer.ask('on both')
  assert.equal((await computer.hand(await computer.next(), { items: said(1, 3), claim: claim([1, 3], 'closed') })).isElsewhere, false)
  assert.equal(await now(), '1,3 idle other')
})

test('a chat that is rewound on a computer that does not count leaves the session to the one that does', async () => {
  const { owner, id, first, second, claim, now, listen } = await twoComputers('回退', 1, 2, 3)
  await listen(second)
  const asked = []
  await listen(first, owner, ({ type, data }) => type === 'call' && data.method === 'say' && asked.push(data))
  // The second computer has an older copy of the file. The chat is rewound there, and what it says last is older than what the first one has.
  const offer = { hostId: second, sourceId: 'rewound on the second', copiedFrom: 'on both', continues: id, title: 't', project: 'pay', claim: claim([1, 2], 'idle') }
  await owner.call('POST', '/api/sessions', offer).catch(() => {}) // whatever the server answers
  assert.equal(await now(), '1,2,3 idle first', 'it does not count')
  assert.equal((await owner.call('GET', `/api/sessions/${id}`)).sourceId, 'on both', 'the session still is the file that the first computer has')

  const sending = bob.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' })
  while (asked.length === 0) await wait(10)
  await owner.call('POST', `/api/calls/${asked[0].callId}`, { value: null })
  await sending
  assert.equal(asked[0].params.sessionId, 'on both', 'which is where a message has to be typed')
  const again = await owner.call('POST', '/api/sessions', { hostId: first, sourceId: 'on both', title: 't', project: 'pay', claim: claim([1, 2, 3], 'idle') })
  assert.equal(again.id, id, 'and the first computer can still say that it has it')
})

/** A computer says that it has the file that a chat goes on in since it was rewound; only with `continues` it can tell which session that is. */
const rewound = ({ owner }, hostId, sourceId, fields) => owner.call('POST', '/api/sessions', { hostId, sourceId, copiedFrom: 'on both', title: 't', project: 'pay', ...fields })
const fileOf = async ({ owner, id }) => (await owner.call('GET', `/api/sessions/${id}`)).sourceId

test('a chat that is rewound on a computer that does not count is the session’s once the one that counts has the new file, too', async () => {
  // They share a home folder: both have the same files, and only the one where the chat is open can tell what the new one is.
  const both = await twoComputers('回退二', 1, 2, 3)
  const { id, first, second, claim, listen } = both
  await listen(second)
  assert.deepEqual(await rewound(both, second, 'new on both', { continues: id, claim: claim([1, 2, 3], 'idle') }), { id, isElsewhere: true })
  assert.equal(await fileOf(both), 'on both')
  assert.deepEqual(await rewound(both, first, 'new on both', { claim: claim([1, 2, 3], 'idle') }), { id, isElsewhere: false })
  assert.equal(await fileOf(both), 'new on both')
  assert.deepEqual(await rewound(both, second, 'new on both', { claim: claim([1, 2, 3], 'idle') }), { id, isElsewhere: true }, 'which the other one hears when it asks again')
})

test('a chat that is rewound on a computer that does not count is the session’s once that computer counts, all at once', async () => {
  for (const isOlder of [false, true]) {
    // The second computer has a copy of the file. What is said there after the chat was rewound is the last thing said, and too new to count yet.
    const both = await twoComputers(`回退三 ${isOlder}`, 1, 2)
    const { owner, id, second, claim, said, now, listen } = both
    const asked = []
    await listen(second, owner, ({ type, data }) => type === 'call' && data.method === 'say' && asked.push(data))
    if (isOlder) assert.deepEqual(await rewound(both, second, 'new on the second', { continues: id }), { id, isElsewhere: false }, 'an older program only learns that when it brings what it has')
    else assert.deepEqual(await rewound(both, second, 'new on the second', { continues: id, claim: claim([1, 3], 'idle', [1]) }), { id, isElsewhere: true })
    await rewound(both, second, 'rewound once more', { continues: id, ...(!isOlder && { claim: claim([1, 3], 'idle', [1]) }) })
    assert.deepEqual([await now(), await fileOf(both)], ['1,2 idle first', 'on both'])

    // It asks again, as it does when the first one had the time to bring that, and does not say what the file is any more.
    if (!isOlder) assert.deepEqual(await rewound(both, second, 'rewound once more', { claim: claim([1, 3], 'idle') }), { id, isElsewhere: false })
    await owner.call('PUT', `/api/sessions/${id}/items`, { hostId: second, items: said(1, 3), currentFrom: 0, ...(!isOlder && { claim: claim([1, 3], 'idle') }) })
    assert.deepEqual([await now(), await fileOf(both)], [`1,3 ${isOlder ? 'closed' : 'idle'} second`, 'rewound once more'], 'the file that it said last')
    const sending = bob.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' })
    while (asked.length === 0) await wait(10)
    await owner.call('POST', `/api/calls/${asked[0].callId}`, { value: null })
    await sending
    assert.equal(asked[0].params.sessionId, 'rewound once more', 'which is where a message has to be typed')
    await owner.call('PUT', `/api/sessions/${id}/items`, { hostId: second, items: said(1, 3, 4), currentFrom: 0, ...(!isOlder && { claim: claim([1, 3, 4], 'idle') }) })
    assert.equal(await fileOf(both), 'rewound once more')
  }
})

test('a copy says the version of Claude on the computer that counts', async () => {
  const { owner, id, first, second, put, claim, listen, said } = await twoComputers('版', 1, 2)
  const version = async () => (await bob.call('POST', `/api/sessions/${id}/takeover`, { hostId: bob.hostId ??= await computerOf(bob), sourceId: crypto.randomUUID() })).session.version
  const says = (hostId, version, hours, fields = { claim: claim(hours, 'closed') }) => register(owner, { sourceId: 'on both', hostId, version, ...fields })
  await listen(second)
  await says(first, '1.1', [1, 2])
  assert.equal(await version(), '1.1', 'it was updated there')
  await says(second, '9.9', [1])
  await says(second, '9.9', [1], {}) // as older programs do it
  assert.equal(await version(), '1.1')

  const computer = await sharingComputerOf(owner)
  computer.ask('on both')
  await computer.hand(await computer.next(), { items: said(1), claim: claim([1], 'closed'), version: '9.9' })
  assert.equal(await version(), '1.1', 'also when it is shared from another one')

  await says(second, '2.0', [1, 3])
  await put(second, [1, 3], { claim: claim([1, 3], 'closed') })
  assert.equal(await version(), '2.0')
  computer.ask('on both')
  await computer.hand(await computer.next(), { items: said(1, 4), claim: claim([1, 4], 'closed'), version: '3.0' })
  assert.equal(await version(), '3.0')
})

test('every computer of its owner hears that a session was removed', async () => {
  const { owner, id, second } = await twoComputers('巳', 1)
  const removed = new Promise((resolve) => void owner.listen(`/api/hosts/${second}/events`, ({ type, data }) => type === 'removed' && resolve(data.sharedId), stop.signal))
  while (!(await owner.call('GET', '/api/hosts')).every(({ online }) => online)) await wait(10)
  await owner.call('DELETE', `/api/sessions/${id}`)
  assert.equal(await Promise.race([removed, wait(2_000)]), id)
})

test('computers that share their notes do not become one, but one that comes back stays the same', async () => {
  const owner = await join('午', (await ann.call('POST', '/api/invites')).code)
  const connect = async (id, name) => {
    const { token } = await guest().call('POST', '/api/host-login', { code: (await owner.call('POST', '/api/host-codes')).code, id, name, place: `ssh:${name}` })
    const link = new ServerLink({ server, token })
    const { id: own } = await link.call('POST', '/api/hosts', { id, name, place: `ssh:${name}` })
    const away = new AbortController()
    await new Promise((resolve) => void link.listen(`/api/hosts/${own}/events`, ({ type }) => type === 'connected' && resolve(), AbortSignal.any([stop.signal, away.signal])))
    return { id: own, away: () => away.abort() }
  }
  const online = async () => (await owner.call('GET', '/api/hosts')).filter((host) => host.online).map(({ id, place }) => `${id} ${place}`).sort()
  const one = await connect(null, 'dev-1')
  assert.equal((await connect(one.id, 'dev-1')).id, one.id, 'a new program takes the place of the old one')
  const two = await connect(one.id, 'dev-2')
  assert.notEqual(two.id, one.id)
  assert.deepEqual(await online(), [`${one.id} ssh:dev-1`, `${two.id} ssh:dev-2`].sort(), 'both can be reached')
  assert.notEqual((await owner.call('POST', '/api/hosts', { id: one.id, name: '第三台', place: 'local' })).id, one.id, 'nor does the computer that Orca itself runs on')
  two.away()
  while ((await online()).length > 1) await wait(10)
  assert.equal((await connect(two.id, '改了名字')).id, two.id, 'a computer can get another name')
})

test('a computer that is connected again has one login: that of the program which stays', async () => {
  const owner = await join('连了又连', (await ann.call('POST', '/api/invites')).code)
  const program = async () => {
    const { token } = await guest().call('POST', '/api/host-login', { code: (await owner.call('POST', '/api/host-codes')).code, name: 'dev', place: 'ssh:dev', id })
    const link = new ServerLink({ server, token })
    id = (await link.call('POST', '/api/hosts', { id, name: 'dev', place: 'ssh:dev' })).id
    const [away, other] = [new AbortController(), new AbortController()]
    return {
      /** Like a program that runs, it answers what the computer is asked. */
      connect: () => new Promise((resolve) => void link.listen(`/api/hosts/${id}/events`, ({ type, data }) => {
        if (type === 'connected') resolve()
        if (type === 'call') void link.call('POST', `/api/calls/${data.callId}`, { value: [] }).catch(() => {})
      }, AbortSignal.any([stop.signal, away.signal, other.signal]))),
      /** It is gone, and the server has seen that: `isSeen` is something that only is so once it has. */
      end: async (isSeen) => {
        away.abort()
        for (const end = Date.now() + 5_000; Date.now() < end && !(await isSeen());) await wait(10)
      },
      isIn: () => link.call('POST', '/api/hosts', { id, name: 'dev', place: 'ssh:dev' }).then(() => true, ({ code }) => code !== 'signed_out')
    }
  }
  let id = null
  /** Whether a program answers for the computer. The one that came last is asked first, and no other after one that the server only then finds gone. */
  const answers = () => owner.call('POST', `/api/hosts/${id}/call`, { method: 'sessions.list' }).then(() => true, () => false)
  const isAway = async () => (await owner.call('GET', '/api/hosts')).every(({ online }) => !online)
  const first = await program()
  await first.connect()
  const [never, failing] = [await program(), await program()]
  assert.deepEqual([await first.isIn(), await never.isIn()], [true, true])
  await failing.connect()
  await failing.end(answers) // it could not write its notes, so the first one goes on
  assert.deepEqual([await answers(), await first.isIn()], [true, true])

  const last = await program()
  await last.connect()
  assert.equal(await first.isIn(), true, 'until the new one has taken its place')
  await first.end(async () => !(await first.isIn()))
  assert.deepEqual([await first.isIn(), await never.isIn(), await failing.isIn(), await last.isIn()], [false, false, false, true])

  await last.end(isAway)
  assert.equal(await isAway(), true)
  const next = await program()
  assert.equal(await last.isIn(), true, 'the new one may not get through')
  await next.connect()
  assert.deepEqual([await last.isIn(), await next.isIn()], [false, true], 'it was not there when the new one came')
  assert.equal((await owner.call('GET', '/api/hosts')).length, 1)
})

test('a system account that goes from one person to the next stays one computer for each of them', async () => {
  const people = await Promise.all(['未', '申', '酉'].map(async (name) => join(name, (await ann.call('POST', '/api/invites')).code)))
  let id = null // what the programs in that home folder have noted
  const connect = async (person) => {
    const about = { id, name: 'dev', place: 'ssh:dev' } // as older programs do it
    const { token } = await guest().call('POST', '/api/host-login', { code: (await person.call('POST', '/api/host-codes')).code, ...about })
    const link = new ServerLink({ server, token })
    id = (await link.call('POST', '/api/hosts', about)).id
    return { id, signOut: () => link.call('POST', '/api/logout') }
  }
  const usedBy = () => Promise.all(people.map(async (person) => (await person.call('GET', '/api/hosts')).map((host) => host.usedBy).join()))
  const [first, second, third] = people
  const one = await connect(first)
  await assert.rejects(connect(second), (error) => error.status === 409 && error.code === 'account_in_use' && /正由 未 使用/.test(error.message))
  assert.deepEqual(await second.call('GET', '/api/hosts'), [])
  await one.signOut()
  const two = await connect(second)
  await assert.rejects(connect(first), /正由 申 使用/)
  await two.signOut()
  const three = await connect(third)
  assert.deepEqual(await usedBy(), ['酉', '酉', ''])
  await third.call('DELETE', `/api/hosts/${three.id}`)
  assert.deepEqual(await usedBy(), ['', '', ''])
  assert.equal((await connect(first)).id, one.id)
  assert.deepEqual(await usedBy(), ['', '未', ''])
})

test('whoever joins with an Orca can use it, also when the server does not know yet that somebody left it', async () => {
  const [before, now] = [await join('戌', (await ann.call('POST', '/api/invites')).code), await join('亥', (await ann.call('POST', '/api/invites')).code)]
  const orca = { name: '台式机', place: 'local' }
  const { id } = await before.call('POST', '/api/hosts', { ...orca, id: null, alsoHere: [] })
  await new Promise((resolve) => void before.listen(`/api/hosts/${id}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  await assert.rejects(now.call('POST', '/api/hosts', { ...orca, id: null, alsoHere: [id] }), /正由 戌 使用/, 'another program there')
  const other = await now.call('POST', '/api/hosts', { ...orca, id, alsoHere: [] })
  assert.notEqual(other.id, id)
  assert.deepEqual((await before.call('GET', '/api/hosts')).map((host) => [host.id, host.online, host.usedBy]), [[id, true, null]])
})

test('an Orca has its system account from when it says that it is there, also when the server goes away before the Orca listens', async () => {
  const [owner, other] = [await join('乾', (await ann.call('POST', '/api/invites')).code), await join('坤', (await ann.call('POST', '/api/invites')).code)]
  const { id } = await owner.call('POST', '/api/hosts', { name: '台式机', place: 'local' })
  const connect = async () => guest().call('POST', '/api/host-login', { code: (await other.call('POST', '/api/host-codes')).code, alsoHere: [id], name: '台式机', place: 'ssh:desk' })
  await assert.rejects(connect(), /正由 乾 使用/)
  await owner.call('POST', '/api/logout')
  await connect()
})

test('a computer says which program it runs, and one that does not has an old one', async () => {
  const owner = await join('有新程序的人', (await ann.call('POST', '/api/invites')).code)
  const { 'version.mjs': given, ...files } = await guest().call('GET', '/host-files.json')
  assert.ok('main.mjs' in files && !Object.keys(files).some((name) => name.startsWith('test')))
  const [, version] = /^export const VERSION = '(\w+)'\n$/.exec(given)
  const [reached, own] = await Promise.all(['ssh:dev', 'local'].map(async (place) => (await owner.call('POST', '/api/hosts', { name: 'dev', place })).id))
  const outdated = async () => Object.fromEntries((await owner.call('GET', '/api/hosts')).map((host) => [host.id, host.outdated]))
  for (const [query, expected] of [['?claims=1', true], [`?claims=1&version=${version}`, false], ['?claims=1&version=another', true], [`?version=${version}`, false], ['', true]]) {
    const away = new AbortController()
    await Promise.all([reached, own].map((id) => new Promise((resolve) => void owner.listen(`/api/hosts/${id}/events${query}`, ({ type }) => type === 'connected' && resolve(), away.signal))))
    assert.deepEqual(await outdated(), { [reached]: expected, [own]: false }, `${query}: what comes with the plugin is not this server’s to compare`)
    away.abort()
  }
})
