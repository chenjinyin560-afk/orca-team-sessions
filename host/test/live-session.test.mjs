/**
 * A message into a session on Windows, where nothing but Orca says in which terminal that is, and nothing at all what is
 * in front there. Every way in which Orca's word can be wrong or old has a test: what is typed must never run in a shell.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { installOrca } from '../../test/windows-orca.mjs'
import { chatOf, say } from '../live-session.mjs'
import { DECISION } from '../not-delivered.mjs'

const SESSION = '11111111-2222-4333-8444-555555555555'
const { platform } = process
let root
let claudeDir
let orca
let claimed

before(() => Object.defineProperty(process, 'platform', { value: 'win32' }))
after(() => Object.defineProperty(process, 'platform', { value: platform }))

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'team-windows-'))
  claudeDir = path.join(root, '.claude')
  mkdirSync(path.join(claudeDir, 'sessions'), { recursive: true })
  orca = installOrca(root)
  // As the real one does, Claude writes into the session's file what it takes.
  const { terminal } = orca
  orca.terminal = (id, about = {}) => terminal(id, { file: path.join(claudeDir, 'projects', '-web', `${SESSION}.jsonl`), ...about })
  claimed = 0
  claude('idle')
  runsWith('bypassPermissions')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Claude Code's own note of what it is at; this very process stands in for it. An old one, which does not say its version, has nothing but Enter to send words with. */
const claude = (status, { pid = process.pid, version } = {}) => writeFileSync(path.join(claudeDir, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: SESSION, status, startedAt: 1, version }))
const NEW = { version: '2.1.358' }
/** Its owner typed something in each of these modes, one after the other. */
function runsWith(...modes) {
  const folder = path.join(claudeDir, 'projects', '-web')
  mkdirSync(folder, { recursive: true })
  writeFileSync(path.join(folder, `${SESSION}.jsonl`), modes.map((permissionMode) => `${JSON.stringify({ type: 'user', timestamp: '2026-12-23T01:00:05.000Z', permissionMode, message: { role: 'user', content: '改一下' } })}\n`).join(''))
}
const closeClaude = () => rmSync(path.join(claudeDir, 'sessions', `${process.pid}.json`))

const inTerminal = async () => ({ orca: orca.program, terminal: 't1' })
const send = (whereIs = inTerminal, claim = async () => void claimed++) => say([claudeDir], SESSION, { text: '先别跑\n; dir', from: '博' }, { claim, whereIs })
/** What the terminal had of it in the end. */
const t1 = () => {
  const { box, line, sent, ran } = orca.look().terminals.t1
  return { box, line, sent, ran }
}
const NOTHING = { box: '', line: '', sent: [], ran: [] }

test('a message gets to Claude in the terminal that Orca names, and nothing else stays there', async () => {
  runsWith('bypassPermissions')
  for (const [status, about] of [['idle', {}], ['idle', { suggestion: '跑一下测试' }], ['idle', { late: 2 }]]) {
    claude(status)
    orca.terminal('t1', about)
    await send()
    assert.deepEqual(t1(), { ...NOTHING, sent: ['【博】先别跑 ; dir'] }, JSON.stringify([status, about]))
  }
  assert.equal(claimed, 6, 'each is claimed before it is pasted, and once more right before Enter')
})

test('while Claude is at work and may ask its owner something, no message is typed; one that asks nobody takes it at once', async () => {
  claude('busy', NEW)
  runsWith()
  for (const mode of [null, 'default', 'acceptEdits', 'plan', 'auto']) {
    if (mode) runsWith(mode)
    orca.terminal('t1')
    await assert.rejects(send(), ({ code, message, toOwner }) => {
      assert.deepEqual([code, message.split('。')[1], toOwner.split('。')[1]], ['working', '等它停下来再发', '等它停下来再发，或者直接到它的终端里说'], String(mode))
      return true
    })
    assert.deepEqual([t1(), orca.look().asked], [NOTHING, []], 'not even looked at')
  }
  for (const mode of ['bypassPermissions', 'dontAsk']) {
    runsWith(mode)
    orca.terminal('t1')
    await send()
    assert.deepEqual(t1().sent, ['【博】先别跑 ; dir'], mode)
  }
  runsWith('bypassPermissions', 'default')
  await assert.rejects(send(), { code: 'working' }, 'what was typed last counts')
  claude('idle', NEW)
  await send()
})

