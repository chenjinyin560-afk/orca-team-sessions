/**
 * A message is typed in several steps, and a terminal goes on between them: its owner types, Claude is left or asks
 * something. On Linux the system says what is in front there, on Windows nothing does; what must not happen is the same.
 */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { startClaude } from '../../test/stand-ins.mjs'
import { installOrca } from '../../test/windows-orca.mjs'
import { isBefore } from '../claude-versions.mjs'
import { Inbox } from '../inbox.mjs'
import { say } from '../live-session.mjs'
import { askOrca } from '../orca-command.mjs'
import { PUT_AWAY, PUT_BACK, putBackKeysOf, SEND_NOW, whyOnlyEnter } from '../send-key.mjs'
import { typeInto } from '../typing.mjs'

const SESSION = '11111111-2222-4333-8444-555555555555'
const { platform } = process
let root
let orca
let claude
/** The file in which Claude Code says what it is at, and what it says there while it is at this. */
let becomes

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'team-typing-'))
  mkdirSync(path.join(root, '.claude', 'sessions'), { recursive: true })
  orca = installOrca(root)
  // As the real one does, Claude writes into the session's file what it takes.
  const [terminal, file] = [orca.terminal, fileOfSession()]
  orca.terminal = (id, about = {}) => terminal(id, { file, ...about })
})
afterEach(() => {
  claude?.end()
  claude = null
  Object.defineProperty(process, 'platform', { value: platform })
  rmSync(root, { recursive: true, force: true })
})

/** Each opens the session in the terminal `t1`, and says how to ask Orca where that is, if the computer does not show it. */
const OPEN = {
  /** A process that says itself in which terminal it is. */
  Linux: async () => {
    claude = await startClaude({ root, home: root, sessionId: SESSION, env: { ORCA_CLI_COMMAND: orca.program, ORCA_TERMINAL_HANDLE: 't1' } })
    await claude.become('idle')
    const file = path.join(root, '.claude', 'sessions', `${claude.pid}.json`)
    const { version: _, ...note } = JSON.parse(readFileSync(file, 'utf8')) // an old one does not say it
    becomes = (status) => [file, JSON.stringify({ ...note, status })]
    writeFileSync(...becomes('idle'))
  },
  /** This very process stands in for Claude Code. */
  Windows: async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    becomes = (status) => [path.join(root, '.claude', 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: SESSION, status, startedAt: 1 })]
    writeFileSync(...becomes('idle'))
    return async () => ({ orca: orca.program, terminal: 't1' })
  }
}

const WORDS = '【博】先别跑; date'
const NOT_IN_FRONT = 'busy: 这个会话的终端里，前面开着的不是 Claude，话送不进去。等它的主人回到 Claude 再发'

