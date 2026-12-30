/** The head of a session: what it is called, whose it is and where, and the few things that can be done with it. */
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { IN_ORCA, sharing, showing, takingOver, talking, whereElse } from '../logic/offers'
import { computerOf, isHere } from '../logic/own-computers'
import { wordsOf } from '../logic/own-view'
import { isShared, titleOf, type Rec } from '../logic/records'
import { sharedWith } from '../logic/shared-with'
import { shortModel } from '../logic/states'
import { ago, inFull } from '../logic/time'
import { whyNotOpened } from '../logic/what-is-listed'
import { Search } from '../parts/icons'
import { OfferButton } from '../parts/offer-button'
import { MenuButton } from '../parts/pop'
import { StateTag } from '../parts/state-tag'
import { DetailHead } from '../ui/detail'

/** `children`: what there is to know of it besides, only where something is. */
export function SessionHead({ app, rec, children }: { app: App; rec: Rec; children?: Child }) {
  const { state, acts } = app
  const computer = rec.mine ? computerOf(state, rec) : undefined
  const { title, under } = wordsOf(rec.space ?? { name: rec.project })
  const where = rec.mine ? [title, under, computer && !isHere(computer) ? computer.name : ''] : [`${rec.owner} 的`, rec.project]
  const facts = [...where, rec.agent.name, rec.mine && isShared(rec) ? sharedWith(rec) : ''].filter(Boolean).join(' · ')
  const more = [
    rec.note && `原名：${rec.title}`, rec.space?.folder, rec.branch && `分支 ${rec.branch}`, shortModel(rec.model), rec.messages ? `${rec.messages} 条，命令和它的结果也各算一条` : '', `最后更新：${inFull(rec.updatedAt)}（${ago(rec.updatedAt, state.now)}）`
  ].filter(Boolean).join('\n')
  return html`
    <${DetailHead} title=${titleOf(rec)} tag=${html`<${StateTag} rec=${rec} />`} meta=${html`<span title=${more}>${facts}</span>`} back=${acts.closeSession} close=${acts.closeSession}
      acts=${html`<button class="icon" title="在会话里找字（Ctrl+F）" aria-label="在会话里找字" onClick=${() => acts.find()}><${Search} /></button>${rec.mine ? html`<${OfOnesOwn} app=${app} rec=${rec} />` : html`<${OfAColleague} app=${app} rec=${rec} />`}`}>${children}<//>`
}

/** Words into it, and going on with all of it by oneself. */
function OfAColleague({ app, rec }: { app: App; rec: Rec }) {
  const words = talking(app, rec)
  return html`${words && html`<${OfferButton} offer=${words} look="pri" />`}<${OfferButton} offer=${takingOver(app, rec)} look=${words ? '' : 'pri'} />`
}

function OfOnesOwn({ app, rec }: { app: App; rec: Rec }) {
  const show = showing(app, rec)
  const why = show ? whyNotOpened(rec)?.why : whereElse(app, rec)
  const copy = takingOver(app, rec)
  return html`
    ${show && !why ? html`<${OfferButton} offer=${show} look="pri" />` : why && html`<button class="btn sm pri" disabled title=${why}>${IN_ORCA}</button>`}
    ${rec.own && html`<${OfferButton} offer=${sharing(app, rec)} />`}
    <${MenuButton} label="更多操作" items=${() => [{ label: copy.name, act: copy.act }]} />`
}
