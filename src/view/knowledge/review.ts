/** 要看的, for administrators: what was found at night, a row each, the one press at the end that publishes what is ticked, and the way to what was published before. */
import type { KnowledgePage, Night, Proposal, Version, Versions } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { NotDone } from '../parts/not-done'
import { NotRead, Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { keyOfBeside } from '../shell/page'
import { Row } from '../ui/list'
import { Hint, Nothing, TickBox } from '../ui/states'
import { besidePast, besideProposal, isDoing } from './acts'
import { isAdmin, LastDone, Now, VersionLine, type Given } from './parts'
import { gistOf, textsOf } from './proposal'
import { isTicked, outcomeOf } from './publishing'
import { countWords, DEEDS, FIRST_TIME, whyNoNight } from './words'

export function ToReview({ app, own }: Given) {
  const { state, acts } = own
  return html`<${Reading} read=${state.page} what="整理出来的" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Found} app=${app} own=${own} page=${page} />`}<//>`
}

function Found({ app, own, page }: Given & { page: KnowledgePage }) {
  const { proposals, skill, night, version } = page
  const open = app.state.beside.at(-1)
  return html`
    ${proposals.length === 0 && !skill?.draft ? html`<${Nothing} title="没有要看的">${whyNoNight(night) || '每晚整理出来的会出现在这里。'}<//>` : html`
      <${CutShort} night=${night} count=${proposals.filter(({ runId }) => runId === night.last?.id).length} />
      ${proposals.map((one) => html`<${ProposalRow} key=${one.id} own=${own} page=${page} one=${one} isOn=${open !== undefined && keyOfBeside(open) === keyOfBeside(besideProposal(one.id))} />`)}
      <${OfSkill} own=${own} page=${page} />
      <${NotDone} what="没有做成" failure=${own.state.failed.all} />`}
    ${version && html`<button class="u-further knowledge-past" onClick=${own.acts.openPast}>以前发布的 ${version.id} 版</button>`}`
}

function ProposalRow({ own: { state, acts }, page, one, isOn }: Pick<Given, 'own'> & { page: KnowledgePage; one: Proposal; isOn: boolean }) {
  const found = textsOf(page, one)
  const { text, isWarning } = gistOf(one, found)
  const isIn = isTicked(state, one)
  const failure = state.failed[`proposal ${one.id}`]
  return html`
    <${Row} id=${keyOfBeside(besideProposal(one.id))} isOn=${isOn} is="" title=${found.texts.when} open=${() => acts.openProposal(one.id)}
      lead=${html`<${TickBox} isOn=${isIn} name=${`发布：${found.texts.when}`} why=${one.lacks.length > 0 ? '还差内容，补上才能发布' : ''} onPress=${() => acts.tick(one, !isIn)} />`}
      sub=${html`${DEEDS[one.what].short} · <span class=${isWarning ? 'warnfg' : ''}>${text}</span>`} below=${failure && html`<${NotDone} what="没有做成" failure=${failure} />`} />`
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
    <div class="small muted knowledge-of-skill">
      技能“团队知识”会${version === 1 ? `有第 1 版。${FIRST_TIME}` : `换成第 ${version} 版，装了它的电脑上自己换。`}<button class="link small" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : version === 1 ? '看里面写什么' : '看换了什么'}</button>
      ${isOpen && html`
        ${why && html`<div class="anywhere mt4">为什么：${why}</div>`}
        ${lines.length === 0 ? html`<div class="mt4">字没有变，只是换了次序和分组。</div>` : lines.map(({ how, line }, nth) => html`<div key=${nth} class="mt4 anywhere">${how === 'in' ? html`<${Now} text=${line} />` : html`<del class="knowledge-was">${line}</del>`}</div>`)}`}
    </div>`
}

/** Stays at the end of the page, however far down somebody is: what was just done and the way back, and under it what to look for, how much goes out now, and the press. */
export function ReviewFoot({ app, own }: Given) {
  const { last, doing, failed, page: { value: page } } = own.state
  const hasAny = page !== null && (page.proposals.length > 0 || Boolean(page.skill?.draft))
  if (!isAdmin(app) || !(hasAny || last?.half === 'todo' || doing.includes('undo') || failed.undo)) return null
  return html`<div class="foot"><${LastDone} app=${app} own=${own} half="todo" />${hasAny && html`<${Publish} own=${own} page=${page} />`}</div>`
}

function Publish({ own: { state, acts }, page }: Pick<Given, 'own'> & { page: KnowledgePage }) {
  const { ticked, coming } = outcomeOf(state, page)
  const isBusy = isDoing(state, 'all')
  const mayGo = coming !== null && (ticked.length > 0 || (coming.hasWords && coming.version !== null))
  const goes = countWords(ticked) || (page.proposals.length > 0 ? '一处也没勾' : '技能“团队知识”的新说法')
  return html`
    <div class="row gap6 wrap">
      <span class="grow small muted" title=${goes}>${ticked.length > 0 ? '发布前看一眼：有没有人名、客户、地址' : goes}</span>
      <button class="btn sm" disabled=${isBusy} onClick=${acts.leaveAll}>${page.proposals.length > 1 ? '都不要' : '不要'}</button>
      <button class="btn sm pri" title=${goes} disabled=${isBusy || !mayGo} onClick=${acts.publishFound}>${isBusy ? '稍等…' : ticked.length > 0 ? `发布 ${ticked.length} 处` : '发布'}</button>
    </div>`
}

// ----- what was published before, on the right -----

/** So many are drawn at first, and so many more with each press. */
const [AT_FIRST, MORE] = [10, 20]

export function PastBeside({ app, own }: Given) {
  const { state, acts } = own
  const [most, setMost] = useState(AT_FIRST)
  const further = (all: Versions) => {
    if (all.versions.length < most + MORE) void acts.readOlderVersions()
    setMost(most + MORE)
  }
  return html`
    <${BesideHead} app=${app} title="以前发布的" sub="回到哪一版，全部知识和技能“团队知识”就都是那时候的样子" key=${besidePast.id} />
    <div class="body">
      <${Reading} read=${state.versions} what="以前发布的" retry=${acts.readVersions}>${(all: Versions) => html`
        <ol class="knowledge-versions">
          ${all.versions.slice(0, most).map((one, nth) => html`<${Earlier} key=${one.id} app=${app} own=${own} one=${one} isNow=${nth === 0} />`)}
          ${!all.hasMore && all.versions.length <= most && html`<${VersionLine} nth="最早" words="还没有知识的时候" about="" end=${html`<${GoBack} own=${own} version=${0} />`} />`}
        </ol>
        ${(all.hasMore || all.versions.length > most) && html`<button class="link small" onClick=${() => further(all)}>更早的</button>`}`}<//>
    </div>`
}

const Earlier = ({ app, own, one: { id, at, name, words }, isNow }: Given & { one: Version; isNow: boolean }) => html`
  <${VersionLine} nth=${`第 ${id} 版`} words=${words} about=${`${atTime(at, app.state.now)} · ${name}`} end=${isNow ? html`<span class="tiny muted">现在用的</span>` : html`<${GoBack} own=${own} version=${id} />`}><${NotDone} what="没有回去" failure=${own.state.failed[`version ${id}`]} /><//>`

const GoBack = ({ own: { state, acts }, version }: Pick<Given, 'own'> & { version: number }) => html`<button class="btn sm" disabled=${isDoing(state, `version ${version}`)} onClick=${() => acts.goBack(version)}>回到这一版</button>`
