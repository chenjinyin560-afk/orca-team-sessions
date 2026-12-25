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
  assert.deepEqual(await send('m5'), { repeated: true, queued: '1798083994647-05bc' }, 'sent again, as its author did not hear that, it has that name still, by which they are told what became of it (the first review of matrix-gaps, 6)')
  answer = { status: 'accepted', receipt: { delivery: 'admitted_submitted', chat: { operationId: '1798083994648-05bd' } } }
  assert.deepEqual(await send('m6'), { queued: null }, 'the agent has it already')
  for (const code of ['cut_off', 'operation_unknown']) {
    fails = Object.assign(new Error('it may have taken it'), { code })
    assert.equal(await send(`m3 ${code}`), 'unsure')
    did.length = 0
    assert.deepEqual([await send(`m3 ${code}`), did.length], ['unsure', 2], 'whoever sends it again wants it to go in where it is not to be seen')
  }
  fails = Object.assign(new Error('No agent'), { code: 'agent_unknown' })
  assert.equal(await send('m4'), 'failed')
})

// Orca takes words by the name of the chat alone, and to ask the server takes a moment.
test('小李 uses /clear in the chat while the server is asked about a message of 小王’s: it does not get into the new session, which nobody shared, and 小王 hears that it did not go', async (t) => {
  await homeFor(t)
  for (const sessionId of ['11111111-2222-4333-8444-555555555555', 'codex:x1']) {
    const did = []
    let isStill = true
    const link = { call: async () => { isStill = false } }
    const chats = { find: async () => (isStill ? { id: 'chat-1' } : null), say: async (_, words) => void did.push(words) }
    const inbox = new Inbox({ link, library: { sharedIdOf: () => 'shared', lastPlaceOf: () => undefined, running: async () => new Map() }, chats })
    await assert.rejects(inbox.take({ sessionId, text: '在吗', from: '小王', messageId: 'm1', mustClaim: true }, 'call-1'), { code: 'failed', message: /可能刚在那里开了新的会话。没有送/ })
    assert.deepEqual([isStill, did], [false, []], sessionId)
  }
})

test('a message of which nobody knows whether it went in is looked for in the session when it is sent again: where it is, it does not go in a second time; where it is not, it does', async (t) => {
  // Guards: the review of all functions, 会话 #5 (Enter was pressed, the screen could not be read after it, and 重试 typed it once more); and the fourth round of exploring (重试 sent nothing, and only told him to press 编辑).
  const folder = path.join(await homeFor(t), '.claude', 'projects', '-web')
  await mkdir(folder, { recursive: true })
  const sessionId = '11111111-2222-4333-8444-555555555555'
  const file = path.join(folder, `${sessionId}.jsonl`)
  const [text, words] = ['先跑\n "测试"', '【小林】先跑\n "测试"']
  const says = (at, content) => `${JSON.stringify({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content } })}\n`
  await writeFile(file, says(Date.now() - 60_000, words)) // the same, said a minute before
  let typed = 0
  const chats = {
    find: async () => ({ id: 'chat-1' }),
    say: async () => {
      typed++
      throw Object.assign(new Error('no answer'), { code: 'cut_off' })
    }
  }
  const inbox = new Inbox({ link: { call: async () => {} }, library: { sharedIdOf: () => 'shared', lastPlaceOf: () => undefined }, chats })
  const send = () => inbox.take({ sessionId, text, from: '小林', messageId: 'm1', mustClaim: true }, 'call-1').catch(({ code, message }) => `${code}: ${message}`)
  assert.match(await send(), /^unsure: .*不确定送到没有$/)
  const hasArrived = (messageId = 'm1') => inbox.hasArrived({ sessionId, text, from: '小林', messageId })
  assert.equal(await hasArrived(), false, 'the same words of a minute before are another message')
  // Neither its owner, who quotes it, nor the agent or a command that says it again: its author would read that words are in which are not.
  const others = [says(Date.now() + 5, `他说“${words}”，你怎么看`), says(Date.now() + 5, [{ type: 'tool_result', content: words }]), says(Date.now() + 5, words).replace('"type":"user"', '"type":"assistant"')]
  for (const [nth, other] of others.entries()) {
    await writeFile(file, other)
    assert.equal(await hasArrived(), false, other)
    assert.match(await send(), /^unsure: .*不确定送到没有$/, other)
    assert.equal(typed, nth + 2)
  }
  await writeFile(file, says(Date.now() - 60_000, words) + says(Date.now() + 5, words))
  assert.deepEqual([await hasArrived(), await hasArrived('m2'), typed], [true, false, 4], 'asked about, nothing is typed; and one of another name is not this one')
  assert.deepEqual([await send(), await send(), typed], [{ repeated: true }, { repeated: true }, 4])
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

test('a message that comes again with the time of its first try is looked for in the session, also by a program that knows nothing of that try', async (t) => {
  // Guards: the second round of exploring, 11b (its session was shared anew, and the words are sent from the notice).
  const folder = path.join(await homeFor(t), '.claude', 'projects', '-web')
  await mkdir(folder, { recursive: true })
  const sessionId = '11111111-2222-4333-8444-555555555555'
  const said = (words, ago) => `${JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - ago).toISOString(), message: { role: 'user', content: words } })}\n`
  await writeFile(path.join(folder, `${sessionId}.jsonl`), said('【小林】早就说过的', 3_600_000) + said('【小林】在吗', 60_000))
  const brought = []
  const inbox = new Inbox({ link: { call: async () => {} }, library: { sharedIdOf: () => 'shared', lastPlaceOf: () => undefined }, chats: { find: async () => ({ id: 'chat-1' }), say: async (_, words) => void brought.push(words) } })
  const take = (text, messageId, ago) => inbox.take({ sessionId, text, from: '小林', messageId, ...(ago !== undefined && { ago }) }, 'call-1')
  assert.deepEqual([await take('在吗', 'm1', 61_000), brought], [{ repeated: true }, []])
  assert.deepEqual([await take('早就说过的', 'm2', 61_000), brought.splice(0)], [undefined, ['【小林】早就说过的']], 'what stands there from before that first try is another one')
  assert.deepEqual([await take('在吗', 'm3'), brought], [undefined, ['【小林】在吗']], 'who sends the same words anew means it')
})
