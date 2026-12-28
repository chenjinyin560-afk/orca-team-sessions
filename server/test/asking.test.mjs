/**
 * What colleagues write while the agent waits for the owner of the session to allow a step, or to answer. It waits on the server,
 * in a chat of Orca's and in a terminal alike: everybody sees it, its author and the owner can take it out, and nothing of it gets to
 * the session before the owner has decided. Everything goes over the network here.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { queueScene } from './queue-scene.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer({ log: console.error })
const { play } = queueScene(team)
/** Long enough for something to go in that must not. */
const settle = () => sleep(150)

/**
 * The agent of 小李 waits for them, and 小王 has written these since.
 * @param {boolean} inChat in a chat of Orca's, or in a terminal, where it takes nothing while it is at work, as it can ask at any moment
 */
async function askingWith(inChat, ...texts) {
  const played = await play()
  Object.assign(played.orca, { inChat, asksOwner: true, waiting: true })
  await played.isAt('waiting')
  const ids = []
  for (const text of texts) {
    const { queued } = await played.says(played.wang, text)
    assert.deepEqual([queued.waitsForOwner, queued.isStopped], [true, undefined])
    ids.push(queued.id)
  }
  return { ...played, ids }
}
/** All that got to the session, whether it is in or waits in Orca's own queue. */
const there = ({ went, cards }) => [...went, ...cards.map(({ text }) => text)]

for (const [where, inChat] of [['a chat of Orca’s', true], ['a terminal', false]]) {
  test(`2 号: in ${where}, what a colleague writes while the agent waits for its owner waits as well: all see it, and its author and the owner can take it out; once they have decided it goes in, in its order`, async () => {
    const { li, wang, zhou, orca, isAt, sees, words, ids, fatesOf } = await askingWith(inChat, '再跑一遍', '然后提交')
    // Guards: by what the computer said last it waits, so it is not even asked whether it would take something.
    orca.waiting = false
    await settle()
    assert.deepEqual(there(orca), [])
    for (const person of [li, wang, zhou]) {
      const list = await sees(person, ({ entries = [] }) => entries.length === 2)
      assert.deepEqual(words(list), ['小王：再跑一遍', '小王：然后提交'])
      assert.deepEqual(list.entries.map(({ place, may }) => [place, may]), Array(2).fill(['stopped', person === zhou ? [] : ['move', 'delete']]))
      assert.deepEqual([list.paused ?? null, list.mayResume ?? false, list.waitsForOwner], [null, false, undefined], 'nobody has stopped anything, and there is no 继续')
    }

    // 小李 allows it, and the agent goes on.
    await isAt('working')
    if (!inChat) {
      await settle()
      assert.deepEqual([there(orca), (await sees(li, () => true)).entries.length], [[], 2], 'at work in a terminal it can ask the next thing at any moment')
      orca.busy = false
      await isAt('idle')
    }
    await until(() => there(orca).length === 2)
    assert.deepEqual(there(orca), ['【小王】再跑一遍', '【小王】然后提交'])
    if (!inChat) assert.deepEqual((await fatesOf(wang, ...ids)).map(({ fate }) => fate), ['in', 'in'])
  })

  test(`in ${where}, the agent asks once more before anything went in: what waits goes on waiting`, async () => {
    const { orca, isAt, says, wang } = await askingWith(inChat, '再跑一遍')
    // Its computer says that it waits, and has not told the server yet: what is on its way right then is not lost, and answers nothing.
    await isAt('working')
    await settle()
    assert.deepEqual(there(orca), [])
    await isAt('waiting')
    const { queued } = await says(wang, '然后提交')
    assert.equal(queued.waitsForOwner, true)
    await settle()
    assert.deepEqual(there(orca), [])
    Object.assign(orca, { waiting: false, busy: false })
    await isAt('idle')
    await until(() => there(orca).length === 2)
    assert.deepEqual(there(orca), ['【小王】再跑一遍', '【小王】然后提交'])
  })

  test(`in ${where}, the owner does not decide: what waits stays out of the session, and can be taken out by its author, or by the owner, which its author reads`, async () => {
    const { li, wang, zhou, orca, act, sees, ids, fatesOf } = await askingWith(inChat, '再跑一遍', '然后提交')
    await assert.rejects(act(zhou, 'delete', ids[0]), refused('forbidden'))
    await act(wang, 'delete', ids[0])
    await act(li, 'delete', ids[1])
    await sees(li, ({ entries = [] }) => entries.length === 0)
    assert.deepEqual(await fatesOf(wang, ...ids), [{ fate: 'withdrawn', why: '' }, { fate: 'withdrawn', why: '小李 把它删掉了' }])
    assert.deepEqual(there(orca), [])
  })
}

