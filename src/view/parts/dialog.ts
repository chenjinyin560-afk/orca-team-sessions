/**
 * A dialog over the panel, and what every dialog is made of: all of the panel where that is narrow, a box in the middle
 * where it is wide. The keyboard stays in it until it is closed, and then is back where it was.
 */
import type { Child } from '../lib/preact-htm.mjs'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { useEscape } from './escape'
import { Cross } from './icons'

const CONTROLS = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]'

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

/** What the button says that only closes a dialog. `goesOn`: what was begun in it goes on without it, and nothing here can stop that. */
export const wayOut = (goesOn: boolean): string => (goesOn ? '关掉，后台接着做' : '取消')

/**
 * Where the keyboard is when a dialog opens, as in Orca's: at the first thing to choose or fill in; with nothing to
 * choose, at the button that does it. A dialog about something that cannot be taken back marks its way out with
 * `data-first`. “关闭” is never the one: Enter would close what has just been opened. null: nothing of it is there yet.
 */
const firstIn = (dialog: HTMLElement) => (
  dialog.querySelector<HTMLElement>('[data-first]') ?? dialog.querySelector('.db')?.querySelector<HTMLElement>(CONTROLS) ?? dialog.querySelector<HTMLElement>('.df .pri:not([disabled])')
)

/**
 * `filled`: something was chosen or typed in it that is lost when it closes. “取消” closes it all the same; Escape,
 * “关闭” and a press beside it are easily pressed by mistake, and ask first. `foot`: its buttons, which stay in sight
 * while the rest scrolls. `isDrawer`: it lies at the right edge, from top to bottom, for what has more to fill in than a
 * question; `sub`: under its title, what it is about. `head`: in the place of the title, which is still what it is called.
 */
export function Dialog({ title, head, sub, onClose, filled = false, isDrawer = false, foot, children }: { title: string; head?: Child; sub?: Child; onClose: () => void; filled?: boolean; isDrawer?: boolean; foot?: Child; children?: Child }) {
  const box = useRef<HTMLElement | null>(null)
  const [wasAsked, setAsked] = useState(false)
  const isAsking = filled && wasAsked
  const [stay, before] = [useRef<HTMLElement | null>(null), useRef<Element | null>(null)]
  const leave = () => {
    if (!filled) return onClose()
    before.current = document.activeElement
    setAsked(true)
  }
  // A second Escape takes back the first one.
  useEscape(() => (isAsking ? setAsked(false) : leave()))
  // The question has the keyboard, at the answer that loses nothing. Once it is gone the keyboard is where it was, unless
  // it went on by a press on something in the dialog.
  useLayoutEffect(() => {
    if (isAsking) stay.current?.focus()
    else if (before.current && !box.current!.contains(document.activeElement)) (before.current.isConnected ? before.current as HTMLElement : box.current!).focus()
  }, [isAsking])
  useFocusWhileOpen(() => box.current)
  // What is to be chosen may still be read when it opens: the dialog itself has the focus until there is a place for it,
  // or until its owner has put it somewhere.
  const isPlaced = useRef(false)
  useLayoutEffect(() => {
    if (isPlaced.current) return
    const isWaiting = document.activeElement === box.current
    const first = isWaiting ? firstIn(box.current!) : null
    isPlaced.current = !isWaiting || first !== null
    first?.focus()
  })
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dialog = box.current
      if (!dialog || event.key !== 'Tab') return
      // A question that lies over this one has the keyboard, and sees to that itself.
      if ([...document.querySelectorAll('[aria-modal=true]')].at(-1) !== dialog) return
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
  // A press beside it counts if it began there, too: words that are marked in it are easily let go of outside.
  const isBeside = (event: Event) => event.target === event.currentTarget
  const beganBeside = useRef(false)
  // It can be focused itself, so that a press on its words does not take the keyboard out of it.
  return html`
    <div class=${`mask ${isDrawer ? 'u-side' : ''}`} onPointerDown=${(event: Event) => { beganBeside.current = isBeside(event) }} onClick=${(event: Event) => beganBeside.current && isBeside(event) && leave()}>
      <div class="dlg" role="dialog" aria-modal="true" aria-label=${title} tabindex="-1" ref=${box}>
        <div class="dh"><span class="dt">${head ?? title}${sub && html`<span class="small muted u-under">${sub}</span>`}</span><button class="icon" title="关闭（Esc）" aria-label="关闭" onClick=${leave}><${Cross} /></button></div>
        <div class="db" onClick=${() => setAsked(false)}>${children}</div>
        ${isAsking ? html`
          <div key="question" class="df wrap" role="alertdialog" aria-label="不保存就关掉？">
            <span class="small asked">不保存就关掉？选好的都会没有。</span>
            <button class="btn" ref=${stay} onClick=${() => setAsked(false)}>接着选</button>
            <button class="btn danger" onClick=${onClose}>不保存，关掉</button>
          </div>` : foot && html`<div key="foot" class="df">${foot}</div>`}
      </div>
    </div>`
}

/** The button out of a dialog without doing what it is for. Once that goes on, closing the dialog does not call it off, and the button must not say so. */
export const Leave = ({ isGoingOn, onClose }: { isGoingOn: boolean; onClose: () => void }) => html`<button class="btn" onClick=${onClose}>${wayOut(isGoingOn)}</button>`

/** One of a few choices of which one holds, with a line about what it means. */
export function Choice({ on, title, about, disabled = false, onPick }: { on: boolean; title: string; about?: string; disabled?: boolean; onPick: () => void }) {
  return html`
    <button class=${`opt ${on ? 'on' : ''}`} role="radio" aria-checked=${on} disabled=${disabled} onClick=${onPick}>
      <span class="r"></span><span class="col grow"><span>${title}</span>${about && html`<span class="tiny muted">${about}</span>`}</span>
    </button>`
}

/** Something to tick, with a line about what it means. */
export function Tick({ on, title, about, disabled = false, onChange }: { on: boolean; title: string; about?: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return html`
    <button class=${`opt ${on ? 'on' : ''}`} role="checkbox" aria-checked=${on} disabled=${disabled} onClick=${() => onChange(!on)}>
      <span class="r sq"></span><span class="col grow"><span>${title}</span>${about && html`<span class="tiny muted">${about}</span>`}</span>
    </button>`
}
