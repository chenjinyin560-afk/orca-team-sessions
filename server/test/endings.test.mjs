/** What the server does because of something that is written down by then: each by itself, and once more where it failed. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEndings } from '../endings.mjs'
import { Store } from '../store.mjs'

// Found by review of 12-24: whoever removed somebody read that it had not worked, though it had, and the connection of who was removed stayed.
test('86 号：one of these fails: the others are done, whoever asked hears that it is done, and the one is tried again until it works', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const logged = t.mock.method(console, 'error', () => {})
  const store = new Store(':memory:')
  const did = []
  let isBroken = true
  const said = store.inOneStep(() => {
    store.afterwards(() => did.push('first'))
    store.afterwards(() => {
      if (isBroken) throw new Error('cannot be written now')
      did.push('second')
    })
    store.afterwards(() => did.push('third'))
    return 'done'
  })
  assert.deepEqual([said, did, logged.mock.callCount()], ['done', ['first', 'third'], 1])
  assert.match(logged.mock.calls[0].arguments[0], /cannot be written now/)
  t.mock.timers.tick(5_000)
  assert.deepEqual([did, logged.mock.callCount()], [['first', 'third'], 2])
  isBroken = false
  t.mock.timers.tick(60_000)
  t.mock.timers.tick(3_600_000)
  assert.deepEqual([did, logged.mock.callCount()], [['first', 'third', 'second'], 2], 'once')
  store.close()
})

test('86 号：what never works is given up after a while, and the log says so; a server that ends tries nothing more', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const lines = []
  let tries = 0
  const work = () => {
    tries++
    throw new Error('never')
  }
  const endings = createEndings((line) => lines.push(line))
  endings.carryOut(work)
  for (const wait of [5_000, 60_000, 600_000, 6_000_000]) t.mock.timers.tick(wait)
  assert.deepEqual([tries, lines.at(-1)], [4, '这一件收尾没有做成，不再试了'])
  endings.carryOut(work)
  endings.stop()
  t.mock.timers.tick(6_000_000)
  assert.equal(tries, 5)
})
