/** Whether words are in a session, and whether anything else got into the same message. */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { hasPutAway } from '../message.mjs'
import { listenFor, saidSince } from '../said-since.mjs'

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
  for (const [about, how] of [
    [user(WORDS), 'alone'], [user([{ type: 'text', text: `${WORDS}\n` }]), 'alone'], [{ type: 'queue-operation', operation: 'enqueue', content: WORDS }, 'alone'], [{ type: 'attachment', attachment: { type: 'queued_command', prompt: WORDS } }, 'alone'],
    [user(both), 'joined'], [user(`我自己${WORDS}`), 'joined'], [{ type: 'queue-operation', content: both }, 'joined'], [{ type: 'attachment', attachment: { prompt: [{ type: 'text', text: both }] } }, 'joined'],
    [{ type: 'assistant', message: { content: [{ type: 'text', text: `你说的是${WORDS}` }] } }, null], [user('别的'), null]
  ]) {
    writeFileSync(file, record(user(WORDS), Date.now() - 60_000))
    const isSaid = await listenFor(dirs, SESSION, WORDS)
    assert.equal(await isSaid(), null, 'they were said before, and not since')
    appendFileSync(file, record(about))
    assert.equal(await isSaid(), how, JSON.stringify(about))
  }
})

// Seen with the real one, 2.1.358: with any of these the words were in, and nobody found them.
test('they are found as Claude writes them down: with four spaces for a tab, without signs that nobody sees, and with a tag around what is long', async (t) => {
  const { dirs, file } = sessionIn(t)
  for (const [typed, written] of [['【小王】a\tb', '【小王】a    b'], ['【小王】零\u200b宽', '【小王】零宽'], ['【小王】cafe\u0301', '【小王】caf\u00e9'], ['【小王】在吗 ', '【小王】在吗'], [WORDS, `<pasted_content id="1">\n${WORDS}\n</pasted_content>`]]) {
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

test('looked for later, they also count where they got into the answer to a question of the agent’s: they are not to go in twice', async (t) => {
  const { dirs, file } = sessionIn(t)
  const began = Date.now()
  writeFileSync(file, record(user(WORDS), began - 60_000))
  assert.equal(await saidSince(dirs, SESSION, WORDS, began), null)
  appendFileSync(file, record(user([{ type: 'tool_result', content: `“哪个方案”=“${WORDS}”` }]), began + 5))
  assert.equal(await saidSince(dirs, SESSION, WORDS, began), 'alone')
  appendFileSync(file, record(user(`${WORDS}我自己`), began + 9))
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
