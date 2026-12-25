/** The head of a group of rows, as in Orca's Session History: a press folds the group away and opens it again, and it stays in sight while its rows go by. */
import { html } from '../lib/preact-htm.mjs'
import { Chevron } from './icons'

/** Stands in the page right before its rows, beside the other groups: nothing is wrapped around a group, so that the next head takes the place of this one. */
export function GroupHead({ title, count, tone = '', isFolded, onToggle }: { title: string; count: number | string; tone?: 'warn' | 'runs' | ''; isFolded: boolean; onToggle: () => void }) {
  return html`
    <button class=${`group ${tone}`} aria-expanded=${!isFolded} onClick=${onToggle}>
      <span class="cut grow">${title}</span><span class="n">${count}</span><${Chevron} />
    </button>`
}
