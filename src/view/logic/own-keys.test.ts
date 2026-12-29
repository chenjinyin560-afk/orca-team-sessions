/** A session that has another name in its agent's files from now on is the same one on screen. */
import { assert, test } from 'orca/testing'
import type { State } from '../store'
import { movedTo, pointingOn, withKey } from './own-keys'
import type { Rec, Records } from './records'

const rec = (key: string, more: Partial<Rec> = {}): Rec => ({ key, ownerId: 'me', id: null, own: { hostId: 'h', id: key.split('/')[1].split(' ')[0] }, ownId: `own ${key}`, ...more }) as Rec
const [OLD, NOW] = ['me/old @h', 'me/now @h']

test('the page of one that was moved, or rewound, goes on with what it is by now, with what is typed there', () => {
  const now = rec(NOW, { was: ['older', 'old'] })
  const records = pointingOn({ [OLD]: rec(OLD), [NOW]: now }, [now])
  assert.equal(movedTo(records, OLD), NOW)
  assert.equal(movedTo(records, NOW), null)
  const state = { records, mine: {}, own: { older: {} }, marks: { [OLD]: { seen: 1 } }, drafts: { [`own ${OLD}`]: '写了一半' }, dialog: null, open: OLD, opened: { key: OLD } } as unknown as State
  const then = withKey(state, OLD, NOW)
  assert.deepEqual([then.open, then.opened?.key, then.records![NOW], then.records![OLD]], [NOW, NOW, now, undefined])
  assert.deepEqual([then.drafts![now.ownId!], then.marks![NOW]], ['写了一半', { seen: 1 }])
})

test('the panel was closed meanwhile, and only knows the name from before: it finds it all the same', () => {
  const records: Records = { [NOW]: rec(NOW, { was: ['old'] }) }
  assert.equal(movedTo(records, 'me/old'), NOW)
})

test('one that the server still has by the name from before stays what it is there', () => {
  const now = rec(NOW, { was: ['old'] })
  const records = { 'me/old': rec('me/old', { id: 's1' }), [NOW]: now }
  assert.equal(pointingOn(records, [now]), records)
  assert.equal(movedTo(records, 'me/old'), null)
})
