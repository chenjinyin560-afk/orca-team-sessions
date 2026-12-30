/** Computers that go away without a word: what others see of their sessions, and what becomes of messages on their way. The server's waiting times are short here. */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ServerLink } from '../../host/link.mjs'
import { createApp } from '../app.mjs'
import { Store } from '../store.mjs'
import { removeMember } from './removing.mjs'

const TIMES = { ping: 200, pong: 250, call: 1_500, share: 1_000, settle: 400 }
const store = new Store(':memory:')
/** What the server wrote to its log. */
const logged = []
const app = createApp({ store, setupCode: 'setup', times: TIMES, log: (line) => logged.push(line) })
const stop = new AbortController()
let server
let ann
let bob

before(async () => {
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
  ann = await join('安', 'setup')
  bob = await join('博', (await ann.call('POST', '/api/invites')).code)
})

after(async () => {
  stop.abort()
  await app.stop()
})

async function join(name, code) {
  const { token } = await new ServerLink({ server }).call('POST', '/api/join', { name, code })
  return new ServerLink({ server, token })
}

/** Beside many others a program is not heard within a few seconds at times: that is slow, and not wrong. */
async function until(check, limit = 15_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(20)) if (await check()) return
  throw new Error(`Did not happen: ${check}`)
}

const DONE = { value: null }
/** What programs from before there were pings answer. */
const UNKNOWN = { error: { code: 'failed', message: '这个版本不认识 ping，请更新插件' } }

/**
 * A computer of `by`. `answer(call)` is what it says to what the server asks; nothing to say nothing at all, as
 * a computer that lost its network does. Such a connection does not end by itself.
 */
async function computer(name, answer, { claims = false, by = ann } = {}) {
  const { id: hostId } = await by.call('POST', '/api/hosts', { name, place: `ssh:${name}` })
  const one = {
    hostId, asked: [], answer,
    connect: () => {
      const leaving = new AbortController()
      one.leave = () => leaving.abort()
      return new Promise((resolve) => void by.listen(`/api/hosts/${hostId}/events${claims ? '?claims=1' : ''}`, ({ type, data }) => {
        if (type === 'connected') resolve()
        if (type === 'disconnected') leaving.abort() // the server ended it, and this computer does not come back
        if (type !== 'call') return
        one.asked.push(data)
        const said = one.answer(data)
        if (said) void by.call('POST', `/api/calls/${data.callId}`, said).catch(() => {})
      }, AbortSignal.any([stop.signal, leaving.signal])))
    },
    share: async (state) => {
      const { id } = await by.call('POST', '/api/sessions', { hostId, sourceId: crypto.randomUUID(), title: '修登录', project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })
      await by.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [{ id: '1', kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: '一' }] }], currentFrom: 0 })
      await one.report(id, state)
      return id
    },
    report: (id, state) => by.call('PUT', `/api/sessions/${id}/state`, { hostId, state, title: '修登录', branch: 'main', commit: '' }),
    /** The last message it was asked to bring, once it was. */
    message: async () => {
      const at = () => one.asked.findLastIndex(({ method }) => method === 'say') // pings come at any time
      await until(() => at() !== -1)
      return one.asked.splice(at(), 1)[0]
    },
    isOnline: async () => (await by.call('GET', '/api/hosts')).find(({ id }) => id === hostId).online
  }
  await one.connect()
  return one
}

/** `gone`: it is not on the server any more. */
const seen = async (id) => {
  const { state, lastState, disconnected } = await bob.call('GET', `/api/sessions/${id}`).catch(({ code }) => ({ state: code === 'not_found' ? 'gone' : code }))
  return `${state}${lastState ? `, last ${lastState}` : ''}${disconnected ? ', disconnected' : ''}`
}
const say = (id, text = '在吗') => bob.call('POST', `/api/sessions/${id}/messages`, { text })

test('a computer that stops answering is not connected any more, and its sessions do not seem to run', async () => {
  const laptop = await computer('laptop', () => DONE)
  const id = await laptop.share('working')
  await sleep(3 * TIMES.ping)
  assert.deepEqual([await laptop.isOnline(), await seen(id)], [true, 'working'])
  laptop.answer = () => null
  await until(async () => !(await laptop.isOnline()), 2 * (TIMES.ping + TIMES.pong))
  assert.equal(await seen(id), 'closed, last working', 'older programs, which do not know the second word, say that it is closed')
  const askedAt = Date.now()
  await assert.rejects(say(id), { code: 'offline' })
  assert.ok(Date.now() - askedAt < 500, 'nobody waits for a computer that is gone')
})

