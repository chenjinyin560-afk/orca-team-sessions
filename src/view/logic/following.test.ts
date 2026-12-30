import { assert, test } from 'orca/testing'
import { follow, type Following, type Moved, START, wayToNewest } from './following'

/** What comes of these, one after the other: where the reader is by then, and after which of them the newest page was read. */
function after(...moves: Moved[]): { now: Following; read: number[] } {
  const read: number[] = []
  const now = moves.reduce((state, moved, at) => {
    const { next, read: reads } = follow(state, moved)
    if (reads) read.push(at)
    return next
  }, START)
  return { now, read }
}

const changed: Moved = { kind: 'changed' }
const up: Moved = { kind: 'scrolled', fromEnd: 300 }
const down: Moved = { kind: 'scrolled', fromEnd: 0 }

test('a session opens at what was said last, and whoever stays there gets what comes in', () => {
  assert.deepEqual([START.atNewest, wayToNewest(START)], [true, ''])
  assert.deepEqual(after(changed, changed), { now: START, read: [0, 1] })
  assert.deepEqual(after({ kind: 'scrolled', fromEnd: 3 }, changed).read, [1], 'a few pixels off is still at the end')
})

test('whoever went back to read keeps their place when more is said, and gets to it by asking or by going down', () => {
  const away = after(up, changed, changed)
  assert.deepEqual(away, { now: { atNewest: false, news: true }, read: [] }, 'nothing is put on screen while they read')
  assert.equal(wayToNewest(away.now), '有新内容，回到最新')
  assert.equal(wayToNewest(after(up).now), '回到最新')
  assert.deepEqual(after(up, changed, { kind: 'toNewest' }), { now: START, read: [2] })
  assert.deepEqual(after(up, changed, down), { now: START, read: [2] })
  assert.deepEqual(after(up, down), { now: START, read: [] }, 'with nothing new, there is nothing to read')
  assert.deepEqual(after(up, changed, { kind: 'scrolled', fromEnd: 120 }).now, { atNewest: false, news: true }, 'a little further down is not the end')
})

test('whoever asks for an older page, or for all of a text, is reading back, wherever that leaves them on screen; sending a message brings them to the end', () => {
  assert.deepEqual(after({ kind: 'more' }, changed), { now: { atNewest: false, news: true }, read: [] })
  assert.deepEqual(after({ kind: 'more' }, changed, { kind: 'toNewest' }, changed), { now: START, read: [2, 3] })
})