/** Has 博 write into the session. @returns what he hears, what the terminal has of it in the end, and what Orca's command was started for */
async function send(whereIs) {
  const heard = await say([path.join(root, '.claude')], SESSION, { text: '先别跑; date', from: '博' }, { claim: async () => {}, whereIs }).then(() => 'sent', ({ code, message }) => `${code}: ${message}`)
  const { terminals, asked } = orca.look()
  const { box, line, sent, ran, answered } = terminals.t1
  return { heard, box, line, sent, ran, answered, steps: asked.map((what) => what.replace(/^terminal (\w+) --terminal t1 (--text )?/, '$1 ').replace(' --json', '').replace(/^send \x1b\[200~(.*)\x1b\[201~$/, 'paste $1')) }
}

test('on Linux, Claude is suspended while its screen is read: the shell that is in front then gets nothing', async () => {
  await OPEN.Linux()
  orca.terminal('t1', { then: { read: { front: 'shell', stops: claude.pid } } })
  const { heard, line, ran, steps } = await send()
  assert.deepEqual([heard, line, ran], [NOT_IN_FRONT, '', []])
  assert.deepEqual(steps, ['read --screen'])
  assert.deepEqual([(await send()).heard, orca.look().asked.length], [NOT_IN_FRONT, 1], 'the next one hears it without a look at the screen, which says nothing about that')
})

test('on Linux, no sign is tried where a shell came to the front meanwhile, though Claude’s box is still on the screen with its suggestion', async () => {
  await OPEN.Linux()
  orca.terminal('t1', { suggestion: '跑一下测试', then: { read: { front: 'shell', stops: claude.pid } } })
  const { heard, steps } = await send()
  assert.deepEqual([heard, steps], [NOT_IN_FRONT, ['read --screen', 'read --screen']])
})

/** How the words get in: they are looked at before Enter, and once more after it. */
const PASTED = [`paste ${WORDS}`, 'read --screen', 'read --screen', 'send --enter', 'read --screen']
/** What an empty box takes on each before the message: nothing where the system says that Claude is in front. */
const TRIED = { Linux: [], Windows: ['send ·', 'read --screen', 'send \x7f', 'read --screen'] }

for (const [system, open] of Object.entries(OPEN)) {
  const tried = TRIED[system]

  test(`on ${system}, words that a shell gets after the last look run nothing there: Enter only follows once they are seen in Claude’s box`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { then: { paste: { front: 'shell' } } })
    const { heard, line, sent, ran, steps } = await send(whereIs)
    assert.deepEqual([heard, line, sent, ran], [NOT_IN_FRONT, '', [], []], 'and they do not stay behind its prompt')
    assert.deepEqual(steps.slice(-5), [`paste ${WORDS}`, 'read --screen', 'read --screen', 'send \x15', 'read --screen'], 'the second look is the one right before Enter would come, the last whether they are gone')
  })

  test(`on ${system}, a request for approval that comes up under the words is not answered by them`, async () => {
    const whereIs = await open()
    for (const [status, why] of [['waiting', '正要送的时候，这个会话停下来等它的主人确认一步操作。这句话可能已经在他的输入框里，只是没发出去。重发之前，先请他看一眼'], ['idle', '话贴进去以后，没有在这个会话的输入框里原样看到，所以没有按回车：它的主人可能正好在打字。这句话可能还在他的输入框里，重发之前，先请他看一眼']]) {
      writeFileSync(...becomes('idle'))
      orca.terminal('t1', { then: { pasted: { question: true, writes: becomes(status) } } })
      const { heard, box, sent, answered, steps } = await send(whereIs)
      assert.deepEqual([heard, box, sent, answered], [`unsure: ${why}`, WORDS, [], 0])
      assert.ok(!steps.some((step) => step.includes('--enter') || step.includes('\x15')), 'the question gets no key at all')
    }
  })

  test(`on ${system}, the request comes up between the look at the words and Enter: Claude says so itself, and is asked last`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { then: { pasted: { then: { read: { question: true, writes: becomes('waiting') } } } } })
    const { heard, sent, answered } = await send(whereIs)
    assert.deepEqual([heard.split(':')[0], sent, answered], ['unsure', [], 0])
  })

  test(`on ${system}, when Claude begins to work under the words, they are taken back: it may ask its owner something at any moment`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { then: { pasted: { writes: becomes('busy') } } })
    const { heard, box, sent, steps } = await send(whereIs)
    assert.deepEqual([heard.split(':')[0], box, sent, steps.at(-2)], ['working', '', [], 'send \x15'])
  })

  test(`on ${system}, words that its owner types into the pasted ones are not sent with them`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { then: { pasted: { box: `${WORDS}把 users 表` } } })
    const { heard, box, sent } = await send(whereIs)
    assert.deepEqual([heard.split('，')[0], box, sent], ['unsure: 话贴进去以后', `${WORDS}把 users 表`, []])
  })

  test(`on ${system}, an Enter that Claude takes for a part of the paste is pressed once more, and not for ever`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { swallows: 1 })
    assert.deepEqual((({ heard, box, sent }) => [heard, box, sent])(await send(whereIs)), ['sent', '', [WORDS]])
    orca.terminal('t1', { swallows: 9 })
    const { heard, sent } = await send(whereIs)
    assert.deepEqual([heard, sent], ['unsure: 话贴进了这个会话的输入框，按了回车却没有发出去，还留在里面。重发之前，先请它的主人看一眼', []])
  })

  test(`on ${system}, long words that Claude shows as one sign are sent all the same`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { isFolded: true })
    assert.deepEqual((({ heard, sent }) => [heard, sent])(await send(whereIs)), ['sent', [WORDS]])
  })

  test(`on ${system}, whoever is typing is not disturbed: words that change are left alone, without a key`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { box: '把 users', then: { read: { box: '把 users 表' } } })
    const place = { orca: orca.program, terminal: 't1' }
    await assert.rejects(typeInto(place, WORDS, { isInFront: system === 'Linux', patience: 0, requireReady: async () => {}, requireWanted: async () => {} }), { code: 'busy', message: '这个会话的输入框刚刚还在变，它的主人可能正在打字。过一会儿再发' })
    const { terminals: { t1: { box, sent } }, asked } = orca.look()
    assert.deepEqual([box, sent, asked.filter((step) => !step.includes(' read '))], ['把 users 表', [], []])

    orca.terminal('t1', { box: '把 users', then: { read: { box: '把 users 表', then: { read: { then: { read: { box: '' } } } } } } })
    assert.deepEqual((({ heard, sent: said }) => [heard, said])(await send(whereIs)), ['sent', [WORDS]], 'once their box is empty, it is their turn')
  })

  test(`on ${system}, words that stand there half-written stay as they are, wherever the cursor is, in vim mode too`, async () => {
    const whereIs = await open()
    for (const about of [{}, { behind: 4 }, { isVimNormal: true }]) {
      orca.terminal('t1', { box: '把 users 表', ...about })
      const { heard, box, sent } = await send(whereIs)
      assert.deepEqual([heard.split(':')[0], box, sent], ['busy', '把 users 表', []], JSON.stringify(about))
    }
  })

  test(`on ${system}, a letter that its owner types right after the sign is not taken for the sign`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { suggestion: '跑一下测试', then: { '·': { box: '·把' } } })
    const { heard, box, sent, steps } = await send(whereIs)
    assert.deepEqual([box, sent, steps.filter((step) => step.includes('\x7f'))], ['·把', [], []])
    assert.equal(heard, 'busy: 没能确认这个会话的输入框空着，话没有送：它的主人可能正在打字，前面开着的也可能不是 Claude。过一会儿再发')
  })

  test(`on ${system}, the message goes only into an empty box: not after words that its owner typed once the sign was gone, nor after a sign that stays`, async () => {
    const whereIs = await open()
    for (const [about, left] of [[{ then: { '\x7f': { box: '把 users 表' } } }, '把 users 表'], [{ isStuck: true }, '·']]) {
      orca.terminal('t1', { suggestion: '跑一下测试', ...about })
      const { heard, box, sent } = await send(whereIs)
      assert.deepEqual([heard.split(':')[0], box, sent], ['busy', left, []])
    }
  })

  test(`on ${system}, a suggestion that is there again after the sign makes room for the message`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { suggestion: '跑一下测试' })
    const { heard, sent, steps } = await send(whereIs)
    assert.deepEqual([heard, sent], ['sent', ['【博】先别跑; date']])
    assert.deepEqual(steps, ['read --screen', 'read --screen', 'send ·', 'read --screen', 'send \x7f', 'read --screen', ...PASTED])
  })

  test(`on ${system}, an empty box ${tried.length > 0 ? 'is tried with a sign before it' : 'needs no sign to'} take the message`, async () => {
    const whereIs = await open()
    orca.terminal('t1')
    const { heard, sent, steps } = await send(whereIs)
    assert.deepEqual([heard, sent, steps], ['sent', ['【博】先别跑; date'], ['read --screen', ...tried, ...PASTED]])
  })
}

