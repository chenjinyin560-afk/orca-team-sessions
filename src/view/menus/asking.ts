/**
 * How a menu is asked for: with a right-click, with the menu key or Shift+F10, or with the ⋯ of a row. All three are one
 * event that goes up through the page: a part of the panel only says with `menuOn` what it is about, and the innermost
 * part that does is what the menu is about.
 */
import type { About, OpenMenu } from './entries'
import type { Place } from './place'

/** What was said about each event on its way up. */
const abouts = new WeakMap<Event, About>()
/** For an event that no pointer made: what the menu stands at, and whether the keyboard asked for it. */
const asked = new WeakMap<Event, { place: Place; byKey: boolean }>()

/** Here Orca itself offers cutting, copying and pasting. */
export const FIELDS = 'input, textarea, select, [contenteditable]'

/**
 * What an element says to have a menu: `<div ...${menuOn({ kind: 'session', … })}>`.
 * @param open the menu that is open, for an element that is to look as if it were pointed at while the menu is its own
 */
export function menuOn(about: About, open: OpenMenu | null = null): { onContextMenu: (event: Event) => void; 'data-menu'?: 'open' } {
  const isOwn = open !== null && JSON.stringify(open.about) === JSON.stringify(about)
  return {
    onContextMenu(event) {
      if (!abouts.has(event)) abouts.set(event, about)
    },
    'data-menu': isOwn ? 'open' : undefined
  }
}

/** Asks for the menu of what `element` is part of, as a right-click on it would. The menu stands at that corner of the element. */
export function askAt(element: Element, corner: 'left' | 'right', byKey: boolean): void {
  const { MouseEvent } = element.ownerDocument.defaultView!
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  const { [corner]: x, top, bottom } = element.getBoundingClientRect()
  asked.set(event, { place: { x, top, bottom, ...(corner === 'right' && { isEnd: true }) }, byKey })
  element.dispatchEvent(event)
}

/** The menu that this event asks for; null in a field. */
export function menuFor(event: MouseEvent): OpenMenu | null {
  const [about, target] = [abouts.get(event) ?? { kind: 'panel' as const }, event.target as Element]
  if (target.closest(FIELDS)) return null
  const { clientX: x, clientY: y, button, ctrlKey } = event
  // Where the browser itself turns the menu key into this event, it names no button. A Mac's Ctrl+click names none either.
  const { place, byKey } = asked.get(event) ?? { place: { x, top: y, bottom: y }, byKey: button !== 2 && !ctrlKey }
  const block = target.closest('.md .code')
  const code = block && { text: block.textContent!, isEnd: block.nextElementSibling === null }
  const link = target.closest('a')?.getAttribute('href') ?? ''
  return { about: about.kind === 'words' && code ? { ...about, code } : about, place, byKey, selected: selectedAt(target), link }
}

/** The words that are selected, if any of them are in what was pointed at. */
function selectedAt(target: Element): string {
  const selection = document.getSelection()
  return selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(target) ? selection.toString().trim() : ''
}
