/**
 * For a press that cannot be taken back, on a page where things change by themselves. Its button rests for a moment when
 * it has just come, when something else stands beside it than before, and when it has moved: so nobody presses it who
 * meant what was there before, or who has not seen yet what is.
 */
import type { Clock } from '../clock'
import { useEffect, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'

/** Long enough to see that something is different. */
const REST = 1_500
/** In pixels: whoever aimed at it hits it all the same. */
const NEAR = 8

type Place = { top: number; left: number }
/** On the page, however far that is scrolled: whoever scrolls knows that it moves. */
function placeOf(element: HTMLElement): Place {
  const place = { top: 0, left: 0 }
  for (let one: HTMLElement | null = element; one; one = one.offsetParent as HTMLElement | null) {
    place.top += one.offsetTop
    place.left += one.offsetLeft
  }
  return place
}

/** `moved`: it is somewhere else, or new. `changed`: what stands there is another. Null: it can be pressed. */
export type Rests = 'moved' | 'changed' | null

/**
 * @param what stands there: all that this person goes by when they press
 * @returns `at`: for the element with the button in it, whose own place does not depend on how long the button is. `isStill`: to be asked with the press, as something may have moved it that this does not hear of
 */
export function useSettled(what: string, later: Clock['later']): { at: { current: HTMLElement | null }; rests: Rests; isStill(): boolean } {
  const at = useRef<HTMLElement | null>(null)
  const before = useRef<(Place & { what: string }) | null>(null)
  const callOff = useRef<() => void>(() => {})
  const [rests, setRests] = useState<Rests>('moved')

  function isStill(): boolean {
    if (!at.current) return false
    const [was, now] = [before.current, { what, ...placeOf(at.current) }]
    before.current = now
    const isOther = was !== null && was.what !== what
    if (was !== null && !isOther && Math.abs(was.top - now.top) <= NEAR && Math.abs(was.left - now.left) <= NEAR) return true
    setRests((so) => (isOther || so === 'changed' ? 'changed' : 'moved'))
    callOff.current()
    callOff.current = later(REST, () => setRests(null))
    return false
  }

  useLayoutEffect(() => void isStill())
  useEffect(() => () => callOff.current(), [])
  return { at, rests, isStill }
}