// ----- a key that sends the words and answers no question -----

const fileNamed = () => path.join(root, '.claude', 'projects', '-web', `${SESSION}.jsonl`)
/** The file of the session, in which Claude writes down what it takes, and that its owner said something in it before. */
function fileOfSession() {
  const file = fileNamed()
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, ASKS_NOBODY + said('先跑测试', Date.now() - 60_000))
  return file
}
/** Where Claude does not take the key, words are typed only for one that asks its owner nothing before it runs something. */
const ASKS_NOBODY = `${JSON.stringify({ type: 'user', timestamp: '2100-01-01T00:00:00.000Z', permissionMode: 'bypassPermissions', message: { role: 'user', content: '改一下' } })}\n`
/** For what is written down in the course of a test, but put together before it. */
const LATER = Date.now() + 3_600_000
const said = (content, at = Date.now()) => `${JSON.stringify({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content } })}\n`

/** Claude Code in this version rests in `t1`. @param {'Linux' | 'Windows'} system */
async function openVersion(version, system = 'Linux') {
  const whereIs = await OPEN[system]()
  const [file, note] = becomes('idle')
  const about = { ...JSON.parse(note), version }
  becomes = (status) => [file, JSON.stringify({ ...about, status })]
  writeFileSync(...becomes('idle'))
  return whereIs
}
/** The words with the key that sends them, and with what puts away what stands in the box. */
const ALL_AT_ONCE = `send ${PUT_AWAY}\x1b[200~${WORDS}\x1b[201~${SEND_NOW}`

// Guards: the second round of exploring. A colleague's words stood in the box for a second before Enter came; what the owner typed then was sent with them, as theirs, or cut off in the middle.
test('2 号: what the owner is typing right then is neither sent with a colleague’s words nor gone: words and key go to a Claude that rests in one piece, and what stands there is put away before them', async () => {
  await openVersion('2.1.358')
  const file = fileOfSession()
  for (const typed of ['我自己要说的话', '']) {
    const from = orca.look().asked.length
    orca.terminal('t1', { file, then: { read: { box: typed } } }) // after the last look
    const { heard, box, sent, steps } = await send()
    assert.deepEqual([heard, box, sent, steps.slice(from)], ['sent', typed, [WORDS], ['read --screen', ALL_AT_ONCE, 'read --screen']])
  }
})

// Guards: 40 tries with the real Claude 2.1.358 for Windows. The sign that was tried there first took a letter of its owner's once, stood between their letters several times, and the message never went in.
for (const system of /** @type {const} */ (['Linux', 'Windows'])) {
  test(`2 号: on ${system}, no key is tried before the one piece: whatever stands there, half of what the owner wants to say or a suggestion, is there again afterwards`, async () => {
    const whereIs = await openVersion('2.1.358', system)
    const file = fileOfSession()
    for (const about of [{}, { box: '把 users 表' }, { box: '把 users 表', behind: 4 }, { suggestion: '跑一下测试' }, { box: '看 [Pasted text #4 +20 lines]' }]) {
      const [from, began] = [orca.look().asked.length, Date.now()]
      orca.terminal('t1', { file, ...about })
      const { heard, box, sent, steps } = await send(whereIs)
      assert.deepEqual([heard, box, sent, steps.slice(from).filter((step) => step !== 'read --screen')], ['sent', about.box ?? '', [WORDS], [ALL_AT_ONCE]], JSON.stringify(about))
      assert.equal(Date.now() - began >= 3_000, Object.keys(about).length > 0, 'an empty box has it at once, and anything else has to stand for three seconds')
    }
  })
}