test('what is sent right when the agent begins to ask, before the server has heard of that, waits as well', async () => {
  const { wang, orca, isAt, says, sees } = await play()
  await isAt('working')
  orca.waiting = true
  const { queued } = await says(wang, '再跑一遍')
  assert.equal(queued.waitsForOwner, true)
  await sees(wang, ({ entries = [] }) => entries.length === 1)
  orca.waiting = false
  await isAt('waiting')
  await settle()
  assert.deepEqual(there(orca), [])
  await isAt('working')
  await until(() => there(orca).length === 1)
})

// Guards: nothing changed then by what the server knew, and the words stayed out until somebody looked at the whole list.
test('the question was over before the server had heard of it: what waited goes in a moment later all the same', async () => {
  const { wang, orca, isAt, says } = await play()
  await isAt('working')
  orca.waiting = true
  assert.equal((await says(wang, '再跑一遍')).queued.waitsForOwner, true)
  orca.waiting = false
  await until(() => there(orca).length === 1)
  assert.deepEqual(there(orca), ['【小王】再跑一遍'])
})

test('the owner says no in a terminal: the agent rests then, and what waited goes in as what it is, somebody’s next words', async () => {
  const { orca, isAt } = await askingWith(false, '换个办法')
  Object.assign(orca, { waiting: false, busy: false })
  await isAt('idle')
  await until(() => there(orca).length === 1)
  assert.deepEqual(there(orca), ['【小王】换个办法'])
})

// Guards: with a no in a chat its owner can have stopped the agent, which would begin again with the next words, whoever wrote them.
test('the owner says no in a chat, and has stopped the agent with that: what waited waits on for 继续, though their Orca had told nobody of the stop', async () => {
  const { li, orca, act, isAt, sees, words } = await askingWith(true, '换个办法')
  Object.assign(orca, { waiting: false, busy: false, paused: 'stopped', stopped: 'turn-1' })
  await isAt('idle')
  const list = await sees(li, ({ paused }) => paused === 'stopped')
  await settle()
  assert.deepEqual([words(list), list.mayResume, there(orca)], [['小王：换个办法'], true, []])
  await act(li, 'resume')
  await until(() => there(orca).length === 1)
})

test('the server starts anew while something waits for the owner to decide: nothing of it goes in later, and its author hears that', async () => {
  const { wang, orca, ids, fatesOf, serverRestarts, isAt } = await askingWith(true, '再跑一遍')
  await serverRestarts()
  assert.deepEqual(await fatesOf(wang, ids[0]), [{ fate: 'withdrawn', why: '团队服务器重启过' }])
  orca.waiting = false
  await isAt('working')
  await settle()
  assert.deepEqual(there(orca), [])
})

test('that words are kept meanwhile is said to whoever may write there, and only while the agent waits', async () => {
  const { li, wang, zhou, at, isAt } = await play()
  const keeps = () => Promise.all([li, wang, zhou].map(async (person) => (await person.call('GET', at)).keepsWords))
  await isAt('working')
  assert.deepEqual(await keeps(), [undefined, undefined, undefined])
  await isAt('waiting')
  assert.deepEqual(await keeps(), [undefined, true, undefined])
})
