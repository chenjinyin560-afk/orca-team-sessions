/** One difference between what holds and what the agents found: what it would be, why, and from where. It is published together with all that is ticked. */
import type { KnowledgePage, Proposal, Texts } from '../../knowledge/protocol'
import { html } from '../lib/preact-htm.mjs'
import { dateOf } from '../logic/time'
import { NotDone } from '../parts/not-done'
import { Hint, Tag } from '../ui/states'
import { isDoing } from './acts'
import { textsIn } from './both-changed'
import { Editing, Lines, Sessions, type Given } from './parts'
import { isTicked } from './publishing'
import { DEEDS } from './words'

export function Card({ app, own, page, one }: Given & { page: KnowledgePage; one: Proposal }) {
  const { state, acts } = own
  const { id, what, entries: ids, why, places, lacks, isOutdated, until, editedBy } = one
  const name = `proposal ${id}`
  const [first, ...others] = ids.flatMap((about) => page.entries.find((entry) => entry.id === about) ?? [])
  const texts: Texts = what === 'out' && first ? textsIn(first) : textsIn({ when: '', do: '', good: '', ...one })
  const [isOn, isBusy, isChanging] = [isTicked(state, one), isDoing(state, name), state.editing?.key === name]
  const from = [...new Map(places.filter(({ sessionId }) => sessionId !== null).map((place) => [place.sessionId, place])).values()]
  return html`
    <li class="knowledge-card">
      <input type="checkbox" checked=${isOn} disabled=${lacks.length > 0} aria-label=${`发布：${texts.when}`} onChange=${() => acts.tick(one, !isOn)} />
      <div class="grow">
        <div class="knowledge-top"><${Tag} tone=${DEEDS[what].tone}>${DEEDS[what].name}<//><b class="grow anywhere">${texts.when}</b></div>
        ${isChanging ? html`<${Editing} own=${own} name=${name} />` : html`<${Difference} one=${one} texts=${texts} was=${first && textsIn(first)} />`}
        ${others.map((entry) => html`<${Lines} key=${entry.id} texts=${textsIn(entry)} isOut />`)}
        ${lacks.length > 0 && !isChanging && html`<${Hint} tone="warn" act=${html`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.beginEdit(name)}>改</button><button class="btn sm" disabled=${isBusy} onClick=${() => acts.leave(one)}>不要这条</button>`}>还差“${lacks.join('”“')}”，会话里没有说，所以不能发布。别的照发。<//>`}
        ${isOutdated && html`<${Hint} tone="warn">整理以后，有人又改过这一条。划掉的是现在用的，看清楚再勾。<//>`}
        <div class="small muted anywhere">为什么：${why}</div>
        ${from.length > 0 && html`<div class="small muted">来自<${Sessions} sessions=${from} onOpen=${acts.openSession} /></div>`}
        <${NotDone} what="没有做成" failure=${isChanging ? undefined : state.failed[name]} />
        ${!isChanging && html`
          <div class="row gap6">
            <span class="grow tiny muted">${editedBy && `${editedBy} 改过字。`}没发的留到 ${dateOf(until, app.state.now)}</span>
            ${lacks.length === 0 && what !== 'out' && html`<button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.beginEdit(name)}>改字</button>`}
            ${lacks.length === 0 && html`<button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.leave(one)}>${what === 'out' ? '留着' : '不要'}</button>`}
          </div>`}
      </div>
    </li>`
}

/** A new one as it would be; of another one only what is different, with what it says now. */
function Difference({ one: { what }, texts, was }: { one: Proposal; texts: Texts; was: Texts | undefined }) {
  if (what === 'out') return html`<${Lines} texts=${texts} isOut isTitled />`
  return html`<${Lines} texts=${texts} was=${what === 'new' ? undefined : was} isTitled />`
}
