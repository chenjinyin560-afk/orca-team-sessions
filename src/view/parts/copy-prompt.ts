/** What somebody has to paste into a terminal by hand: the prompt for an agent that did not get it, or a command. */
import { html, useState } from '../lib/preact-htm.mjs'
import { copy } from './code'

/** Where it cannot be copied, it is there to be selected. `look`: what the button looks like where it stands; `name`: what it says. */
export function CopyPrompt({ prompt, look = '', name = '复制提示' }: { prompt: string; look?: string; name?: string }) {
  const [isCopied, setCopied] = useState<boolean | null>(null)
  return html`
    <button class=${look} onClick=${() => setCopied(copy(prompt))}>${name}</button>
    ${isCopied !== null && html` <span class="tiny" role="status">${isCopied ? '已复制' : '没有复制上。选中下面这段，自己复制'}</span>`}
    ${isCopied === false && html`<pre class="code whole" style="color:var(--p-fg)">${prompt}</pre>`}`
}