test('what has stood in the box for longer than that, as Orca says of its terminal, is not waited for, and Orca itself is asked, not its command; what came up a moment ago is waited for', async () => {
  await openVersion('2.1.358')
  const file = fileOfSession()
  /** Orca itself, which does here what its command does. */
  const itself = (quiet, asked) => async (method, { screen, text, enter }) => {
    asked.push(method)
    if (method === 'terminal.show') return { terminal: { lastOutputAt: Date.now() - quiet } }
    const words = screen ? ['read', '--terminal', 't1', '--screen'] : ['send', '--terminal', 't1', ...(enter ? ['--enter'] : ['--text', text])]
    const { result } = JSON.parse(await askOrca({ orca: orca.program }, ['terminal', ...words, '--json']))
    return screen ? result : { send: { accepted: true } }
  }
  for (const [quiet, waits] of /** @type {const} */ ([[60_000, false], [100, true]])) {
    orca.terminal('t1', { file, suggestion: '跑一下测试' })
    const [asked, began] = [[], Date.now()]
    await say([path.join(root, '.claude')], SESSION, { text: '先别跑; date', from: '博' }, { claim: async () => {}, itself: itself(quiet, asked) })
    assert.deepEqual([Date.now() - began >= 2_500, orca.look().terminals.t1.sent, asked.slice(0, 2)], [waits, [WORDS], ['terminal.read', 'terminal.show']])
    assert.ok(asked.includes('terminal.send'))
  }
})

test('2 号: whoever is typing is waited for until they have paused for three seconds, or for one where they have sent it or taken it back; who does not pause is left alone', async () => {
  await openVersion('2.1.358')
  const file = fileOfSession()
  for (const [last, least, most] of [['把 users 表', 4_400, 12_000], ['', 2_400, 6_000]]) {
    orca.terminal('t1', { file, box: '把', then: { read: { box: '把 users', then: { read: { then: { read: { box: last } } } } } } })
    const [from, began] = [orca.look().asked.length, Date.now()]
    const { heard, box, sent, steps } = await send()
    assert.deepEqual([heard, box, sent, steps.slice(from).filter((step) => step !== 'read --screen')], ['sent', last, [WORDS], [ALL_AT_ONCE]])
    const took = Date.now() - began
    assert.ok(took >= least && took < most, `${took} ms`)
  }
})

test('2 号: the owner typed on in the very moment, and Claude keeps what it had put away for ours: it is brought back for them, in front of what they typed since', async () => {
  // Guards: 40 tries with the real Claude 2.1.358 at work: twice the first letters were not in the box any more, and came out with the next message.
  await openVersion('2.1.358')
  const file = fileOfSession()
  for (const [since, whole] of [['ase check', 'please check'], ['', 'ple']]) {
    const from = orca.look().asked.length
    orca.terminal('t1', { file, then: { pasted: { box: since, away: 'ple' } } })
    const { heard, box, sent, steps } = await send()
    assert.deepEqual([heard, box, orca.look().terminals.t1.away, sent, steps.slice(from).filter((step) => step !== 'read --screen')], ['sent', whole, '', [WORDS], [ALL_AT_ONCE, `send ${PUT_BACK}`]])
  }
  mkdirSync(path.join(root, 'keys'))
  assert.equal(await putBackKeysOf({ home: path.join(root, 'keys') }), PUT_BACK)
  writeFileSync(path.join(root, 'keys', 'keybindings.json'), '{"bindings":[{"context":"Chat","bindings":{"ctrl+u":"chat:undo"}}]}')
  assert.equal(await putBackKeysOf({ home: path.join(root, 'keys') }), null)
})

test('2 号: where that cannot be done without a doubt, no key is pressed for it, and the owner is told, once', async (t) => {
  await openVersion('2.1.358')
  const [take, since] = [inboxAt(t), 'ase check the export job again, it fails at step 3']
  orca.terminal('t1', { file: fileOfSession(), then: { pasted: { box: since, away: 'ple' } } })
  assert.deepEqual(await take('m1'), { kept: true })
  const { terminals: { t1: { box, away, sent } }, asked } = orca.look()
  assert.deepEqual([box, away, sent, asked.filter((step) => !step.includes(' read ')).length], [since, 'ple', [WORDS], 1])
  assert.deepEqual(await take('m1'), { repeated: true })
})

test('2 号: a shell that gets the one piece, as Claude was left right then, runs nothing, and the words do not stay behind its prompt', async () => {
  await openVersion('2.1.358')
  // Claude's box is on the screen still when it crashed; behind the prompt stands what bash shows of keys that it does not know, too.
  orca.terminal('t1', { file: fileOfSession(), then: { paste: { front: 'shell', stops: claude.pid }, pasted: { line: `${WORDS}0;5u5;5u` } } })
  const { heard, line, ran } = await send()
  assert.deepEqual([heard, line, ran], [NOT_IN_FRONT, '', []])
  claude.end()
  await openVersion('2.1.358')
  orca.terminal('t1', { file: fileOfSession(), then: { paste: { front: 'shell', stops: claude.pid }, pasted: { line: '' } } })
  assert.match((await send()).heard, /^unsure: 话已经交给 Claude 了，会话里还没有看到它/, 'nobody says that they are in, though they are not in that box')
})

test('2 号: what cannot be put away without a doubt gets no key at all, and it is said why: the owner has put a draft away themselves, or one long paste is all that stands there', async () => {
  await openVersion('2.1.358')
  const file = fileOfSession()
  const [AWAY, THERE] = ['busy: 这个会话的主人收起过一份草稿，还没放回来，现在送会和它搅在一起，所以没有送。等它的主人处理完再发', 'busy: 这个会话的输入框里有还没发出去的字，等它的主人处理完再发']
  for (const [about, why] of [[{ away: '以前收起的' }, AWAY], [{ box: '把 users 表', away: '以前收起的' }, AWAY], [{ box: '[Pasted text #4]' }, THERE]]) {
    const from = orca.look().asked.length
    orca.terminal('t1', { file, ...about })
    const { heard, box, sent, steps } = await send()
    const { away } = orca.look().terminals.t1
    assert.deepEqual([heard, box, away ?? '', sent], [why, about.box ?? '', about.away ?? '', []], JSON.stringify(about))
    assert.ok(steps.slice(from).every((step) => step === 'read --screen'), JSON.stringify(steps.slice(from)))
  }
})

