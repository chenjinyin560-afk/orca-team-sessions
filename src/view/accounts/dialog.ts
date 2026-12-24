/** Asked where there are several accounts to go on with: each with what is left of it, as far as Orca knows. */
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import { Choice, Dialog } from '../parts/dialog'
import { leftWords, nameWords, whatFollows } from './words'

export function AccountDialog({ app: { state, acts }, shortId }: { app: App; shortId: string }) {
  const short = state.accounts.shorts.find(({ id }) => id === shortId)
  /** By its id: which one stands where changes while this is open, as what is left of each does. */
  const [chosen, choose] = useState<string | null | undefined>(short?.others[0]?.id)
  if (!short || short.others.length === 0) return html`<${Dialog} title="换账号" onClose=${acts.closeDialog}><div class="note plain">现在不用换了：额度恢复了，或者已经换过了。</div><//>`
  const other = short.others.find(({ id }) => id === chosen)
  return html`
    <${Dialog} title=${`${short.agent.name} 换一个账号`} onClose=${acts.closeDialog}
      foot=${html`
        <button class="btn" onClick=${acts.closeDialog}>取消</button>
        <button class="btn pri" disabled=${!other || state.accounts.switching !== null} onClick=${() => other && acts.switchAccount(short, other)}>换成它</button>`}>
      <div role="radiogroup" aria-label="账号">
        ${short.others.map((one) => html`<${Choice} key=${one.id} on=${one === other} title=${nameWords(one)} about=${leftWords(one)} onPick=${() => choose(one.id)} />`)}
      </div>
      ${!other && html`<div class="note warn mt8">刚才选的那个账号现在不能用了，重新选一个。</div>`}
      <div class="small muted mt8">${whatFollows(short)}</div>
    <//>`
}
