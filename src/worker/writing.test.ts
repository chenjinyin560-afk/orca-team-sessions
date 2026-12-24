/** Whether someone may write into a session, as the worker tells the panel of every session. */
import { assert, test } from 'orca/testing'
import type { Session } from '../protocol'
import { composerOf, withComposer } from './writing'

const theirs = { mine: false, canEdit: true, state: 'idle' as Session['state'] }

test('one’s own session takes one’s words, a colleague’s only where its owner lets the team write, and neither while its agent waits for its owner', () => {
  assert.deepEqual(composerOf({ ...theirs, mine: true }), { kind: 'own' })
  assert.deepEqual(composerOf(theirs), { kind: 'direct' })
  assert.deepEqual(composerOf({ ...theirs, state: 'working' }), { kind: 'direct' }, 'what runs takes a message when it gets to it')
  assert.deepEqual(composerOf({ ...theirs, state: 'closed' }), { kind: 'direct' }, 'what is closed is opened for it')
  assert.deepEqual(composerOf({ ...theirs, canEdit: false }), { kind: 'none', why: 'view' })
  assert.deepEqual(composerOf({ ...theirs, state: 'waiting' }), { kind: 'none', why: 'waiting' })
  assert.deepEqual(composerOf({ ...theirs, mine: true, state: 'waiting' }), { kind: 'none', why: 'waiting' }, 'its owner answers in the session itself')
  assert.deepEqual(composerOf({ ...theirs, canEdit: false, state: 'waiting' }), { kind: 'none', why: 'view' }, 'who may only read is told that, which stays so')
})

test('nothing can be written to someone who has left or to a computer that was disconnected, whatever was allowed before', () => {
  assert.deepEqual(composerOf({ ...theirs, ownerLeft: true }), { kind: 'none', why: 'left' })
  assert.deepEqual(composerOf({ ...theirs, ownerLeft: true, disconnected: true, canEdit: false }), { kind: 'none', why: 'left' })
  assert.deepEqual(composerOf({ ...theirs, disconnected: true }), { kind: 'none', why: 'disconnected' })
  assert.deepEqual(composerOf({ ...theirs, mine: true, disconnected: true }), { kind: 'none', why: 'disconnected' })
})

test('a session keeps all that is known of it, and says besides what may be written', () => {
  assert.deepEqual(withComposer({ ...theirs, id: 's1', title: '修登录' }), { ...theirs, id: 's1', title: '修登录', composer: { kind: 'direct' } })
})
