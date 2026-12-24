/** In 我的, what comes from Orca alone: the rows of sessions that nothing of ours has read, and why there are none of them. */
import type { OrcaList } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { showing } from '../logic/offers'
import type { Rec } from '../logic/records'
import { isRunning } from '../logic/states'
import { ago } from '../logic/time'
import { onlyClaudes, whyNotOpened } from '../logic/what-is-listed'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { AgentMark } from '../parts/agent-marks'
import { InChatNote } from '../parts/in-chat'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'

/** Why Claude's sessions are the only ones here, and a way to try again when asking Orca did not work. */
export function OnlyClaudes({ orca, place, retry }: { orca: OrcaList; place: string; retry: () => void }) {
  const words = onlyClaudes(orca, place)
  return words && html`<div class="small muted mt4" role="status" style="padding:0 4px">${words}${orca.kind === 'failed' && html` <button class="link" onClick=${retry}>重试</button>`}</div>`
}

/** What is known of such a session. Its title and 打开 both open it in Orca; where there is no way to do that, the row says why. */
export function ListedRow({ app, rec }: { app: App; rec: Rec }) {
  const { key, agent, title, branch, state, updatedAt, messages } = rec
  const { menu, notShown, now } = app.state
  const not = whyNotOpened(rec)
  const show = showing(app, rec)!
  const facts = [agent.name, branch && `分支 ${branch}`, ago(updatedAt, now), messages && `${messages} 条`, state === 'idle' && '在 Orca 里开着'].filter(Boolean)
  return html`
    <div class="item plain" data-key=${key} ...${menuOn({ kind: 'session', key, where: 'mine' }, menu)}>
      <span class="tool big" title=${agent.name}><${AgentMark} agent=${agent} /></span>
      <div class="col grow">
        <div class="row gap6">
          ${not
            ? html`<span class="t cut grow" title=${title}>${title}</span>`
            : html`<button class="link t cut grow" style="color:inherit;text-align:left" title=${`${title}（在 Orca 里打开）`} onClick=${show.act}>${title}</button>`}
          ${isRunning(state) && html`<span class="spin" role="img" aria-label="正在运行" title="正在运行"></span>`}
          ${state === 'waiting' && html`<span class="chip warn">在等你</span>`}
          ${!not && html`<${OfferButton} offer=${show} />`}
        </div>
        <div class="facts tiny muted"><span class="cut">${facts.join(' · ')}</span>${not && html`<span title=${not.why}>${not.words}</span>`}</div>
        <${InChatNote} app=${app} rec=${rec} />
        <${NotDone} what="没有打开" failure=${notShown[key]} />
      </div>
      <${More} />
    </div>`
}