test('programs that do not know what a ping is stay connected', async () => {
  const old = await computer('old', () => UNKNOWN)
  const id = await old.share('working')
  await sleep(4 * (TIMES.ping + TIMES.pong))
  assert.deepEqual([await old.isOnline(), await seen(id)], [true, 'working'])
  assert.ok(old.asked.length >= 3 && old.asked.every(({ method }) => method === 'ping'), 'it was asked all the while')
})

test('an Orca that stops answering is not asked to open anything', async () => {
  const box = await computer('box', ({ method }) => (method === 'say' ? { error: { code: 'closed', message: '没打开' } } : DONE))
  const id = await box.share('closed')
  const asked = []
  const leaving = new AbortController()
  await new Promise((resolve) => void ann.listen('/api/events', ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'disconnected') leaving.abort()
    if (type === 'call') asked.push(data.method)
  }, AbortSignal.any([stop.signal, leaving.signal])))
  await until(() => asked.includes('ping'))
  await sleep(TIMES.pong + 100)
  await assert.rejects(say(id), { code: 'closed' })
  assert.ok(!asked.includes('open'))
})

// Guards: who had joined without connecting a computer was among the faces over the team's list only once somebody did something else, and stayed there after they had left.
test('88 号：when somebody with no computer connected opens their Orca, or closes it, the others hear so, and then read whether they are there; not when a second one is opened beside it', async () => {
  const cat = await join('陈', (await ann.call('POST', '/api/invites')).code)
  const heard = []
  const leaving = new AbortController()
  await new Promise((resolve) => void ann.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : heard.push(type)), AbortSignal.any([stop.signal, leaving.signal])))
  const isThere = async () => (await ann.call('GET', '/api/users')).find(({ name }) => name === '陈').online
  const opens = async () => {
    const closing = new AbortController()
    await new Promise((resolve) => void cat.listen('/api/events', ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type === 'call') void cat.call('POST', `/api/calls/${data.callId}`, DONE).catch(() => {})
    }, AbortSignal.any([stop.signal, closing.signal])))
    return () => closing.abort()
  }
  const told = () => heard.splice(0).filter((type) => type === 'sessions').length
  assert.equal(await isThere(), false)
  told()
  const close = await opens()
  await until(() => heard.includes('sessions'), 3_000)
  assert.deepEqual([told(), await isThere()], [1, true])
  const closeSecond = await opens()
  closeSecond()
  await sleep(200)
  assert.deepEqual([told(), await isThere()], [0, true])
  close()
  await until(() => heard.includes('sessions'), 3_000)
  assert.deepEqual([told(), await isThere()], [1, false])
  leaving.abort()
})

test('what a computer said last stays known while it is away, but does not count as running', async () => {
  const mac = await computer('mac', () => DONE)
  const [working, waiting, idle, closed] = [await mac.share('working'), await mac.share('waiting'), await mac.share('idle'), await mac.share('closed')]
  const all = async () => Promise.all([working, waiting, idle, closed].map(seen))
  const running = async () => (await bob.call('GET', '/api/sessions?running=1')).map(({ id }) => id).filter((id) => [working, waiting, idle, closed].includes(id)).length
  const lostAt = async () => Promise.all([working, waiting, idle, closed].map(async (id) => (await bob.call('GET', `/api/sessions/${id}`)).lostAt))
  assert.equal(await running(), 3)
  const changed = []
  await new Promise((resolve) => void bob.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : changed.push(type)), stop.signal))
  assert.deepEqual(await lostAt(), Array(4).fill(undefined))
  const leftAt = Date.now()
  mac.leave()
  await until(async () => !(await mac.isOnline()))
  assert.deepEqual(await all(), ['closed, last working', 'closed, last waiting', 'closed, last idle', 'closed'])
  const [found, ...others] = await lostAt()
  assert.ok(found >= leftAt && found <= Date.now(), `${found}: when the server found it gone`)
  assert.deepEqual(others, [found, found, undefined], 'one that was closed had nothing to lose')
  assert.equal(await running(), 0)
  await until(() => changed.includes('sessions'))

  await mac.connect()
  assert.deepEqual((await all())[0], 'closed, last working', 'being back does not say that it still runs')
  await mac.report(working, 'idle')
  await mac.report(waiting, 'waiting')
  assert.deepEqual([await all(), await lostAt()], [['idle', 'waiting', 'closed, last idle', 'closed'], [undefined, undefined, found, undefined]])
  await sleep(TIMES.settle + 100)
  assert.deepEqual(await all(), ['idle', 'waiting', 'closed', 'closed'], 'it would have said so')
})

