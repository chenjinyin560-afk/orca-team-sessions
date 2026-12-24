/** The prompt for an agent that did not get it, to be pasted into its terminal by hand. */
import { html, useState } from '../lib/preact-htm.mjs'
import { copy } from './code'

/** Where it cannot be copied, it is there to be selected. `look`: what the button looks like where it stands. */
export function CopyPrompt({ prompt, look = '' }: { prompt: string; look?: string }) {
  const [isCopied, setCopied] = useState<boolean | null>(null)
  return html`
    <button class=${look} onClick=${() => setCopied(copy(prompt))}>复制提示</button>
    ${isCopied !== null && html` <span class="tiny" role="status">${isCopied ? '已复制' : '没有复制上。选中下面这段，自己复制'}</span>`}
    ${isCopied === false && html`<pre class="code whole" style="color:var(--p-fg)">${prompt}</pre>`}`
}
