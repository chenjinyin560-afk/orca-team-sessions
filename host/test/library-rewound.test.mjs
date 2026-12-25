/**
 * A chat that is rewound goes on in a new file and stays the same session; what was split off in a terminal is another one.
 */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { startClaude } from '../../test/stand-ins.mjs'
import { withoutForkMark } from '../files.mjs'
import { Host } from '../host.mjs'
import { ServerLink } from '../link.mjs'
import {
  A_LOOK_AROUND, ann, bob, cwd, env, everything, fileOf, HIDDEN, home, host, isState, link, name, notesFile, PASSWORD, restartHost, say, sayFirst, seenBy, SESSION, ShakyLink, share, startHost, stop, store, TEAM, texts, until
} from './library-scene.mjs'

test('a rewound chat stays the same session when its new file is there before Claude notes that it has it open', async (t) => {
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

  copy(aside, '另开一个') // which nobody has open
  await sleep(2 * A_LOOK_AROUND)
  assert.deepEqual([(await seenBy(ann)).map(({ id }) => id), await texts(bob, sharedId)], [[sharedId], '一二,改问这个'], 'that one is another session, which nobody has shared')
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

test('a chat whose session its owner stopped sharing stays on this computer when it is rewound, until they share it', async (t) => {
  const { sharedId: id } = await share()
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

/**
 * Writes the file in which a chat goes on, or that was split off from it: what was said first in the one before, under another name, and what was said since. At its
 * end stands the title of the one before, whoever had given it that: Orca writes a person's name once more behind it, without the mark.
 */
const splitOff = (from, ...since) => splitOffAs('接口', from, ...since)
function splitOffAs(title, from, ...since) {
  const id = crypto.randomUUID()
  const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: id, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
  const first = `一（${id.slice(0, 4)}）`
  writeFileSync(fileOf(id), [record(first, null, { forkedFrom: { sessionId: from, messageUuid: '一' } }), ...since.map((words, nth) => record(words, since[nth - 1] ?? first))].join('') + `${JSON.stringify({ type: 'custom-title', customTitle: `${title} (fork)`, sessionId: id, uuid: crypto.randomUUID(), parentUuid: null })}\n`) // as in the real one, where what is said next follows on what was said last, not on this
  return { id, first }
}

// Against: after 回溯到此处 colleagues went on reading all that was taken back, until its owner said something, and then the title had “(fork)” behind it (2026-12-25).
test('a chat that is rewound is what others read as soon as Orca knows it, with nothing said in it since: what was taken back is gone, and it goes by the title that it had', async () => {
  name('custom-title', '接口')
  say('丢掉的这句')
  const { sharedId } = await share()
  const chatOf = new Map([[SESSION, 'chat-9']])
  const chats = { find: async (id) => (chatOf.has(id) ? { id: chatOf.get(id) } : null), say: async () => {} }
  await restartHost(() => {}, chats)
  const { id: next, first } = splitOff(SESSION)
  await sleep(A_LOOK_AROUND)
  assert.equal(await texts(bob, sharedId), '一,丢掉的这句', 'nobody can say yet whose file that is')
  chatOf.set(next, 'chat-9')
  await until(async () => await texts(bob, sharedId) === first)
  const seen = async () => (await seenBy(bob)).map(({ id, title }) => [id, title])
  await until(async () => (await seen())[0][1] === '接口')
  assert.deepEqual(await seen(), [[sharedId, '接口']], 'and no other one')

  // It is rewound once more before anything is said, and by another start of the program nothing of that is forgotten.
  const { id: last, first: again } = splitOff(next)
  chatOf.set(last, 'chat-9')
  await until(async () => await texts(bob, sharedId) === again)
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[last]?.size > 0)
  stop.abort()
  await host.ended
  await startHost(chats)
  say('接着问', last, { parentUuid: again })
  await until(async () => await texts(bob, sharedId) === `${again},接着问`)
  assert.deepEqual(await seen(), [[sharedId, '接口']])
})

// Real Orca on Windows, 12-25: the second sentence was taken back, and the session went on being called by it for everybody.
test('a title that the AI made of what was taken back since is not in the list of others, nor where the server says what people did; one from before that stays, and so does one that a person gave (item 7)', async () => {
  const titled = async () => (await seenBy(bob))[0].title
  const isCalled = (title) => until(async () => await titled() === title)
  say('第二句')
  name('ai-title', '第二句说了什么')
  say('第三句')
  const { sharedId } = await share()
  await bob.call('GET', `/api/sessions/${sharedId}/items`)
  await isCalled('第二句说了什么')
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, orca.chats)
  const goesOn = async (one) => {
    orca.has.add(one.id)
    await until(async () => await texts(bob, sharedId) === one.words)
    return one
  }
  const took = (title, from, upTo, ...words) => {
    const one = splitOffAs(title, from, ...words)
    writeFileSync(fileOf(one.id), readFileSync(fileOf(one.id), 'utf8').replace('"messageUuid":"一"', `"messageUuid":"${upTo}"`))
    return { ...one, words: [one.first, ...words].join() }
  }
  // The file that is split off has only the first of these; what was said last in it is known by its name in the one before.
  const kept = await goesOn(took('第二句说了什么', SESSION, '第二句'))
  await sleep(A_LOOK_AROUND)
  assert.equal(await titled(), '第二句说了什么', 'it was there before the third sentence')

  const once = await goesOn(took('第二句说了什么', SESSION, '一'))
  await isCalled(once.first)
  const mine = async () => withoutForkMark((await host.answerHere('sessions.list', { everyAgent: true })).sessions.find(({ was }) => was).title) // as 我的 shows it (rewound.ts)
  assert.equal(await mine(), once.first, 'its owner reads the same')
  assert.deepEqual((await ann.call('GET', '/api/deeds')).filter(({ title }) => title).map(({ title }) => title).filter((title) => title !== once.first), [])
  assert.deepEqual([kept.id, once.id].map((id) => host.nowCalled(id)), [once.id, once.id])

  // That file still says it, and so does the next one that is split off from it.
  say('又说的', once.id, { parentUuid: once.first })
  const twice = await goesOn(took('第二句说了什么', once.id, once.first))
  await isCalled(twice.first)
  appendFileSync(fileOf(twice.id), `${JSON.stringify({ type: 'ai-title', aiTitle: '后来起的', sessionId: twice.id })}\n`)
  await isCalled('后来起的')

  appendFileSync(fileOf(twice.id), `${JSON.stringify({ type: 'custom-title', customTitle: '我起的', sessionId: twice.id })}\n`)
  await isCalled('我起的')
  const last = await goesOn(took('我起的', twice.id, twice.first))
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await titled(), await mine()], ['我起的', '我起的'], `also where Orca has not written it once more: ${last.id}`)
})