test('an administrator sees how many computers of each person are connected right now', async () => {
  const kay = await join('柯', (await ann.call('POST', '/api/invites')).code)
  const connected = async () => (await ann.call('GET', '/api/overview')).find(({ name }) => name === '柯').connected
  assert.equal(await connected(), 0)
  const [desk, laptop] = [await computer('desk', () => DONE, { by: kay }), await computer('laptop', () => DONE, { by: kay })]
  await kay.call('POST', '/api/hosts', { name: 'never connected', place: 'ssh:never' })
  assert.equal(await connected(), 2)
  desk.leave()
  await until(async () => !(await desk.isOnline()))
  assert.equal(await connected(), 1)

  const firstLeaves = laptop.leave
  await laptop.connect()
  assert.equal(await connected(), 1, 'a second program on a computer is no second computer')
  firstLeaves()
  await sleep(100)
  assert.equal(await connected(), 1, 'and one of them is enough')
  laptop.leave()
  await until(async () => (await connected()) === 0)
})

test('when it cannot be written down that a computer went away, the server goes on, and writes it once it can', async (t) => {
  const nas = await computer('nas', () => DONE)
  const id = await nas.share('working')
  const changed = []
  await new Promise((resolve) => void bob.listen('/api/events', ({ type, data }) => {
    if (type === 'connected') resolve()
    else if (type === 'call') void bob.call('POST', `/api/calls/${data.callId}`, DONE).catch(() => {}) // a ping: who does not answer is cut off; the last one can come when all is over
    else changed.push(type)
  }, stop.signal))
  // Nobody waits for an answer when a connection ends: what fails then would end the server for everyone.
  const full = t.mock.method(store, 'loseSessions', () => {
    throw Object.assign(new Error('database or disk is full'), { code: 'ERR_SQLITE_ERROR', errcode: 13 })
  })
  logged.length = 0
  nas.leave()
  await until(async () => !(await nas.isOnline()))
  await until(() => full.mock.callCount() >= 2, 3 * TIMES.settle + 1_000)
  assert.deepEqual([await seen(id), changed.includes('sessions')], ['working', false], 'nothing could be noted yet')
  assert.ok(logged.length >= 2 && logged.every((line) => line.includes('database or disk is full')), `${logged}`)

  full.mock.restore()
  await until(async () => (await seen(id)) === 'closed, last working', 3 * TIMES.settle + 1_000)
  await until(() => changed.includes('sessions'))
})

test('a computer that is only back for a moment does not close what it said nothing about', async () => {
  const train = await computer('train', () => DONE)
  const id = await train.share('working')
  for (let times = 0; times < 3; times++) {
    train.leave()
    await until(async () => !(await train.isOnline()))
    await train.connect()
    await sleep(TIMES.settle / 2)
    assert.equal(await seen(id), 'closed, last working')
  }
  await until(async () => (await seen(id)) === 'closed')
})

test('nobody waits for a computer that will not come back', async () => {
  const [here, away] = [await computer('given up', () => DONE), await computer('given up while away', () => DONE)]
  const [first, second] = [await here.share('working'), await away.share('waiting')]
  away.leave()
  await until(async () => await seen(second) === 'closed, last waiting')
  for (const { hostId } of [here, away]) await ann.call('DELETE', `/api/hosts/${hostId}`)
  await until(async () => await seen(first) === 'closed, disconnected')
  assert.equal(await seen(second), 'closed, disconnected')
  await assert.rejects(say(second), { code: 'offline' })

  const { id: bobId } = await bob.call('GET', '/api/me')
  const eve = await join('叶子', (await ann.call('POST', '/api/invites')).code)
  const { id: eveId } = await eve.call('GET', '/api/me')
  const [open, asleep] = [await computer('of eve', () => DONE, { by: eve }), await computer('of eve, asleep', () => DONE, { by: eve })]
  const [third, fourth] = [await open.share('working'), await asleep.share('idle')]
  asleep.leave()
  await until(async () => await seen(fourth) === 'closed, last idle')
  await removeMember(ann, eveId)
  assert.deepEqual([await seen(third), await seen(fourth)], ['gone', 'gone'], '86 号：they went with her')

  const back = await join('', (await ann.call('POST', `/api/users/${eveId}/relogin`)).code)
  const again = await computer('of eve', () => DONE, { by: back })
  assert.equal(await seen(third), 'gone')
  const fifth = await again.share('working')
  again.leave()
  await until(async () => await seen(fifth) === 'closed, last working')
})

