/**
 * Escape closes what is on top, wherever the focus is. A row that is hidden by the session it opened, or a button that was
 * pressed and cannot be pressed now, has lost the focus to the page itself, and the key with it: so the page listens as a
 * whole. Whatever lies over something else says here how it is closed; the one that came last is on top.
 */
import { useLayoutEffect, useRef } from '../lib/preact-htm.mjs'

/** What can be closed now, the lowest first. */
const layers: object[] = []

/**
 * @param close is called for an Escape that is for this one: nothing lies over it, and no field took the key for itself
 *   with `preventDefault`, as the search box does to empty itself. false: there was nothing to close.
 */
export function useEscape(close: () => void | false): void {
  const now = useRef(close)
  now.current = close
  useLayoutEffect(() => {
    const layer = {}
    layers.push(layer)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || layers.at(-1) !== layer) return
      if (now.current() !== false) event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      layers.splice(layers.indexOf(layer), 1)
    }
  }, [])
}