// Against: what its owner took back could still be read for as long as it took until the next look around, and Orca knew it at once (2026-12-25).
test('what a chat was taken back from is gone for others at once when Orca tells of it, and not only with the next look around (item 7)', async () => {
  say('丢掉的这句')
  const { sharedId } = await share()
  const chatOf = new Map([[SESSION, 'chat-9']])
  await restartHost(() => {}, { find: async (id) => (chatOf.has(id) ? { id: chatOf.get(id) } : null), say: async () => {} })
  const took = []
  for (let [round, before] = [0, SESSION]; round < 3; round++) {
    await sleep(A_LOOK_AROUND)
    const { id: next, first } = splitOff(before)
    chatOf.set(next, 'chat-9')
    host.hasAnother({ before, now: next, isAtRest: true, hasWorked: true })
    const from = Date.now()
    await until(async () => await texts(bob, sharedId) === first)
    took.push(Date.now() - from)
    before = next
  }
  assert.ok(Math.max(...took) < 2_500, `${took} ms`)
})

// Review of 12-25: a chat that is taken back twice stood still for others at what was left after the first time, with words in it that its owner had taken back since.
for (const [when, isFromFirst, isAtOnce] of [
  ['one after the other, the second time out of the first file, as Orca does for what was said in that', true, false], ['twice between two looks', false, true], ['twice between two looks, both times out of the first file', true, true]
]) {
  test(`a chat that is taken back ${when}: others read what is left after the second time, and it stays one session (item 7)`, async () => {
    say('第二句')
    say('第三句')
    const { sharedId } = await share()
    const orca = orcaWith(SESSION)
    await restartHost(() => {}, orca.chats)
    const once = splitOff(SESSION, '第二句，还在')
    orca.has.add(once.id)
    earlier(once.id)
    if (!isAtOnce) await until(async () => (await texts(bob, sharedId)).endsWith('第二句，还在'))
    const twice = splitOff(isFromFirst ? SESSION : once.id)
    orca.has.add(twice.id)
    host.hasAnother({ before: once.id, now: twice.id, isAtRest: true, hasWorked: true })
    await until(async () => await texts(bob, sharedId) === twice.first)
    await sleep(2 * A_LOOK_AROUND)
    assert.deepEqual([await texts(bob, sharedId), (await seenBy(ann)).map(({ id }) => id), host.nowCalled(SESSION), host.nowCalled(once.id)], [twice.first, [sharedId], twice.id, twice.id])
    say('接着说', twice.id, { parentUuid: twice.first })
    await until(async () => await texts(bob, sharedId) === `${twice.first},接着说`)
  })
}