test('those who follow a session hear at once that its computer will not come back, though it was away already', async () => {
  let dan = await join('丹', (await ann.call('POST', '/api/invites')).code)
  const { id: danId } = await dan.call('GET', '/api/me')
  let told = []
  await new Promise((resolve) => void bob.listen('/api/events', ({ type, data }) => {
    if (type === 'connected') resolve()
    else if (type === 'call') void bob.call('POST', `/api/calls/${data.callId}`, DONE).catch(() => {}) // a ping: who does not answer is cut off; the last one can come when all is over
    else told.push(type)
  }, stop.signal))
  const givenUp = {
    'disconnected by its owner': ({ hostId }) => dan.call('DELETE', `/api/hosts/${hostId}`),
    'its owner left the team there': async () => {
      const { code } = await dan.call('POST', '/api/invites', { self: true })
      await dan.call('POST', '/api/logout')
      dan = await join('', code) // from another computer
    },
    'its login ended': async () => {
      dan = await join('', (await ann.call('POST', `/api/users/${danId}/relogin`)).code)
    },
    'its owner has to leave': async () => removeMember(ann, danId)
  }
  for (const [name, giveUp] of Object.entries(givenUp)) for (const state of ['working', 'closed']) {
    if (name === 'its owner has to leave' && state === 'closed') continue // that is done
    const box = await computer(`${name} ${state}`, () => DONE, { by: dan })
    const id = await box.share(state)
    box.leave()
    await until(async () => !(await box.isOnline()) && await seen(id) === (state === 'closed' ? 'closed' : 'closed, last working'))
    await sleep(100)
    told = []
    await giveUp(box)
    await until(() => told.includes('sessions'))
    assert.equal(await seen(id), name === 'its owner has to leave' ? 'gone' : 'closed, disconnected', name)
  }
})

test('leaving the team in one Orca gives up the computer it runs on, and no other', async () => {
  const code = async () => (await ann.call('POST', '/api/invites')).code
  const fay = await join('菲', await code())
  const laptop = await join('', (await fay.call('POST', '/api/invites', { self: true })).code)
  const [left, stays] = [await computer('left', () => DONE, { by: fay }), await computer('stays', () => DONE, { by: laptop })]
  const [shut, other] = [await left.share('closed'), await stays.share('working')]
  const told = []
  await new Promise((resolve) => void bob.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : told.push(type)), stop.signal))
  await fay.call('POST', '/api/logout')
  await until(() => told.includes('sessions'))
  assert.deepEqual([await seen(shut), await seen(other), await stays.isOnline()], ['closed, disconnected', 'working', true])
})

test('what a computer still says after it went away does not make it look connected for long', async () => {
  const nap = await computer('nap', () => DONE)
  const id = await nap.share('working')
  nap.leave()
  await until(async () => !(await nap.isOnline()))
  await nap.report(id, 'waiting')
  const other = await computer('awake', () => DONE)
  const running = await other.share('working')
  // From a program that does not say which computer it is on, and there are several.
  await ann.call('PUT', `/api/sessions/${running}/items`, { items: [], currentFrom: 0 })
  await until(async () => (await seen(id)) === 'closed, last waiting')
  assert.equal(await nap.isOnline(), false)
  await sleep(TIMES.settle)
  assert.equal(await seen(running), 'working')
})

test('a server that starts again knows what was so before, and says that it is not sure', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'team-restart-'))
  const file = path.join(folder, 'team-sessions.db')
  const start = async () => {
    const one = createApp({ store: new Store(file), setupCode: 'setup', times: TIMES })
    await new Promise((resolve) => one.server.listen(0, '127.0.0.1', resolve))
    return { ...one, address: `http://127.0.0.1:${one.server.address().port}` }
  }
  let one = await start()
  try {
    const { token } = await new ServerLink({ server: one.address }).call('POST', '/api/join', { name: '安', code: 'setup' })
    const call = (...request) => new ServerLink({ server: one.address, token }).call(...request)
    const { id: hostId } = await call('POST', '/api/hosts', { name: 'mac', place: 'local' })
    const { id } = await call('POST', '/api/sessions', { hostId, sourceId: 's', title: '修登录', project: 'web', shared: true, access: { visibility: 'team' } })
    const report = (state) => call('PUT', `/api/sessions/${id}/state`, { hostId, state, title: '修登录', branch: 'main', commit: '' })
    await report('working')
    const found = []
    for (let times = 0; times < 2; times++) { // also when it starts twice before the computer is back
      await one.stop()
      await sleep(5)
      one = await start()
      const { state, lastState, lostAt } = await call('GET', `/api/sessions/${id}`)
      assert.deepEqual([state, lastState], ['closed', 'working'])
      found.push(lostAt)
    }
    assert.ok(found[0] > 0 && found[1] === found[0], `${found}: since when it is gone does not change while it is`)
    await report('idle')
    const { state, lastState, lostAt } = await call('GET', `/api/sessions/${id}`)
    assert.deepEqual([state, lastState, lostAt], ['idle', undefined, undefined])
  } finally {
    await one.stop()
    rmSync(folder, { recursive: true })
  }
})

