/**
 * The two sides of the panel: the lists on the left, on the right what is open. While nothing is, the lists have all of the
 * width. Where the panel is narrow, what is open lies in the place of the lists: how wide that is, only panel.css knows, so
 * what is on screen is asked here.
 */
import { html, useLayoutEffect, useRef, type Child } from '../lib/preact-htm.mjs'

/** The open session hides the lists now. */
export const areListsHidden = (): boolean => document.querySelector('.left')?.getClientRects().length === 0

/**
 * The session that was just opened took the place of the row it was opened with, and the focus is gone with that row. The
 * conversation gets it, so that the keys that turn pages work at once. Where the row stays in sight it keeps the focus:
 * the arrow keys go on from there. A session that has put the focus somewhere itself, as into its box, is left alone.
 */
export function focusOpened(): void {
  if (!areListsHidden() || document.querySelector('.right')?.contains(document.activeElement)) return
  const conversation = document.querySelector<HTMLElement>('.right .body')
  if (!conversation) return
  conversation.tabIndex = -1
  conversation.focus({ preventScroll: true })
}

/** A row of the list that is on screen, and how far down on the screen it stands. */
type Standing = { row: HTMLElement; top: number }

/** The row with this key where it is in sight, else the first one that is. */
function standing(key: string | null): Standing | null {
  const box = document.querySelector('.left .body')
  if (!box || areListsHidden()) return null
  const { top, bottom } = box.getBoundingClientRect()
  const isInSight = (row: HTMLElement) => {
    const at = row.getBoundingClientRect()
    return at.bottom > top && at.top < bottom
  }
  const seen = [...box.querySelectorAll<HTMLElement>('[data-key]')].filter(isInSight)
  const row = seen.find((one) => one.dataset.key === key) ?? seen[0]
  return row ? { row, top: row.getBoundingClientRect().top } : null
}

/** Scrolls the list so that it stands there again, with its last line in sight as well. */
function putBack({ row, top }: Standing): void {
  const box = row.isConnected && !areListsHidden() ? row.closest('.body') : null
  if (!box) return
  const now = row.getBoundingClientRect()
  const by = Math.max(now.top - top, now.bottom - box.getBoundingClientRect().bottom)
  if (by !== 0) box.scrollTop += by
}

/**
 * Around both. How high the rows of a list are goes by how wide it is (ui/ui.css), so with the same `scrollTop` other rows
 * would be in sight as soon as something is opened or closed: the one that was pressed stays where it is on the screen.
 * `open`: its key; `width`: what somebody dragged the lists to.
 */
export function Sides({ isAlone, open, width, children }: { isAlone: boolean; open: string | null; width: number | null; children?: Child }) {
  const before = useRef({ isAlone, open })
  // While this is drawn, the page is still as it was.
  const kept = before.current.isAlone === isAlone ? null : standing(open ?? before.current.open)
  useLayoutEffect(() => {
    before.current = { isAlone, open }
    if (kept) putBack(kept)
  })
  return html`<div class=${`panes ${isAlone ? 'alone' : ''}`} style=${width === null ? '' : `--p-lists:${width}px`}>${children}</div>`
}