test('a file from in between, which Orca knows for the same chat only later, does not come back for others (item 7)', async () => {
  say('第二句')
  const { sharedId } = await share()
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, orca.chats)
  const [once, twice] = [splitOff(SESSION, '第二句，还在'), splitOff(SESSION)]
  earlier(once.id)
  orca.has.add(twice.id)
  await until(async () => await texts(bob, sharedId) === twice.first)
  orca.has.add(once.id)
  await sleep(2 * A_LOOK_AROUND)
  assert.deepEqual([await texts(bob, sharedId), host.nowCalled(SESSION), host.nowCalled(once.id)], [twice.first, twice.id, twice.id])
})

/** So many seconds ago the file of a session was written last. */
const earlier = (id, seconds = 3) => utimesSync(fileOf(id), Date.now() / 1000 - seconds, Date.now() / 1000 - seconds)

test('a chat that is taken back three times, with new words in between, each time to something said before the first time: it stays one session, for others, for whatever hangs on it, and in 我的 (item 7)', async () => {
  say('第二句')
  say('第三句')
  const { sharedId } = await share()
  const heard = []
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, orca.chats, { onRewound: (...both) => heard.push(both) })
  const all = [SESSION]
  for (const left of [['第二句，还在'], [], ['第二句，还在']]) {
    const { id, first } = splitOff(SESSION, ...left)
    orca.has.add(id)
    all.push(id)
    await until(async () => await texts(bob, sharedId) === [first, ...left].join())
    say(`新的第 ${all.length} 句`, id, { parentUuid: left[0] ?? first })
    await until(async () => await texts(bob, sharedId) === [first, ...left, `新的第 ${all.length} 句`].join())
  }
  const now = all.at(-1)
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId])
  for (const one of all) assert.equal(heard.reduce((at, [before, next]) => (at === before ? next : at), one), now, 'what hung on any of them hangs on the last one')
  const rows = (await host.answerHere('sessions.list', { everyAgent: true })).sessions
  assert.deepEqual([rows.find(({ id }) => id === now).was.toSorted(), rows.filter(({ was }) => was).length], [all.slice(0, -1).toSorted(), 1], 'and all the others are left out in 我的')
})

