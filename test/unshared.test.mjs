/**
 * What nobody shared stays with whoever said it, whatever is done with it: it is listed, read, copied, written into and
 * split off on several computers of one person, with the real programs, and then looked for on the server and in every log.
 * Each test names in brackets the finding that it stands for: M = the gaps on real computers (matrix-gaps and its
 * reviews), W = 我的 over all computers (mine-everywhere and its review); the numbers are those of the reviewers.
 */
import assert from 'node:assert/strict'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { A_LOOK_AROUND, listensAs, severalComputers, until } from './several-computers.mjs'
import { startClaude } from './stand-ins.mjs'

const TEAM = { visibility: 'team', role: 'view', grants: [] }
const PLACES = [['a computer behind SSH', 'devbox', 'ssh:devbox'], ['WSL', 'ubuntu', 'wsl:Ubuntu'], ['another computer with an Orca', 'home', 'local']]

/** @param {import('node:test').TestContext} t */
async function lab(t) {
  const all = await severalComputers()
  t.after(all.close)
  return all
}
const wordsIn = (items) => items.flatMap(({ blocks }) => blocks.map(({ text }) => text)).join('\n')

for (const [where, name, place] of PLACES) {
  test(`on ${where}: a session that nobody shared can be listed, read and copied from the Orca of its owner, and the server keeps no word of it (W: nothing is stored; the last words only come once it is opened)`, async (t) => {
    const { ann, computer, foundIn, onServer } = await lab(t)
    const [there, here] = [await computer(name, place), await computer('desk', 'local')]
    const [cwd, id] = [await there.folderFor('notes'), crypto.randomUUID()]
    await there.say(id, cwd, 'zebratitle first')
    await there.say(id, cwd, 'zebralast words')

    const { sessions } = await there.ask('sessions.list', { everyAgent: true })
    const row = sessions.find((one) => one.id === id)
    assert.deepEqual([row.title, row.sharedId, 'preview' in row], ['zebratitle first', null, false], 'its name, and not what was said last')
    const { older } = await there.ask('sessions.list', { everyAgent: true, before: Date.now() + 1_000, limit: 10 })
    assert.equal(JSON.stringify(older).includes('zebralast'), false, 'nor in the older ones')

    assert.equal(wordsIn(await there.ask('own.items', { sessionId: id, limit: 50 })), 'zebratitle first\nzebralast words')
    assert.equal((await there.ask('own.about', { sessionId: id })).title, 'zebratitle first')
    const given = await there.ask('own.handOut', { sessionId: id, owner: '安' })
    assert.equal(wordsIn(given.items), 'zebratitle first\nzebralast words')
    const copy = await here.ask('own.copy', { given, owner: '安', cwd: await here.folderFor('notes') })
    assert.match(wordsIn(await here.ask('own.items', { sessionId: copy.sessionId, limit: 50 })), /zebralast words/)

    assert.deepEqual([await onServer(), await foundIn('zebratitle', 'zebralast')], [[], []])

    // That this would be seen: the same with one that is shared.
    const shared = crypto.randomUUID()
    await there.say(shared, cwd, 'otterwords for all')
    await there.ask('share', { sessionId: shared, access: TEAM })
    assert.ok((await foundIn('otterwords')).length > 0)
    assert.equal((await there.ask('sessions.list', { everyAgent: true })).sessions.find((one) => one.id === shared).preview.text, 'otterwords for all', 'what the server has anyway comes with the list')
    assert.deepEqual(await ann.call('GET', '/api/sessions?limit=50').then((all) => all.map(({ title }) => title)), ['otterwords for all'])
  })
}

