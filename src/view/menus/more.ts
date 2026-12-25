/** The ⋯ that opens a menu for whoever does not know of the right button, or has none. */
import { html } from '../lib/preact-htm.mjs'
import { askAt } from './asking'

/**
 * Inside a part of the panel that has a menu, in the corner of it: in sight while the part is pointed at or has the
 * focus (menu.css). It opens the same menu as a right-click there, so nothing is to be done only with one.
 */
export function More() {
  const press = (event: MouseEvent) => {
    event.stopPropagation() // the row it stands in is not pressed
    askAt(event.currentTarget as Element, 'right', event.detail === 0) // a key makes a click that counts no presses
  }
  return html`
    <button class="icon more" title="更多操作" aria-label="更多操作" aria-haspopup="menu" onClick=${press}>
      <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>
    </button>`
}