test('what is split off from the first file into a chat of its own stays with its owner, also after the shared chat was taken back; and when that chat is shared too, each is taken back by itself (item 7)', async () => {
  say('第二句')
  const { sharedId } = await share()
  const chatOf = new Map([[SESSION, 'chat-9']])
  await restartHost(() => {}, { find: async (id) => (chatOf.has(id) ? { id: chatOf.get(id) } : null), say: async () => {} })
  const goesOn = (chat, ...since) => {
    const one = splitOff(SESSION, ...since)
    chatOf.set(one.id, chat)
    return one
  }
  const now = goesOn('chat-9', '第二句，还在')
  await until(async () => (await texts(bob, sharedId)).endsWith('第二句，还在'))
  const branch = goesOn('chat-10', '分出去的，没有共享')
  await sleep(2 * A_LOOK_AROUND)
  const others = async () => (await seenBy(bob)).map(({ id }) => id).toSorted()
  assert.deepEqual([await others(), await texts(bob, sharedId)], [[sharedId], `${now.first},第二句，还在`])

  const { sharedId: second } = await share(TEAM, branch.id)
  const [branchNow, last] = [goesOn('chat-10'), goesOn('chat-9')]
  await until(async () => await texts(bob, second) === branchNow.first)
  await until(async () => await texts(bob, sharedId) === last.first)
  assert.deepEqual([await others(), host.nowCalled(branch.id), host.nowCalled(SESSION)], [[sharedId, second].toSorted(), branchNow.id, last.id])
})

test('what was split off in a terminal is another session, and nobody reads it: there, its file has everything as in the first one, and does not say where it comes from (item 7)', async (t) => {
  say('第二句')
  const { sharedId } = await share()
  const next = crypto.randomUUID()
  for (const isInChat of [true, false]) {
    const orca = orcaWith(...isInChat ? [SESSION] : [])
    await restartHost(() => {}, orca.chats)
    // As `claude --resume … --fork-session` writes it, 2.1.358.
    writeFileSync(fileOf(next), readFileSync(fileOf(), 'utf8').replaceAll(SESSION, next))
    say('没有共享的', next, { parentUuid: '第二句' })
    mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
    const claude = await startClaude({ root: home, home, sessionId: next, env: { ORCA_TERMINAL_HANDLE: 'term_1' } })
    t.after(claude.end)
    await claude.become('idle')
    host.hasAnother({ before: SESSION, now: next, isAtRest: true, hasWorked: true })
    await sleep(2 * A_LOOK_AROUND)
    assert.deepEqual([(await seenBy(ann)).map(({ id }) => id), await texts(bob, sharedId), host.nowCalled(SESSION)], [[sharedId], '一,第二句', SESSION])
  }
})

for (const [what, isAtFirst] of [['stood still at the first one', true], ['stood still at the one from in between', false]]) {
  test(`a session that ${what} of three files of its chat, as an older version left it, goes on in the last one by itself after the update (item 7)`, async () => {
    say('第二句')
    const [once, twice] = [splitOff(SESSION, '第二句，还在'), splitOff(SESSION)]
    say('撤完以后问的', twice.id, { parentUuid: twice.first })
    const all = [SESSION, once.id, twice.id]
    all.forEach((id, nth) => earlier(id, 3_600 - nth))
    const { sharedId } = await share(TEAM, isAtFirst ? SESSION : once.id)
    await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[isAtFirst ? SESSION : once.id]?.size > 0)
    stop.abort()
    await host.ended
    assert.deepEqual(JSON.parse(readFileSync(notesFile(), 'utf8')).goesOnIn, {}, 'the older one did not know it')
    await startHost(orcaWith(...all).chats)
    await until(async () => await texts(bob, sharedId) === `${twice.first},撤完以后问的`)
    await until(() => host.nowCalled(SESSION) === twice.id && host.nowCalled(once.id) === twice.id)
    assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId])
  })
}

