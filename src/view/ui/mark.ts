/** A small sign behind the title of a row: what this belongs to, and the way there. One that belongs to several asks which. */
import { html, type Child } from '../lib/preact-htm.mjs'
import { MenuButton } from '../parts/pop'

/** One thing that it belongs to, by its name, and what shows it. */
export type Target = { label: string; act: () => void }

/** `name`: how it belongs there, before the names of what it is: 订着迭代. Nothing where it belongs to none. */
export function Mark({ name, targets, children }: { name: string; targets: Target[]; children?: Child }) {
  if (targets.length === 0) return null
  const label = `${name}：${targets.map((one) => one.label).join('、')}`
  if (targets.length > 1) return html`<${MenuButton} label=${label} look="u-mark" side="left" items=${() => targets}>${children}<//>`
  return html`<button class="u-mark" title=${label} aria-label=${label} onClick=${targets[0].act}>${children}</button>`
}