/** Answers pings, and nothing else unless told to. */
const present = ({ method }) => (method === 'ping' ? DONE : null)
const claim = ({ callId }, by = ann) => by.call('POST', `/api/calls/${callId}/claim`)
const answer = ({ callId }, said) => ann.call('POST', `/api/calls/${callId}`, said)
const outcome = async (sending) => {
  const said = await sending.then(() => 'sent', ({ code, message }) => `${code}: ${message}`)
  return said
}

test('a session that a computer does not hand in in time is not shared, unless an older program did it and only did not say so', async () => {
  const box = await computer('takes long', present)
  const access = { visibility: 'team', role: 'view', grants: [] }
  const share = async (sessionId, work) => {
    const sharing = outcome(ann.call('POST', `/api/hosts/${box.hostId}/call`, { method: 'share', params: { sessionId, access } }).then(({ value }) => assert.deepEqual(value, { sharedId: known(sessionId), removed: null, changed: null }, 'what it left out and what it counted there, nobody heard')))
    await until(() => box.asked.some(({ method }) => method === 'share'))
    const [asked] = box.asked.splice(box.asked.findIndex(({ method }) => method === 'share'), 1)
    await work?.(sessionId)
    return [await sharing, asked]
  }
  const ids = {}
  const known = (sessionId) => ids[sessionId]
  /** One step after the other, as before sessions were handed in at once. */
  const inSteps = (given) => async (sourceId) => {
    const register = (more) => ann.call('POST', '/api/sessions', { hostId: box.hostId, sourceId, title: '修登录', project: 'web', shared: true, ...more })
    ids[sourceId] = (await register()).id
    await ann.call('PUT', `/api/sessions/${ids[sourceId]}/items`, { hostId: box.hostId, items: [{ id: '1', kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: '一' }] }], currentFrom: 0 })
    if (given) await register({ access: given })
  }
  const listed = async (person, sourceId) => (await person.call('GET', '/api/sessions')).some(({ id }) => id === known(sourceId))
  const tooSlow = 'timeout: 没有共享成功：上传太慢或者中途断了。可以再试一次'

  const [said, asked] = await share('never handed in')
  assert.equal(said, tooSlow)
  const late = { title: '修登录', project: 'web', state: 'idle', items: [{ id: '1', kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text: '一' }] }], currentFrom: 0 }
  await assert.rejects(ann.call('POST', `/api/calls/${asked.callId}/share`, late), { code: 'not_asked' })
  assert.equal((await ann.call('GET', '/api/sessions')).some(({ sourceId }) => sourceId === 'never handed in'), false)

  assert.equal((await share('done without a word', inSteps(access)))[0], 'sent')
  assert.equal(await listed(bob, 'done without a word'), true)
  assert.equal((await share('half done', inSteps(null)))[0], tooSlow)
  assert.deepEqual([await listed(ann, 'half done'), await listed(bob, 'half done')], [false, false], 'nothing of it stays')
  assert.equal((await share('for others', inSteps({ ...access, role: 'edit' })))[0], tooSlow, 'that is not how its owner wanted it')
})

