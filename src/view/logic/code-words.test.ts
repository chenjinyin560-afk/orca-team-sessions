import { assert, test } from 'orca/testing'
import { notPushedWords } from './code-words'
import { wordsOf } from './jobs'

test('before a session is shared, its owner reads what of the code others would not have, where they can push it', () => {
  assert.equal(notPushedWords({ changed: 0, unpushed: 0, pushed: 'before' }), '')
  assert.equal(notPushedWords({ changed: 2, unpushed: 0, pushed: 'before' }), '你电脑上有 2 个文件没提交，接管的人拿不到。要他接着改代码，先推上去。')
  assert.equal(notPushedWords({ changed: 2, unpushed: 3, pushed: 'before' }), '你电脑上有 2 个文件没提交、3 个提交没推送，接管的人拿不到。要他接着改代码，先推上去。')
  assert.equal(notPushedWords({ changed: 0, unpushed: 3, pushed: 'never' }), '你电脑上有 3 个提交没推送，接管的人拿不到。要他接着改代码，先推上去。')
  assert.equal(notPushedWords({ changed: 0, unpushed: 0, pushed: 'never' }), '', 'a new branch that has nothing of its own yet')
})

// Found by whoever used it for a day (12-25): each session that was shared left a line in brown that nobody could do anything about, and three of them covered the top of the panel.
test('where they can do nothing about it, it is not said: the repository has nowhere to push to, the folder is in none, or nobody could count', () => {
  for (const pushed of ['nowhere', 'outside', null, undefined] as const) assert.equal(notPushedWords({ changed: 2, unpushed: 7, pushed }), '', String(pushed))
  assert.equal(notPushedWords({ changed: null, unpushed: null, pushed: 'before' }), '')
})

test('once it is shared, that is all that is said, and it goes by itself', () => {
  const job = { id: 'j', about: 'h/s', state: 'done' as const, startedAt: 1, endedAt: 2, work: { kind: 'share' as const, title: '写支付', hostId: 'h', sessionId: 's', access: { visibility: 'team' as const, role: 'view' as const, grants: [] } } }
  assert.deepEqual(wordsOf({ ...job, result: { id: 's', removed: 0, changed: 2, unpushed: 7, pushed: 'nowhere' } }), { tone: 'ok', text: '已共享「写支付」。' })
  assert.deepEqual(wordsOf({ ...job, result: { id: 's', removed: null, changed: null } }), { tone: 'ok', text: '已共享「写支付」，这次不知道去掉了几处密钥或账号信息。' }, 'the answer was lost')
  assert.match(wordsOf({ ...job, result: { id: null, removed: 0, changed: 0, oldProgram: true } })!.text, /^「写支付」还没有共享：那台电脑上的程序是旧版/, 'nor is the folder said to be gone where nobody could look')
})
