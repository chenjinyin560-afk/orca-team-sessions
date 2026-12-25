/** Rows that stay where they are when the list is read anew: all of them while somebody is at the list, the running ones always. */
import { assert, test } from 'orca/testing'
import { heldGroups, RUNNING, WAITING, type Group } from './groups'

const group = (name: string, ...keys: string[]): Group => ({ name, keys })
/** These say something every few seconds. */
const runs = (key: string) => 'abcfx'.includes(key)
const drawn = (groups: Group[]) => groups.map(({ name, keys }) => `${name} ${keys.join('')}`)

test('while somebody is at the list no row moves, in its group or to another one; what is new comes in after the row it follows, and what is gone goes', () => {
  const before = [group(RUNNING, 'a', 'b', 'c'), group('今天', 'd', 'e')]
  // c waits for its owner now, a has ended and was used last, d is not listed any more; f and g are new.
  const next = [group(WAITING, 'c', 'g'), group(RUNNING, 'f', 'b'), group('今天', 'a', 'e')]
  assert.deepEqual(drawn(heldGroups(before, next, true, runs)), [`${WAITING} g`, `${RUNNING} fabc`, '今天 e'])
  assert.deepEqual(drawn(heldGroups(before, next, false, (key) => 'bf'.includes(key))), [`${WAITING} cg`, `${RUNNING} bf`, '今天 ae'], 'once they have left, each is where it belongs')
})

test('a group that has nothing left in it is not drawn, and one that comes to be stands in its place', () => {
  assert.deepEqual(drawn(heldGroups([group(RUNNING, 'a'), group('更早', 'z')], [group('今天', 'b'), group('更早', 'z')], true, runs)), ['今天 b', '更早 z'])
})

test('those that run keep their order, whichever of them said something last; a new one follows after them', () => {
  const before = [group(RUNNING, 'a', 'b', 'c'), group('今天', 'd', 'e')]
  assert.deepEqual(drawn(heldGroups(before, [group(RUNNING, 'x', 'c', 'a'), group('今天', 'e', 'd')], false, runs)), [`${RUNNING} acx`, '今天 ed'])
  assert.deepEqual(drawn(heldGroups([], before, false, runs)), drawn(before), 'the first time it is as the server has it')
})

test('the places in which one runs keep their order among themselves as well, and those in which nothing runs move past them once they were used', () => {
  const before = [group('web', 'a', 'd'), group('orca', 'b'), group('demo', 'e')]
  assert.deepEqual(drawn(heldGroups(before, [group('orca', 'b'), group('web', 'a', 'd'), group('demo', 'e')], false, runs)), ['web ad', 'orca b', 'demo e'])
  assert.deepEqual(drawn(heldGroups(before, [group('demo', 'e'), group('orca', 'b'), group('web', 'a', 'd')], false, runs)), ['demo e', 'web ad', 'orca b'])
})
