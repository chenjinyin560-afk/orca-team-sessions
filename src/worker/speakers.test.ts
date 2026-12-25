/** Who wrote a message into a session through the team, as the worker tells the panel. */
import { assert, test } from 'orca/testing'
import type { Page, Turn } from '../protocol'
import { withSpeakers } from './speakers'

const ann = { id: 'ann', name: '安' }
const bob = { id: 'bob', name: '博' }
const turn = (id: string, text: string, about: Partial<Turn> = {}): Turn => ({ id, from: 'person', at: 1, text, steps: [], ...about })
const pageOf = (...turns: Turn[]): Page => ({ turns, before: 7 })

test('a message that begins with the name of someone in the team is theirs, and is shown without the name', async () => {
  const page = await withSpeakers(pageOf(turn('a', '【安】先跑测试\n【博】这行是她写的'), turn('b', '我自己打的'), turn('c', '【博】')), async () => [ann, { ...bob, isAdmin: true } as typeof bob])
  assert.deepEqual(page, pageOf(turn('a', '先跑测试\n【博】这行是她写的', { by: ann }), turn('b', '我自己打的'), turn('c', '', { by: bob })))
})

test('a name that nobody in the team has, and what a program or a summary says, stays as it was written', async () => {
  const written = pageOf(turn('a', '【路人】你好'), turn('b', '【安】自动发的', { from: 'program' }), turn('c', '【安】摘要', { from: 'summary' }), turn('d', '【安', { steps: [{ kind: 'text', at: 1, text: '【安】回答' }] }))
  assert.deepEqual(await withSpeakers(written, async () => [ann, bob]), written)
})

test('the team is asked who is in it only for a page that has a message with a name in front', async () => {
  let asked = 0
  const members = async () => {
    asked++
    return [ann]
  }
  await withSpeakers(pageOf(turn('a', '没有名字'), turn('b', '【安】自动发的', { from: 'program' })), members)
  assert.equal(asked, 0)
  await withSpeakers(pageOf(turn('a', '【安】要问')), members)
  assert.equal(asked, 1)
})
