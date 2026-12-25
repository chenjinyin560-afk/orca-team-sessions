/** The head of what a page has open beside the lists: the way back to them, or to what it was opened from, and what it is about. */
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { DetailHead } from '../ui/detail'

/** `actions`: buttons under the title; `more`: its ⋯ where there are none. `over`: small words above the title: what kind of thing it is, and where it belongs. `mark`: a picture or a sign in front of the title. `children`: what stays under it while the rest scrolls. */
export function BesideHead({ app: { state, acts }, title, over, sub, mark, actions, more, children }: { app: App; title: string; over?: Child; sub?: Child; mark?: Child; actions?: Child; more?: Child; children?: Child }) {
  const about = [over, sub].filter(Boolean)
  return html`
    <${DetailHead} title=${title} lead=${mark} meta=${about.length > 0 && about.map((one, nth) => html`<span key=${nth} class="facts">${one}</span>`)} acts=${actions} more=${more} back=${acts.closeBeside} isDeeper=${state.beside.length > 1} close=${acts.closeAllBeside}>${children}<//>`
}