test('a session that is not in a repository of the team is copied into one, and split off from there, by Claude and by Orca, also once those before it are gone: none of them goes to the server (M1, M2: copies and what is split off are marked, and the mark is inherited)', async (t) => {
  const { computer, collects, foundIn, onServer } = await lab(t)
  await collects()
  const box = await computer('devbox', 'ssh:devbox')
  const [notes, web, id, control] = [await box.folderFor('notes'), await box.repository('web'), crypto.randomUUID(), crypto.randomUUID()]
  await box.say(control, web, 'otterwords of the team')
  await until(async () => (await onServer()).includes(control))
  await box.say(id, notes, 'zebrawords of mine')

  const { sessionId: copy } = await box.ask('own.copy', { sessionId: id, owner: '安', cwd: web })
  const text = await box.textOf(copy, web)
  assert.match(text, /zebrawords/)
  const splits = [await box.splitOff(copy, text, web, 'zebrasplit one'), await box.splitInChat(copy, text, web, 'zebrasplit two')]
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await onServer(), [control])

  await rm(box.fileOf(id, notes))
  await rm(box.fileOf(copy, web))
  const later = await box.splitOff(splits[0], await box.textOf(splits[0], web), web, 'zebrasplit three')
  await box.splitInChat(later, await box.textOf(later, web), web, 'zebrasplit four')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await onServer(), await foundIn('zebrawords', 'zebrasplit')], [[control], []])

  // Not everything that is split off stays: one of a session that the team has goes there, too.
  const theirs = await box.splitOff(control, await box.textOf(control, web), web, 'otterwords go on')
  await until(async () => (await onServer()).includes(theirs), 20_000)
})

test('of a session that was split off from one that is nowhere, nobody knows whether it may go to the team: it stays, is looked at again, and goes once the one before is back and may (M3-6)', async (t) => {
  const { computer, collects, foundIn, onServer } = await lab(t)
  await collects()
  const box = await computer('devbox', 'ssh:devbox')
  const [web, origin] = [await box.repository('web'), crypto.randomUUID()]
  await box.stop() // nobody is to see the one before
  await box.say(origin, web, 'otterwords in the beginning')
  const text = await box.textOf(origin, web)
  await rm(box.fileOf(origin, web))
  await box.start()

  const [split, byHand] = [await box.splitOff(origin, text, web, 'zebrawords after that'), await box.splitOff(origin, text, web, 'foxwords shared by hand')]
  await until(async () => (await box.log()).includes('现在哪里都找不到'), 15_000)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await onServer(), await foundIn('zebrawords')], [[], []])
  assert.ok((await box.ask('share', { sessionId: byHand, access: TEAM })).sharedId, 'its owner can share it all the same')

  await box.write(origin, web, text)
  await until(async () => (await onServer()).includes(split), 45_000) // it waits longer each time that it did not work
})

test('a session that the server has deleted since does not count as one that it has: what is split off from it stays, though this computer has no file of it any more (M3-1)', async (t) => {
  const { computer, collects, onServer } = await lab(t)
  await collects()
  const box = await computer('devbox', 'ssh:devbox')
  const [web, old] = [await box.repository('web'), crypto.randomUUID()]
  await box.say(old, web, 'otterwords from long ago', { at: new Date(Date.now() - 40 * 86_400_000) })
  await until(async () => (await onServer()).includes(old))
  const text = await box.textOf(old, web)
  await rm(box.fileOf(old, web))
  await box.stop()
  await box.start() // it hears anew what the server has, and has no file of this one
  await collects(30) // whatever was not used for thirty days goes at once
  await until(async () => (await onServer()).length === 0)

  await box.splitOff(old, text, web, 'zebrawords after it was gone')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await onServer(), [])
  assert.match(await box.log(), /现在哪里都找不到/)
})

