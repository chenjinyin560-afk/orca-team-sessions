/** Two or three of which one is on screen, side by side: the parts of a page, under the tabs on top. */
import { html } from '../lib/preact-htm.mjs'
import type { Half } from './page'

/** What a dot says to whoever points at it. */
export const WAITS = '有等你的'

export function Switch({ label, halves, value, pick, small = false, disabled = false }: { label: string; halves: Half[]; value: string; pick: (id: string) => void; small?: boolean; disabled?: boolean }) {
  return html`
    <div class=${`seg ${small ? 'sm' : ''}`} role="radiogroup" aria-label=${label}>
      ${halves.map(({ id, name, hasDot, count = 0 }) => html`
        <button key=${id} role="radio" aria-checked=${value === id} class=${value === id ? 'on' : ''} disabled=${disabled} onClick=${() => pick(id)}>${name}${count > 0 && html`<span class="n" aria-label=${`，${count} 个等你`}>${count}</span>`}${hasDot && html`<i class="unseen in" role="img" aria-label=${WAITS} title=${WAITS}></i>`}</button>`)}
    </div>`
}
