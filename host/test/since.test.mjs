/** Since when a system account is its person's. In brackets: the last review of 我的, by which somebody with another team server got to read what was there before. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sinceWhen } from '../since.mjs'

const now = { server: 'https://team', hostId: 'h', userId: 'ann' }
const note = (about) => ({ server: 'https://team', hostId: 'h', userId: 'ann', since: 0, ...about })
const dans = (about) => note({ hostId: 'dan’s', userId: 'dan', since: 3, ...about })
const isNow = ({ since }) => since > Date.now() - 5_000 && since <= Date.now()

test('nobody noted anything, or only this person did: all of it is theirs, from when it was', () => {
  assert.deepEqual(sinceWhen([], now), { since: 0 })
  assert.deepEqual(sinceWhen([{}, note({ since: 7 }), note({ hostId: 'as behind SSH', since: 9 })], now), { since: 9 })
})

test('whoever comes after somebody else has it from now on, also with another team server, where nobody can tell who that was (V3)', () => {
  assert.ok(isNow(sinceWhen([dans()], now)))
  assert.ok(isNow(sinceWhen([dans({ server: 'https://other' })], now)))
  assert.ok(isNow(sinceWhen([note({ since: 3 }), dans({ server: 'https://other', since: 8 })], now)), 'and also where this person had it before that one')
  assert.deepEqual(sinceWhen([note({ since: 8 }), dans({ server: 'https://other' })], now), { since: 8 }, 'which was judged already')
})

test('the same server under another address knows this person by the same name: all of it stays theirs (V3)', () => {
  assert.deepEqual(sinceWhen([note({ server: 'http://10.0.0.9:7420', since: 5 })], now), { since: 5 })
})

test('an older program did not say whom it ran for: this person has it from now on, or from then, once its sessions turn out to be theirs', () => {
  const found = sinceWhen([note({ hostId: 'old', userId: undefined, since: 4, known: { x: { sharedId: 's1' }, y: { sharedId: 's2' } } })], now)
  assert.ok(isNow(found))
  assert.deepEqual([found.ifOwn.since, found.ifOwn.notes], [4, [new Set(['s1', 's2'])]])
})
