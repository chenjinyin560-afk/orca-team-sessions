/**
 * What stands over a list and stays while that scrolls: the search box, and behind the funnel what the list can be
 * narrowed down by. While that is folded away, what was chosen there stands under the box, each to be taken off by a press.
 */
import type { Child } from '../lib/preact-htm.mjs'
import { html } from '../lib/preact-htm.mjs'
import type { Offer } from '../logic/offers'
import { Funnel } from './icons'
import { OfferButton } from './offer-button'

/** One of the filters that are set: what stands on its chip, and what takes it off. */
export type Chosen = { label: string; without: () => void }

/** `box`: the search box. `clear`: all of the filters off, offered where there is more than one. `children`: the filters themselves. */
export function ListHead({ box, chosen, clear, isOpen, onToggle, children }: { box: Child; chosen: Chosen[]; clear: Offer; isOpen: boolean; onToggle: () => void; children?: Child }) {
  const name = isOpen ? '收起筛选' : '筛选'
  return html`
    <div class="row gap6 mt8">
      ${box}
      <button class=${`icon ${isOpen || chosen.length > 0 ? 'on' : ''}`} title=${name} aria-label=${name} aria-expanded=${isOpen} onClick=${onToggle}><${Funnel} /></button>
    </div>
    ${isOpen ? children : chosen.length > 0 && html`
      <div class="filters">
        ${chosen.map(({ label, without }) => html`<button key=${label} class="chip" title="去掉这个筛选" onClick=${without}>${label} ×</button>`)}
        ${chosen.length > 1 && html`<${OfferButton} offer=${clear} look="ghost" />`}
      </div>`}`
}
