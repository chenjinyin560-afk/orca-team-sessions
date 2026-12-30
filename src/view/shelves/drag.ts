/**
 * Dragging a row of the team's list into one of this person's own groups, with the pointer that a mouse or a pen has. A
 * finger scrolls the list with the same move: for that, and for the keyboard, the menu of the row has all of it.
 */
import { useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'

/** Where a row can go besides a group that is there: into a new one, or out of the one that it is in. */
export const [NEW, REST] = ['new', 'rest']
/** So many pixels away it is no press any more; so near to an edge of the list it scrolls. */
const [FAR, EDGE] = [5, 36]

/** `into`: a group, `NEW` or `REST`; null where it would stay as it is. */
export type Drag = { key: string; into: string | null }
type Given = {
  /** Around the rows, each of which says its `data-key`; a head says its `data-shelf`, and what is there only meanwhile its `data-drop`. */
  box: { current: HTMLElement | null }
  isOn: boolean
  /** The group that the row of this key is in. */
  shelfOf(key: string): string | null
  drop(key: string, into: string): void
}

/** @returns `ghost` is for what goes along with the pointer */
export function useDrag(given: Given): { drag: Drag | null; ghost: { current: HTMLElement | null } } {
  const [drag, setDrag] = useState<Drag | null>(null)
  const ghost = useRef<HTMLElement | null>(null)
  const now = useRef(given)
  now.current = given
  /** `isOff`: it was called off, and the button is still down. */
  const held = useRef<{ key: string; x: number; y: number; into: string | null; isMoving: boolean; isOff?: boolean } | null>(null)

  /** Beside the pointer, wherever the page counts its places from. */
  const place = () => {
    const [one, its] = [ghost.current, held.current]
    if (!one || !its) return
    one.style.transform = 'none'
    const { left, top, width } = one.getBoundingClientRect()
    one.style.transform = `translate(${Math.min(its.x + 12, document.documentElement.clientWidth - width - 6) - left}px, ${its.y + 10 - top}px)`
  }
  useLayoutEffect(place, [drag])

  useLayoutEffect(() => {
    let frame = 0
    const view = document.defaultView!
    /** What the pointer is over now. */
    const under = ({ key, x, y }: { key: string; x: number; y: number }): string | null => {
      const { box, shelfOf } = now.current
      const at = document.elementFromPoint(x, y)
      if (!at || !box.current?.contains(at)) return null
      const of = (name: 'drop' | 'shelf' | 'key') => at.closest<HTMLElement>(`[data-${name}]`)?.dataset[name]
      const row = of('key')
      const into = of('drop') ?? of('shelf') ?? ((row && shelfOf(row)) || REST)
      return into === (shelfOf(key) ?? REST) ? null : into
    }
    const look = () => {
      const its = held.current!
      place()
      const into = under(its)
      if (into === its.into) return
      its.into = into
      setDrag({ key: its.key, into })
    }
    const scroll = () => {
      frame = 0
      const [its, list] = [held.current, now.current.box.current?.closest('.body')]
      if (!its?.isMoving || its.isOff || !list) return
      const { top, bottom } = list.getBoundingClientRect()
      const beyond = Math.min(0, its.y - top - EDGE) || Math.max(0, its.y - bottom + EDGE)
      if (beyond === 0) return
      list.scrollTop += Math.max(-EDGE, Math.min(EDGE, beyond)) / 3
      look()
      frame = view.requestAnimationFrame(scroll)
    }
    const end = () => {
      if (held.current?.isMoving) setDrag(null)
      held.current = null
      view.cancelAnimationFrame(frame)
      frame = 0
    }

    const onDown = (event: PointerEvent) => {
      end()
      const target = event.target as Element
      const row = target.closest<HTMLElement>('[data-key]')
      const { isOn, box } = now.current
      if (!isOn || event.button !== 0 || event.pointerType === 'touch' || !row || !box.current?.contains(row) || target.closest('button, input, a')) return
      held.current = { key: row.dataset.key!, x: event.clientX, y: event.clientY, into: null, isMoving: false }
    }
    const onMove = (event: PointerEvent) => {
      const its = held.current
      if (!its || its.isOff) return
      if (event.buttons === 0) return end() // it was let go where the panel does not hear of it
      if (!its.isMoving && Math.hypot(event.clientX - its.x, event.clientY - its.y) < FAR) return
      Object.assign(its, { x: event.clientX, y: event.clientY })
      if (!its.isMoving) {
        its.isMoving = true
        setDrag({ key: its.key, into: null })
      }
      look()
      if (frame === 0) scroll()
    }
    const onUp = () => {
      const its = held.current
      end()
      if (!its?.isMoving) return
      // The press that comes of letting go is none on the row.
      const swallow = (event: Event) => {
        event.preventDefault()
        event.stopPropagation()
      }
      document.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => document.removeEventListener('click', swallow, true))
      if (its.into !== null && !its.isOff) now.current.drop(its.key, its.into)
    }
    const onKey = (event: KeyboardEvent) => {
      const its = held.current
      if (event.key !== 'Escape' || !its?.isMoving || its.isOff) return
      event.preventDefault()
      event.stopPropagation()
      end()
      held.current = { ...its, isOff: true }
    }
    /** The browser would mark words, or drag a picture away, with the same move. */
    const onOwnWay = (event: Event) => held.current && event.preventDefault()
    const heard = { pointerdown: onDown, pointermove: onMove, pointerup: onUp, pointercancel: end, keydown: onKey, selectstart: onOwnWay, dragstart: onOwnWay }
    for (const [what, listener] of Object.entries(heard)) document.addEventListener(what, listener as (event: Event) => void, true)
    view.addEventListener('blur', end)
    return () => {
      for (const [what, listener] of Object.entries(heard)) document.removeEventListener(what, listener as (event: Event) => void, true)
      view.removeEventListener('blur', end)
      view.cancelAnimationFrame(frame)
    }
  }, [])
  return { drag, ghost }
}