/** What a computer does with a message, with all that it remembers of the ones before. */
function inboxAt(t, whereIs) {
  const { HOME } = process.env
  process.env.HOME = root
  t.after(() => { process.env.HOME = HOME })
  const inbox = new Inbox({ link: { call: async () => {} }, library: { sharedIdOf: () => 'shared', lastPlaceOf: () => undefined }, whereIs })
  const take = (messageId) => inbox.take({ sessionId: SESSION, text: '先别跑; date', from: '博', messageId, mustClaim: true }, 'call-1').catch(({ code, message }) => `${code}: ${message}`)
  return Object.assign(take, { hasArrived: (messageId) => inbox.hasArrived({ sessionId: SESSION, messageId }) })
}

const LOST = 'lost: Claude 没有收到这句话，多半是它正好停下来问主人'
const NOT_KNOWN = 'unsure: 话已经交给 Claude 了，会话里还没有看到它，不确定送到没有'

// Guards: the review of 85c5c047, 2 (the key had been pressed, and with 重试 the agent heard the words twice).
test('2 号: a question that comes up right then gets nothing: it is not answered, and nobody says that the words are in; sent again they are looked for first, and go in once', async (t) => {
  await openVersion('2.1.333')
  const take = inboxAt(t)
  orca.terminal('t1', { file: fileOfSession(), then: { read: { question: true, then: { read: { then: { read: { question: false } } } } } } })
  assert.equal(await take('m1'), LOST)
  const { sent, answered } = orca.look().terminals.t1
  assert.deepEqual([sent, answered], [[], 0])
  assert.deepEqual([await take('m1'), await take('m1'), orca.look().terminals.t1.sent], [undefined, { repeated: true }, [WORDS]])
})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** Its terminal is different from now on. An `orca` command that runs right then writes down what it knew before: then it is said once more. */
async function now(about) {
  for (;;) {
    try {
      orca.becomes('t1', about)
      await sleep(150)
      const { t1 } = orca.look().terminals
      if (Object.entries(about).every(([name, value]) => t1[name] === value)) return
    } catch { /* it was being written */ }
  }
}
async function until(is) {
  for (;;) {
    try {
      if (await is()) return
    } catch { /* it was being written */ }
    await sleep(20)
  }
}
/**
 * The owner has told Claude something, and while a colleague's words are on their way for `takes` ms, a request for approval comes up. It is there when they come, takes nothing, and they
 * are gone. After `holds` ms the owner is through with it; Claude works for `works` ms, and rests.
 */
async function meetsRequest({ takes, holds, works = 800 }) {
  await until(() => orca.look().isOnTheWay)
  writeFileSync(...becomes('busy'))
  await sleep(200)
  await now({ question: true })
  writeFileSync(...becomes('waiting'))
  await sleep(takes + holds - 350)
  await now({ question: false })
  writeFileSync(...becomes('busy'))
  await sleep(works)
  writeFileSync(...becomes('idle'))
}

// Guards: the fourth round of exploring, with the real Claude 2.1.358 in the real Orca: 17 times 小王 read “已送进会话”, for as long as he looked, and the words were nowhere. The owner was through with the request within seven seconds.
for (const [takes, holds] of [[1_000, 2_000], [1_500, 5_500], [1_000, 9_000]]) {
  test(`2 号: words that are ${takes / 1_000} s on their way meet a request for approval that its owner is through with after ${holds / 1_000} s: they are never told to be in, and sent once more they go in, once`, async (t) => {
    await openVersion('2.1.358')
    const take = inboxAt(t)
    orca.terminal('t1', { file: fileOfSession(), takes })
    const [heard] = await Promise.all([take('m1'), meetsRequest({ takes, holds })])
    const { sent, answered } = orca.look().terminals.t1
    assert.deepEqual([heard, sent, answered], [LOST, [], 0])
    assert.deepEqual([await take('m1'), await take('m1'), orca.look().terminals.t1.sent], [undefined, { repeated: true }, [WORDS]])
  })
}

test('2 号: Claude is still at work when they should be there: nobody knows, and once it rests it comes out by itself that they are not in; nothing is typed for that', async (t) => {
  await openVersion('2.1.358')
  const take = inboxAt(t)
  orca.terminal('t1', { file: fileOfSession(), takes: 1_000 })
  const goesOn = meetsRequest({ takes: 1_000, holds: 1_000, works: 20_000 })
  assert.equal(await take('m1'), NOT_KNOWN)
  assert.equal(await take.hasArrived('m1'), false, 'it can still take them, as far as anybody sees')
  await goesOn
  const { asked } = orca.look()
  assert.equal((await take.hasArrived('m1')).lost.toColleague, 'Claude 没有收到这句话，多半是它正好停下来问主人')
  const since = orca.look().asked.slice(asked.length)
  assert.ok(since.every((step) => step.includes(' read ')), JSON.stringify(since))
  // One that got in after all is not sent again.
  orca.terminal('t1', { file: '', takes: 1_000 })
  const second = meetsRequest({ takes: 1_000, holds: 1_000, works: 17_000 })
  assert.equal(await take('m2'), NOT_KNOWN)
  appendFileSync(fileNamed(), said(WORDS))
  await second
  assert.deepEqual([await take.hasArrived('m2'), await take('m2'), orca.look().terminals.t1.sent], [true, { repeated: true }, []])
})