test('while Orca’s command fails it is asked again, however long that takes; and where Orca itself has told in which chat a session is, nobody has to ask (item 7)', async () => {
  say('第二句')
  const { sharedId } = await share()
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, { ...orca.chats, which: async (id) => { if (orca.fails) throw new Error('Orca 没有回答'); return orca.chats.find(id) } })
  orca.fails = true
  const once = splitOff(SESSION)
  orca.has.add(once.id)
  earlier(once.id, 60) // nobody takes it for a new one any more
  await sleep(2 * A_LOOK_AROUND)
  assert.equal(await texts(bob, sharedId), '一,第二句')
  orca.fails = false
  await until(async () => await texts(bob, sharedId) === once.first)

  orca.fails = true
  const twice = splitOff(SESSION)
  for (const [before, now] of [[null, once.id], [once.id, twice.id]]) host.hasAnother({ before, now, chat: 'chat-9', isAtRest: true, hasWorked: true })
  await until(async () => await texts(bob, sharedId) === twice.first)
})

test('taken back twice, and Orca knows the first of the two files a moment later than the second one: others read the second one all the same (item 7)', async () => {
  say('第二句')
  const { sharedId } = await share()
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, orca.chats)
  const once = splitOff(SESSION, '第二句，还在')
  const twice = splitOff(once.id)
  earlier(once.id)
  orca.isLateFor = once.id
  orca.has.add(once.id).add(twice.id)
  await until(async () => await texts(bob, sharedId) === twice.first)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await texts(bob, sharedId), (await seenBy(ann)).map(({ id }) => id), host.nowCalled(SESSION)], [twice.first, [sharedId], twice.id])
})

test('taken back to something in between and at once to the very beginning, before anybody looked: only the line that says so is left for others (item 7)', async () => {
  say('第二句')
  const { sharedId } = await share()
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, orca.chats)
  const once = splitOff(SESSION)
  const next = crypto.randomUUID()
  orca.has.add(once.id).add(next)
  host.hasAnother({ before: SESSION, now: once.id, isAtRest: true, hasWorked: true })
  host.hasAnother({ before: once.id, now: next, isAtRest: true, hasWorked: true })
  await until(async () => await texts(bob, sharedId) === ANEW)
  say('重新问', next)
  await until(async () => await texts(bob, sharedId) === '重新问')
})

const ANEW = '回到了开头，还没有接着说'
/** Orca, which has all of these sessions in one chat. Its command says whether something is left in that. */
function orcaWith(...sessions) {
  const chat = { has: new Set(sessions), isEmpty: true, asked: 0 }
  return Object.assign(chat, { chats: { find: async (id) => (chat.isLateFor === id ? chat.isLateFor = null : chat.has.has(id) ? { id: 'chat-9' } : null), say: async () => {}, isEmpty: async () => { chat.asked++; return chat.isEmpty } } })
}

// Against: of a chat that was taken back to its very beginning there is no new file, and others went on reading all of it until something was said (2026-12-25).
test('of a chat that was taken back to its very beginning one line is left for others, also of its title, and after another start; then it goes on as the same session (item 7)', async () => {
  say('丢掉的这句')
  // It was taken back to something in between before: into that file goes what the AI called it, in the line in which a person's name for it would stand.
  name('ai-title', '丢掉的这句，AI 起的')
  name('custom-title', '丢掉的这句，AI 起的 (fork)')
  const { sharedId } = await share()
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, orca.chats)
  const next = crypto.randomUUID()
  orca.has.add(next)
  host.hasAnother({ before: SESSION, now: next, isAtRest: true, hasWorked: true })
  await until(async () => /^web · \d+-\d+ \d\d:\d\d$/.test((await seenBy(bob))[0].title))
  assert.deepEqual([await texts(bob, sharedId), (await everything(sharedId)).includes('丢掉的这句'), await bob.call('GET', `/api/sessions?search=${encodeURIComponent('丢掉的这句')}`)], [ANEW, false, []])

  appendFileSync(fileOf(), `${JSON.stringify({ type: 'last-prompt', lastPrompt: '丢掉的这句', sessionId: SESSION })}\n`) // as Claude does when it ends
  await sleep(A_LOOK_AROUND)
  await restartHost(() => {}, orca.chats)
  await sleep(A_LOOK_AROUND)
  assert.equal(await texts(bob, sharedId), ANEW)

  say('重新问', next)
  await until(async () => await texts(bob, sharedId) === '重新问')
  await until(async () => (await seenBy(bob))[0].title === '重新问')
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')
})

