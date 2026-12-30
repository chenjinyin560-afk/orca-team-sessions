/**
 * Keeping up to date what is shared, through a real team server: what is said and whether a session is open, also when
 * something goes wrong between the program and the server, or a file is gone.
 */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ServerError } from '../link.mjs'
import {
  A_LOOK_AROUND, ann, bob, claude, cwd, FAILURES, fileOf, goesOnAfter, home, host, isState, last, lineOf, link, PASSWORD, restartHost, say, seenBy, SESSION, share, startHost, stop, store, TEAM, texts, until, watchUploads
} from './library-scene.mjs'

test('when the server lacks some of a session, it gets all of it at once, and once', async () => {
  say('二')
  say('三')
  const { sharedId } = await share()
  await sleep(1_500)
  store.replaceItems(sharedId, store.currentItems(sharedId).slice(0, 1), 0) // as if from a backup
  const uploads = watchUploads()
  const said = Date.now()
  say('四')
  await until(async () => await texts(bob, sharedId) === '一,二,三,四')
  assert.ok(Date.now() - said < 5_000)
  await sleep(1_500)
  assert.deepEqual(uploads.map(({ method }) => method), ['POST', 'PUT'])
  say('五')
  await until(async () => await texts(bob, sharedId) === '一,二,三,四,五')
  assert.equal(uploads.length, 3, 'only what is new again')
  await share(TEAM)
  assert.match(uploads.at(-1).where, /share$/)
  assert.ok(uploads.every(({ at, sentAt }) => Math.abs(at - sentAt) < 1_000), 'and with each of them what the clock is at here')
})

