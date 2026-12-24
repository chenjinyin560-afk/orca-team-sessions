/**
 * The two sides of the panel: the lists on the left, the open session on the right. Where it is narrow, the session lies
 * in the place of the lists: how wide that is, only panel.css knows, so what is on screen is asked here.
 */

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