// Review of 12-25: the server had this computer ask once more, and what was taken back stayed for others.
test('of a chat that was taken back to its very beginning one line is left for others, also when another computer counted for it until then, and something was left out of it (item 7)', async (t) => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`用 ${PASSWORD}`)
  const { sharedId } = await share()
  await until(async () => await texts(bob, sharedId) === `一,用 ${HIDDEN}`)
  const next = crypto.randomUUID()
  const { code } = await ann.call('POST', '/api/host-codes')
  const token = (await new ServerLink({ server: link.server }).call('POST', '/api/host-login', { code, name: 'x', place: 'ssh:x' })).token
  const second = new Host({ link: new ServerLink({ server: link.server, token }), statePath: path.join(home, '.orca-team-sessions', 'host.json'), place: 'ssh:x', log: () => {}, chats: orcaWith(SESSION, next).chats })
  const leaving = new AbortController()
  const ended = second.run(leaving.signal)
  t.after(async () => {
    leaving.abort()
    await ended.catch(() => {})
  })
  await until(() => second.online)
  await sleep(A_LOOK_AROUND)
  assert.equal((await ann.call('GET', `/api/sessions/${sharedId}`)).hostId, host.id)
  second.hasAnother({ before: SESSION, now: next, isAtRest: true, hasWorked: true })
  await until(async () => await texts(bob, sharedId) === ANEW)
})

test('where Orca does not say that nothing is in the chat, or that it is the same one, all stays as it is; a title that its owner gave it stays in any case (item 7)', async () => {
  name('custom-title', '接口')
  say('留着的这句')
  const { sharedId } = await share()
  const orca = orcaWith(SESSION)
  await restartHost(() => {}, orca.chats)
  const next = crypto.randomUUID()
  host.hasAnother({ before: SESSION, now: next, isAtRest: true, hasWorked: true }) // in another chat, as far as Orca says
  await sleep(A_LOOK_AROUND)
  orca.has.add(next)
  orca.isEmpty = false
  host.hasAnother({ before: SESSION, now: next, isAtRest: true, hasWorked: true })
  await until(() => orca.asked > 0)
  host.hasAnother({ before: SESSION, now: next, isAtRest: false, hasWorked: true }) // something is said there already
  await sleep(A_LOOK_AROUND)
  assert.equal(await texts(bob, sharedId), '一,留着的这句')
  await restartHost(() => {}, orca.chats)
  orca.isEmpty = true
  host.hasAnother({ before: SESSION, now: next, isAtRest: true, hasWorked: true })
  await until(async () => await texts(bob, sharedId) === ANEW)
  await sleep(1_500)
  assert.equal((await seenBy(bob))[0].title, '接口')
})

// Orca opens a chat with what it has of it, and reads what was said before afterwards: until then it says that nothing is in it.
for (const [when, isCleared] of [['what is said next goes on as the same session, also where nobody saw that all of the chat was taken back', false], ['what is said after /clear is another session, and the one from before stays as it is', true]]) {
  test(`${when} (item 7)`, async (t) => {
    sayFirst('丢掉的这句')
    const { sharedId } = await share()
    const next = crypto.randomUUID()
    const orca = orcaWith(SESSION, next)
    await restartHost(() => {}, orca.chats)
    mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
    const claudes = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
    t.after(claudes.end)
    await claudes.become('idle')
    await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place)
    if (isCleared) orca.has.delete(SESSION) // Orca does not know it as that chat's any more
    say('重新问', next)
    await claudes.become('idle', undefined, next)
    if (isCleared) await sleep(2 * A_LOOK_AROUND)
    else await until(async () => await texts(bob, sharedId) === '重新问')
    assert.deepEqual([await texts(bob, sharedId), (await seenBy(ann)).map(({ id }) => id)], [isCleared ? '丢掉的这句' : '重新问', [sharedId]])
  })
}

