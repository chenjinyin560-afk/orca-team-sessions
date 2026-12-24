/** What whoever wrote a message reads when it did not get in: who wrote why does not know who that is. */
import { assert, test } from 'orca/testing'
import { inWordsFor } from './work'

test('to a session’s owner its owner is 你, to everybody else a name', () => {
  const why = '这个会话没开着，它的文件夹也没有加到主人的 Orca 里，消息送不进去。主人在 Orca 里加上那个文件夹以后，再发'
  assert.equal(inWordsFor({ mine: true, owner: '安' }, why), '这个会话没开着，它的文件夹也没有加到你的 Orca 里，消息送不进去。你在 Orca 里加上那个文件夹以后，再发')
  assert.equal(inWordsFor({ mine: false, owner: '$& 小林' }, '主人换到另一台电脑上接着用这个会话了，这条没有送进去'), '$& 小林 换到另一台电脑上接着用这个会话了，这条没有送进去')
  assert.equal(inWordsFor({ mine: false, owner: '小林' }, '这个会话正在等它的主人确认一步操作'), '这个会话正在等 小林 确认一步操作')
  assert.equal(inWordsFor({ mine: true, owner: '安' }, '对方电脑上的 Orca 没有接受这条消息'), '你电脑上的 Orca 没有接受这条消息')
  assert.equal(inWordsFor({ mine: true, owner: '安' }, '服务器内部出错了'), '服务器内部出错了')
})
