/** 要看的, for administrators: what was found at night, the one press at the end that publishes what is ticked, and what was published before, with the way back to it. */
import type { KnowledgePage, Night, Version, Versions } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { NotDone } from '../parts/not-done'
import { NotRead, Reading } from '../parts/reading'
import { Hint, Nothing } from '../ui/states'
import { isDoing } from './acts'
import { Card } from './card'
import { isAdmin, LastDone, Now, VersionLine, type Given } from './parts'
import { outcomeOf } from './publishing'
import { FIRST_TIME, countWords, whyNoNight } from './words'

export function ToReview({ app, own }: Given) {
  const { state, acts } = own
  return html`
    <div class="knowledge-page">
      <p class="small muted">每晚整理出来的。看差别，要改的改几个字，勾上要发布的，底部一次发布。看一眼有没有人名、客户、地址，程序认不出这些。</p>
      <${Reading} read=${state.page} what="整理出来的" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Found} app=${app} own=${own} page=${page} />`}<//>
      ${state.page.value?.version && html`<${Published} app=${app} own=${own} />`}
    </div>`
}

function Found({ app, own, page }: Given & { page: KnowledgePage }) {
  const { proposals, skill, night } = page
  if (proposals.length === 0 && !skill?.draft) return html`<${Nothing} title="没有要看的">${whyNoNight(night) || '每晚整理出来的会出现在这里。'}<//>`
  return html`
    <${CutShort} night=${night} count=${proposals.filter(({ runId }) => runId === night.last?.id).length} />
    <ul class="knowledge-cards">${proposals.map((one) => html`<${Card} key=${one.id} app=${app} own=${own} page=${page} one=${one} />`)}</ul>
    <${OfSkill} own=${own} page=${page} />
    <${NotDone} what="没有做成" failure=${own.state.failed.all} />`
}

const CutShort = ({ night: { last }, count }: { night: Night; count: number }) => (
  last && last.state !== 'done' && count > 0 ? html`<${Hint}>上次没整理完，已经写好 ${count} 处。<//>` : null
)

/** What publishing changes of the skill by which every agent looks things up: that goes to every computer, so it can be read before. */
function OfSkill({ own: { state, acts }, page }: Pick<Given, 'own'> & { page: KnowledgePage }) {
  const [isOpen, setOpen] = useState(false)
  const { coming } = outcomeOf(state, page)
  const { failure, reading } = state.coming
  if (!coming) return failure ? html`<${NotRead} what="发布以后技能会换什么" failure=${failure} reading=${reading} retry=${acts.readComing} />` : null
  const { version, lines, hasWords, why, ids } = coming
  if (version === null || (ids.length === 0 && !hasWords)) return null
  return html`
    <div class="small">
      技能“团队知识”会${version === 1 ? `有第 1 版。${FIRST_TIME}` : `换成第 ${version} 版，装了它的电脑上自己换。`}<button class="link small" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : version === 1 ? '看里面写什么' : '看换了什么'}</button>
      ${isOpen && html`
        ${why && html`<div class="muted anywhere mt4">为什么：${why}</div>`}
        ${lines.length === 0 ? html`<div class="muted mt4">字没有变，只是换了次序和分组。</div>` : lines.map(({ how, line }, nth) => html`<div key=${nth} class="mt4 anywhere">${how === 'in' ? html`<${Now} text=${line} />` : html`<del class="knowledge-was">${line}</del>`}</div>`)}`}
    </div>`
}

/** Stays at the end of the page, however far down somebody is: what was just done and the way back, and under it how much goes out now, and the press. */
export function ReviewFoot({ app, own }: Given) {
  const { last, doing, failed, page: { value: page } } = own.state
  const hasAny = page !== null && (page.proposals.length > 0 || Boolean(page.skill?.draft))
  if (!isAdmin(app) || !(hasAny || last?.half === 'todo' || doing.includes('undo') || failed.undo)) return null
  return html`<div class="foot"><${LastDone} app=${app} own=${own} half="todo" />${hasAny && html`<${Publish} own=${own} page=${page} />`}</div>`
}

function Publish({ own: { state, acts }, page }: Pick<Given, 'own'> & { page: KnowledgePage }) {
  const { ticked, coming } = outcomeOf(state, page)
  const lacking = page.proposals.filter(({ lacks }) => lacks.length > 0).length
  const isBusy = isDoing(state, 'all')
  const mayGo = coming !== null && (ticked.length > 0 || (coming.hasWords && coming.version !== null))
  return html`
    <div class="row gap6 wrap">
      <span class="grow small muted">${countWords(ticked) || (page.proposals.length > 0 ? '一处也没勾' : '技能“团队知识”的新说法')}${lacking > 0 && `；${lacking} 处还差内容，不发`}</span>
      <button class="btn sm ghost" disabled=${isBusy} onClick=${acts.leaveAll}>${page.proposals.length > 1 ? '都不要' : '不要'}</button>
      <button class="btn sm pri" disabled=${isBusy || !mayGo} onClick=${acts.publishFound}>${isBusy ? '稍等…' : ticked.length > 0 ? `发布 ${ticked.length} 处` : '发布'}</button>
    </div>`
}

// ----- what was published before -----

/** So many are drawn at first, and so many more with each press. */
const [AT_FIRST, MORE] = [5, 20]

function Published({ app, own }: Given) {
  const { state, acts } = own
  const [most, setMost] = useState(AT_FIRST)
  const further = (all: Versions) => {
    if (all.versions.length < most + MORE) void acts.readOlderVersions()
    setMost(most + MORE)
  }
  return html`
    <section>
      <h3>以前发布的</h3><div class="small muted">回到哪一版，全部知识和技能“团队知识”就都是那时候的样子。</div>
      <${Reading} read=${state.versions} what="以前发布的" retry=${acts.readVersions}>${(all: Versions) => html`
        <ol class="knowledge-versions">
          ${all.versions.slice(0, most).map((one, nth) => html`<${Earlier} key=${one.id} app=${app} own=${own} one=${one} isNow=${nth === 0} />`)}
          ${!all.hasMore && all.versions.length <= most && html`<${VersionLine} nth="最早" words="还没有知识的时候" about="" end=${html`<${GoBack} own=${own} version=${0} />`} />`}
        </ol>
        ${(all.hasMore || all.versions.length > most) && html`<button class="link small" onClick=${() => further(all)}>更早的</button>`}`}<//>
    </section>`
}

const Earlier = ({ app, own, one: { id, at, name, words }, isNow }: Given & { one: Version; isNow: boolean }) => html`
  <${VersionLine} nth=${`第 ${id} 版`} words=${words} about=${`${atTime(at, app.state.now)} · ${name}`} end=${isNow ? html`<span class="tiny muted">现在用的</span>` : html`<${GoBack} own=${own} version=${id} />`}><${NotDone} what="没有回去" failure=${own.state.failed[`version ${id}`]} /><//>`

const GoBack = ({ own: { state, acts }, version }: Pick<Given, 'own'> & { version: number }) => html`<button class="btn sm ghost" disabled=${isDoing(state, `version ${version}`)} onClick=${() => acts.goBack(version)}>回到这一版</button>`