test('a message that nobody claimed in time is not brought, and one that was claimed may have been', async () => {
  const slow = await computer('slow', present, { claims: true })
  const id = await slow.share('idle')
  const first = outcome(say(id, '一'))
  const unclaimed = await slow.message()
  assert.equal(await first, 'not_started: 那台电脑没有及时回应，这条没有送进去')
  await assert.rejects(claim(unclaimed), { code: 'not_waited' })
  await answer(unclaimed, DONE) // changes nothing any more

  const second = outcome(say(id, '二'))
  const claimed = await slow.message()
  await assert.rejects(claim(claimed, bob), { code: 'forbidden' })
  await sleep(TIMES.call / 2)
  await claim(claimed)
  await sleep(TIMES.call * 0.75) // the computer has all the time again once it starts
  await answer(claimed, DONE)
  assert.equal(await second, 'sent')

  const third = outcome(say(id, '三'))
  await claim(await slow.message())
  assert.equal(await third, 'timeout: 那台电脑没有及时回应，不确定送到没有')
})

test('when a computer goes away with a message, it says whether that may have arrived', async () => {
  const outcomes = {}
  for (const [name, claims, isClaimed] of [['claims, not yet', true, false], ['claimed', true, true], ['an older program', false, false]]) {
    const box = await computer(name, present, { claims })
    const sending = outcome(say(await box.share('idle')))
    const message = await box.message()
    if (isClaimed) await claim(message)
    box.leave()
    outcomes[name] = await sending
  }
  assert.deepEqual(outcomes, {
    'claims, not yet': 'not_started: 那台电脑断开了，这条没有送进去',
    claimed: 'timeout: 那台电脑断开了，不确定送到没有',
    'an older program': 'timeout: 那台电脑断开了，不确定送到没有'
  })
})

test('when a computer cannot tell whether a message arrived, its author hears that, and no other program there is asked to bring it', async () => {
  const unsure = { error: { code: 'unsure', message: '对方电脑上的 Orca 没有及时回应，不确定送到没有' } }
  const box = await computer('unsure', ({ method }) => (method === 'say' ? unsure : DONE), { claims: true })
  const id = await box.share('idle')
  await box.connect() // a new program is taking the place of the old one: for a moment both listen
  assert.equal(await outcome(say(id)), 'unsure: 对方电脑上的 Orca 没有及时回应，不确定送到没有')
  assert.equal(box.asked.filter(({ method }) => method === 'say').length, 1, 'or it could be typed twice')
})

test('a message is only brought while its author may still write into the session', async () => {
  const box = await computer('strict', present, { claims: true })
  const share = (id, access) => ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view', grants: [], ...access })
  const [eve, fay] = [await join('叶', (await ann.call('POST', '/api/invites')).code), await join('舒', (await ann.call('POST', '/api/invites')).code)]
  const forFay = { visibility: 'people', grants: [{ userId: (await fay.call('GET', '/api/me')).id, role: 'view' }] }
  const changes = {
    'only reading': [(id) => share(id), 'forbidden: 主人已经改成只能看，这条没有送进去'],
    'only for others': [(id) => share(id, forFay), 'not_found: 这个会话不再共享给你，或者已经从服务器删掉，这条没有送进去'],
    deleted: [(id) => ann.call('DELETE', `/api/sessions/${id}`), 'not_found: 这个会话不再共享给你，或者已经从服务器删掉，这条没有送进去'],
    'out of the team': [async () => removeMember(ann, (await eve.call('GET', '/api/me')).id), 'forbidden: 你已经不在团队里，这条没有送进去']
  }
  for (const [what, [change, expected]] of Object.entries(changes)) {
    const id = await box.share('idle')
    const sending = outcome(eve.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' }))
    const message = await box.message()
    await change(id)
    await assert.rejects(claim(message), { code: expected.split(':')[0] }, what)
    assert.equal(await sending, expected, what)
  }
  const id = await box.share('idle')
  const told = []
  await new Promise((resolve) => void bob.listen('/api/events', ({ type }) => (type === 'connected' ? resolve() : told.push(type)), stop.signal))
  await share(id)
  await until(() => told.includes('sessions'))
  await assert.rejects(say(id), { code: 'forbidden' })
  await share(id, forFay)
  await assert.rejects(bob.call('GET', `/api/sessions/${id}/items`), { code: 'not_found' })
})

test('a message is not brought once the login it was sent with has ended, though its author is still in the team', async () => {
  const box = await computer('login ended', present, { claims: true })
  const id = await box.share('idle')
  const gus = await join('古', (await ann.call('POST', '/api/invites')).code)
  const laptop = await join('', (await gus.call('POST', '/api/invites', { self: true })).code) // his Orca on another computer
  const sending = outcome(laptop.call('POST', `/api/sessions/${id}/messages`, { text: '在吗' }))
  const message = await box.message()
  const { id: lost } = (await gus.call('GET', '/api/logins')).find(({ current }) => !current)
  await gus.call('DELETE', `/api/logins/${lost}`)
  await assert.rejects(claim(message), 'the computer hears that it must not type it')
  assert.match(await sending, /这条没有送进去$/)
})

test('a message is not typed on the computer it was sent to once another computer counts for the session', async () => {
  const [first, second] = [await computer('counted first', present, { claims: true }), await computer('counts now', present, { claims: true })]
  const id = await first.share('idle')
  const sending = outcome(say(id))
  const message = await first.message()
  const said = ['08', '09'].map((hour, at) => ({ id: `${at + 1}`, kind: 'user', at: `2026-12-22T${hour}:00:00.000Z`, blocks: [{ t: 'text', text: hour }] }))
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: second.hostId, items: said, currentFrom: 0, claim: { lastAt: Date.parse(said[1].at), settledAt: Date.parse(said[1].at), state: 'idle' } })
  assert.equal((await ann.call('GET', `/api/sessions/${id}`)).hostId, second.hostId, 'its owner went on there')
  await assert.rejects(claim(message), 'the first computer hears that it must not type it')
  assert.match(await sending, /这条没有送进去$/)
})

