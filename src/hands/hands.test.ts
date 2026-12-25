/** What stands in the box: that it is kept, or said not to be, and that nothing of it is lost or sent twice. */
import { afterEach, assert, test } from 'orca/testing'
import { seenOf, type Handing, type Ready } from '../hand-to-session'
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

const place = (chat: string) => ({ place: { agent: CLAUDE, title: '修登录', chat } })
const seen = (ready: Ready) => JSON.parse(JSON.stringify(seenOf(ready))) as ReturnType<typeof seenOf>

test('发送 is pressed on what is not there any more: nothing goes, and what this person wrote is still in the box', async () => {
  // Guards: codex shell-review (where it goes, or what goes along, was changed by the rest of the plugin a moment before, and went to the new place unseen).
  for (const change of [{ into: place('c2') }, { along: [{ kind: 'defect', id: '1', name: '#1 正文', text: '另一段话' }] }]) {
    const { hands } = box()
    const shown = await hands.hand(given({ along: [{ kind: 'defect', id: '1', name: '#1 正文', text: '一段话' }] }))
    await hands.hand(given({ along: [{ kind: 'defect', id: '1', name: '#1 正文', text: '一段话' }], ...change }))
    const now = await hands.send(shown.id, { words: '我改过的', seen: seen(shown) })
    await settled()
    assert.deepEqual([now.state, now.words, taken], ['ready', '我改过的', []])
    assert.equal((await hands.send(shown.id, { words: '我改过的', seen: seen(now) })).state, 'sending', 'pressed on what stands there now, it goes')
    await settled()
    assert.ok(taken[0]!.text.includes('我改过的'))
    taken = []
  }
})

test('two panels have the same box open: each press sends the words that stood in front of whoever pressed', async () => {
  // Guards 4b0f83e6: the words went into the box first and were read from there again, where the other panel had written over them meanwhile.
  const { hands } = box()
  const shown = await hands.hand(given())
  const pressed = hands.send(shown.id, { words: '甲写的', seen: seen(shown) })
  const typed = hands.change(shown.id, { words: '乙写到一半' })
  const again = hands.send(shown.id, { words: '乙写的', seen: seen(shown) })
  assert.deepEqual((await Promise.all([pressed, again])).map(({ state, words }) => [state, words]), [['sending', '甲写的'], ['sending', '甲写的']])
  await typed
  await settled()
  assert.deepEqual(taken.map(({ text }) => [text.includes('甲写的'), text.includes('乙')]), [[true, false]], 'once')
  taken[0]!.done()
  await settled()
  assert.deepEqual(hands.list().map(({ state, words }) => [state, words]), [['sent', '甲写的']])
})

test('小王 presses 发送 and leaves the team while what goes along is still being fetched: nothing goes any more', async () => {
  const { hands } = box()
  let fetched = () => {}
  hands.prepares('defect', () => new Promise((resolve) => { fetched = () => resolve({ text: '同事写的评论' }) }))
  const { id } = await hands.hand(given({ along: [{ kind: 'defect', id: '1', name: '#1 正文' }] }))
  assert.equal((await hands.send(id, {})).state, 'sending')
  await settled()
  await hands.clear()
  fetched()
  await settled()
  assert.deepEqual([taken, hands.list()], [[], []])
})
