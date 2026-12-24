/**
 * A chat that is rewound goes on in a new file and stays the same session; what was split off in a terminal is another one.
 */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { startClaude } from '../../test/stand-ins.mjs'
import { Host } from '../host.mjs'
import { ServerLink } from '../link.mjs'
import {
  A_LOOK_AROUND, ann, bob, collect, cwd, env, fileOf, HIDDEN, home, host, isState, link, notesFile, PASSWORD, restartHost, say, seenBy, SESSION, ShakyLink, share, startHost, stop, store, TEAM, texts, until
} from './library-scene.mjs'

test('a rewound chat stays the same session when its new file is there before Claude notes that it has it open', async (t) => {
  await collect()
  const { sharedId } = await share()
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await isState(sharedId, 'idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place)
  const copy = (id, words) => {
    const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: id, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
    writeFileSync(fileOf(id), record('一二', null, { forkedFrom: { sessionId: SESSION, messageUuid: '一' } }) + record(words, '一二'))
  }
  const [aside, next] = [crypto.randomUUID(), crypto.randomUUID()]
  copy(next, '改问这个')
  await sleep(A_LOOK_AROUND)
  assert.equal(await texts(bob, sharedId), '一')
  await chat.become('idle', undefined, next)
  await until(async () => await texts(bob, sharedId) === '一二,改问这个')
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')

  copy(aside, '另开一个') // which nobody has open, as after `claude --resume … --fork-session` in a terminal
  await until(async () => (await seenBy(ann)).length === 2)
  assert.equal(await texts(bob, sharedId), '一二,改问这个')
})

test('where a process does not show which chat it is of, as on Windows, Orca is asked, and a rewound chat stays the same session', async (t) => {
  const { sharedId } = await share()
  const next = crypto.randomUUID()
  await restartHost(() => {}, { find: async (id) => ([SESSION, next].includes(id) ? { id: 'chat-9' } : null), say: async () => {} })
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { TMUX: 'so that it shows no terminal either', CLAUDE_CODE_ENTRYPOINT: 'orca' } })
  t.after(chat.end)
  await chat.become('idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place?.chat === 'chat-9')
  const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
  writeFileSync(fileOf(next), record('一二', null, { forkedFrom: { sessionId: SESSION, messageUuid: '一' } }) + record('改问这个', '一二'))
  await chat.become('idle', undefined, next)
  await until(async () => await texts(bob, sharedId) === '一二,改问这个')
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')
})

test('a chat that was compacted and is rewound after that stays the same session, and starts from the summary as before', async (t) => {
  const boundary = { type: 'system', subtype: 'compact_boundary', parentUuid: null, message: undefined }
  say('边界', SESSION, boundary)
  say('摘要', SESSION, { isCompactSummary: true })
  say('压缩后问的')
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一,摘要,压缩后问的')
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await isState(sharedId, 'idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place)

  // The new file has all that the chat had up to where it was rewound to, the compaction too, under new ids.
  const next = crypto.randomUUID()
  const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
  const from = (messageUuid) => ({ forkedFrom: { sessionId: SESSION, messageUuid } })
  writeFileSync(fileOf(next), record('一′', null, from('一')) + record('边界′', null, { ...boundary, ...from('边界') }) + record('摘要′', '边界′', { isCompactSummary: true, ...from('摘要') }) + record('改问这个', '摘要′'))
  await chat.become('idle', undefined, next)
  await until(async () => await texts(bob, sharedId) === '一′,摘要′,改问这个')
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')
  assert.deepEqual(store.currentItems(sharedId).map(({ kind, blocks }) => `${kind} ${blocks[0].text}`), ['summary 摘要′', 'user 改问这个'], 'which is what a teammate who copies it goes on from')
})

test('a chat whose session its owner removed for good is not collected again when it is rewound, until they share it', async (t) => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await until(async () => (await ann.call('GET', `/api/sessions/${id}`)).state === 'idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place)
  await ann.call('DELETE', `/api/sessions/${id}`)
  await until(() => !JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION])

  /** The chat goes on in a new file, from what was said first in the one before. */
  const rewind = async (from, first, words) => {
    const next = crypto.randomUUID()
    const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
    writeFileSync(fileOf(next), record(`${first}，${words}`, null, { forkedFrom: { sessionId: from, messageUuid: first } }) + record(words, `${first}，${words}`))
    await chat.become('idle', undefined, next)
    return next
  }
  const once = await rewind(SESSION, '一', '改问这个')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [])
  const twice = await rewind(once, '一，改问这个', '再改一次')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [], 'nor when it is rewound once more')

  const { sharedId } = await share(TEAM, twice)
  assert.equal(await texts(bob, sharedId), '一，改问这个，再改一次,再改一次')
  stop.abort() // after which the program asks the server whether it wants the session
  await host.ended
  await startHost()
  say('接着说', twice, { parentUuid: '再改一次' })
  await until(async () => (await texts(bob, sharedId)).endsWith('接着说'))
})

