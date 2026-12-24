/** What was found at night, on 要看的: how much it is, the one press that publishes what is ticked, and what will be different by that. The cards are in `cards.ts`. */
import type { KnowledgePage } from '../../knowledge/protocol'
import { html, useState, type Child } from '../lib/preact-htm.mjs'
import { NotDone } from '../parts/not-done'
import { NotRead } from '../parts/reading'
import { isDoing } from './acts'
import { isAdmin, type Given } from './parts'
import { isFound, outcomeOf, type Outcome } from './publishing'

/** `when`: which night that was. `children`: the cards. */
export function Found({ app, own, page, when, children }: Given & { page: KnowledgePage; when: string; children?: Child }) {
  const { state, acts } = own
  const count = page.proposals.filter(isFound).length
  const mayDecide = isAdmin(app)
  if (count === 0 && !(mayDecide && page.skill?.draft)) return null
  const outcome = outcomeOf(state, page)
  const { ticked, coming } = outcome
  const { last } = page.night
  const isBusy = isDoing(state, 'all')
  const hasAny = ticked > 0 || Boolean(coming?.hasWords && coming.version !== null)
  return html`
    <div class="row gap6 mt12 knowledge-top">
      <div class="col grow"><b>${count > 0 ? `${when}整理出 ${count} 处${mayDecide ? '' : '，等管理员发布'}` : '整理的 AI 改了技能“团队知识”的说法'}</b>${last && html`<span><button class="link small" onClick=${() => acts.openLog(last.id)}>看它怎么整理的</button></span>`}</div>
      ${mayDecide && html`
        <button class="btn sm" disabled=${isBusy} onClick=${acts.leaveAll}>${count > 1 ? '都不要' : '不要'}</button>
        <button class="btn sm pri" disabled=${isBusy || !hasAny || coming === null} onClick=${acts.publishFound}>${isBusy ? '稍等…' : ticked > 0 ? `发布 ${ticked} 处` : '发布'}</button>`}
    </div>
    ${mayDecide && html`<${Then} key=${count > 0 ? 'found' : 'words'} own=${own} page=${page} outcome=${outcome} hasAny=${hasAny} isOpenAtFirst=${count === 0} />`}
    <${NotDone} what="没有做成" failure=${state.failed.all} />
    ${children}`
}

/** What comes of the press: for everybody's agents, and in the skill by which they look things up. */
function Then({ own: { state, acts }, page: { skill }, outcome: { ticked, left, coming }, hasAny, isOpenAtFirst }: Pick<Given, 'own'> & { page: KnowledgePage; outcome: Outcome; hasAny: boolean; isOpenAtFirst: boolean }) {
  const [isOpen, setOpen] = useState(isOpenAtFirst)
  const leftOut = left > 0 && `没勾的 ${left} 处不发，还留在这里。`
  const { failure, reading } = state.coming
  if (!coming && failure) return html`<${NotRead} what="发布以后会换什么" failure=${failure} reading=${reading} retry=${acts.readComing} />`
  if (!coming) return html`<div class="note plain mt8" role="status">${leftOut}${ticked > 0 || skill?.draft ? '正在看发布以后会换什么…' : ''}</div>`
  if (!hasAny) return html`<div class="note plain mt8">${leftOut}</div>`
  const { version, lines, why } = coming
  return html`
    <div class="note plain mt8">
      发布以后，大家的 AI 下次就用新的。${skill && (version === null ? `只改了内容，“团队知识”还是第 ${skill.version} 版。` : version === 1 ? '技能“团队知识”有了第 1 版，每个人的电脑上自己会有。' : `“团队知识”换成第 ${version} 版。`)}${leftOut}
      ${version !== null && html`<button class="link small" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : version === 1 ? '里面写了什么' : '差在哪'}</button>`}
      ${version !== null && isOpen && html`
        ${why && html`<div class="small muted mt4 anywhere">为什么改说法：${why}</div>`}
        ${lines.map(({ how, line }, nth) => html`<div key=${nth} class=${`small mt4 anywhere ${how === 'in' ? 'knowledge-in' : 'knowledge-was'}`}>${line}</div>`)}
        ${lines.length === 0 && html`<div class="small muted mt4">字一个没变，只是换了次序和分组。</div>`}`}
    </div>`
}