// Guards: a colleague's words were in the box, and Enter got there four seconds later. The owner had emptied it meanwhile, a request for approval had come up, and that Enter was its “yes”: the command ran.
for (const [why, version, keys, words] of [
  ['its Claude is too old for the key', '2.1.286', '{}', /^主人的 Claude 版本太旧，话送不进他的终端，没有送。/], ['its Claude does not say which one it is', undefined, '{}', /^主人的 Claude 版本太旧/],
  ['its owner has changed what those keys do', '2.1.358', '{"bindings":[{"context":"Chat","bindings":{"ctrl+s":"chat:submit"}}]}', /^主人改过 Claude 的快捷键（Ctrl\+S 或者 Ctrl\+X），话送不进他的终端，没有送。/]
]) {
  test(`nothing but Enter would send words there, as ${why}: where Claude asks its owner before it does something, nothing is typed; where it does not, they go in while it rests`, async () => {
    writeFileSync(path.join(claudeDir, 'keybindings.json'), keys)
    for (const mode of [null, 'default', 'acceptEdits', 'plan', 'auto']) {
      runsWith(...(mode ? [mode] : []))
      for (const status of ['idle', 'busy']) {
        claude(status, { version })
        orca.terminal('t1')
        claimed = 0
        await assert.rejects(send(), ({ code, message, toOwner }) => {
          assert.deepEqual([code, words.test(message), /直接到终端里说也行$/.test(toOwner)], ['not_safe', true, true], `${mode} ${status}: ${message}`)
          return true
        })
        assert.deepEqual([t1(), orca.look().asked, claimed], [NOTHING, [], 0], 'not even looked at')
      }
    }
    for (const mode of ['bypassPermissions', 'dontAsk']) {
      runsWith(mode)
      claude('idle', { version })
      orca.terminal('t1')
      await send()
      assert.deepEqual(t1().sent, ['【博】先别跑 ; dir'], mode)
      // It can still ask which of two ways its owner wants, at any moment while it works, and Enter takes the first.
      claude('busy', { version })
      orca.terminal('t1')
      const { length } = orca.look().asked
      await assert.rejects(send(), { code: 'working' })
      assert.deepEqual([t1(), orca.look().asked.length], [NOTHING, length], mode)
    }
  })
}

test('in one of Orca’s chats no key is pressed: words go in there whichever Claude it is, and whatever its owner made of the keys', async () => {
  writeFileSync(path.join(claudeDir, 'keybindings.json'), '{"ctrl+x ctrl+s":null}')
  runsWith('default')
  writeFileSync(path.join(claudeDir, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: SESSION, status: 'idle', startedAt: 1, version: '2.1.200', entrypoint: 'orca' }))
  const said = []
  const chats = { find: async () => ({ id: 'chat-1' }), say: async (_, words) => void said.push(words) }
  await say([claudeDir], SESSION, { text: '先别跑', from: '博' }, { claim: async () => {}, chats, whereIs: inTerminal })
  assert.deepEqual(said, ['【博】先别跑'])
})

test('a box that Claude left on the screen when it crashed is not Claude: the shell under it runs nothing, and what stood there stays', async () => {
  orca.terminal('t1', { front: 'shell', line: 'git st' })
  await assert.rejects(send(), ({ code, message, toOwner }) => {
    assert.deepEqual([code, message], ['busy', '这个会话的终端里，前面开着的不是 Claude，话送不进去。等它的主人回到 Claude 再发'])
    assert.equal(toOwner, '这个会话的终端里，前面开着的不是 Claude，话送不进去。到 Orca 里打开那个终端，回到 Claude 再发')
    return true
  })
  assert.deepEqual(t1(), { ...NOTHING, line: 'git st' })
})

test('words that go away from the box without the key ever showing there prove nothing: Claude was left just then, and the shell after it runs nothing', async () => {
  for (const key of ['·', 'read']) {
    orca.terminal('t1', { suggestion: '跑一下测试', then: { [key]: { front: 'shell', suggestion: '', box: '' } } })
    await assert.rejects(send(), { code: 'busy' })
    assert.deepEqual(t1(), NOTHING, key)
  }
})

test('without a box on the screen, no key is typed: a shell, or a question of Claude’s that its owner has to answer', async () => {
  for (const about of [{ front: 'shell', frame: false }, { question: true }]) {
    orca.terminal('t1', about)
    await assert.rejects(send(), { code: 'busy', message: '这个会话现在收不了消息，稍后再发一次' })
    assert.deepEqual(t1(), NOTHING)
    assert.deepEqual(orca.look().asked.filter((what) => what.startsWith('terminal send')), [])
  }
})

test('what the owner is typing stays as it was, and gets nothing added', async () => {
  orca.terminal('t1', { box: '把 users 表' })
  await assert.rejects(send(), { code: 'busy', message: /输入框里有还没发出去的字/ })
  assert.deepEqual(t1(), { ...NOTHING, box: '把 users 表' })
})

