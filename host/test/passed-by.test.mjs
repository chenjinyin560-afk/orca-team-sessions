/** What an older program passed by comes to the server after an update, and nothing else is brought anew for it. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { A_LOOK_AROUND, bob, notesFile, restartHost, say, SESSION, share, texts, until, watchUploads } from './library-scene.mjs'

const fails = (words) => say(words, SESSION, { type: 'assistant', isApiErrorMessage: true, message: { id: `made up ${words}`, model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: words }] } })
const noted = () => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]
/** As a program left it that knew nothing of this. */
const before = (known) => delete known.read

test('a session in which the agent gave no answer is brought once more after the update, and then no more', async () => {
  say('第一句')
  fails('Not logged in · Please run /login')
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一,第一句,Not logged in · Please run /login')
  const uploads = watchUploads()
  await restartHost(before)
  await until(() => uploads.length === 1)
  await until(() => noted().read === 1)
  await restartHost(() => {})
  await sleep(A_LOOK_AROUND)
  assert.equal(uploads.length, 1, JSON.stringify(uploads))
})

test('one that has nothing of that in it stays on the server as it is: it is looked through once, and that is noted', async () => {
  say('第一句')
  await share()
  const uploads = watchUploads()
  await restartHost(before)
  await until(() => noted().read === 1)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(uploads, [])
  assert.ok(noted().size > 0 && noted().cleaned)
})
