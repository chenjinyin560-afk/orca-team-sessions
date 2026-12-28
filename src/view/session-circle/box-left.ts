/** Over the lists: words that were got ready for a session and have not gone in. Nothing else leads back to them once their box was closed. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'

export function BoxesLeft({ app: { state: { circle, beside }, acts } }: { app: App }) {
  const [first, ...more] = circle.ready.filter(({ id, state }) => state !== 'sent' && state !== 'sending' && beside.at(-1)?.id !== id)
  if (!first) return null
  const how = first.state === 'ready' ? '备好了，还没发' : first.state === 'unsure' ? '不确定送到没有' : '没送到'
  return html`
    <div class="note plain mt8 row gap6" role="status">
      <span class="grow anywhere">框里的话${how}：${first.title}${more.length > 0 && `，另外还有 ${more.length} 段`}</span>
      <button class="link" onClick=${() => acts.openBox(first.id)}>${first.state === 'ready' ? '去发' : '去看看'}</button>
      <button class="link" onClick=${() => acts.dropBox(first.id)}>不发了</button>
    </div>`
}
