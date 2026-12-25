/** Where a session's file does not say why its agent gave no answer, its owner's Orca does: colleagues read it, and so does its owner, until something is said. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bob, claude, cwd, env, host, isState, PASSWORD, say, SESSION, seenBy, share, until } from './library-scene.mjs'

const NO_START = '连不上：li@example.com 的登录过期了，DB_PASSWORD=hunter2hunter2'
const previewFor = async (person) => (await seenBy(person))[0].preview

test('what Orca says of a chat that came to no answer is the last thing in the session, for everybody who may see it, without the account and without passwords; it is gone once something is said', async () => {
  claude('idle')
  say('在吗')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  assert.equal((await previewFor(bob)).from, 'person')
  const heard = (at) => host.hearOrca([], undefined, [{ id: SESSION, text: NO_START, at, resetsAt: 5 }])

  heard(1)
  heard(Date.now() + 1_000)
  const preview = await until(async () => {
    const now = await previewFor(bob)
    return now.failed && now
  })
  assert.deepEqual([preview.from, preview.resetsAt], ['agent', 5])
  assert.ok(preview.text.startsWith('连不上：（账号） 的登录过期了') && !/li@|hunter2/.test(preview.text), preview.text)

  say('再试一次')
  host.hearOrca([], undefined, [])
  await until(async () => (await previewFor(bob)).text === '再试一次')
  assert.equal((await previewFor(bob)).failed, undefined)
})

test('one from before the last thing that was said is old news', async () => {
  claude('idle')
  say('在吗')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  host.hearOrca([], undefined, [{ id: SESSION, text: NO_START, at: 1 }])
  claude('busy')
  await isState(sharedId, 'working')
  assert.equal((await previewFor(bob)).failed, undefined)
})

// The server leaves out what is called a password. What only stands in a .env, and where a folder is, nobody but this computer knows.
test('why there was no answer has a password out of the .env in it, and the folder that 小李 works in: colleagues read neither', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  claude('idle')
  say('在吗')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  host.hearOrca([], undefined, [{ id: SESSION, text: `连不上：在 ${cwd}/db 里用 ${PASSWORD} 登录不了`, at: Date.now() + 1_000 }])
  const { text } = await until(async () => {
    const now = await previewFor(bob)
    return now.failed && now
  })
  assert.equal(text, '连不上：在 ./db 里用 [REDACTED:env:DB_PASSWORD] 登录不了')
})
