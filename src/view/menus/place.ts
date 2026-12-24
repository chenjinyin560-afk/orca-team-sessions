/** Where a menu stands: at what it was asked for with, and always inside the panel. */

/**
 * Under `bottom`, or over `top` where that has no room; and to the right of `x`, or to its left. `isEnd`: the menu ends at
 * `x`, as that is the right end of what it stands under. For a pointer, `top` and `bottom` are the same.
 */
export type Place = { x: number; top: number; bottom: number; isEnd?: true }
export type Size = { width: number; height: number }

/** This much of the panel is seen around a menu. */
const EDGE = 8

/** The first of these places that is inside. Where none is, the first, moved no further than it has to be. */
function inside(wanted: number[], size: number, all: number): number {
  const last = all - size - EDGE
  return wanted.find((one) => one >= EDGE && one <= last) ?? Math.max(EDGE, Math.min(wanted[0], last))
}

/** All in the same measure: pixels from the panel's left and top. */
export function placeIn({ x, top, bottom, isEnd }: Place, menu: Size, room: Size): { left: number; top: number } {
  const [after, before] = [x, x - menu.width]
  return {
    left: inside(isEnd ? [before] : [after, before], menu.width, room.width),
    top: inside([bottom, top - menu.height], menu.height, room.height)
  }
}
