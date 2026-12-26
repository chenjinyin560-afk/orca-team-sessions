/** What opens under a button and lies over the page until something else is pressed: a menu, or a few things to fill in. */
import { html, useLayoutEffect, useRef, useState, type Child } from '../lib/preact-htm.mjs'
import { useEscape } from './escape'

/** `mark` and `more`: behind the label, what tells it from others that are called alike, as the mark of an agent and where it works. */
export type MenuItem = { label: string; act: () => void; why?: string; danger?: boolean; mark?: Child; more?: string; isLine?: undefined } | { isLine: true }
export const LINE: MenuItem = { isLine: true }
/** With more than so many of a kind, a menu can be searched; and it draws so many at most, the others are found by their names. */
const [SEARCHED_FROM, MOST_DRAWN] = [8, 40]

/** Between it and the button that it hangs on, and between it and the edge of the panel. */
const [GAP, EDGE] = [6, 8]
/** It is never higher than the first; where there is less room than the second under the button, and more over it, it stands above. */
const [MOST, LEAST] = [420, 160]
/** Puts it at its button, within the panel: under it, made as low as the room there is, rather than above. */
function place(box: HTMLElement, side: 'left' | 'right', isWide: boolean): void {
  const { innerWidth: wide, innerHeight: high } = box.ownerDocument.defaultView!
  const { style } = box
  const at = box.parentElement!.getBoundingClientRect()
  if (isWide) style.minWidth = `${Math.min(at.width, wide - 2 * EDGE)}px`
  style.maxHeight = `${MOST}px`
  const [under, over] = [high - at.bottom - GAP - EDGE, at.top - GAP - EDGE]
  const isAbove = under < Math.min(box.offsetHeight, LEAST) && over > under
  style.maxHeight = `${Math.max(0, Math.min(isAbove ? over : under, MOST))}px`
  style.top = isAbove ? 'auto' : `${at.bottom + GAP}px`
  style.bottom = isAbove ? `${high - at.top + GAP}px` : 'auto'
  const left = side === 'right' ? at.right - box.offsetWidth : at.left
  style.left = `${Math.max(EDGE, Math.min(left, wide - EDGE - box.offsetWidth))}px`
}

/** Lies over all of the panel, at what it was opened from, until something else is pressed or Escape. `isWide`: as wide as its button at least. */
export function Pop({ label, side = 'left', role = 'menu', isWide = false, onClose, children }: { label: string; side?: 'left' | 'right'; role?: 'menu' | 'dialog'; isWide?: boolean; onClose: () => void; children?: Child }) {
  const box = useRef<HTMLElement | null>(null)
  useEscape(onClose)
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const outside = (event: Event) => {
      if (!box.current?.parentElement?.contains(event.target as Node)) onClose()
    }
    /** Its button moves with what it stands in, and when the panel is made wider or narrower. */
    const again = () => { if (box.current) place(box.current, side, isWide) }
    const follow = (event: Event) => { if (!box.current?.contains(event.target as Node)) again() }
    const window = document.defaultView!
    document.addEventListener('pointerdown', outside)
    document.addEventListener('scroll', follow, true)
    window.addEventListener('resize', again)
    // Over everything, so that no half of the panel and no dialog cuts it off.
    box.current?.showPopover?.()
    place(box.current!, side, isWide)
    // What is chosen already is in sight, and has the focus where it is marked so.
    box.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'center' })
    const first = box.current?.querySelector<HTMLElement>('[data-first=true]') ?? box.current?.querySelector<HTMLElement>('button:not([disabled]), input, select')
    first?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', again)
      if (before?.isConnected) before.focus()
    }
  }, [])
  // Each time, as what is in it can be read only now, and be wider then.
  useLayoutEffect(() => place(box.current!, side, isWide))
  const onKey = (event: KeyboardEvent) => {
    if (role !== 'menu' || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    const all = [...box.current!.querySelectorAll<HTMLElement>('button:not([disabled])')]
    const at = all.indexOf(document.activeElement as HTMLElement)
    all.at(at < 0 && event.key === 'ArrowUp' ? -1 : (at + (event.key === 'ArrowDown' ? 1 : -1)) % all.length)?.focus()
    event.preventDefault()
    event.stopPropagation() // the list under it has arrow keys of its own
  }
  return html`<div class="menu feishu-pop" popover="manual" role=${role} aria-label=${label} ref=${box} onKeyDown=${onKey}>${children}</div>`
}

/** What stands in a menu, one under the other. Those with something behind their label are the ones that there can be many of. */
function Entries({ items, close }: { items: MenuItem[]; close: () => void }) {
  const [words, setWords] = useState('')
  const many = items.filter((one) => !one.isLine && one.more !== undefined)
  const wanted = words.trim().toLowerCase().split(/\s+/)
  const found = many.filter((one) => !one.isLine && wanted.every((word) => `${one.label} ${one.more}`.toLowerCase().includes(word)))
  const drawn = new Set(found.slice(0, MOST_DRAWN))
  const press = (one: MenuItem) => {
    if (one.isLine || one.why) return
    close()
    one.act()
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.isComposing && found[0]) press(found[0])
  }
  return html`
    ${many.length > SEARCHED_FROM && html`<input class="input feishu-find" type="search" aria-label="在这些里搜" placeholder="搜名字、项目" value=${words} onInput=${(event: Event) => setWords((event.target as HTMLInputElement).value)} onKeyDown=${onKey} />`}
    ${items.map((one, at) => (one.isLine ? html`<div key=${at} class="line"></div>` : (one.more === undefined || drawn.has(one)) && html`
      <button key=${at} class=${`entry ${one.danger ? 'danger' : ''} ${one.more === undefined ? '' : 'feishu-one'}`} role="menuitem" disabled=${Boolean(one.why)} title=${one.why ?? (one.more === undefined ? undefined : one.label)} onClick=${() => press(one)}>
        ${one.more === undefined ? one.label : html`<span class="cut">${one.label}</span><span class="tiny muted">${one.mark && html`<span class="tool">${one.mark}</span>`}<span class="cut">${one.more}</span></span>`}</button>`))}
    ${words && found.length === 0 ? html`<div class="pad small muted">没有找到</div>` : found.length > MOST_DRAWN && html`<div class="pad small muted">还有 ${found.length - MOST_DRAWN} 个，搜名字就能找到</div>`}`
}

/** A button with a menu. `items` are made when it is opened. */
export function MenuButton({ label, look = 'icon', side = 'right', items, disabled = false, children }: { label: string; look?: string; side?: 'left' | 'right'; items: () => (MenuItem | null | false)[]; disabled?: boolean; children?: Child }) {
  const [isOpen, setOpen] = useState(false)
  const close = () => setOpen(false)
  const press = (event: Event) => {
    event.stopPropagation() // the row that it stands in is not pressed
    setOpen(!isOpen)
  }
  return html`
    <span class="feishu-anchor" onClick=${(event: Event) => event.stopPropagation()}>
      <button class=${look} title=${label} aria-label=${label} aria-haspopup="menu" aria-expanded=${isOpen} disabled=${disabled} onClick=${press}>${children ?? html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>`}</button>
      ${isOpen && html`<${Pop} label=${label} side=${side} onClose=${close}><${Entries} items=${items().filter((one) => one !== null && one !== false)} close=${close} /><//>`}
    </span>`
}
