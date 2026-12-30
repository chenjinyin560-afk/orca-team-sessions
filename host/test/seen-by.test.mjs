/** Who sees a session besides its owner, in words, and what is said to words that were for nobody else. In brackets: the last review of 我的. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seenBy, whyNotPrivately } from '../seen-by.mjs'

const chosen = (count) => ({ visibility: 'people', grants: Array.from({ length: count }, (_, at) => ({ userId: String(at) })) })

test('how many see it is said where that is known; nobody is nothing to say (V2)', () => {
  const cases = [
    [{ visibility: 'private' }, 5, ''], [{ visibility: 'team' }, 5, '全团队 5 个人'], [{ visibility: 'team' }, 0, ''], [{ visibility: 'team' }, undefined, '全团队'],
    [chosen(2), 5, ' 2 个人'], [chosen(0), 5, ''], [{ visibility: 'people' }, 5, '同事']
  ]
  for (const [session, others, words] of cases) assert.equal(seenBy(session, others), words, JSON.stringify(session))
})

test('words that were for nobody else go in while that is so, and else it is said who would read them; a copy of one that is shared elsewhere is told from that one (V2)', () => {
  assert.equal(whyNotPrivately({ visibility: 'private' }, { isThisOne: true, others: 5 }), '')
  assert.equal(whyNotPrivately(chosen(0), { isThisOne: true }), '')
  assert.equal(whyNotPrivately(chosen(1), { isThisOne: true, others: 5 }), '这个会话已经共享给 1 个人，他们会看到这句，所以没有送进去')
  assert.equal(whyNotPrivately({ visibility: 'team' }, { isThisOne: false }), '同一个会话在你的另一台电脑上共享给了全团队，往这一份里说的话他们也可能看到，所以没有送进去')
})
