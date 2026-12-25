/** What is written down of the sessions that somebody looked at. What their rows say of it is in test/rows.test.ts. */
import { assert, test } from 'orca/testing'
import { opened } from './logic/conversation'
import { fromServer } from './logic/records'
import { watchWhatIsSeen } from './news'
import { justOpened } from './opened'
import { createStore, initialState } from './store'
import { NOON, session } from './test/kit'

test('the last 300 sessions that were looked at are remembered, in less than half of what Orca lets a panel write at once', () => {
  const store = createStore(initialState(NOON))
  watchWhatIsSeen(store, { isInSight: () => true, watch: () => () => {}, watchLeaving: () => () => {} })
  /** Names as long as they get: that of its owner, and the one its agent gave it. */
  const key = (nth: number) => `${'u'.repeat(36)}/${String(nth).padStart(36, '0')}`
  const lookAt = (nth: number, updatedAt = NOON) => store.set({
    records: { [key(nth)]: { ...fromServer(session({ updatedAt })), key: key(nth) } },
    opened: { ...justOpened(key(nth), [], false), conversation: { value: opened({ turns: [], before: null }), reading: false, failure: null } }
  })
  for (let nth = 0; nth < 300; nth++) lookAt(nth)
  lookAt(0, NOON + 1)
  lookAt(300)
  const { seen } = store.get()
  assert.deepEqual([Object.keys(seen).length, seen[key(0)], seen[key(1)], seen[key(300)]], [300, NOON + 1, undefined, NOON], 'the one that nobody has looked at for longest is forgotten')
  assert.ok(Buffer.byteLength(JSON.stringify(seen)) < 32 * 1024)
})
