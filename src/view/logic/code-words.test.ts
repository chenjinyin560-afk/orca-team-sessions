import { assert, test } from 'orca/testing'
import { codeCaution } from './code-words'
import { wordsOf } from './jobs'
import { shareTold } from './share-form'

test('says what whoever takes a session over will not get: files that are not committed, and commits that are only on that computer', () => {
  assert.equal(codeCaution({ changed: 0, unpushed: 0, pushed: 'before' }), '')
  assert.equal(codeCaution({ changed: 2, unpushed: 0, pushed: 'before' }), '有 2 个文件还没提交，复制会话的人拿不到这些改动。')
  assert.equal(codeCaution({ changed: 2, unpushed: 3, pushed: 'before' }), '有 2 个文件还没提交，有 3 个提交还没推送，复制会话的人拿不到这些改动。')
  assert.equal(codeCaution({ changed: 0, unpushed: 3, pushed: 'never' }), '这个分支还没推过，上面 3 个提交只在这台电脑上，复制会话的人拿不到这些改动。')
  assert.equal(codeCaution({ changed: 0, unpushed: 0, pushed: 'never' }), '', 'a new branch without commits of its own lacks nothing')
  assert.equal(codeCaution({ changed: 0, unpushed: 7, pushed: 'nowhere' }), '这个仓库没有远端，7 个提交都只在这台电脑上，复制会话的人拿不到这些改动。')
  assert.equal(codeCaution({ changed: 0, unpushed: 0, pushed: 'outside' }), '', 'a folder that is in no repository')
})

test('what the computer could not count is said to be not known, never left out as if it were none', () => {
  assert.equal(codeCaution({ changed: null, unpushed: null, pushed: null }), '有没有没提交的文件、没推送的提交，这次没数出来：要是有，复制会话的人拿不到。')
  assert.equal(codeCaution({ changed: null, unpushed: 2, pushed: 'before' }), '有 2 个提交还没推送，复制会话的人拿不到这些改动。有没有没提交的文件，这次没数出来：要是有，复制会话的人拿不到。')
  assert.equal(codeCaution({ changed: null }), '有没有没提交的文件，这次没数出来：要是有，复制会话的人拿不到。', 'the answer was lost; an older program counts no commits')
  assert.equal(codeCaution({ changed: 1 }), '有 1 个文件还没提交，复制会话的人拿不到这些改动。', 'an older program')
  // The answer to sharing was lost: both panels say it, the new one in the notice of what took long.
  const unknown = { id: 's', removed: null, changed: null }
  const [told, caution] = ['已共享「写支付」，这次不知道去掉了几处密钥或账号信息。', '有没有没提交的文件，这次没数出来：要是有，复制会话的人拿不到。']
  assert.deepEqual(shareTold('写支付', unknown), { told, caution })
  const job = { id: 'j', about: 'h/s', state: 'done' as const, startedAt: 1, endedAt: 2, work: { kind: 'share' as const, title: '写支付', hostId: 'h', sessionId: 's', access: { visibility: 'team' as const, role: 'view' as const, grants: [] } }, result: unknown }
  assert.deepEqual(wordsOf(job), { tone: 'warn', text: `${told}${caution}` })
  assert.match(wordsOf({ ...job, result: { id: null, removed: 0, changed: 0, oldProgram: true } })!.text, /^「写支付」还没有共享：那台电脑上的程序是旧版/, 'nor is the folder said to be gone where nobody could look')
})
