/** Words that may be long: two lines of them are shown, with a way to all of them where there is more. */
import { useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'

/**
 * Whether they are longer than two lines depends on how much room there is, so that is measured: when they are drawn, and
 * again whenever that changes. They stand in an element with `words` as its ref, and the class `lines2` unless `isWhole`.
 */
export function useTwoLines(shown: string): { words: { current: HTMLElement | null }; isWhole: boolean; isCut: boolean; toggle: () => void } {
  const words = useRef<HTMLElement | null>(null)
  const [isWhole, setWhole] = useState(false)
  const [isCut, setCut] = useState(false)
  useLayoutEffect(() => {
    if (isWhole) return // nothing is cut then: 收起 stays, and what fits is measured once they are folded again
    const element = words.current!
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1)
    measure()
    const watcher = new (element.ownerDocument.defaultView!.ResizeObserver)(measure)
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [isWhole, shown])
  return { words, isWhole, isCut, toggle: () => setWhole(!isWhole) }
}
