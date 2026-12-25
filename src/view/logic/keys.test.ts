/** What a key is for while a session is open, and what the arrow keys bring back into its empty box. */
import { assert, test } from 'orca/testing'
import type { GivenTurn } from './conversation'
import { isForBox, isToFind, pageOf, type Key } from './keys'
import { isAtEdge, recall, saidBy, type Recalled } from './recall'

const key = (name: string, how: Partial<Key> = {}): Key => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, ...how })

test('letters, taking away and pasting lead into the box; what turns pages, presses a button or is a command does not', () => {
  const forBox = [key('a'), key('在'), key('A', { shiftKey: true }), key('Backspace'), key('Delete'), key('v', { ctrlKey: true }), key('v', { metaKey: true }), key('Insert', { shiftKey: true })]
  assert.deepEqual(forBox.map(isForBox), forBox.map(() => true))
  const others = [key(' '), key('Enter'), key('Tab'), key('PageDown'), key('ArrowUp'), key('Shift', { shiftKey: true }), key('c', { ctrlKey: true }), key('a', { altKey: true }), key('a', { isComposing: true }), key('Process')]
  assert.deepEqual(others.map(isForBox), others.map(() => false))
})

test('Ctrl+F, on a Mac Cmd+F, is to find something; PageUp and PageDown alone turn pages', () => {
  assert.deepEqual([key('f', { ctrlKey: true }), key('F', { metaKey: true }), key('f'), key('f', { ctrlKey: true, shiftKey: true })].map(isToFind), [true, true, false, false])
  assert.deepEqual([key('PageUp'), key('PageDown'), key('PageUp', { shiftKey: true }), key('End')].map(pageOf), [-1, 1, 0, 0])
})

test('up in the empty box goes back through what one said, down comes forward again, and typing ends that', () => {
  const said = ['一', '二', '三'].map((text) => ({ text }))
  let [draft, now] = ['', null as Recalled | null]
  const press = (which: 'ArrowUp' | 'ArrowDown') => {
    const found = recall(said, draft, now, which)
    if (found) ({ draft, now } = found)
    return found && draft
  }
  assert.equal(press('ArrowDown'), null, 'there is nothing after the newest')
  assert.deepEqual([press('ArrowUp'), press('ArrowUp'), press('ArrowUp'), press('ArrowUp')], ['三', '二', '一', null])
  assert.deepEqual([press('ArrowDown'), press('ArrowDown'), press('ArrowDown'), press('ArrowDown')], ['二', '三', '', null])
  press('ArrowUp')
  draft = '三，改了'
  assert.equal(press('ArrowUp'), null, 'what is being written is not taken away')
  assert.equal(recall([], '', null, 'ArrowUp'), null)
})

test('in words of several lines an arrow key moves the caret first', () => {
  const at = (value: string, caret: number) => ({ value, selectionStart: caret, selectionEnd: caret })
  assert.deepEqual([isAtEdge(at('一\n二', 3), 'ArrowUp'), isAtEdge(at('一\n二', 1), 'ArrowUp'), isAtEdge(at('一\n二', 1), 'ArrowDown'), isAtEdge(at('一\n二', 3), 'ArrowDown')], [false, true, false, true])
})

test('one’s own are what one sent from the panel, in one’s own session also what one typed there; the same twice in a row is one', () => {
  const turn = (text: string, by?: string, from: GivenTurn['from'] = 'person'): GivenTurn => ({ id: text, from, at: 1, text, steps: [], ...(by && { by: { id: by, name: by } }) })
  const turns = [turn('主人打的'), turn('自动的', undefined, 'program'), turn('别人发的', 'cat'), turn('我发的', 'ann'), turn('我发的', 'ann')]
  const texts = (isOwner: boolean, outgoing: string[] = []) => saidBy('ann', isOwner, turns, outgoing).map(({ text }) => text)
  assert.deepEqual([texts(false, ['路上的']), texts(true)], [['我发的', '路上的'], ['主人打的', '我发的']])
})
