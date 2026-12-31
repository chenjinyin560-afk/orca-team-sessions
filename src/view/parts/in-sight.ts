/** What a press brings can come up below what one sees: at the end of a narrow panel, or under the bar at its foot. */
import { useLayoutEffect, useRef } from '../lib/preact-htm.mjs'

/**
 * Moves the page just as far as it takes to see what came. What was there already when the page came on screen, or goes away,
 * moves nothing.
 * @param what there is, by something that is another for each: false or nothing where there is none
 * @returns for the element that has it
 */
export function useInSight(what: string | boolean | undefined): { current: HTMLElement | null } {
  const [at, was] = [useRef<HTMLElement | null>(null), useRef(what)]
  useLayoutEffect(() => {
    if (what && what !== was.current) at.current?.scrollIntoView?.({ block: 'nearest' })
    was.current = what
  }, [what])
  return at
}
