/**
 * The line between the lists and the open session: to be dragged, or moved with the arrow keys, as the one between two
 * panes in Orca (PaneSplitResizeHandle.tsx there); a double click puts it back. While it is dragged only the page
 * changes; how wide the lists are is told once, at the end.
 */
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'

/** Neither side is made too narrow to be read. panel.css holds to the same where the panel itself is made narrower. */
const [LEAST_LISTS, LEAST_SESSION] = [240, 320]
/** Of the width of both: with an arrow key, and with Shift. */
const [STEP, BIG_STEP] = [0.02, 0.1]

const within = (wanted: number, all: number) => Math.round(Math.max(LEAST_LISTS, Math.min(wanted, all - LEAST_SESSION)))
const widthOf = (element: Element) => element.getBoundingClientRect().width

/** Stands between the two. `onWidth`: null for the width they have by themselves. */
export function Divider({ onWidth }: { onWidth: (width: number | null) => void }) {
  /** Ends the drag that goes on. */
  const end = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => end.current?.(), [])

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || end.current) return
    event.preventDefault() // or it would select the words on both sides
    const line = event.currentTarget as HTMLElement
    const both = line.parentElement!
    const [from, before] = [event.clientX, widthOf(line.previousElementSibling!)]
    let width: number | null = null
    line.setPointerCapture?.(event.pointerId)
    line.classList.add('dragged')
    const onMove = (moved: PointerEvent) => {
      if (moved.pointerId !== event.pointerId) return
      // Let go outside of the window, the button tells of it only with the next move.
      if (moved.buttons === 0) return end.current?.()
      width = within(before + moved.clientX - from, widthOf(both))
      both.style.setProperty('--p-lists', `${width}px`)
    }
    const onEnd = () => end.current?.()
    const heard: [EventTarget, string][] = [[document, 'pointerup'], [document, 'pointercancel'], [line, 'lostpointercapture'], [document.defaultView!, 'blur']]
    document.addEventListener('pointermove', onMove)
    for (const [target, what] of heard) target.addEventListener(what, onEnd)
    end.current = () => {
      end.current = null
      document.removeEventListener('pointermove', onMove)
      for (const [target, what] of heard) target.removeEventListener(what, onEnd)
      line.classList.remove('dragged')
      if (width !== null) onWidth(width)
    }
  }

  const onKey = (event: KeyboardEvent) => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    const line = event.currentTarget as HTMLElement
    const all = widthOf(line.parentElement!)
    const step = all * (event.shiftKey ? BIG_STEP : STEP)
    onWidth(within(widthOf(line.previousElementSibling!) + (event.key === 'ArrowLeft' ? -step : step), all))
  }

  return html`
    <div class="divider" role="separator" aria-orientation="vertical" aria-label="调整列表的宽度" title="拖动调整宽度，双击还原" tabindex="0"
      onPointerDown=${onDown} onKeyDown=${onKey} onDblClick=${() => onWidth(null)}></div>`
}
