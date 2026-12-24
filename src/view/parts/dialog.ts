/**
 * A dialog over the panel, and what every dialog is made of: all of the panel where that is narrow, a box in the middle
 * where it is wide. The keyboard stays in it until it is closed, and then is back where it was.
 */
import type { Child } from '../lib/preact-htm.mjs'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'

const CONTROLS = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])'

/**
 * For what opens over the panel: the focus goes to what `first` finds when it opens, and back to where it was when it closes.
 * @returns where it was
 */
export function useFocusWhileOpen(first: () => HTMLElement | null | undefined): { current: HTMLElement | null } {
  const before = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    before.current = document.activeElement as HTMLElement | null
    first()?.focus()
    return () => before.current?.focus?.()
  }, [])
  return before
}

/**
 * `filled`: something was chosen or typed in it, so a press beside it does not close it; “取消”, “关闭” and Escape do.
 * `foot`: its buttons, which stay in sight while the rest scrolls.
 */
export function Dialog({ title, onClose, filled = false, foot, children }: { title: string; onClose: () => void; filled?: boolean; foot?: Child; children?: Child }) {
  const box = useRef<HTMLElement | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  useFocusWhileOpen(() => box.current?.querySelector<HTMLElement>(CONTROLS))
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dialog = box.current
      if (!dialog) return
      // The frame closes what is on top when Escape is pressed in the panel. A button that was just pressed and cannot be
      // pressed now has lost the focus to the page, and the key with it: that one is for the dialog all the same.
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        event.preventDefault()
        return close.current()
      }
      if (event.key !== 'Tab') return
      // Tab goes round in the dialog, not on to what lies under it.
      const controls = [...dialog.querySelectorAll<HTMLElement>(CONTROLS)]
      const at = controls.indexOf(document.activeElement as HTMLElement)
      const leaves = event.shiftKey ? at <= 0 : at === controls.length - 1 || !dialog.contains(document.activeElement)
      if (!leaves || controls.length === 0) return
      event.preventDefault()
      controls.at(event.shiftKey ? -1 : 0)!.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const beside = (event: Event) => {
    if (event.target === event.currentTarget && !filled) onClose()
  }
  // It can be focused itself, so that a press on its words does not take the keyboard out of it.
  return html`
    <div class="mask" onClick=${beside}>
      <div class="dlg" role="dialog" aria-modal="true" aria-label=${title} tabindex="-1" ref=${box}>
        <div class="dh"><span class="dt">${title}</span><button class="btn sm ghost" onClick=${onClose}>关闭</button></div>
        <div class="db">${children}</div>
        ${foot && html`<div class="df">${foot}</div>`}
      </div>
    </div>`
}

/** Out of a dialog without doing what it is for. Once that goes on, it can only be left: closing the dialog does not call it off, and the button must not say so. */
export const Leave = ({ isGoingOn, onClose }: { isGoingOn: boolean; onClose: () => void }) => html`<button class="btn" onClick=${onClose}>${isGoingOn ? '关闭' : '取消'}</button>`

/** One of a few choices of which one holds, with a line about what it means. */
export function Choice({ on, title, about, disabled = false, onPick }: { on: boolean; title: string; about?: string; disabled?: boolean; onPick: () => void }) {
  return html`
    <button class=${`opt ${on ? 'on' : ''}`} role="radio" aria-checked=${on} disabled=${disabled} onClick=${onPick}>
      <span class="r"></span><span class="col grow"><span>${title}</span>${about && html`<span class="tiny muted">${about}</span>`}</span>
    </button>`
}

/** Something to tick, with a line about what it means. */
export function Tick({ on, title, about, onChange }: { on: boolean; title: string; about?: string; onChange: (on: boolean) => void }) {
  return html`
    <button class=${`opt ${on ? 'on' : ''}`} role="checkbox" aria-checked=${on} onClick=${() => onChange(!on)}>
      <span class="r sq"></span><span class="col grow"><span>${title}</span>${about && html`<span class="tiny muted">${about}</span>`}</span>
    </button>`
}