test('2 号: while Claude waits for its owner nothing is sent, though Orca’s word on the session is from before; the server hears that this is for the owner to decide, by which it keeps the message, and once they have, the same one goes in', async () => {
  const isForOwner = { code: 'busy', message: DECISION.toColleague }
  orca.terminal('t1')
  claude('waiting')
  await assert.rejects(send(), isForOwner)
  assert.deepEqual(orca.look().asked, [], 'it is not even looked for')

  claude('idle')
  await assert.rejects(send(inTerminal, async () => claude('waiting')), isForOwner, 'the question comes up while the server is asked')
  assert.deepEqual(t1(), NOTHING)

  claude('idle')
  await send()
  assert.deepEqual(t1(), { ...NOTHING, sent: ['【博】先别跑 ; dir'] })
})

test('2 号: in a terminal, the words that wait have not become “同意”: a question that is open there gets no key, also when Claude has not noted yet that it asks', async () => {
  for (const status of ['waiting', 'idle']) {
    claude(status)
    orca.terminal('t1', { question: true })
    await assert.rejects(send(), { code: 'busy' })
    assert.equal(orca.look().terminals.t1.answered, 0, status)
    assert.deepEqual([t1(), orca.look().asked.filter((what) => what.startsWith('terminal send'))], [NOTHING, []], status)
  }
})

test('Claude was left while Orca was asked, and maybe opened again somewhere else: the message is not sent into what comes after it', async () => {
  const openElsewhere = () => claude('idle', { pid: process.ppid })
  for (const next of [() => {}, openElsewhere]) {
    orca.terminal('t1')
    claude('idle')
    await assert.rejects(send(inTerminal, async () => {
      closeClaude()
      next()
    }), { code: 'busy' })
    assert.deepEqual([t1(), orca.look().asked], [NOTHING, []])
  }
})

test('a session that Orca has nowhere, or in two places, gets nothing, and everyone reads what they can do', async () => {
  orca.terminal('t1')
  const words = async (place) => send(async () => ({ orca: orca.program, ...place })).then(() => 'sent', ({ code, message, toOwner }) => [code, message, toOwner])
  assert.deepEqual(await words({}), [
    'not_in_orca', '这个会话在它主人那里开着，但 Orca 没有说它在哪个终端里，话送不进去。可以接管，自己接着做',
    '这个会话开着，但 Orca 没有说它在哪个终端里，话送不进去。直接到那个终端里说就行。以后也想从这里说的话，到 Orca 设置的“智能体”里打开“智能体状态钩子”，再把这个会话关掉、重新打开'
  ])
  assert.deepEqual(await words({ isSeveral: true }), [
    'not_in_orca', '这个会话在它主人的 Orca 里开着不止一处，不知道该送到哪一处。等多余的关掉以后再发', '这个会话在 Orca 里开着不止一处，不知道该送到哪一处。先关掉多余的再发'
  ])
  assert.deepEqual(await words({ orca: undefined, terminal: 't1' }), [
    'not_in_orca', '那台电脑上没找到 Orca 自带的命令 orca.exe，话送不进去。可以接管，自己接着做', '没找到 Orca 自带的命令 orca.exe，话送不进去。重新安装 Orca，再发这条'
  ])
  await assert.rejects(send(() => Promise.reject(new Error('the workspaces cannot be listed'))), { code: 'failed', message: '那台电脑上的 Orca 没有接受这条消息，稍后再发一次', detail: 'the workspaces cannot be listed' })
  assert.deepEqual([t1(), orca.look().asked], [NOTHING, []])
})

test('the server is asked last, before the first key: when it says no, nothing was typed and nothing read', async () => {
  orca.terminal('t1')
  await assert.rejects(send(inTerminal, async () => {
    throw new Error('主人已经改成只能看')
  }), /主人已经改成只能看/)
  assert.deepEqual([t1(), orca.look().asked], [NOTHING, []])
})

test('a session in a chat of Orca’s gets the message as Orca takes it there, under the id that Orca gives for it; two are no answer', async () => {
  orca.chat(SESSION, 'chat-7')
  assert.equal(await chatOf({ orca: orca.program }, SESSION), 'chat-7')
  await send(async () => ({ orca: orca.program, chat: 'chat-7' }))
  assert.deepEqual(orca.look().said, [['orca_session_id:chat-7', '【博】先别跑\n; dir']])

  orca.chat(SESSION, 'chat-7', 'claude_8')
  const unclear = { code: 'failed', message: /没能问出这个会话现在在 Orca 的哪个聊天里/ }
  await assert.rejects(chatOf({ orca: orca.program }, SESSION), unclear)
  assert.equal(await chatOf({ orca: orca.program }, 'unknown'), null)
  await assert.rejects(chatOf({ orca: path.join(root, 'gone.exe') }, SESSION), unclear, 'Orca’s command is not where it was')
})
