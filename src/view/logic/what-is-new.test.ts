/** What came into a conversation after it was read last, and where the line stands that says so. */
import { assert, test } from 'orca/testing'
import type { Step } from '../../protocol'
import type { GivenTurn } from './conversation'
import { newestIn, newFrom } from './what-is-new'

const says = (at: number): Step => ({ kind: 'text', at, text: '好' })
const does = (at: number): Step => ({ kind: 'calls', calls: [{ id: `c${at}`, at, name: 'Bash', about: '', input: '', output: 'ok', failed: false }] })
const turn = (at: number, steps: Step[] = [], by?: string): GivenTurn => ({ id: `t${at}`, from: 'person', at, text: '话', steps, ...(by && { by: { id: by, name: by } }) })
const over = (turns: GivenTurn[], seen: number, hasOlder = false) => newFrom(turns, seen, ({ by }) => by?.id === 'ann', hasOlder)

test('the newest is what was said or done last, by the time of the computer it was done on', () => {
  assert.deepEqual([newestIn([]), newestIn([turn(1), turn(5)]), newestIn([turn(5, [says(6), does(9)])])], [null, 5, 9])
})

test('the line is over the first turn that came since, or within one that went on, over what the agent answered', () => {
  const turns = [turn(1, [says(2)]), turn(5, [does(6), says(9)]), turn(12)]
  assert.equal(over(turns, 12), null, 'nothing is new')
  assert.deepEqual(over(turns, 9), { turn: 't12', over: 'turn' })
  assert.deepEqual(over(turns, 6), { turn: 't5', over: 'answer' })
  assert.deepEqual(over(turns, 2), { turn: 't5', over: 'turn' })
  assert.equal(over([turn(5, [does(6), does(9)])], 6), null, 'steps alone are folded away: there is nothing yet to read')
})

test('one’s own words are not new to oneself; the answer to them is', () => {
  assert.equal(over([turn(1), turn(5, [], 'ann')], 1), null)
  assert.deepEqual(over([turn(1), turn(5, [says(7)], 'ann')], 1), { turn: 't5', over: 'answer' })
})

test('where what is new begins on an older page, no line stands over what is only a part of it', () => {
  assert.equal(over([turn(5), turn(7)], 1, true), null)
  assert.deepEqual(over([turn(5), turn(7)], 1), { turn: 't5', over: 'turn' }, 'all of it is new')
})
