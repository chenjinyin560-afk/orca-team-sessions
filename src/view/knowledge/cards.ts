/** The cards on which administrators decide: one difference that was found, and how the standard should read. */
import { differenceOf } from '../../../host/knowledge/standard.mjs'
import type { Fields, Idea, KnowledgePage, Proposal } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { NotDone } from '../parts/not-done'
import { isDoing } from './acts'
import { FieldsForm, isAdmin, Places, Rule, type Given } from './parts'
import { isTicked } from './publishing'
import { DEEDS } from './words'

type WithPage = Given & { page: KnowledgePage }

/** What is being changed, under `name`: `entry 17` or `proposal 3`. `save`: what the press is called. */
export function Editing({ own: { state, acts }, page, name, save, hasMore = false }: Pick<WithPage, 'own' | 'page'> & { name: string; save: string; hasMore?: boolean }) {
  const { editing } = state
  if (editing?.key !== name) return null
  return html`<${FieldsForm} fields=${editing.fields} theirs=${editing.theirs} page=${page} hasMore=${hasMore} save=${save} isBusy=${isDoing(state, name)} failure=${state.failed[name]} onType=${acts.typeEdit} onSave=${acts.saveEdit} onCancel=${acts.dropEdit} />`
}

/** One difference: of which kind, what it comes to, why, and where in the sessions. It is published together with all that is ticked. */
export function Difference({ app, own, page, one }: WithPage & { one: Proposal }) {
  const { state, acts } = own
  const { what, entries: ids, why, places, isOutdated, sure, people } = one
  const name = `proposal ${one.id}`
  if (state.editing?.key === name) return html`<${Editing} own=${own} page=${page} name=${name} save="改好了" />`
  const [first, ...others] = ids.flatMap((id) => page.entries.find((entry) => entry.id === id) ?? [])
  const fields: Fields = { when: one.when ?? '', do: one.do ?? '', good: one.good ?? '', repository: one.repository ?? '', kind: one.kind ?? '' }
  const [isBusy, mayDecide, isOn] = [isDoing(state, name), isAdmin(app), isTicked(state, one)]
  const tag = html`<span class=${`knowledge-tag ${DEEDS[what].tone}`}>${DEEDS[what].name}</span>`
  return html`
    <div class="card knowledge-card">
      <div class="row gap6">
        ${mayDecide ? html`<label class="row gap6 knowledge-tick"><input type="checkbox" checked=${isOn} aria-label=${`发布这一处：${DEEDS[what].name}，${one.when ?? first?.when ?? ''}`} onChange=${() => acts.tick(one, !isOn)} />${tag}</label>` : tag}
        ${what === 'merge' && html`<span class="tiny muted">${ids.length} 条并成一条</span>`}
        <span class="grow"></span>
        ${mayDecide && !isOn && html`<span class="tiny muted">不发</span>`}
        ${sure === 'middle' && html`<span class="tiny muted" title="它只看到做成过一部分">不太肯定</span>`}
      </div>
      ${what === 'out' ? first && html`<${Rule} entry=${first} isOut />` : html`<${Rule} entry=${fields} was=${first} />`}
      ${what === 'merge' && others.map((entry) => html`<div key=${entry.id} class="small mt4 knowledge-was">#${entry.id} ${entry.when} → ${entry.do}</div>`)}
      ${isOutdated && html`<div class="note warn mt8">整理以后，有人又改过这一条。划掉的是现在用的，看清楚再决定。</div>`}
      ${why && html`<div class="small mt8 anywhere">${why}${people > 1 ? ` ${people} 个人的会话里都有。` : ''}</div>`}
      <${Places} places=${places} onOpen=${acts.openSession} />
      ${one.editedBy && html`<div class="tiny muted mt4">${one.editedBy} 改过几个字</div>`}
      <${NotDone} what="没有做成" failure=${state.failed[name]} />
      ${mayDecide && html`
        <div class="row gap6 mt8">
          ${what !== 'out' && html`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.beginEdit(name, fields)}>改一下</button>`}
          <span class="grow"></span>
          <button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.leave(one)}>${what === 'out' ? '留着' : '不要'}</button>
        </div>`}
    </div>`
}

/** How the standard should read: a line that the agent would have in it, as it saw why things were turned down, or all of it as a member has written it. */
export function IdeaCard({ app, own: { state, acts }, idea, headings }: Given & { idea: Idea; headings: Record<string, string> }) {
  const [reason, setReason] = useState<string | null>(null)
  const { id, by, under, add, takeOut, before, after, why, isOutdated } = idea
  const isBusy = isDoing(state, `idea ${id}`)
  const lines = by ? differenceOf(before, after).filter(({ how, line }) => how !== 'same' && line.trim()) : []
  const isTheirs = by !== null && by.id !== app.state.status.value?.me?.id
  return html`
    <div class="card knowledge-card">
      <div class="small muted anywhere">${by ? `${isTheirs ? by.name : '你'} 提的标准改法` : `AI 建议改标准里的“${headings[under ?? '']}”`}${why && `：${why}`}</div>
      ${takeOut && html`<div class="mt4 knowledge-was">${takeOut}</div>`}${add && html`<div class="mt4 strong anywhere">${add}</div>`}
      ${lines.map(({ line, how }, nth) => html`<div key=${nth} class=${`small mt4 anywhere ${how === 'in' ? 'knowledge-in' : 'knowledge-was'}`}>${line}</div>`)}
      ${isOutdated && html`<div class="note warn mt8">提了以后标准又改过。这里比的是现在的标准，发布会把后来的改动也盖掉，看清楚再决定。</div>`}
      <${NotDone} what="没有做成" failure=${state.failed[`idea ${id}`]} />
      ${!isAdmin(app) ? html`<div class="tiny muted mt8">等管理员看</div>` : reason !== null ? html`
        <div class="row gap6 mt8"><input class="input grow" aria-label="为什么退回" placeholder="为什么，提的人看得到" value=${reason} onInput=${(event: Event) => setReason((event.target as HTMLInputElement).value)} />
          <button class="btn sm pri" disabled=${isBusy || !reason.trim()} onClick=${() => acts.settleIdea(id, false, reason)}>退回</button><button class="btn sm ghost" onClick=${() => setReason(null)}>取消</button></div>` : html`
        <div class="row gap6 mt8">
          <button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.settleIdea(id, true)}>${by ? '发布' : '采纳'}</button>
          <button class="btn sm" onClick=${() => acts.showPage('standard')}>看标准</button><span class="grow"></span>
          <button class="btn sm ghost" disabled=${isBusy} onClick=${() => (isTheirs ? setReason('') : acts.settleIdea(id, false))}>${isTheirs ? '退回' : '不用'}</button>
        </div>`}
    </div>`
}