test('2 号: a computer that is very busy writes them down late: they are told to be in all the same, and no sooner', async () => {
  await openVersion('2.1.358')
  for (const late of [1_500, 7_000]) {
    fileOfSession()
    orca.terminal('t1', { file: '', then: { pasted: { writes: becomes('busy') } } })
    const [began, from] = [Date.now(), orca.look().terminals.t1.sent.length]
    const [{ heard }] = await Promise.all([send(), until(() => orca.look().terminals.t1.sent.length > from).then(() => sleep(late)).then(() => {
      appendFileSync(fileNamed(), said(WORDS))
      writeFileSync(...becomes('idle'))
    })])
    const took = Date.now() - began
    assert.ok(heard === 'sent' && took >= late && took < late + 3_000, `${heard} ${took}`)
  }
})

test('2 号: only where the session has no file yet, words that are not in the box any more are in, as after Enter', async () => {
  await openVersion('2.1.358')
  rmSync(path.join(root, '.claude', 'projects'), { recursive: true })
  orca.terminal('t1', { file: '' }) // which writes nothing down
  assert.deepEqual((({ heard, sent }) => [heard, sent])(await send()), ['sent', [WORDS]])
  fileOfSession()
  assert.equal((await send()).heard, LOST, 'a file that does not have them says that they are not in')
})

test('2 号: a command of the owner’s own that has a page of its own, as /model, is sent once that is there', async () => {
  await openVersion('2.1.358')
  orca.terminal('t1', { file: fileOfSession(), then: { pasted: { question: true } } })
  const began = Date.now()
  assert.deepEqual(await say([path.join(root, '.claude')], SESSION, { text: '/model', from: '', own: true }, { claim: async () => {} }), { isJoined: false })
  assert.ok(Date.now() - began < 10_000 && orca.look().terminals.t1.answered === 0)
})

// Guards: the same review, 3.
test('2 号: a long text that the owner pastes the moment after is not sent off for them', async () => {
  await openVersion('2.1.358')
  const file = fileOfSession()
  orca.terminal('t1', { file: '', then: { pasted: { box: '主人自己贴的一大段', isFolded: true, sign: 9, then: { read: { writes: [file, ASKS_NOBODY + said('先跑测试') + said(WORDS, LATER)] } } } } })
  const { heard, box, sent } = await send()
  assert.deepEqual([heard, box, sent], ['sent', '主人自己贴的一大段', [WORDS]])
})

// Guards: the review of fix/no-dot, 1: the file cannot tell, as it cannot be read, and what stands there is a paste.
test('2 号: a long text of the owner’s that stands there after ours is not taken for ours where nothing says that ours are in: it is not sent, and not taken out', async () => {
  await openVersion('2.1.358')
  orca.terminal('t1', { file: '', then: { pasted: { box: '主人自己贴的一大段', isFolded: true, sign: 9 } } })
  fileOfSession()
  const { heard, box, steps } = await send()
  assert.match(heard, /^unsure: 话已经交给 Claude 了，会话里还没有看到它/)
  assert.deepEqual([box, steps.filter((step) => step.startsWith('send'))], ['主人自己贴的一大段', [ALL_AT_ONCE]])
})

test('2 号: the owner puts their words away while they are waited for: that is seen', async () => {
  // Guards: the same review, 2.
  await openVersion('2.1.358')
  orca.terminal('t1', { file: fileOfSession(), box: '把 users', then: { read: { box: '', away: '把 users' } } })
  const { heard, box, sent, steps } = await send()
  assert.match(heard, /^busy: 这个会话的主人收起过一份草稿/)
  assert.deepEqual([box, orca.look().terminals.t1.away, sent, steps.filter((step) => step.startsWith('send'))], ['', '把 users', [], []])
})

test('2 号: where Claude does not take the key, it comes once more, and nothing else does', async () => {
  await openVersion('2.1.358')
  orca.terminal('t1', { file: fileOfSession(), swallows: 1 })
  const { heard, sent, steps } = await send()
  assert.deepEqual([heard, sent, steps.filter((step) => step.startsWith('send'))], ['sent', [WORDS], [ALL_AT_ONCE, `send ${SEND_NOW}`]])
})

// The owner's own words get between a colleague's as easily while Claude is at work, and most are started so that it asks nobody and takes words meanwhile.
test('2 号: a Claude that is at work and asks nobody gets words and key in one piece as well', async () => {
  await openVersion('2.1.358')
  const file = fileOfSession()
  appendFileSync(file, said('先跑测试', Date.now() + 60_000).replace('{', '{"permissionMode":"bypassPermissions",'))
  writeFileSync(...becomes('busy'))
  orca.terminal('t1', { file, then: { read: { box: '我自己要说的话' } } })
  const { heard, box, sent, steps } = await send()
  assert.deepEqual([heard, box, sent, steps], ['sent', '我自己要说的话', [WORDS], ['read --screen', ALL_AT_ONCE, 'read --screen']])
})

// ----- where only Enter does it: what the owner types can get to the words, and that is said as it is -----

