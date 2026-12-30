/** Two people change the same entry at once: what goes in by itself, and what the second one has to choose. Guards: the review of 知识, #11. */
import { assert, test } from 'orca/testing'
import type { Texts } from '../../knowledge/protocol'
import { typedSince, withTheirs } from './both-changed'

const WAS: Texts = { when: '看到 port 5433', do: 'make db-stop', good: '不再报错' }

test('what only the other one has changed is taken over, what only this one has stays, and nothing has to be chosen', () => {
  const mine = { ...WAS, good: '日志里是 5434' }
  const now = { ...WAS, do: '换一个端口' }
  assert.deepEqual(withTheirs({ fields: mine, was: WAS }, now), { fields: { ...WAS, do: '换一个端口', good: '日志里是 5434' }, was: now, theirs: {} })
})

test('both have written into the same field: what is typed stays in it, and what the other one has written stands beside it', () => {
  const mine = { ...WAS, do: '乙的办法', good: '乙看到的' }
  const now = { ...WAS, when: '看到 5433 被占', do: '甲的办法' }
  assert.deepEqual(withTheirs({ fields: mine, was: WAS }, now), { fields: { ...mine, when: '看到 5433 被占' }, was: now, theirs: { do: '甲的办法' } })
})

test('both have written the same words: there is nothing to choose', () => {
  const both = { ...WAS, do: '同一个办法' }
  assert.deepEqual(withTheirs({ fields: both, was: WAS }, both), { fields: both, was: both, theirs: {} })
})

test('a third one changes it once more, after this one has chosen: only what is new then has to be chosen again', () => {
  const mine = { ...WAS, do: '乙的办法' }
  const first = withTheirs({ fields: mine, was: WAS }, { ...WAS, do: '甲的办法' })
  const second = withTheirs({ ...first, theirs: {} }, { ...WAS, do: '甲的办法', good: '丙看到的' })
  assert.deepEqual([second.fields.do, second.fields.good, second.theirs], ['乙的办法', '丙看到的', {}])
})

test('what was being changed before Orca was updated has no beginning to go by: whatever is different has to be chosen', () => {
  const now = { ...WAS, do: '甲的办法' }
  assert.deepEqual(withTheirs({ fields: WAS, was: null }, now).theirs, { do: '甲的办法' })
})

test('what is typed on while it is being saved stays, and what was just saved is nobody else’s; where nothing was, there is nothing to keep', () => {
  const saved = { ...WAS, do: '换一个端口 ' }
  const now = { ...WAS, do: '换一个端口' } // as the server keeps it
  assert.equal(typedSince({ fields: saved, was: WAS }, saved, now), null)
  const typed = { ...saved, do: '换一个端口，再跑一遍' }
  assert.deepEqual(typedSince({ fields: typed, was: WAS }, saved, now), { fields: typed, was: now, theirs: {} })
  assert.deepEqual(typedSince({ fields: typed, was: WAS }, saved, { ...now, do: '甲马上又改了' })?.theirs, { do: '甲马上又改了' })
})