test('what was split off in a terminal stays away with a session that was removed for good, and is its owner\'s alone with a private one', async () => {
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'team', keepDays: 0 })
  const { id } = await until(async () => (await seenBy(bob))[0])
  /** As `claude --resume … --fork-session` does it: the same records, and one that says where they are from. */
  const splitOff = (from, ...words) => {
    const next = crypto.randomUUID()
    const said = readFileSync(fileOf(from), 'utf8').split('\n').filter((line) => line && !line.includes('derived-from')).map((line) => JSON.stringify({ ...JSON.parse(line), sessionId: next }))
    const origin = { type: 'derived-from', v: 1, sessionId: next, sessions: [{ type: 'claude_code_session', id: from, via: 'fork' }] }
    writeFileSync(fileOf(next), `${[JSON.stringify(origin), ...said].join('\n')}\n`)
    for (const one of words) say(one, next)
    return next
  }
  splitOff(SESSION) // word for word the same, as long as nothing is said in it
  await until(async () => (await seenBy(ann)).length === 2)
  assert.deepEqual((await seenBy(bob)).map((session) => session.id), [id])

  await ann.call('DELETE', `/api/sessions/${id}`)
  await until(() => !JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION])
  const once = splitOff(SESSION, '换个做法')
  await sleep(A_LOOK_AROUND)
  splitOff(once, '再换一个')
  await sleep(A_LOOK_AROUND)
  assert.equal((await seenBy(ann)).length, 1, 'only the one from before')
  assert.deepEqual(await seenBy(bob), [])
})

test('a chat that is rewound stays the same session, whichever program on its computer sees that first', async (t) => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`用 ${PASSWORD}`)
  await collect()
  const { sharedId } = await share()
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await isState(sharedId, 'idle')

  // The one that another Orca of hers started over SSH: it knows of the session, and leaves it to the first one.
  const { code } = await ann.call('POST', '/api/host-codes')
  const other = new ShakyLink({ server: link.server, token: (await new ServerLink({ server: link.server }).call('POST', '/api/host-login', { code, name: 'x', place: 'ssh:x' })).token })
  const second = new Host({ link: other, statePath: path.join(home, '.orca-team-sessions', 'host.json'), place: 'ssh:x', log: () => {} })
  const leaving = new AbortController()
  const ended = second.run(leaving.signal)
  t.after(async () => {
    leaving.abort()
    await ended.catch(() => {})
  })
  await until(() => second.online)
  await sleep(A_LOOK_AROUND)
  assert.equal((await ann.call('GET', `/api/sessions/${sharedId}`)).hostId, host.id)
  rmSync(path.join(cwd, '.env'))

  let [current, said] = [SESSION, `用 ${PASSWORD}`]
  for (const [round, [early, late]] of [[other, link], [link, other]].entries()) {
    const isOffer = (method, where) => method === 'POST' && where === '/api/sessions'
    let hasOffered = false
    early.after = (...request) => void (hasOffered ||= isOffer(...request))
    late.before = (...request) => (isOffer(...request) ? until(() => hasOffered) : undefined)
    const [next, first, then] = [crypto.randomUUID(), `用 ${PASSWORD} 之${round}`, `丙${round}`]
    const record = (uuid, parentUuid, words, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: words }, ...extra })}\n`
    writeFileSync(fileOf(next), record(first, null, `用 ${PASSWORD}`, { forkedFrom: { sessionId: current, messageUuid: said } }) + record(then, first, then))
    await chat.become('idle', undefined, next)
    await until(async () => await texts(bob, sharedId) === `用 ${HIDDEN},${then}`).catch(async () => assert.fail(`${round}: ${await texts(bob, sharedId)}`))
    assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')
    ;[current, said] = [next, first]
    await sleep(A_LOOK_AROUND)
  }
})
