/**
 * Something is said in a shared session just as that begins to go on in another file: its workspace is gone and it was moved for these
 * very words, or its owner has taken its chat back. The server goes by the new file at once, and all that is in it can take long to get
 * there. The words go in meanwhile, once, whoever says them.
 */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { newestFiles } from '../files.mjs'
import { ann, bob, cwd, fileOf, home, host, isUpload, lineOf, link, restartHost, say, SESSION, share, TEAM, texts, until } from './library-scene.mjs'

const PEOPLE = { 'its owner': () => ann, 'a colleague': () => bob }
const WORDS = '接着刚才的说'

/** ann's Orca has the session in a chat, and `has` says which one that is by now. Nothing of what a session says gets to the server before `goesOn` is called, or `work` is over: the program would wait for that for good. */
async function inChat(work) {
  const { sharedId } = await share({ ...TEAM, role: 'edit' })
  const orca = { sharedId, has: SESSION, heard: [], goesOn: () => {} }
  await restartHost(() => {}, { find: async (id) => (id === orca.has ? { id: 'chat-7' } : null), say: async (_, words) => void orca.heard.push(words) })
  const released = new Promise((resolve) => { orca.goesOn = resolve })
  const stop = new AbortController()
  await new Promise((resolve) => void ann.listen('/api/events', async ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type !== 'call') return
    const value = data.method === 'open' ? await orca.opens(data.params.sessionId) : null
    await ann.call('POST', `/api/calls/${data.callId}`, { value }).catch(() => {})
  }, stop.signal).catch(() => {}))
  link.before = (method, where) => (isUpload(method, where) ? released : undefined)
  try {
    await work(orca)
  } finally {
    orca.goesOn()
    link.after = () => {}
    stop.abort()
  }
}
const says = (person, sharedId) => person.call('POST', `/api/sessions/${sharedId}/messages`, { text: WORDS, messageId: 'm1', addsFolder: true })
const isNow = async (sharedId, id) => (await ann.call('GET', `/api/sessions/${sharedId}`)).sourceId === id
const nameOf = (person) => (person === ann ? '安' : '博')

/** They are in, once, though they are sent again; and once the rest gets through, what is said there next comes to everybody. */
async function areInOnce({ sharedId, heard, goesOn }, person, file) {
  assert.deepEqual(heard, [`【${nameOf(person)}】${WORDS}`])
  assert.deepEqual([await says(person, sharedId), heard.length], [{ repeated: true }, 1])
  goesOn()
  appendFileSync(file, lineOf('后来说的', path.basename(file, '.jsonl')))
  await until(async () => (await texts(bob, sharedId)).endsWith('后来说的'))
}

// Against: a workspace was deleted, and whoever said something in its session read “没送到：这个会话没有共享”, now and then.
for (const [who, personOf] of Object.entries(PEOPLE)) {
  test(`the workspace of a session is gone, and it is moved for what ${who} says in it: that goes in, before anything of the new file is on the server`, () => inChat(async (orca) => {
    const person = personOf()
    orca.has = null // Orca cannot go on with it in a folder that is gone
    orca.opens = async (sessionId) => {
      const { goesOnIn } = await host.moveTo(sessionId, cwd, 'web · main')
      orca.has = goesOnIn
      return { goesOnIn }
    }
    assert.equal((await says(person, orca.sharedId)).repeated, false)
    assert.ok(await isNow(orca.sharedId, orca.has))
    await areInOnce(orca, person, (await newestFiles([path.join(home, '.claude')])).find(({ id }) => id === orca.has).file)
  }))
}

/** ann has the session open in the chat, and takes it back to what was said first: Orca goes on with it in a file of its own. @returns {string} which session that is */
function takenBack(orca) {
  const next = crypto.randomUUID()
  writeFileSync(fileOf(next), lineOf('一，换个问法', next, { forkedFrom: { sessionId: SESSION, messageUuid: '一' } }))
  runs(next)
  orca.has = next
  host.hasAnother({ before: SESSION, now: next, chat: 'chat-7', isAtRest: true, hasWorked: true })
  return next
}
function runs(sessionId) {
  const file = path.join(home, '.claude', 'sessions', `${process.pid}.json`)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId, status: 'idle', entrypoint: 'orca' }))
}

for (const [who, personOf] of Object.entries(PEOPLE)) {
  for (const isToldLate of [false, true]) {
    test(`the chat of a session was just taken back, and ${who} says something: that goes in, before anything of the new file is on the server${isToldLate ? ', and also before this computer has heard that the server goes by it' : ''}`, () => inChat(async (orca) => {
      say('二')
      runs(SESSION)
      if (isToldLate) link.after = (method, where) => (method === 'POST' && where === '/api/sessions' ? sleep(1_500) : undefined)
      const next = takenBack(orca)
      await until(() => isNow(orca.sharedId, next))
      const person = personOf()
      assert.equal((await says(person, orca.sharedId)).repeated, false)
      link.after = () => {}
      await areInOnce(orca, person, fileOf(next))
      assert.ok(!(await texts(bob, orca.sharedId)).includes('二'), 'and what was taken back is nobody’s to read')
    }))
  }
}

test('nobody writes into one that is not shared, also not just as another one goes on in another file', () => inChat(async (orca) => {
  const mine = crypto.randomUUID()
  say('没有共享的', mine)
  const { goesOnIn } = await host.moveTo(mine, cwd, 'web · main')
  const asked = (sessionId) => host.answerHere('say', { sessionId, from: '博', text: WORDS, messageId: 'm2' }).then(() => 'in', ({ message }) => message)
  assert.deepEqual([await asked(mine), await asked(goesOnIn), orca.heard], ['这个会话没有共享', '这个会话没有共享', []])
  assert.equal(readFileSync(fileOf(mine), 'utf8').includes(WORDS), false)
}))