test('one failure is made up for in a moment; when it goes on, the pauses get longer, and nobody else waits', async () => {
  const other = '99999999-2222-4333-8444-555555555555'
  say('别的', other)
  const [{ sharedId }, { sharedId: otherId }] = [await share(), await share(TEAM, other)]
  const fail = () => {
    throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  watchUploads((_, uploads) => uploads.length === 1 && fail())
  const said = Date.now()
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
  assert.ok(Date.now() - said < 6_000)

  const uploads = watchUploads(({ where }) => where.includes(sharedId) && fail())
  say('三')
  await until(() => uploads.length === 1)
  say('另一句', other)
  await until(async () => (await texts(bob, otherId)).endsWith('另一句'))
  assert.ok(Date.now() - uploads[0].at < 3_000)
  const failed = () => uploads.filter(({ where }) => where.includes(sharedId))
  await until(() => failed().length === 3)
  const [first, second] = [1, 2].map((at) => failed()[at].at - failed()[at - 1].at)
  assert.ok(first >= 3_000 && second >= 1.8 * first - 1_500, `${first} and then ${second}`)
  link.before = () => {}
  await until(async () => await texts(bob, sharedId) === '一,二,三')
})

test('however long the trouble lasts, it is tried again within an hour', async () => {
  const { sharedId } = await share()
  const uploads = watchUploads(() => FAILURES['the connection breaks']())
  const { now } = Date
  let ahead = 0
  Date.now = () => now() + ahead
  try {
    say('二')
    for (let failures = 1, delay = 3_000; failures <= 13; failures++) {
      await until(() => uploads.length === failures)
      await sleep(100) // until that is noted
      if (failures < 13) ahead += delay
      delay = Math.min(2 * delay, 3_600_000)
    }
    ahead += 3_500_000
    await sleep(3_000)
    assert.equal(uploads.length, 13)
    link.before = () => {}
    ahead += 100_000
    await until(async () => await texts(bob, sharedId) === '一,二')
  } finally {
    Date.now = now
  }
})

test('when the file of a session is gone, it is shown as closed, and what is there stays', async () => {
  claude('busy')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  const content = readFileSync(fileOf())
  const said = last
  rmSync(fileOf())
  const gone = Date.now()
  claude(null)
  await isState(sharedId, 'closed')
  assert.ok(Date.now() - gone < 4_000, 'without waiting for anything else')
  await sleep(A_LOOK_AROUND)
  const requests = []
  link.before = (method, where) => void requests.push(`${method} ${where}`)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([requests, await texts(bob, sharedId)], [[], '一'], 'nothing is tried again')

  writeFileSync(fileOf(), content)
  goesOnAfter(said)
  say('回来了')
  claude('idle')
  await until(async () => await texts(bob, sharedId) === '一,回来了')
  await isState(sharedId, 'idle')
})

// Against: a data folder of Claude got another name while a session of it was shared. The file was the same one, so it was looked for in the old folder for ever, and nothing more of it came.
test('a session whose very file lies in another folder by now is followed there', async () => {
  const { sharedId } = await share()
  await sleep(1_500) // the computer follows it
  const now = path.join(home, '.claude-accounts', 'work', 'projects', '-web', path.basename(fileOf()))
  mkdirSync(path.dirname(now), { recursive: true })
  renameSync(fileOf(), now)
  appendFileSync(now, lineOf('换了地方'))
  await until(async () => await texts(bob, sharedId) === '一,换了地方')
  appendFileSync(now, lineOf('接着说'))
  await until(async () => await texts(bob, sharedId) === '一,换了地方,接着说')
})

test('when the file of a session is written anew and shorter, the others see what is in it now, and what is said after that', async () => {
  say('二')
  say('三')
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一,二,三')
  await sleep(1_500) // the computer has read all of it, and follows it
  goesOnAfter(null)
  writeFileSync(fileOf(), lineOf('重新写的'))
  await until(async () => await texts(bob, sharedId) === '重新写的')
  say('接着说')
  await until(async () => await texts(bob, sharedId) === '重新写的,接着说')
  assert.deepEqual((await seenBy(bob)).map(({ id, messages }) => [id, messages]), [[sharedId, 2]])
})

test('a session without a file is closed for the others even if Claude still runs', async () => {
  claude('busy')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  renameSync(fileOf(), `${fileOf()}.away`)
  await isState(sharedId, 'closed')
  await sleep(A_LOOK_AROUND)
  assert.equal((await bob.call('GET', `/api/sessions/${sharedId}`)).state, 'closed')
  renameSync(`${fileOf()}.away`, fileOf())
  await isState(sharedId, 'working')
})

// Orca hands the name that somebody gives a chat there on to Claude, or notes it itself where that does not run: in both cases two lines like these.
test('a session that gets another name in Orca has it for colleagues within seconds, whether it is open or closed (item 6)', async () => {
  const names = (words) => appendFileSync(fileOf(), [{ type: 'custom-title', customTitle: words, sessionId: SESSION }, { type: 'agent-name', agentName: words, sessionId: SESSION }].map((one) => `${JSON.stringify(one)}\n`).join(''))
  const isCalled = (words) => until(async () => (await seenBy(bob))[0].title === words)
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  names('周五上线前要看的那个')
  await isCalled('周五上线前要看的那个')
  names(`口令 ${PASSWORD} 的库`)
  await isCalled(`口令 ${PASSWORD} 的库`)
  claude(null)
  await isState(sharedId, 'closed')
  await restartHost(() => {}) // it follows none that is closed
  await sleep(A_LOOK_AROUND)
  names('上线以后再看')
  await isCalled('上线以后再看')
  assert.equal(await texts(bob, sharedId), '一')
})

test('whether a session is open is told although its content cannot be uploaded, and the other way round', async () => {
  claude('busy')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  watchUploads(() => FAILURES['the server refuses it']())
  say('太大了')
  appendFileSync(fileOf(), `${JSON.stringify({ type: 'custom-title', customTitle: '新标题' })}\n`)
  await sleep(2_500)
  claude(null)
  const closed = Date.now()
  await isState(sharedId, 'closed')
  assert.ok(Date.now() - closed < 4_000)
  claude('idle')
  await isState(sharedId, 'idle')
  const { title } = await bob.call('GET', `/api/sessions/${sharedId}`)
  assert.equal(title, '新标题', 'it does not go back to an old title either')

  link.before = (method, where) => {
    if (where.endsWith('/state')) throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  claude('busy')
  await sleep(1_500)
  say('接着说')
  await until(async () => await texts(bob, sharedId) === '一,太大了,接着说')
  assert.equal((await bob.call('GET', `/api/sessions/${sharedId}`)).state, 'idle')
  link.before = () => {}
  await isState(sharedId, 'working')
})

test('a session that is closed just when its computer says that it is open is not open for the others for ever', async () => {
  const { sharedId } = await share()
  await isState(sharedId, 'closed')
  claude('busy')
  await isState(sharedId, 'working')
  await restartHost(() => {
    let isFirst = true
    link.before = (method, where) => {
      if (!isFirst || !where.endsWith('/state')) return
      isFirst = false
      claude(null)
    }
  })
  await until(async () => (await bob.call('GET', `/api/sessions/${sharedId}`)).state === 'working')
  await isState(sharedId, 'closed')
  assert.equal(await texts(bob, sharedId), '一')
})

test('a computer that is about to count for a session does not give up when its first upload fails', async () => {
  const { id: other } = await ann.call('POST', '/api/hosts', { name: '另一台', place: 'ssh:x' })
  await new Promise((resolve) => void ann.listen(`/api/hosts/${other}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  const { id } = await ann.call('POST', '/api/sessions', { hostId: other, sourceId: SESSION, title: '登录', project: 'web', shared: true, access: TEAM })
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: other, items: [{ id: '旧', kind: 'user', at: '2026-01-01T00:00:00.000Z', blocks: [{ t: 'text', text: '旧' }] }], currentFrom: 0 })
  await sleep(6_000) // nothing about the file is new any more
  claude('idle')
  const uploads = watchUploads((_, uploads) => uploads.length === 1 && FAILURES['the connection breaks']())
  link.tells({ type: 'sessions', data: { sessions: [{ sharedId: id, sourceId: SESSION }] } }) // as when the other one was connected anew
  await until(async () => await texts(bob, id) === '一')
  assert.deepEqual(uploads.map(({ method }) => method), ['PUT', 'PUT'])
  assert.equal((await ann.call('GET', `/api/sessions/${id}`)).hostId, host.id)
  claude('busy')
  await isState(id, 'working')
})

test('an open session from an older program is followed again, also when its folder is gone', async () => {
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  const notes = path.join(home, '.orca-team-sessions', 'desktop.json')
  const noted = () => JSON.parse(readFileSync(notes, 'utf8'))
  await until(() => noted().known[SESSION])
  stop.abort()
  await host.ended
  const state = noted()
  delete state.known[SESSION].cleaned
  writeFileSync(notes, JSON.stringify(state))
  rmSync(cwd, { recursive: true })
  await startHost()
  claude('busy')
  await isState(sharedId, 'working')
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
})
