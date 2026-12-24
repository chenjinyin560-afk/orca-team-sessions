/** What stands in the box: that it is kept, or said not to be, and that nothing of it is lost or sent twice. */
import { afterEach, assert, test } from 'orca/testing'
import type { Handing } from '../hand-to-session'
import { storageLikeOrcas } from '../worker/testing'
import { HandToSession } from './hands'

const CLAUDE = { kind: 'claude', name: 'Claude' }
const given = (about: Partial<Handing> = {}): Handing => ({ about: 'back p1', title: '修登录', words: '博 接着做完了。', into: { place: { agent: CLAUDE, title: '修登录', chat: 'c1' } }, ...about })

/** What Orca's chats are told, and when they have taken it. */
let taken: { text: string; done: () => void }[] = []
let shown = 0
afterEach(() => {
  taken = []
  shown = 0
})
function box() {
  const { state, orca } = storageLikeOrcas()
  const needs = {
    orca, team: {}, computers: {}, sessions: {}, opener: { showChat: async () => { shown++ } },
    chats: { say: (_chat: object, text: string) => new Promise<void>((done) => taken.push({ text, done })) }
  } as unknown as ConstructorParameters<typeof HandToSession>[0]
  return { state, hands: new HandToSession(needs, () => {}) }
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

test('whoever hands something over hears when Orca did not keep it, so that nobody forgets it elsewhere; tried again it is there once', async () => {
  // Guards: circle-fix #10 (收下 was said, and after a restart the result was nowhere).
  const { state, hands } = box()
  state.isFull = true
  await assert.rejects(hands.hand(given()), /没能把这句话存下来/)
  assert.equal(hands.list().length, 1, 'as long as Orca runs it is in the box')
  state.isFull = false
  const { id } = await hands.hand(given())
  assert.deepEqual([hands.list().map((one) => one.id), [...state.kept.values()].some((kept) => kept.includes('博 接着做完了。'))], [[id], true])
  state.isFull = true
  await assert.rejects(hands.change(id, { words: '改过的' }), /没能把这句话存下来/) // nor is what was typed
})

test('the same matter that is handed over while the last is being sent is another one, and stays when that has gone', async () => {
  // Guards: gemini #10 (it got the name of the one that was sent, and was thrown away with it).
  const { hands } = box()
  const first = await hands.hand(given())
  await hands.send(first.id, {})
  const second = await hands.hand(given({ words: '又交回来一次。' }))
  assert.notEqual(second.id, first.id)
  await settled()
  taken[0].done()
  await settled()
  await hands.drop(first.id) // the panel has told that it is sent
  assert.deepEqual(hands.list().map(({ id, words, state }) => [id, words, state]), [[second.id, '又交回来一次。', 'ready']])
})

test('what is sent without anybody pressing does not come to the front, and leaves alone what stands in the box about the same', async () => {
  // Guards: gemini #10, its second half (it came to the front all the same).
  const { hands } = box()
  const own = await hands.hand(given({ words: '我自己写的。' }))
  const sending = hands.hand(given({ words: '有新评论。', send: true }))
  await settled()
  taken[0].done()
  assert.equal((await sending).state, 'sent')
  assert.deepEqual([shown, hands.list().map(({ id }) => id)], [0, [own.id]])
})
