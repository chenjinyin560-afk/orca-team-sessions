/** Rows that do something when they are pressed, for whoever has a mouse and for whoever has not: Enter, and the arrow keys. */

const ROWS = '.item[tabindex]'
/** `Node.DOCUMENT_POSITION_FOLLOWING`. */
const FOLLOWING = 4
const isAfter = (one: Element, other: Element) => (other.compareDocumentPosition(one) & FOLLOWING) !== 0

/** What a row says to be one: `<div class="item" ...${pressed(open)}>`. A button inside of it has its own press and Enter. `onEnter`: for a row where that key does something else than a press. */
export const pressed = (act: () => void, onEnter = act) => ({
  role: 'button',
  tabindex: 0,
  onClick(event: Event) {
    if (!(event.target as Element).closest('button')) act()
  },
  onKeyDown(event: KeyboardEvent) {
    if (event.target !== event.currentTarget || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    if (event.key === 'Enter') onEnter()
    else act()
  }
})

/** The search box over a list; up from its first row leads back there. */
const boxOver = () => document.querySelector<HTMLElement>('.left .searchbox input')

/** In a list, the arrow keys go from row to row, also from what stands in a row, as its ⋯; and from anything else in it, as the head of a group, to the row next to that. */
export function walkRows(event: KeyboardEvent): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const rows = [...(event.currentTarget as Element).querySelectorAll<HTMLElement>(ROWS)]
  const from = document.activeElement!.closest(ROWS) ?? document.activeElement!
  const next = event.key === 'ArrowDown' ? rows.find((row) => isAfter(row, from)) : rows.findLast((row) => isAfter(from, row)) ?? boxOver()
  if (!next) return
  event.preventDefault()
  next.focus()
}

/** Down from the search box. @returns whether there is a row to go to */
export function toFirstRow(): boolean {
  const first = document.querySelector<HTMLElement>(`.left ${ROWS}`)
  first?.focus()
  return Boolean(first)
}
