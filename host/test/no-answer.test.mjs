/** Why an agent gave no answer, told from the words of its own program: as they were seen, in the sessions of people here. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gistOf } from '../../server/gist.mjs'
import { createCleaner } from '../clean.mjs'
import { buildSession, ConversationReader } from '../conversation.mjs'
import { noAnswerIn, wordsFor } from '../no-answer.mjs'

const AT = '2026-12-24T09:30:00.000Z' // 4:30 in New York, 17:30 in Shanghai
const on = (iso) => Date.parse(iso)

const CASES = [
  ['API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)', 'refused'],
  ['Failed to authenticate. API Error: 403 Attention Required! | Cloudflare', 'blocked'],
  ['API Error: Unable to connect to API (ENOTFOUND)', 'unreachable'],
  ['API Error: Connection error.', 'unreachable'],
  ['API Error: Request timed out.', 'unreachable'],
  ['Not logged in · Please run /login', 'signed_out'],
  ['Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again', 'signed_out'],
  ['OAuth token has expired · Please run /login', 'signed_out'],
  ["There's an issue with the selected model (claude-x). It may not exist or you may not have access to it.", 'no_model'],
  ["You've hit your weekly limit · resets Dec 29, 4am (America/New_York)", 'limit', '2026-12-29T09:00:00.000Z'],
  ["You've hit your session limit · resets 4:40am (America/New_York)", 'limit', '2026-12-24T09:40:00.000Z'],
  ["You've hit your 5-hour limit · resets 3am (America/New_York)", 'limit', '2026-12-25T08:00:00.000Z'],
  ["You've hit your 5-hour limit · resets 7pm (Asia/Shanghai)", 'limit', '2026-12-24T11:00:00.000Z'],
  ["You've hit your Fable limit · resets Jan 2, 4am (America/New_York). Switch to another model, or manage usage credits", 'limit', '2027-01-02T09:00:00.000Z'],
  ["You've hit your weekly limit · resets 12pm (America/New_York)", 'limit', '2026-12-24T17:00:00.000Z'],
  ["You've reached your Fable limit. Switch to another model", 'limit'],
  ["You've hit your weekly limit · resets 4am (Nowhere/Else)", 'limit'],
  ["You've hit your weekly limit · resets 4am", 'limit'],
  ['Claude AI usage limit reached|1766012400', 'limit', '2025-12-17T23:00:00.000Z'],
  ['API Error: 529 Overloaded. This is a server-side issue, usually temporary — try again in a moment.', null],
  ['API Error: Server is temporarily limiting requests (not your usage limit) · Rate limited', null],
  ["API Error: Opus 5.6's safeguards flagged this message.", null],
  ['It rains.', null]
]

test('tells the few kinds of trouble that somebody can do something about, and when there is something to use again; of anything else, only that nobody knows', () => {
  for (const [said, why, resetsAt] of CASES) assert.deepEqual(noAnswerIn(said, on(AT)), { why, resetsAt: resetsAt ? on(resetsAt) : null }, said)
  assert.equal(noAnswerIn("You've hit your weekly limit · resets 4am (America/New_York)", NaN).resetsAt, null, 'from nobody knows when')
  assert.match(wordsFor({ why: 'refused' }).next, /代理软件没开，或者代理的端口变了/)
  assert.equal(wordsFor({ why: null }), null)
})

let nth = 0
const record = (parentUuid, fields) => ({ uuid: `r${++nth}`, parentUuid, timestamp: AT, isSidechain: false, ...fields })
const asks = (parent, text) => record(parent, { type: 'user', message: { role: 'user', content: text } })
const answers = (parent, text) => record(parent, { type: 'assistant', message: { id: `m${nth}`, model: 'claude-opus-5-6', role: 'assistant', content: [{ type: 'text', text }] } })
/** As Claude Code writes them, with the fields that count here. */
const fails = (parent, text, fields = {}) => record(parent, { type: 'assistant', isApiErrorMessage: true, message: { id: `made up ${nth}`, model: '<synthetic>', role: 'assistant', stop_reason: 'stop_sequence', content: [{ type: 'text', text }] }, ...fields })

function itemsOf(records) {
  const reader = new ConversationReader()
  return records.map((one) => reader.read(one)?.item).filter(Boolean)
}

// Against: three sentences, a day apart, and not a word of why none was answered.
test('that the agent got no answer is in the conversation, in its own words and marked; what is made up to fill a gap is not', () => {
  const first = asks(null, '第一句')
  const failed = fails(first.uuid, 'Not logged in · Please run /login', { error: 'authentication_failed' })
  const second = asks(failed.uuid, '第二句')
  const gap = record(second.uuid, { type: 'assistant', message: { id: 'gap', model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: 'No response requested.' }] } })
  const refused = fails(gap.uuid, 'API Error: Connection refused (ECONNREFUSED)')
  const items = itemsOf([first, failed, second, gap, refused])
  assert.deepEqual(items.map(({ kind, blocks, failed: mark }) => [kind, blocks[0].text, mark]), [
    ['user', '第一句', undefined], ['assistant', 'Not logged in · Please run /login', { error: 'authentication_failed' }],
    ['user', '第二句', undefined], ['assistant', 'API Error: Connection refused (ECONNREFUSED)', {}]
  ])
})

test('an error does not say whose account it is, and passwords are left out of it as of anything else', async () => {
  const said = 'API Error: 403 li@example.com in org-1234567890ab (3f2b1c4d-0000-4000-8000-1234567890ab) may not use this. DB_PASSWORD=hunter2hunter2'
  const [item] = itemsOf([fails(null, said)])
  const cleaner = await createCleaner({ projectRoot: '/nowhere', home: '/home/me', storeDir: '/home/me/.claude/projects/x' })
  const text = JSON.stringify(cleaner.clean(item).item)
  for (const secret of ['li@example.com', '1234567890ab', 'hunter2']) assert.ok(!text.includes(secret), text)
  assert.ok(text.includes('may not use this') && cleaner.clean(item).item.failed, 'the mark stays')
})

test('a list says that the last thing in a session is why there is no answer, as long as nothing came after it, and keeps the model that it is with', () => {
  const [first, answer, failed] = itemsOf([asks(null, '改一下'), answers(null, '改好了'), fails(null, 'Not logged in · Please run /login')])
  const gist = (...items) => gistOf(items, { currentFrom: 0 })
  assert.deepEqual(gist(first, answer, failed).preview, { from: 'agent', text: 'Not logged in · Please run /login', failed: true })
  assert.equal(gist(first, answer, failed).model, 'claude-opus-5-6')
  const step = { id: 'x', kind: 'assistant', at: AT, blocks: [{ t: 'use', id: 'a', name: 'Bash', input: { command: 'ls' } }] }
  assert.equal(gist(first, failed, step).preview.failed, undefined, 'it goes on')
  assert.equal(gist(first, answer).preview.failed, undefined)
})

test('in a copy, Claude Code finds it as what it was, and not as something that the model had said', () => {
  const items = itemsOf([asks(null, '改一下'), fails(null, 'Not logged in · Please run /login', { error: 'authentication_failed' })])
  const [, made, note] = buildSession(items, { sessionId: 'new', cwd: '/there', version: '2.1.354', title: '标题', note: '交接说明' })
  assert.deepEqual([made.isApiErrorMessage, made.error, made.message.model, made.message.content[0].text], [true, 'authentication_failed', '<synthetic>', 'Not logged in · Please run /login'])
  assert.equal(note.isApiErrorMessage, undefined)
  assert.deepEqual(itemsOf([made]).map(({ failed }) => failed), [{ error: 'authentication_failed' }], 'and so does this program')
})
