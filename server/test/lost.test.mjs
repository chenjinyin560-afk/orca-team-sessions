/**
 * Words that were typed into the terminal of a session right when its agent asked its owner something: it has them nowhere, as its computer has seen. Their author reads that, sends
 * them once more under the same name, and they go in once. Everything goes over the network here.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queueScene } from './queue-scene.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const { play } = queueScene(teamServer({ log: console.error }))
const [LOST, WHY] = [refused('lost', /^Claude 没有收到这句话，多半是它正好停下来问主人$/), 'Claude 没有收到这句话，多半是它正好停下来问主人']

test('2 号: its author hears why, no other program on that computer types them meanwhile, and once more they go in, once', async () => {
  const { wang, says, orca, computerComes } = await play()
  await computerComes()
  Object.assign(orca, { inChat: false, busy: false, loses: 1 })
  await assert.rejects(says(wang, '再跑一遍', false, 'm1'), LOST)
  assert.deepEqual(orca.went, [])
  assert.deepEqual([await says(wang, '再跑一遍', false, 'm1'), await says(wang, '再跑一遍', false, 'm1'), orca.went], [{ repeated: false }, { repeated: true }, ['【小王】再跑一遍']])
})

test('2 号: it had waited for the owner first: its author has it back under the name that it had, as that is what its computer looks for it by, and a plugin from before reads that nobody knows', async () => {
  const { wang, says, orca, isAt, fatesOf } = await play()
  Object.assign(orca, { inChat: false, busy: false, waiting: true, loses: 1 })
  await isAt('waiting')
  const { queued } = await says(wang, '再跑一遍', false, 'm1')
  assert.equal(queued.waitsForOwner, true)
  orca.waiting = false
  await isAt('idle')
  const fate = await until(async () => (await fatesOf(wang, queued.id)).find((one) => one.fate !== 'waits'))
  assert.deepEqual([fate, orca.went], [{ fate: 'unknown', why: WHY, isLost: true }, []])
  assert.deepEqual([await says(wang, '再跑一遍', false, 'm1'), orca.went], [{ repeated: false }, ['【小王】再跑一遍']])
})
