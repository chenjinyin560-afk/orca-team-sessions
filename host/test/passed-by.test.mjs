/** What an older program passed by comes to the server after an update, and nothing else is brought anew for it. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { READING } from '../passed-by.mjs'
import { A_LOOK_AROUND, bob, claude, compact, isState, leaveResultAs, link, notesFile, restartHost, resultIn, say, sayResult, SESSION, share, texts, until, watchUploads } from './library-scene.mjs'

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
  await until(() => noted().read === READING)
  await restartHost(() => {})
  await sleep(A_LOOK_AROUND)
  assert.equal(uploads.length, 1, JSON.stringify(uploads))
})

test('one that has nothing of that in it stays on the server as it is: it is looked through once, and that is noted', async () => {
  say('第一句')
  await share()
  const uploads = watchUploads()
  await restartHost(before)
  await until(() => noted().read === READING)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(uploads, [])
  assert.ok(noted().size > 0 && noted().cleaned)
})

/** As the program from before left it, that brought 2,000 characters of what came of a step from before a compaction. */
const asBefore = (known) => { known.read = 1 }
const LONG = '长'.repeat(30_000)
/** Such a session, shared by an older program. */
async function sharedBefore() {
  sayResult(LONG)
  compact()
  say('接着问')
  const { sharedId } = await share()
  await leaveResultAs(sharedId, LONG.slice(0, 2_000))
  return sharedId
}
const isWhole = async (sharedId) => (await resultIn(sharedId)).text === LONG

// Against: whoever takes over a session that was shared before the update, and in which nobody says anything any more, would never have all of it.
test('4 号：of a session that an older program brought only in part, the rest is brought by itself after the update, once; a try that broke off is made again after the next start', async () => {
  const sharedId = await sharedBefore()
  const uploads = watchUploads(() => { throw new Error('断了') })
  await restartHost(asBefore)
  await until(() => uploads.length > 0)
  assert.deepEqual([await isWhole(sharedId), noted().read], [false, 1])
  const again = watchUploads()
  await restartHost(() => {})
  await until(async () => await isWhole(sharedId))
  await until(() => noted().read === READING)
  assert.equal(again.length, 1)
  await restartHost(() => {})
  await sleep(A_LOOK_AROUND)
  assert.equal(again.length, 1, 'and not once more')
})

test('4 号：nothing of that is brought while somebody is at work in a session that is followed', async () => {
  const sharedId = await sharedBefore()
  const other = crypto.randomUUID()
  say('正在用的', other)
  const { sharedId: atWork } = await share(undefined, other)
  await restartHost((known) => {
    asBefore(known)
    claude('busy', other)
  })
  await isState(atWork, 'working')
  say('又说了一句', other)
  await until(async () => (await texts(bob, atWork)).endsWith('又说了一句'))
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await isWhole(sharedId), noted().read], [false, 1])
})

test('a team server from before does not say what it lacks: nothing is brought for that, and it is asked again once it is another one', async () => {
  const sharedId = await sharedBefore()
  const uploads = watchUploads()
  const asked = []
  const { before: watch } = link
  link.before = (method, where, body) => {
    if (where.endsWith('/old-cuts') && asked.push(where)) throw Object.assign(new Error('没有这个接口'), { status: 404, code: 'no_route' })
    return watch(method, where, body)
  }
  await restartHost(asBefore)
  await until(() => asked.length > 0)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([asked.length, uploads.length, noted().read], [1, 0, 1])
  link.before = watch
  await restartHost(() => {})
  await until(async () => await isWhole(sharedId))
})
