/** Whether somebody is at a list with the pointer: over it, or pressing on something in it. As Orca tells it for its sidebar (use-order-hold.ts there). */
import { useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'

export function useEngaged(list: { current: HTMLElement | null }): boolean {
  const [isEngaged, setEngaged] = useState(false)
  const now = useRef({ isOver: false, isPressed: false })
  useLayoutEffect(() => {
    const isIn = ({ target }: Event) => Boolean(list.current?.contains(target as Node))
    const tell = (change: { isOver?: boolean; isPressed?: boolean }) => {
      Object.assign(now.current, change)
      setEngaged(now.current.isOver || now.current.isPressed)
    }
    const onOver = (event: Event) => tell({ isOver: isIn(event) })
    // What it went out to is told by the next `pointerover`; there is none when it left the panel.
    const onOut = (event: PointerEvent) => event.relatedTarget === null && tell({ isOver: false })
    const onDown = (event: Event) => tell({ isPressed: isIn(event) })
    const onUp = () => tell({ isPressed: false })
    const heard = { pointerover: onOver, pointerout: onOut, pointerdown: onDown, pointerup: onUp, pointercancel: onUp }
    for (const [what, listener] of Object.entries(heard)) document.addEventListener(what, listener as (event: Event) => void, true)
    return () => {
      for (const [what, listener] of Object.entries(heard)) document.removeEventListener(what, listener as (event: Event) => void, true)
    }
  }, [])
  return isEngaged
}
