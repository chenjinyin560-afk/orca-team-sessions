/** What is said where a session is not to be found: no more than may be known, and where to go on. */
import { assert, test } from 'orca/testing'
import { goneWords, nothingFound } from './not-there'

const li = { name: '小李', isMe: false }

test('of a colleague with nothing to list it says that nothing is shared with this person, and that it does not tell whether there is more', () => {
  assert.deepEqual(nothingFound('', { ownerId: 'li' }, li), { title: '小李 没有会话共享给你', text: '他有没有没共享的，这里不会说。想看他在做的，请他共享给你。' })
  assert.deepEqual(nothingFound('', { ownerId: 'li', running: true }, li), { title: '没有符合筛选的会话', text: '找的是 小李 共享给你的。他有没有没共享的，这里不会说。想看他在做的，请他共享给你。' })
  assert.deepEqual(nothingFound('', { ownerId: 'me' }, { name: '小王', isMe: true }), { title: '你在服务器上还没有会话', text: '没有共享、也没有自动存上去的，在“我的”里。' })
})

test('says where it was looked and what cannot be found there', () => {
  assert.match(nothingFound('退款', { ownerId: 'li' }, li).text, /没有共享给你的搜不到，命令输出里的字也搜不到/)
  assert.match(nothingFound('', { project: 'web' }, null).text, /没有共享给你的，这里不会说有没有/)
  assert.equal(nothingFound('', { everyones: true, ownerId: 'li' }, li).text, '没共享的也算上了。没有存到服务器的，这里看不到。', 'an administrator who asked for those, too')
})

test('of one that was open and is gone it does not say that its owner stopped sharing it, as nobody knows that', () => {
  assert.equal(goneWords({ title: '修登录', owner: '小李', mine: false }), '「修登录」已经看不到了：小李 可能不再共享给你，也可能从服务器删掉了。')
  assert.equal(goneWords({ title: '修登录', owner: '小李', mine: true }), '「修登录」已经不在服务器上了：可能停止共享了，也可能被删掉了。你电脑上的会话不受影响。')
})
