/**
 * A message is typed in several steps, and a terminal goes on between them: its owner types, Claude is left or asks
 * something. On Linux the system says what is in front there, on Windows nothing does; what must not happen is the same.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { startClaude } from '../../test/stand-ins.mjs'
import { installOrca } from '../../test/windows-orca.mjs'
import { say } from '../live-session.mjs'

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
    const note = JSON.parse(readFileSync(file, 'utf8'))
    becomes = (status) => [file, JSON.stringify({ ...note, status })]
  },
  /** This very process stands in for Claude Code. */
  Windows: async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    becomes = (status) => [path.join(root, '.claude', 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: SESSION, status })]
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
    const { heard, box, sent, steps } = await send(whereIs)
    assert.deepEqual([heard, box, sent], ['busy: 这个会话的输入框刚刚还在变，它的主人可能正在打字。过一会儿再发', '把 users 表', []])
    assert.deepEqual(steps, ['read --screen', 'read --screen'])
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
    orca.terminal('t1', { then: { enter: { mute: 999 } } })
    assert.deepEqual((({ heard: said, sent: gone }) => [said, gone])(await sendAsking(whereIs, () => {})), ['unsure: 那台电脑上的 Orca 没有及时回应，不确定送到没有', [WORDS]])
  })

  test(`on ${system}, long words that are not to go in any more are taken out by the sign that they have`, async () => {
    const whereIs = await open()
    orca.terminal('t1', { isFolded: true, sign: 7 })
    const { heard, box, sent } = await sendAsking(whereIs, ({ again }) => again && revoked())
    assert.deepEqual([heard.split(':')[0], box, sent], ['forbidden', '', []])
  })
}
