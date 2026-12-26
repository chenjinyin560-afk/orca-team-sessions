/** A menu is inside the panel wherever it is asked for, and does not lie over what it was asked for with. */
import { assert, test } from 'orca/testing'
import { placeIn, type Place } from './place'

const at = (x: number, y: number): Place => ({ x, top: y, bottom: y })
const menu = { width: 200, height: 220 }

test('opens under the pointer and to its right; where there is no room, over it and to its left', () => {
  const room = { width: 700, height: 900 }
  assert.deepEqual(placeIn(at(100, 300), menu, room), { left: 100, top: 300 })
  assert.deepEqual(placeIn(at(650, 300), menu, room), { left: 450, top: 300 })
  assert.deepEqual(placeIn(at(100, 880), menu, room), { left: 100, top: 660 })
  assert.deepEqual(placeIn(at(699, 899), menu, room), { left: 492, top: 672 }, 'and not up to the very rim')
})

test('opened from a ⋯, it stands under it and ends where it ends, or over it; near the left edge it is moved in, and still under it', () => {
  const room = { width: 700, height: 900 }
  const of = (x: number, top: number): Place => ({ x, top, bottom: top + 20, isEnd: true })
  assert.deepEqual(placeIn(of(360, 100), menu, room), { left: 160, top: 120 })
  assert.deepEqual(placeIn(of(360, 860), menu, room), { left: 160, top: 640 })
  assert.deepEqual(placeIn(of(120, 100), menu, room), { left: 8, top: 120 })
})

test('where it fits on neither side it is moved just enough, and not to the far edge', () => {
  assert.deepEqual(placeIn(at(170, 90), menu, { width: 349, height: 900 }), { left: 141, top: 90 })
  assert.deepEqual(placeIn(at(100, 150), menu, { width: 700, height: 300 }), { left: 100, top: 72 })
})

test('in a panel of 300 by 200, and wherever it is asked for in one of 300 by 400, all of it that fits is inside', () => {
  assert.deepEqual(placeIn(at(290, 190), menu, { width: 300, height: 200 }), { left: 90, top: 8 }, 'taller than the panel: from its top on, and the rest scrolls')
  const room = { width: 300, height: 400 }
  for (let x = 0; x <= room.width; x += 20) {
    for (let y = 0; y <= room.height; y += 20) {
      const { left, top } = placeIn(at(x, y), menu, room)
      assert.ok(left >= 8 && top >= 8 && left + menu.width <= room.width - 8 && top + menu.height <= room.height - 8, `asked for at ${x}, ${y} it stands at ${left}, ${top}`)
    }
  }
})
