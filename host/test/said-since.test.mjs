/** Whether words are in a session, and whether anything else got into the same message. */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { hasPutAway } from '../message.mjs'
import { isTakenSince, listenFor, saidSince } from '../said-since.mjs'

const [SESSION, WORDS] = ['11111111-2222-4333-8444-555555555555', '【小王】先别动"这一处"']

function sessionIn(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'said-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'projects', '-web', `${SESSION}.jsonl`)
  mkdirSync(path.dirname(file), { recursive: true })
  return { dirs: [dir], file }
}
const record = (about, at = Date.now()) => `${JSON.stringify({ timestamp: new Date(at).toISOString(), ...about })}\n`
const user = (content) => ({ type: 'user', message: { role: 'user', content } })

test('words are in a session alone, or in one message with others, as a person sent them: to an agent that rests, or to one at work, where they wait', async (t) => {
  const { dirs, file } = sessionIn(t)
  const both = `${WORDS}我自己要说的话`
  // `inOnePiece`: with the key that sends them, words have at most a draft of the owner's before them. One that goes on behind them is another message of the same writer.
  for (const [about, how, inOnePiece = how] of [
    [user(WORDS), 'alone'], [user([{ type: 'text', text: `${WORDS}\n` }]), 'alone'], [{ type: 'queue-operation', operation: 'enqueue', content: WORDS }, 'alone'], [{ type: 'attachment', attachment: { type: 'queued_command', prompt: WORDS } }, 'alone'],
    [user(both), 'joined', null], [user(`我自己${WORDS}`), 'joined', 'joined'], [{ type: 'queue-operation', content: both }, 'joined', null], [{ type: 'attachment', attachment: { prompt: [{ type: 'text', text: both }] } }, 'joined', null],
    [{ type: 'assistant', message: { content: [{ type: 'text', text: `你说的是${WORDS}` }] } }, null], [user('别的'), null]
  ]) {
    writeFileSync(file, record(user(WORDS), Date.now() - 60_000))
    const all = await Promise.all([true, false].map((byEnter) => listenFor(dirs, SESSION, WORDS, byEnter)))
    assert.deepEqual(await Promise.all(all.map((isSaid) => isSaid())), [null, null], 'they were said before, and not since')
    appendFileSync(file, record(about))
    assert.deepEqual(await Promise.all(all.map((isSaid) => isSaid())), [how, inOnePiece], JSON.stringify(about))
  }
})

// Seen with the real one, 2.1.358: with any of these the words were in, and nobody found them.
test('they are found as Claude writes them down: with four spaces for a tab, without signs that nobody sees, and with a tag around what is long', async (t) => {
  const { dirs, file } = sessionIn(t)
  for (const [typed, written] of [['【小王】a\tb', '【小王】a    b'], ['【小王】零\u200b宽', '【小王】零宽'], ['【小王】cafe\u0301', '【小王】caf\u00e9'], ['【小王】a \u200e\u200b b\u0007', '【小王】a b'], ['【小王】好\ufe0f', '【小王】好'], ['【小王】在吗 ', '【小王】在吗'], [WORDS, `<pasted_content id="1">\n${WORDS}\n</pasted_content>`]]) {
    writeFileSync(file, '')
    const [began, isSaid] = [Date.now(), await listenFor(dirs, SESSION, typed)]
    appendFileSync(file, record(user(written)))
    assert.deepEqual([await isSaid(), await saidSince(dirs, SESSION, typed, began)], ['alone', 'alone'], JSON.stringify(typed))
  }
})

test('of a command, which Claude writes down in other words, and of a file that cannot be read, it says that it does not know', async (t) => {
  const { dirs, file } = sessionIn(t)
  writeFileSync(file, record(user('在吗')))
  const [isCommand, isSaid] = [await listenFor(dirs, SESSION, '/compact'), await listenFor(dirs, SESSION, WORDS)]
  appendFileSync(file, record(user('<command-name>/compact</command-name>')))
  assert.equal(await isCommand(), undefined)
  assert.equal(await (await listenFor(dirs, SESSION, '\u200b'))(), undefined, 'nor of what nobody sees, which is in every message')
  rmSync(file)
  assert.deepEqual([await isSaid(), await saidSince(dirs, SESSION, WORDS, 0)], [undefined, null], 'and nobody reads where that file was')
})

test('a session that has no file yet has one as soon as something was said in it', async (t) => {
  const { dirs, file } = sessionIn(t)
  const isSaid = await listenFor(dirs, SESSION, WORDS)
  assert.equal(await isSaid(), undefined)
  writeFileSync(file, record(user(WORDS)))
  assert.equal(await isSaid(), 'alone')
})

test('looked for later, they also count where they got into the answer to a question of the agent’s, as it has them: they are not to go in twice. That somebody or something repeats them does not', async (t) => {
  const { dirs, file } = sessionIn(t)
  const began = Date.now()
  writeFileSync(file, record(user(WORDS), began - 60_000))
  assert.equal(await saidSince(dirs, SESSION, WORDS, began), null)
  for (const about of [user([{ type: 'tool_result', content: `grep：${WORDS}` }]), user(`${WORDS}，这句是谁说的`), { type: 'assistant', message: { content: [{ type: 'text', text: WORDS }] } }]) {
    appendFileSync(file, record(about, began + 2))
    assert.equal(await saidSince(dirs, SESSION, WORDS, began), null, JSON.stringify(about))
  }
  // Own words have nobody's name on them, and a longer sentence of the owner's can end with them.
  appendFileSync(file, record(user('这样好'), began + 3))
  assert.deepEqual([await saidSince(dirs, SESSION, '好', began), await saidSince(dirs, SESSION, '这样好', began)], [null, 'alone'])
  appendFileSync(file, record(user([{ type: 'tool_result', content: `“哪个方案”=“${WORDS}”` }]), began + 5))
  assert.equal(await saidSince(dirs, SESSION, WORDS, began), 'alone')
  appendFileSync(file, record(user(`我自己${WORDS}`), began + 9))
  assert.equal(await saidSince(dirs, SESSION, WORDS, began), 'joined')
})

