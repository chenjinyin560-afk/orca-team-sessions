import assert from 'node:assert/strict'
import { test } from 'node:test'
import { every, now, pass } from '../clock.mjs'

const HOUR = 3_600_000

test('a test lets time pass at once, and what was due meanwhile is done then', () => {
  let done = 0
  const stop = every(HOUR, () => done++)
  const before = now()
  pass(HOUR - 1_000)
  assert.equal(done, 0, 'not before its time')
  pass(1_000)
  assert.deepEqual([done, now() - before >= HOUR], [1, true])
  pass(HOUR - 1_000)
  assert.equal(done, 1, 'the next time is counted from the last')
  pass(90 * 24 * HOUR)
  assert.equal(done, 2, 'once, however long it was')
  stop()
  pass(HOUR)
  assert.equal(done, 2)
})