test('a message that waits is not brought to a computer that no longer counts for its session', async (t) => {
  const [desk, laptop] = [await computer('counted first', present, { claims: true }), await computer('counts now', present, { claims: true })]
  const id = await desk.share('idle')
  const sending = outcome(say(id))
  const message = await desk.message() // Claude is still starting there: its program waits, and asks before it types
  t.after(() => answer(message, { error: { code: 'failed', message: '测试结束' } }).catch(() => {}))
  // Ann goes on in the same session on her other computer. What was said last counts, so that one does from now on.
  const said = (name, hour) => ({ id: name, kind: 'user', at: `2026-12-22T0${hour}:00:00.000Z`, blocks: [{ t: 'text', text: name }] })
  const lastAt = Date.parse(said('2', 9).at)
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: laptop.hostId, items: [said('1', 8), said('2', 9)], currentFrom: 0, claim: { lastAt, settledAt: lastAt, state: 'idle' } })
  assert.equal((await ann.call('GET', `/api/sessions/${id}`)).hostId, laptop.hostId, 'messages go to the second computer now')
  await assert.rejects(claim(message), 'the first computer must not hear that it may type the message into the copy it has')
  assert.notEqual(await sending, 'sent')
})

test('what changes while a session is being opened counts, also for a computer with an older program', async () => {
  const closed = ({ method }) => (method === 'say' ? { error: { code: 'closed', message: '没打开' } } : DONE)
  const box = await computer('opening', closed)
  const id = await box.share('closed')
  const leaving = new AbortController()
  let open
  await new Promise((resolve) => void ann.listen('/api/events', ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'call' && data.method === 'ping') void answer(data, DONE).catch(() => {})
    // Before a colleague's message goes in, it is asked what waits in the chat of the session: this one is in none.
    if (type === 'call' && data.method === 'queue.follow') void answer(data, { value: { kind: 'none' } }).catch(() => {})
    if (type === 'call' && data.method === 'open') open = data
  }, AbortSignal.any([stop.signal, leaving.signal])))
  const sending = outcome(say(id))
  await until(() => open)
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' })
  await answer(open, DONE)
  assert.equal(await sending, 'forbidden: 主人已经改成只能看，这条没有送进去')
  assert.equal(box.asked.filter(({ method }) => method === 'say').length, 1)

  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'edit' })
  assert.equal(await outcome(say(id)), 'not_opened: Orca 没有及时打开这个会话，这条没有送进去', 'nothing was said to a session that is not open')
  leaving.abort()
})

test('a message has a name of its own, by which the computer can know it again', async () => {
  const box = await computer('names', present, { claims: true })
  const id = await box.share('idle')
  const send = (by, messageId) => by.call('POST', `/api/sessions/${id}/messages`, { text: '在吗', messageId })
  const names = []
  const unheard = { error: { code: 'unsure', message: '不确定送到没有' } }
  for (const [by, messageId, said] of [[bob, 'm1', unheard], [bob, 'm1'], [ann, 'm1'], [bob, undefined], [bob, undefined]]) {
    const sending = outcome(send(by, messageId))
    const message = await box.message()
    names.push(message.params.messageId)
    await answer(message, said ?? { value: { repeated: true } })
    await sending
  }
  assert.equal(names[0], names[1])
  assert.equal(new Set(names).size, 4, 'nobody can take the name of someone else’s message, and older plugins give none')
})