for (const [system, open] of Object.entries(OPEN)) {
  test(`on ${system}, the owner types behind the words and sends all of it: they are in, as one message with that, and are not put in again`, async (t) => {
    const whereIs = await open()
    const [file, take] = [fileOfSession(), inboxAt(t, whereIs)]
    const both = `${WORDS}我自己要说的话`
    orca.terminal('t1', { file, then: { pasted: { box: both, then: { read: { box: '', writes: [file, ASKS_NOBODY + said('先跑测试') + said(both, LATER)] } } } } })
    assert.deepEqual(await take('m1'), { joined: true })
    const { asked } = orca.look()
    assert.deepEqual([await take('m1'), orca.look().asked.length], [{ repeated: true, joined: true }, asked.length], 'sent once more, it is known to be there')

    // Its owner takes longer: nobody knows by then, and finds it in the session when it is sent again.
    orca.terminal('t1', { file, then: { pasted: { box: both } } })
    assert.match(await take('m2'), /^unsure: 话贴进去以后/)
    orca.becomes('t1', { box: '' })
    writeFileSync(file, ASKS_NOBODY + said('先跑测试') + said(both, Date.now() + 5))
    assert.deepEqual([await take('m2'), await take('m2')], [{ repeated: true, joined: true }, { repeated: true, joined: true }])

    // They delete all of it: it is nowhere, and goes in when it is sent again.
    writeFileSync(file, ASKS_NOBODY + said('先跑测试'))
    orca.terminal('t1', { file, then: { pasted: { box: both } } })
    assert.match(await take('m3'), /^unsure: 话贴进去以后/)
    assert.match(await take('m3'), /^busy: 这个会话的输入框里有还没发出去的字/, 'not beside what stands there')
    orca.becomes('t1', { box: '' })
    assert.equal(await take('m3'), undefined)
    assert.deepEqual(orca.look().terminals.t1.sent, [WORDS])
  })
}

test('only Enter is left where that key may do something else: where its person has changed it, and in a version that nobody tried', async () => {
  const home = path.join(root, '.claude')
  const keyWith = (bindings, version = '2.1.358') => {
    writeFileSync(path.join(home, 'keybindings.json'), bindings)
    return whyOnlyEnter({ version, home })
  }
  assert.equal(await whyOnlyEnter({ version: '2.1.358', home }), '', 'nobody has changed any')
  assert.equal(await keyWith('{"bindings":[{"context":"Chat","bindings":{"ctrl+g":"chat:externalEditor"}}]}'), '')
  for (const changed of ['{"ctrl+x ctrl+s":"chat:stash"}', '{"ctrl+x ctrl+s":null}', '{"Ctrl + X":"chat:clearInput"}', '{"ctrl+s":"chat:submit"}', '{"meta+enter":"chat:sendNow"}']) assert.equal(await keyWith(changed), 'changed', changed)
  rmSync(path.join(home, 'keybindings.json'))
  for (const version of ['2.1.200', '', undefined]) assert.equal(await whyOnlyEnter({ version, home }), 'old', String(version))
})

test('versions are compared by their numbers, and one that nobody knows is not an old one', () => {
  assert.deepEqual(['2.1.338', '2.1.339', '2.1.1000', '2.0.999', '1.9.9', '3.0.0', '2.1.339-beta.1', '', undefined, 'x'].map((one) => isBefore(one, '2.1.339')), [true, false, false, true, true, false, false, false, false, false])
})

// ----- whether the words may still go in is asked once more, right before Enter -----

/** The same with a server that is asked: `claim` gets what is said to it, and how far the words are by then. @param {(said: object, terminal: object) => void} claim throws where they are not to go in */
async function sendAsking(whereIs, claim) {
  const claims = []
  const ask = async (said) => {
    const { terminals, asked } = orca.look()
    claims.push([said, terminals.t1.box !== '', asked.some((what) => what.includes('--enter'))])
    await claim(said, terminals.t1)
  }
  const heard = await say([path.join(root, '.claude')], SESSION, { text: '先别跑; date', from: '博' }, { claim: ask, whereIs }).then(() => 'sent', ({ code, message }) => `${code}: ${message}`)
  const { box, sent, answered } = orca.look().terminals.t1
  return { heard, box, sent, answered, claims }
}
const revoked = () => { throw Object.assign(new Error('主人已经改成只能看，这条没有送进去'), { code: 'forbidden' }) }