/** Claude, which runs one of ann's sessions in a chat of Orca's on this computer. @param {import('node:test').TestContext} t */
async function inChat(t, box, sessionId) {
  const root = path.join(box.home, 'claude-in-chat')
  await mkdir(root, { recursive: true })
  const claude = await startClaude({ root, home: box.home, sessionId, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-7' }, startedByOrca: true })
  t.after(claude.end)
  await claude.become('idle')
  return claude
}

test('words into a session that nobody shared go in from another computer as they are, and are in no log, neither when Orca’s command fails nor when it says them again (W-7)', async (t) => {
  const { ann, computer, foundIn } = await lab(t)
  const box = await computer('devbox', 'ssh:devbox')
  const [cwd, id] = [await box.folderFor('notes'), crypto.randomUUID()]
  await box.say(id, cwd, '开头')
  const claude = await inChat(t, box, id)
  const say = (text, messageId) => ann.call('POST', '/api/own/messages', { hostId: box.hostId, sourceId: id, text, messageId })

  assert.deepEqual(await say('zebrawords first', 'm1'), { repeated: false })
  assert.deepEqual(await claude.heard(), ['chat-7', 'agent', 'send', 'orca_session_id:chat-7', '--text', 'zebrawords first', '--json'], 'without a name in front: nobody else writes there')
  assert.deepEqual(await say('zebrawords first', 'm1'), { repeated: true }, 'the same message once more is not typed again')

  for (const [said, code] of [
    ['Error: cannot send "zebrawords second" to chat-7', 'failed'],
    [JSON.stringify({ ok: false, error: { code: 'agent_unavailable', message: 'No agent takes: zebrawords second' } }), 'failed'],
    [JSON.stringify({ ok: false, error: { code: 'operation_unknown', message: 'zebrawords second may have reached the chat' } }), 'unsure']
  ]) {
    await claude.refuse('agent send', said)
    await assert.rejects(say('zebrawords second', crypto.randomUUID()), (error) => error.code === code && !error.message.includes('zebra'), said)
  }
  const log = await box.log()
  assert.match(log, /say：[^\n]*：orca agent send：退出码 1/)
  assert.match(log, /它说的是 agent_unavailable/, 'Orca’s own code for why is there, to find out what was wrong')
  assert.deepEqual(await foundIn('zebrawords'), [])
})

test('a closed one is opened by the Orca of the computer that it is on before the words go in; that Orca is asked once for two messages (W: writing into one from elsewhere)', async (t) => {
  const { ann, computer } = await lab(t)
  const home = await computer('home', 'local')
  const [cwd, id] = [await home.folderFor('notes'), crypto.randomUUID()]
  await home.say(id, cwd, '开头')
  const say = (text) => ann.call('POST', '/api/own/messages', { hostId: home.hostId, sourceId: id, text, messageId: crypto.randomUUID() })
  await assert.rejects(say('没有人开着 Orca'), { code: 'closed' })

  let claude
  const orca = await listensAs(home.orca, { open: async () => { claude = await inChat(t, home, id) } })
  t.after(orca.close)
  await Promise.all([say('第一句'), say('第二句')])
  assert.deepEqual(orca.asked, [['open', { hostId: home.hostId, sessionId: id }]])
  assert.match((await claude.heard())[5], /^第[一二]句$/)
})

test('whoever had this system account before: their sessions are not in the list that goes to another computer, and cannot be read, copied or written into from there; used again since, one is there (W-2)', async (t) => {
  const { ann, computer, invite } = await lab(t)
  const dan = await invite('丹')
  const before = await computer('shared-box', 'ssh:shared-box', { who: dan })
  const [cwd, dans] = [await before.folderFor('notes'), crypto.randomUUID()]
  await before.say(dans, cwd, 'zebrawords of dan')
  await before.stop()
  await dan.call('DELETE', `/api/hosts/${before.hostId}`)
  await sleep(50)

  const now = await computer('shared-box', 'ssh:shared-box', { home: before.home })
  const listed = async () => (await now.ask('sessions.list', { everyAgent: true })).sessions.map(({ id }) => id)
  const anns = crypto.randomUUID()
  await now.say(anns, cwd, '我自己的')
  assert.deepEqual(await listed(), [anns])
  const isNotHers = { message: /换人以前的，可能不是你的，在别的电脑上不能看，也不能复制/ }
  for (const [method, params] of [['own.items', { limit: 9 }], ['own.about', {}], ['own.handOut', { owner: '安' }], ['own.copy', { owner: '安', cwd }], ['session.state', { about: true }]]) {
    await assert.rejects(now.ask(method, { sessionId: dans, ...params }), isNotHers, method)
  }
  await assert.rejects(ann.call('POST', '/api/own/messages', { hostId: now.hostId, sourceId: dans, text: '在吗', messageId: 'm1' }), isNotHers)
  assert.equal(wordsIn(await now.ask('own.items', { sessionId: anns, limit: 9 })), '我自己的')

  await now.say(dans, cwd, '接着用了')
  await until(async () => (await listed()).includes(dans))
})

test('a record of it that was handed to a new agent in a repository of the team keeps that one here as well, also where it names the record of another one first, and what is split off from that (M1, second review 1)', async (t) => {
  const { computer, collects, foundIn, onServer } = await lab(t)
  await collects()
  const box = await computer('devbox', 'ssh:devbox')
  const [notes, web, id, control, fresh] = [await box.folderFor('notes'), await box.repository('web'), crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
  await box.say(id, notes, 'zebrawords in ~/.orca-team-sessions/hand-offs/w-1.md') // which becomes its title
  const { prompt } = await box.ask('own.copy', { sessionId: id, owner: '安', cwd: '?record', record: { folder: web, gets: 'latest', project: 'web', agent: 'Claude', people: [], isMine: true } })
  assert.ok(prompt.indexOf('w-1.md') > -1 && prompt.indexOf('w-1.md') < prompt.search(/hand-offs.web-/), prompt)

  await box.say(fresh, web, prompt)
  await box.splitOff(fresh, await box.textOf(fresh, web), web, 'zebrasplit from there')
  await box.say(control, web, 'otterwords of the team')
  await until(async () => (await onServer()).includes(control))
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await onServer(), await foundIn('zebrawords', 'zebrasplit')], [[control], []])
})

// Written first and noted after that, a copy whose note did not get onto the disk looks like any other session of its folder.
test('a session that nobody shared is copied into a repository of the team while the disk takes no note of it: there is no copy then, and nothing of it goes to the team later on', async (t) => {
  const { computer, collects, foundIn, onServer } = await lab(t)
  await collects()
  const box = await computer('devbox', 'ssh:devbox')
  const [notes, web, id, control] = [await box.folderFor('notes'), await box.repository('web'), crypto.randomUUID(), crypto.randomUUID()]
  await box.say(id, notes, 'zebrawords of mine')
  const note = path.join(box.home, '.orca-team-sessions', 'kept-here')
  await mkdir(note) // a folder where the file would be
  await assert.rejects(box.ask('own.copy', { sessionId: id, owner: '安', cwd: web }))
  await rm(note, { recursive: true })
  await box.say(control, web, 'otterwords of the team')
  await until(async () => (await onServer()).includes(control))
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await onServer(), await foundIn('zebrawords')], [[control], []])
})

