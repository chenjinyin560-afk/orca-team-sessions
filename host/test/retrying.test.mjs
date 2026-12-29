/** Claude Code that does not get through and tries again by itself: colleagues and its owner read that at once, and not three minutes later. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { noAnswerIn } from '../no-answer.mjs'
import { retryAtEnd, retryIn } from '../retrying.mjs'
import { bob, claude, host, isState, say, seenBy, SESSION, share, texts, until } from './library-scene.mjs'

const REFUSED = 'Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)'
const AT = '2026-12-24T16:56:15.415Z'
/** As Claude Code 2.1.358 writes it, with the fields that count here (2026-12-24). */
const tries = (nth, more = {}) => ({
  isSidechain: false, type: 'system', subtype: 'api_error', level: 'error',
  error: { message: 'Connection error.', formatted: REFUSED, connection: { code: 'ECONNREFUSED', message: 'ECONNREFUSED: Unable to connect.', isSSLError: false }, isNetworkDown: true, rateLimits: null, noResponse: null },
  retryInMs: 4_205, retryAttempt: nth, maxRetries: 10, source: 'request_retry', timestamp: AT, ...more
})
const previewFor = async (person) => (await seenBy(person))[0].preview

test('it is read from the record that says it: what is in the way, which try is next, and when; without the account, and from no other record', () => {
  const at = Date.parse(AT)
  assert.deepEqual(retryIn(tries(4)), { from: 'agent', text: REFUSED, failed: true, at, retry: { nth: 4, most: 10, until: at + 4_205 } })
  assert.equal(retryIn(tries(4, { error: { message: 'Overloaded for li@example.com' } })).text, 'Overloaded for （账号）')
  // What another version writes otherwise is no reason: then it is only seen that nothing comes.
  for (const other of [tries(1, { error: {} }), tries(1, { error: undefined }), tries(1, { timestamp: undefined }), tries(1, { isSidechain: true }), tries(1, { subtype: 'compact_boundary' }), { type: 'user', timestamp: AT }]) assert.equal(retryIn(other), null)
  const [person, other] = [{ type: 'user' }, { type: 'last-prompt' }]
  assert.equal(retryAtEnd([person, tries(1), tries(2), other]).retry.nth, 2)
  assert.deepEqual([retryAtEnd([tries(1), person]), retryAtEnd([tries(1), { type: 'assistant' }]), retryAtEnd([])], [null, null, null])
})

test('11 号：a key that is over, as Claude Code 2.1.358 notes it with each try (taken from a real one, 2026-12-25): it is read as nobody being signed in', () => {
  const error = { message: '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"},"request_id":"req_1"}', status: 401, requestId: 'req_1', formatted: '401 invalid x-api-key', connection: null, isNetworkDown: false, rateLimits: null, noResponse: null }
  const { text, at } = retryIn(tries(1, { error, retryInMs: 518 }))
  assert.deepEqual([text, noAnswerIn(text, at).why], ['401 invalid x-api-key', 'signed_out'])
})

test('11 号：others read of every try at once, though nothing was said; it is no part of the conversation, and is over with the next thing that is said', async () => {
  claude('busy')
  say('在吗')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  const note = (nth) => say(`try ${nth}`, SESSION, { ...tries(nth), message: undefined, timestamp: new Date().toISOString() })
  const seen = (nth) => until(async () => {
    const now = await previewFor(bob)
    return now.retry?.nth === nth && now
  })
  note(1)
  const first = await seen(1)
  assert.deepEqual([first.from, first.text, first.failed, first.retry.most], ['agent', REFUSED, true, 10])
  assert.ok(Math.abs(first.retry.until - Date.now() - 4_205) < 10_000)
  note(2)
  await seen(2)
  assert.equal(await texts(bob, sharedId), '一,在吗')
  const { failed } = await host.answerHere('session.state', { sessionId: SESSION })
  assert.deepEqual([failed.text, failed.retry.nth], [REFUSED, 2], 'so does whoever asks this computer for the session alone, as a bot does of one that is not shared')
  const { sessions } = await host.answerHere('sessions.list', { everyAgent: true })
  assert.deepEqual(sessions.find(({ id }) => id === SESSION).preview, await previewFor(bob), 'its owner reads the same in a list that no server is asked for')

  say('好了', SESSION, { type: 'assistant', message: { id: 'm', model: 'claude-opus-5-6', role: 'assistant', content: [{ type: 'text', text: '好了' }] } })
  await until(async () => (await previewFor(bob)).text === '好了')
  assert.deepEqual(await previewFor(bob), { from: 'agent', text: '好了' })
  assert.equal((await host.answerHere('session.state', { sessionId: SESSION })).failed, undefined)
})