for (const [system, open] of Object.entries(OPEN)) {
  // Guards c11c7888: between the server's yes and Enter lay everything that is looked at in a terminal, which takes seconds; whoever had lost the right meanwhile was heard all the same.
  test(`on ${system}, the server is asked before the words are typed, and again when they stand there and Enter has not come`, async () => {
    const whereIs = await open()
    orca.terminal('t1')
    const { heard, sent, claims } = await sendAsking(whereIs, () => {})
    assert.deepEqual([heard, sent], ['sent', [WORDS]])
    assert.deepEqual(claims, [[{ into: 'terminal' }, false, false], [{ into: 'terminal', again: true }, true, false]])
  })

  test(`on ${system}, the server says no the second time: the words are taken out of the box, and their author hears why`, async () => {
    const whereIs = await open()
    orca.terminal('t1')
    const { heard, box, sent } = await sendAsking(whereIs, ({ again }) => again && revoked())
    assert.deepEqual([heard, box, sent], ['forbidden: 主人已经改成只能看，这条没有送进去', '', []])
  })

  // Guards: on the real one (2.1.358), Ctrl+U takes away one row on the screen. It was pressed once: of longer words the beginning stayed in the owner's box, and their author read that they had not been sent.
  test(`on ${system}, words that take several rows are taken out of the box to the last one`, async () => {
    const whereIs = await open()
    for (const cols of [4, 7, 100]) {
      orca.terminal('t1', { cols })
      const { heard, box, sent } = await sendAsking(whereIs, ({ again }) => again && revoked())
      assert.deepEqual([heard.split(':')[0], box, sent], ['forbidden', '', []], `${cols} letters in a row`)
    }
  })

  test(`on ${system}, its owner types behind what is left of them: nothing of that is taken away, and their author hears that they stand there`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { cols: 7, then: { '\x15\x15': { box: '【博】先别跑把 users 表' } } })
    const { heard, box, sent } = await sendAsking(whereIs, ({ again }) => again && revoked())
    assert.deepEqual([heard.split('，')[0], box, sent], ['unsure: 正要送的时候', '【博】先别跑把 users 表', []])
  })

  // Guards: PowerShell does not know Ctrl+U. The words stayed behind its prompt, where the owner's next Enter would have run them, and nobody was told.
  test(`on ${system}, words that got behind the prompt of a shell are taken from there by the key that it knows, or it is said that they are there`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { isWindowsShell: true, then: { paste: { front: 'shell' } } })
    assert.equal((await sendAsking(whereIs, () => {})).heard, NOT_IN_FRONT)
    assert.deepEqual((({ line, ran }) => [line, ran])(orca.look().terminals.t1), ['', []])
    if (system === 'Linux') return
    orca.terminal('t1', { isWindowsShell: true, then: { paste: { front: 'shell' }, '\x1b': { line: WORDS } } })
    assert.match((await sendAsking(whereIs, () => {})).heard, /^unsure: .*是命令行。这句话贴在了那里.*会被当成命令执行$/)
    assert.deepEqual(orca.look().terminals.t1.ran, [])
  })

  // Guards: what could not be taken out is not told as if it had never been there: its owner may press Enter later.
  test(`on ${system}, the words are not to go in any more and cannot be taken out: their author hears that they stand there`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { then: { '\x15': { box: WORDS } } })
    const { heard, box, sent } = await sendAsking(whereIs, ({ again }) => again && revoked())
    assert.deepEqual([heard, box, sent], ['unsure: 正要送的时候，这句话不该再送了，所以没有按回车；但没能把它从这个会话的输入框里拿出来。请它的主人看一眼，把它删掉', WORDS, []])
  })

  // Guards: a question that Claude asks under the words can be over in a moment. Enter comes only when they are seen again.
  test(`on ${system}, Claude asks its owner something under the words, who answers at once: the words go in after that, and answer nothing`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { then: { pasted: { question: true, then: { read: { then: { read: { question: false } } } } } } })
    const { heard, sent, answered } = await sendAsking(whereIs, () => {})
    assert.deepEqual([heard, sent, answered], ['sent', [WORDS], 0])
  })

  // Guards e9dc2358: a long paste shows as a sign that says nothing of its words. Any such sign counted as ours: what its owner had put there meanwhile was sent in their name, or thrown away.
  test(`on ${system}, its owner puts a long text of their own in the place of ours while the server is asked: it is neither sent nor taken out`, async () => {
    for (const claim of [() => {}, revoked]) {
      const whereIs = await open()
      orca.terminal('t1', { isFolded: true })
      const { heard, box, sent } = await sendAsking(whereIs, (said) => {
        if (!said.again) return
        orca.becomes('t1', { box: '主人自己贴的一大段', sign: 2 })
        claim()
      })
      assert.deepEqual([heard.split('，')[0], box, sent], ['unsure: 话贴进去以后', '主人自己贴的一大段', []])
      claude?.end()
      claude = null
    }
  })

  // Guards: on a computer that was busy, Orca did not say in time what is on the screen, and the author read that the words were not taken. They stood in the owner's box, who sent them later.
  test(`on ${system}, Orca does not say what is on the screen once the words are pasted: their author never hears that they are not there`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { then: { pasted: { mute: 2 } } })
    assert.deepEqual((({ heard, sent }) => [heard, sent])(await sendAsking(whereIs, () => {})), ['sent', [WORDS]], 'it is looked at again')
    orca.terminal('t1', { then: { pasted: { mute: 999 } } })
    const { heard, box, sent } = await sendAsking(whereIs, () => {})
    assert.deepEqual([heard.split('，')[0], box, sent], ['unsure: 话贴进去以后', WORDS, []])
    orca.terminal('t1', { file: '', then: { enter: { mute: 999 } } })
    assert.deepEqual((({ heard: said, sent: gone }) => [said, gone])(await sendAsking(whereIs, () => {})), ['unsure: 那台电脑上的 Orca 没有及时回应，不确定送到没有', [WORDS]])
  })

  test(`on ${system}, long words that are not to go in any more are taken out by the sign that they have`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { isFolded: true, sign: 7 })
    const { heard, box, sent } = await sendAsking(whereIs, ({ again }) => again && revoked())
    assert.deepEqual([heard.split(':')[0], box, sent], ['forbidden', '', []])
  })
}
