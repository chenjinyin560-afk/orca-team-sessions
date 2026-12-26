/** A long session is shared at once with what was said last, and what was said before comes by itself, from new to old. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ServerError } from '../link.mjs'
import { ann, bob, host, link, notesFile, say, SESSION, share, startHost, stop, store, texts, until } from './library-scene.mjs'

const MANY = 30
const FILLING = '长'.repeat(40_000)
const sayMany = () => { for (let nth = 1; nth <= MANY; nth++) say(`第${nth}句 ${FILLING}`) }
/** What there is of it for a colleague, without what makes it long. */
const seen = async (id) => (await texts(bob, id)).map((text) => text.split(' ')[0])
const ALL = Array.from({ length: MANY }, (_, at) => `第${at + 1}句`)
const about = (id) => bob.call('GET', `/api/sessions/${id}`)
const isEarlier = (where) => where.endsWith('/earlier')
const noted = () => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]

/** What was said before waits until `goOn` is called; `asked` says how often it was tried to bring some. */
function holdingEarlier() {
  const held = { asked: 0, goOn: () => {} }
  const waits = new Promise((resolve) => { held.goOn = resolve })
  link.before = async (_, where) => {
    if (!isEarlier(where)) return
    held.asked++
    await waits
  }
  return held
}

test('a long session is there at once with what was said last; something new comes before the rest, and the rest by itself, each once and in its order', async () => {
  sayMany()
  const held = holdingEarlier()
  const { sharedId } = await share()
  const atOnce = await seen(sharedId)
  assert.ok(atOnce.length > 0 && atOnce.length < MANY)
  assert.deepEqual([atOnce, (await about(sharedId)).earlier], [ALL.slice(-atOnce.length), 'coming'])

  say('新说的')
  await until(async () => (await seen(sharedId)).at(-1) === '新说的')
  assert.equal((await about(sharedId)).earlier, 'coming', 'nothing waited for the rest')
  held.goOn()
  await until(async () => (await about(sharedId)).earlier === undefined)
  assert.deepEqual(await seen(sharedId), [...ALL, '新说的'])
  assert.equal((await about(sharedId)).messages, MANY + 1)
  await until(() => noted().size > 0)
})

test('when the connection breaks and the program ends half-way, it goes on where it was, with what was said meanwhile, and brings nothing twice', async () => {
  sayMany()
  const brought = []
  const note = (body) => brought.push(...body.items.map(({ id }) => id))
  link.before = (_, where, body) => {
    if (!isEarlier(where)) return
    if (brought.length > 0) throw new ServerError(503, 'unavailable', '断了')
    note(body)
  }
  const { sharedId } = await share()
  await until(async () => brought.length > 0 && (await seen(sharedId))[0] !== undefined)
  stop.abort()
  await host.ended
  const before = (await seen(sharedId)).length
  assert.ok(before < MANY)

  say('关着的时候说的')
  await startHost()
  link.before = (_, where, body) => { if (isEarlier(where)) note(body) }
  await until(async () => (await about(sharedId)).earlier === undefined)
  assert.deepEqual(await seen(sharedId), [...ALL, '关着的时候说的'])
  assert.equal(new Set(brought).size, brought.length)
})

test('stopped half-way, it is gone from the server at once, and nothing more of it is brought', async () => {
  sayMany()
  const held = holdingEarlier()
  const { sharedId } = await share()
  await until(() => held.asked === 1)
  await ann.call('PATCH', `/api/sessions/${sharedId}`, { visibility: 'private' })
  held.goOn()
  await sleep(1_500)
  await assert.rejects(about(sharedId), (error) => error.code === 'not_found')
  assert.deepEqual([store.itemNames(sharedId).ids, held.asked], [[], 1])
})
