/** In the place of the words, while they are still on the computer on which an agent has written them. */
import type { AgentDraft } from '../../cli/protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'

export function WordsThere({ app: { state, acts }, draft }: { app: App; draft: AgentDraft }) {
  const isGoing = state.agentDrafts.doing.includes(`draft ${draft.id}`)
  return html`
    <div class="note plain mt8" role="status">写的字还在放它的那台电脑上，没有经过团队服务器。看的时候才取来，由服务器转一次，不存。
      <div class="mt4"><button class="btn sm pri" disabled=${isGoing} onClick=${() => void acts.bringDraftWords(draft)}>${isGoing ? '正在取…' : '看写了什么'}</button></div></div>`
}
