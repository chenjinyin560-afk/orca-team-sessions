import { html } from '../lib/preact-htm.mjs'

/** Something that is on or off, and is so as soon as it is pressed. */
export function Toggle({ on, label, isBusy = false, disabled = false, onChange }: { on: boolean; label: string; isBusy?: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return html`<button class=${`feishu-toggle ${on ? 'on' : ''}`} role="switch" aria-checked=${on} aria-label=${label} aria-busy=${isBusy} disabled=${disabled || isBusy} onClick=${() => onChange(!on)}><i></i></button>`
}
