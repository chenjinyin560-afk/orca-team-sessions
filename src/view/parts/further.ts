/** What works for nearly everybody as it is, behind one press: 更多. `words`: what is chosen in there, where somebody has chosen anything, so that nothing goes on unseen. */
import { html, useState, type Child } from '../lib/preact-htm.mjs'

export function Further({ words = '', startsOpen = false, children }: { words?: string; startsOpen?: boolean; children?: Child }) {
  const [isOpen, setOpen] = useState(startsOpen)
  return html`
    <button class="fold mt8" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="tri" aria-hidden="true">${isOpen ? '▾' : '▸'}</span><span>更多${words && !isOpen && `：${words}`}</span></button>
    ${isOpen && children}`
}
