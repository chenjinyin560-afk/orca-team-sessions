/** What whoever wrote a message reads when it did not get in: who wrote why does not know who that is. */
import { assert, test } from 'orca/testing'
import { ServerError } from '../../host/link.mjs'
import { DeliveryError, NO_ANSWER } from '../../host/not-delivered.mjs'
import { unsharedId } from '../unshared'
import { inWordsFor, workOf } from './work'

test('to a session’s owner its owner is 你, to everybody else a name', () => {
  const why = '这个会话没开着，它的文件夹也没有加到主人的 Orca 里，消息送不进去。主人在 Orca 里加上那个文件夹以后，再发'
  assert.equal(inWordsFor({ mine: true, owner: '安' }, why), '这个会话没开着，它的文件夹也没有加到你的 Orca 里，消息送不进去。你在 Orca 里加上那个文件夹以后，再发')
  assert.equal(inWordsFor({ mine: false, owner: '$& 小林' }, '主人换到另一台电脑上接着用这个会话了，这条没有送进去'), '$& 小林 换到另一台电脑上接着用这个会话了，这条没有送进去')
  assert.equal(inWordsFor({ mine: false, owner: '小林' }, '这个会话正在等它的主人确认一步操作'), '这个会话正在等 小林 确认一步操作')
  assert.equal(inWordsFor({ mine: true, owner: '安' }, '对方电脑上的 Orca 没有接受这条消息'), '你电脑上的 Orca 没有接受这条消息')
  assert.equal(inWordsFor({ mine: true, owner: '安' }, '服务器内部出错了'), '服务器内部出错了')
})

/** A message into 小李's session, whose agent is at work in a terminal when it is sent. @param then what the session is when it is looked for again */
async function sayAtWork(then: object) {
  let tries = 0
  const link = {
    async call(method: string) {
      if (method === 'GET') return { owner: '小李', mine: false, canEdit: true, ...then }
      if (++tries === 1) throw new ServerError(422, 'working', '等它停下来再发')
      return { repeated: false }
    }
  }
  const doers = workOf({ link } as never, {} as never, { add: async () => true })
  const waited: object[] = []
  const { outcome, why } = await doers.say({ kind: 'say', title: '修登录', id: 's1', text: '在吗', messageId: 'm1' }, { at() {}, stands: (how) => waited.push(how), signal: new AbortController().signal })
  return { outcome, why, tries, waited }
}

// Guards 5142d4a9 and before: a message that waits at its author's until the agent rests waited for ever once it could not be sent any more, or turned up much later.
test('a message that waits until the agent rests is sent then; and not any more, with the reason, once its author may not write there, its owner has left, or their computer is gone', async () => {
  const never = '这句话没有送进去，之后也不会再送'
  const [rests, onlyLooks, left, off, before] = await Promise.all([
    { state: 'idle' }, { state: 'working', canEdit: false }, { state: 'working', ownerLeft: true }, { state: 'working', disconnected: true }, { state: 'closed', lastState: 'working' }
  ].map(sayAtWork))
  assert.deepEqual(rests, { outcome: 'sent', why: '', tries: 2, waited: [{ waits: true }, {}] })
  assert.deepEqual([onlyLooks, left], [`小李 已经改成只能看，${never}`, `小李 已经离开团队，${never}`].map((why) => ({ outcome: 'not_sent', why, tries: 1, waited: [{ waits: true }] })))
  for (const one of [off, before]) assert.deepEqual(one, { outcome: 'not_sent', why: `等 Claude 停下来的时候，那台电脑断开了，${never}`, tries: 1, waited: [{ waits: true }] })
})

// Read as “not sent”, its author sends it once more, and it is in there twice.
test('小王 writes into a session of their own that nobody shared, and Orca does not say whether it got in: they read that nobody knows, and not that it did not', async () => {
  const team = { hostId: 'h1', sayHere: async () => { throw new DeliveryError('unsure', NO_ANSWER) } }
  const doers = workOf(team as never, { whyNotPrivately: async () => '' } as never, { add: async () => true })
  const said = await doers.say({ kind: 'say', title: '私下的', id: unsharedId({ hostId: null, sourceId: 's' }), text: '跑一遍', messageId: 'm1' }, { at() {}, stands() {}, signal: new AbortController().signal })
  assert.deepEqual(said, { outcome: 'unsure', why: NO_ANSWER })
})