test('of messages that got into a session it is written down who wrote them, and its owner’s Orca pops up with none of them', async () => {
  const box = await computer('hears of messages', present, { claims: true })
  const id = await box.share('idle')
  const told = []
  await new Promise((resolve) => void ann.listen('/api/events', ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'notice') told.push(data.text)
    if (type === 'call') void answer(data, DONE).catch(() => {})
  }, stop.signal))
  const visits = async () => store.visitsOf(id).map(({ name, kind }) => `${name} ${kind}`)
  const send = (by, messageId) => by.call('POST', `/api/sessions/${id}/messages`, { text: '在吗', messageId })
  /** As the computer answers it: typed, or `repeated` if it had typed that one before. */
  const sent = async (by, messageId, said = DONE) => {
    const sending = send(by, messageId)
    await answer(await box.message(), said)
    return sending
  }
  const again = { value: { repeated: true } }

  await sent(bob, 'heard')
  assert.deepEqual(await visits(), ['博 message'])
  assert.deepEqual(await send(bob, 'heard'), { repeated: true }, 'bob did not hear that it arrived, and sends it again')
  await sent(ann, 'own')
  await sleep(100)
  assert.deepEqual([told, await visits()], [[], ['博 message']], 'nor is it written down what the owner wrote')

  const unheard = outcome(send(bob, 'unheard'))
  await claim(await box.message()) // typed, but its answer does not get to the server
  assert.match(await unheard, /^timeout: /)
  await sent(bob, 'unheard', again)
  assert.deepEqual(await visits(), ['博 message'], 'who wrote, and not how often')
  await send(bob, 'unheard')
  await sleep(100)
  assert.deepEqual(told, [])
})

test('a message that was typed while its session was deleted has arrived, and nobody is told of an error', async () => {
  const box = await computer('deleted meanwhile', present, { claims: true })
  const id = await box.share('idle')
  const sending = outcome(say(id))
  const message = await box.message()
  await claim(message)
  await ann.call('DELETE', `/api/sessions/${id}`)
  await answer(message, DONE)
  assert.equal(await sending, 'sent')
})

test('a session was taken over also when the computer says so too late, and only when it does', async () => {
  const id = await (await computer('owner', present)).share('idle')
  const box = await computer('taker', present, { by: bob })
  const visits = async () => store.visitsOf(id).map(({ kind }) => kind).sort().join()
  const taken = () => store.tables('').all(`SELECT id FROM deeds WHERE session_id = ? AND kind = 'takeover'`, id).length
  /** Its computer has fetched the content, and is still at it when the server stops waiting. */
  const takeOver = async (ends = async () => {}) => {
    const taking = outcome(bob.call('POST', `/api/hosts/${box.hostId}/call`, { method: 'takeover', params: { sharedId: id, cwd: '/x' } }))
    const at = () => box.asked.findLastIndex(({ method }) => method === 'takeover')
    await until(() => at() !== -1)
    const asked = box.asked.splice(at(), 1)[0]
    await bob.call('POST', `/api/sessions/${id}/takeover`, { hostId: box.hostId, sourceId: crypto.randomUUID() })
    await ends()
    assert.match(await taking, /^timeout: /)
    return asked
  }
  const written = { value: { sessionId: 'copy', warnings: [] } }

  await bob.call('POST', `/api/calls/${(await takeOver()).callId}`, { error: { code: 'failed', message: '磁盘满了' } })
  const late = await takeOver()
  assert.equal(await visits(), 'view', 'nobody knows yet')
  await assert.rejects(answer(late, written), { code: 'forbidden' })
  await assert.rejects(bob.call('POST', `/api/calls/${late.callId}/claim`), { code: 'not_waited' })
  for (let times = 0; times < 2; times++) await bob.call('POST', `/api/calls/${late.callId}`, written)
  await until(async () => await visits() === 'takeover,view')
  assert.equal(taken(), 1, 'once')

  const away = await takeOver(box.leave)
  await bob.call('POST', `/api/calls/${away.callId}`, written)
  await until(() => taken() > 1)
  assert.equal(await visits(), 'takeover,view', 'it lost its connection, and wrote the session all the same')

  await box.connect()
  const gone = await takeOver()
  await ann.call('DELETE', `/api/sessions/${id}`)
  await bob.call('POST', `/api/calls/${gone.callId}`, written)
  await sleep(100)
  assert.equal(taken(), 2, 'there is nothing left that it could be about')
})