test('that Orca says that a chat is empty proves nothing by itself: one that has another session, and in which nobody was seen at work, stays as it is (item 7)', async () => {
  say('留着的这句')
  const { sharedId } = await share()
  const next = crypto.randomUUID()
  const orca = orcaWith(SESSION, next)
  await restartHost(() => {}, orca.chats)
  host.hasAnother({ before: SESSION, now: next, isAtRest: true, hasWorked: false })
  await sleep(2 * A_LOOK_AROUND)
  assert.deepEqual([await texts(bob, sharedId), (await seenBy(bob))[0].title], ['一,留着的这句', '一'])
})

test('nor does it when nothing can be read in the file of a session just then (item 7)', async () => {
  say('留着的这句')
  const { sharedId } = await share()
  await restartHost(() => {}, orcaWith(SESSION).chats)
  const all = readFileSync(fileOf())
  writeFileSync(fileOf(), '\n')
  await sleep(2 * A_LOOK_AROUND)
  assert.equal(await texts(bob, sharedId), '一,留着的这句')
  writeFileSync(fileOf(), all)
  say('接着说')
  await until(async () => await texts(bob, sharedId) === '一,留着的这句,接着说')
})

test('what was split off into a chat of its own is another session: nobody reads it, and the one that it comes from stays as it is; the same where nobody can say', async () => {
  say('留着的这句')
  const { sharedId } = await share()
  const heard = []
  for (const other of [{ id: 'chat-10' }, null]) {
    await restartHost(() => {}, { find: async (id) => (id === SESSION ? { id: 'chat-9' } : other), say: async () => {} }, { onRewound: (...both) => heard.push(both) })
    splitOff(SESSION, '另开的')
    await sleep(A_LOOK_AROUND)
    assert.deepEqual([(await seenBy(ann)).map(({ id }) => id), await texts(bob, sharedId), heard], [[sharedId], '一,留着的这句', []])
  }
})

test('whoever has to know hears which session a rewound chat is now, also of one that nobody shared; when it was rewound twice, the last one, whichever file is found first', async () => {
  await share(TEAM) // so that the program notes something
  const heard = []
  const [mine, chat] = [crypto.randomUUID(), { id: 'chat-7' }]
  say('没有共享的', mine)
  const known = new Set([mine])
  await restartHost(() => {}, { find: async (id) => (known.has(id) ? chat : null), say: async () => {} }, { onRewound: (...both) => heard.push(both) })
  const { id: once } = splitOff(mine, '改问这个')
  const { id: twice } = splitOff(once, '再改一次')
  known.add(once).add(twice)
  /** Where something is that hung on the first one, for whoever takes it along each time. */
  const goesTo = () => heard.reduce((at, [before, now]) => (at === before ? now : at), mine)
  await until(() => goesTo() === twice)
  assert.equal((await seenBy(ann)).length, 1, 'and nothing of it is on the server')
})

test('a chat that is rewound stays the same session, whichever program on its computer sees that first', async (t) => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`用 ${PASSWORD}`)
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

test('which session goes on in which is known after the next start without asking Orca, which takes a while to answer by then', async () => {
  const mine = crypto.randomUUID()
  await share()
  say('没有共享的', mine)
  const known = new Set([mine])
  await restartHost(() => {}, { find: async (id) => (known.has(id) ? { id: 'chat-7' } : null), say: async () => {} })
  const { id: now } = splitOff(mine, '改问这个')
  known.add(now)
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).goesOnIn?.[mine] === now)
  await restartHost(() => {}, { find: async () => { throw new Error('Orca 还没起来') }, say: async () => {} })
  const rows = (await host.answerHere('sessions.list', { everyAgent: true })).sessions
  assert.deepEqual([rows.find(({ id }) => id === now).was, rows.find(({ id }) => id === mine).was, host.nowCalled(mine)], [[mine], undefined, now])
})