test('Claude Code says over its box that something is put away; the same word further up in the conversation says nothing', () => {
  const [RULE, BOX] = ['─'.repeat(40), '❯']
  assert.equal(hasPutAway({ tail: ['● 好的。', '', '◐ medium · /effort · draft stashed', RULE, BOX, RULE, '  ⏸ manual mode on'] }), true)
  assert.equal(hasPutAway({ tail: ['● git stash 好了', '', '✻ Worked for 0s', '', '◐ medium · /effort', RULE, BOX, RULE, '  ⏸ manual mode on'] }), false)
  assert.equal(hasPutAway({ tail: ['$ git stash'] }), false)
  // Guards: the review of fix/no-dot, 6: right over the box and under it stand other lines as well.
  for (const line of ['› stashed', '› Stashed (auto-restores after submit)', 'draft stashed · 3 files']) assert.equal(hasPutAway({ tail: [line, RULE, BOX, RULE, '  ⏸ manual mode on'] }), true, line)
  for (const line of ['  git stash', '改动已经 stashed 了', '● Saved working directory: 2 files stashed', '  ctrl+s to stash prompt']) {
    assert.equal(hasPutAway({ tail: [line, RULE, BOX, RULE, '  ⏸ manual mode on'] }), false, line)
    assert.equal(hasPutAway({ tail: ['●', RULE, BOX, RULE, line] }), false, line)
  }
})

/** As Claude Code 2.1.358 wrote it when words came while it was at work in a chat of Orca's, all but the words and where that was. */
const queued = (prompt) => ({
  parentUuid: '0b54bdd6-7c26-4df2-99b2-02a9ab6943f8', isSidechain: false,
  attachment: { type: 'queued_command', prompt, source_uuid: 'b7cc72bd-ed44-4fce-a8d2-6a42bb455732', delivery_id: 'ae6fbb82-8574-41f6-b8c9-6d9a13999368', commandMode: 'prompt', rowSource: 'local' },
  type: 'attachment', uuid: 'c458eba6-0ae4-4186-aa3f-83b68db706c3', renderedRole: 'system', userType: 'external', entrypoint: 'orca', version: '2.1.358'
})
const TAKEN = {
  'to an agent that rests': [user(WORDS), true],
  'in a chat of Orca’s, as a block of text': [user([{ type: 'text', text: WORDS }]), true],
  'long, with Claude’s mark around it': [user(`<pasted_content id="1">${WORDS}</pasted_content>`), true],
  'at work: it is taken after the next step, and stands as an attachment': [queued([{ type: 'text', text: WORDS }]), true],
  'at work, from a terminal': [queued(WORDS), true],
  'nothing': [user('别的'), false],
  'the words without the name in front': [user('小王说先别动"这一处"，你怎么看'), false],
  'its owner quotes all of it': [user(`小王刚才说“${WORDS}”，你怎么看`), false],
  'the agent says it': [{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: WORDS }] } }, false],
  'a command prints it': [user([{ type: 'tool_result', tool_use_id: 't1', content: WORDS }]), false],
  'several that waited have become one': [queued(`${WORDS}\n还有一句`), false],
  'several that waited stand in one, each for itself': [queued([{ type: 'text', text: WORDS }, { type: 'text', text: '还有一句' }]), false],
  'it waits for the end of the step: its owner can have it back': [{ type: 'queue-operation', operation: 'enqueue', content: WORDS }, false]
}
for (const [name, [about, wanted]] of Object.entries(TAKEN)) {
  test(`whether these words are a message of their own in the session, ${name}: ${wanted ? 'yes' : 'no'}`, async (t) => {
    const { dirs, file } = sessionIn(t)
    const before = Date.now() - 1_000
    writeFileSync(file, record(user(WORDS), before - 60_000))
    assert.equal(await isTakenSince(dirs, SESSION, WORDS, before), false, 'the same words of a minute before are another message')
    appendFileSync(file, record(about))
    assert.equal(await isTakenSince(dirs, SESSION, WORDS, before), wanted)
  })
}

test('in what the real Claude wrote down as words came while it was at work in a terminal, they count once it has taken them, and not while they wait', async (t) => {
  const { runs } = JSON.parse(readFileSync(new URL('../../test/real/claude-modes.json', import.meta.url), 'utf8'))
  const all = runs.map(({ records }) => records).filter((records) => records.some(({ operation, content }) => operation === 'enqueue' && content))
  assert.ok(all.length > 3)
  for (const records of all) {
    const { dirs, file } = sessionIn(t)
    const at = records.findIndex(({ operation, content }) => operation === 'enqueue' && content)
    const [{ content: words }, since] = [records[at], Date.parse(records[at].timestamp) - 1_000]
    const write = (some) => writeFileSync(file, some.map((one) => `${JSON.stringify(one)}\n`).join(''))
    write(records.slice(0, at + 1))
    assert.equal(await isTakenSince(dirs, SESSION, words, since), false)
    write(records)
    assert.equal(await isTakenSince(dirs, SESSION, words, since), true)
  }
})
