/** What the program on a computer decides about a teammate's message before anything is typed. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { Inbox } from '../inbox.mjs'

test('a message for a session that is not shared is refused here, whatever let it through, and is not claimed', async () => {
  const asked = []
  const link = { call: async (...request) => void asked.push(request) }
  const library = { sharedIdOf: () => null, lastPlaceOf: () => undefined }
  const inbox = new Inbox({ link, library })
  const message = { sessionId: '11111111-2222-4333-8444-555555555555', text: '在吗', from: 'bob', messageId: 'm1', mustClaim: true }
  await assert.rejects(inbox.take(message, 'call-1'), /^Error: 这个会话没有共享$/)
  await assert.rejects(inbox.take(message, 'call-2'), /^Error: 这个会话没有共享$/, 'nor is it taken for one that was typed before')
  assert.deepEqual(asked, [], 'the server is not asked whether it may be typed')
})

/** A home folder with no session in it, for as long as a test takes. */
async function homeFor(t) {
  const home = await mkdtemp(path.join(tmpdir(), 'inbox-'))
  const before = process.env.HOME
  process.env.HOME = home
  t.after(async () => {
    process.env.HOME = before
    await rm(home, { recursive: true, force: true })
  })
  return home
}

test('a message to a session that nobody has open goes into the chat that Orca has it in, once the server lets it; without one it is said to be closed', async (t) => {
  await homeFor(t)
  const did = []
  const link = { call: async (_, where) => void did.push(where) }
  // The chat that had it last may be at another session by now: only what Orca says counts.
  const library = { sharedIdOf: () => 'shared', lastPlaceOf: () => ({ chat: 'chat-0', orca: '/no/such/orca' }) }
  let fails = null
  let answer // an older Orca does not say what became of it
  const chats = {
    find: async (sessionId) => (sessionId === 'in a chat' ? { id: 'chat-1' } : null),
    say: async ({ id }, words) => {
      did.push([id, words])
      if (fails) throw fails
      return answer
    }
  }
  const inbox = new Inbox({ link, library, chats })
  const send = (messageId, sessionId = 'in a chat') => inbox.take({ sessionId, text: '第一行\n第二行 $(calc)', from: '小林', messageId, mustClaim: true }, 'call-1').then((said) => said ?? 'said', ({ code }) => code)
  assert.equal(await send('m1'), 'said')
  assert.deepEqual(did.splice(0), ['/api/calls/call-1/claim', ['chat-1', '【小林】第一行\n第二行 $(calc)']], 'its lines as they are: no Enter is pressed in a chat')
  assert.deepEqual([await send('m1'), did.splice(0)], [{ repeated: true }, []])
  assert.deepEqual([await send('m2', 'in none'), did.splice(0)], ['closed', []], 'so that its owner’s Orca is asked to open it')
  answer = { status: 'accepted', receipt: { delivery: 'admitted_queued', chat: { operationId: '1798083994647-05bc' } } }
  assert.deepEqual(await send('m5'), { queued: '1798083994647-05bc' }, 'it waits there, under this name')
  answer = { status: 'accepted', receipt: { delivery: 'admitted_submitted', chat: { operationId: '1798083994648-05bd' } } }
  assert.deepEqual(await send('m6'), { queued: null }, 'the agent has it already')
  for (const code of ['cut_off', 'operation_unknown']) {
    fails = Object.assign(new Error('it may have taken it'), { code })
    assert.equal(await send(`m3 ${code}`), 'unsure')
  }
  fails = Object.assign(new Error('No agent'), { code: 'agent_unknown' })
  assert.equal(await send('m4'), 'failed')
})

test('a session that is open outside Orca gets nothing into the chat that had it before: a second agent would write into it', async (t) => {
  const claude = path.join(await homeFor(t), '.claude')
  const notes = path.join(claude, 'sessions')
  for (const folder of [path.join(claude, 'projects'), notes]) await mkdir(folder, { recursive: true })
  /** Claude notes down what started it; this process stands for it. */
  const runsIn = (entrypoint) => writeFile(path.join(notes, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 's', status: 'idle', entrypoint }))
  const did = []
  let whenClaimed = async () => {}
  const link = { call: async () => (did.push('claimed'), whenClaimed()) }
  const inbox = new Inbox({ link, library: { sharedIdOf: () => 'shared', lastPlaceOf: () => undefined }, chats: { find: async () => ({ id: 'chat-1' }), say: async ({ id }) => void did.push(id) } })
  let last = 0
  const send = () => inbox.take({ sessionId: 's', text: '在吗', from: '小林', messageId: `m${++last}`, mustClaim: true }, 'call-1').then(() => 'said', ({ code, message }) => `${code}: ${message}`)

  await runsIn('claude-vscode')
  assert.equal(await send(), 'not_in_orca: 这个会话正在 VS Code 里开着，不在 Orca 里，消息送不进去。它的主人在那边关掉它以后，再发')
  await runsIn('sdk-ts')
  assert.match(await send(), /^not_in_orca: 这个会话正在别的程序里开着/)
  assert.deepEqual(did, [], 'and the server hears at once that it did not get in')
  for (const entrypoint of ['cli', undefined]) {
    await runsIn(entrypoint)
    assert.match(await send(), /^(busy|not_in_orca): /, 'in a terminal that is not Orca’s')
  }
  assert.ok(!did.includes('chat-1'))
  await runsIn('orca')
  assert.equal(await send(), 'said')
  assert.equal(did.at(-1), 'chat-1')

  await rm(notes, { recursive: true })
  await mkdir(notes)
  whenClaimed = () => runsIn('claude-vscode')
  assert.match(await send(), /^not_in_orca: 这个会话刚刚在 Orca 外面打开了/)
  assert.equal(did.at(-1), 'claimed')
})