test('a copy that stays here goes to the team when its owner shares it; deleted there again, it does not come back by itself (M1)', async (t) => {
  const { ann, computer, collects, onServer } = await lab(t)
  await collects()
  const box = await computer('devbox', 'ssh:devbox')
  const [notes, web, id] = [await box.folderFor('notes'), await box.repository('web'), crypto.randomUUID()]
  await box.say(id, notes, 'zebrawords of mine')
  const { sessionId: copy } = await box.ask('own.copy', { sessionId: id, owner: '安', cwd: web })
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await onServer(), [])

  const { sharedId } = await box.ask('share', { sessionId: copy, access: TEAM })
  assert.deepEqual(await onServer(), [copy])
  await ann.call('DELETE', `/api/sessions/${sharedId}`)
  await box.say(copy, web, 'zebrawords later')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await onServer(), [])
})

test('somebody who has the same system account after another person, and another team server, sees nothing of theirs from elsewhere (V3: notes about another server did not count)', async (t) => {
  const [first, second] = [await lab(t), await lab(t)]
  const before = await first.computer('shared-box', 'ssh:shared-box')
  const [cwd, old, own] = [await before.folderFor('notes'), crypto.randomUUID(), crypto.randomUUID()]
  await before.say(old, cwd, 'zebrawords of before')
  await before.stop()
  await sleep(50)

  const now = await second.computer('shared-box', 'ssh:shared-box', { home: before.home })
  await now.say(own, cwd, '我自己的')
  assert.deepEqual((await now.ask('sessions.list', { everyAgent: true })).sessions.map(({ id }) => id), [own])
  await assert.rejects(now.ask('own.items', { sessionId: old, limit: 9 }), /换人以前的，可能不是你的/)
  await now.stop() // it has its files in the home folder of the other one, which goes first
})
