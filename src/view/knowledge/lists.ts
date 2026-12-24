/** The two lists of 知识: 要看的, on which something is decided, and 全部, all that agents find. */
import { HEADINGS } from '../../../host/knowledge/standard.mjs'
import type { Entry, KnowledgePage, Night, Run } from '../../knowledge/protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { atTime, dayOf } from '../logic/time'
import { GroupHead } from '../parts/group-head'
import { NotDone } from '../parts/not-done'
import { Empty, Reading } from '../parts/reading'
import { pressed } from '../parts/rows'
import { keyOfBeside } from '../shell/page'
import { besideEntry, isDoing } from './acts'
import { Difference, Doubted, IdeaCard, RootItem, wantsLook } from './cards'
import { FieldsForm, isAdmin, LastDone, LeftOut, LookFirst, Spin, StateTag, Why, type Given, type OwnHere } from './parts'
import { nameOfRepository, runWords, spentWords, whyNoNight } from './words'

const NAMES = Object.fromEntries(HEADINGS.map(({ id, name }) => [id, name]))

/** What came before breakfast was made last night. */
export const nightOf = (at: number, now: number): string => (dayOf(at, now) === '今天' && new Date(at).getHours() < 9 ? '昨晚' : `${atTime(at, now)} `)

/** What waits for this person on 要看的: administrators decide about all of it, the others look at what is their own. */
export const waitingFor = (app: App, { proposals, entries, ideas }: KnowledgePage): number => (
  isAdmin(app) ? proposals.length + entries.filter(wantsLook).length + ideas.length : proposals.filter(({ isOwn }) => isOwn).length
)

export function ToLook({ app, own }: Given) {
  const { state, acts } = own
  return html`<${LastDone} app=${app} own=${own} inList /><${Reading} read=${state.page} what="知识" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Waiting} app=${app} own=${own} page=${page} />`}<//>`
}

function Waiting({ app, own, page }: Given & { page: KnowledgePage }) {
  const { state, acts } = own
  const { night, ideas, roots, entries } = page
  const mayDecide = isAdmin(app)
  const [mine, others] = [page.proposals.filter(({ isOwn }) => isOwn), page.proposals.filter(({ isOwn }) => !isOwn)]
  const [asked, found] = [others.filter(({ by }) => by), others.filter(({ by }) => !by)]
  const doubted = mayDecide ? entries.filter(wantsLook) : []
  const isBusy = isDoing(state, 'all')
  const isEmpty = mine.length + others.length + doubted.length + ideas.length === 0 && !night.now && !state.writing && !state.asking
  const card = (one: (typeof others)[number]) => html`<${Difference} key=${one.id} app=${app} own=${own} page=${page} one=${one} />`
  return html`
    ${state.writing && html`
      <${FieldsForm} title="记一条" fields=${state.writing} page=${page} hasMore save=${mayDecide ? '记下来' : '提给管理员'} isBusy=${isDoing(state, 'write')} failure=${state.failed.write} onType=${acts.typeWriting} onSave=${acts.write} onCancel=${acts.dropWriting} />`}
    ${app.state.beside.length === 0 && html`<${Why} own=${own} />`}
    ${mine.map(card)}
    <${NoNight} app=${app} own=${own} night=${night} />
    ${night.now && html`<${Going} app=${app} own=${own} run=${night.now} night=${night} />`}
    ${doubted.map((entry) => html`<${Doubted} key=${entry.id} app=${app} own=${own} page=${page} entry=${entry} />`)}
    ${mayDecide && others.length > 0 && html`<${LookFirst} />`}
    ${asked.map(card)}
    ${found.length > 0 && html`
      <div class="row gap6 mt12 knowledge-top">
        <div class="col grow"><b>${night.last?.endedAt ? nightOf(night.last.endedAt, app.state.now) : ''}整理出 ${found.length} 处</b>${night.last && html`<span><button class="link small" onClick=${() => acts.openLog(night.last!.id)}>看它怎么整理的</button></span>`}</div>
        ${mayDecide ? html`
          <button class="btn sm" disabled=${isBusy} onClick=${acts.leaveAll}>都不要</button>
          <button class="btn sm pri" disabled=${isBusy} onClick=${acts.takeAll}>${isBusy ? '正在存…' : '全部收下'}</button>` : html`<span class="tiny muted">等管理员收</span>`}
      </div>
      <${NotDone} what="没有做成" failure=${state.failed.all} />
      ${found.map(card)}`}
    ${!night.now && night.last && html`<${CutShort} app=${app} own=${own} run=${night.last} />`}
    ${ideas.map((idea) => html`<${IdeaCard} key=${idea.id} app=${app} own=${own} idea=${idea} headings=${NAMES} />`)}
    ${isEmpty && !whyNoNight(night) && html`<div class="small muted inset mt8">${night.last?.state === 'done' ? '整理出来的都看过了。' : entries.length === 0 ? '还没有知识。今晚整理过就有了，也可以自己记一条。' : '现在没有要看的。'}</div>`}
    ${roots.length > 0 && html`<div class="sec">可以根治的</div>${roots.map((root, nth) => html`<${RootItem} key=${root.id} app=${app} own=${own} root=${root} isFirst=${nth === 0} />`)}`}`
}

/** Why nothing is gone through at night, and who can see to that. Writing something down by hand goes on without. */
export function NoNight({ app, own: { acts }, night, isThere = false }: Given & { night: Night; isThere?: boolean }) {
  const why = whyNoNight(night)
  if (!why) return null
  const { admins } = night
  return html`
    <div class="note warn mt8" role="status">
      ${why}
      ${isAdmin(app) ? !isThere && html`<div class="mt4"><button class="btn sm pri" onClick=${() => acts.open('night')}>${night.agent ? '去弄好' : '接上 AI'}</button></div>`
        : html`<div>等管理员${admins.length > 0 ? `（${admins.join('、')}）` : ''}弄好，好了这里自己会变。</div>`}
    </div>`
}

/** The run that goes on now on the team server: what it is at, what it has used, and the two things one may want of it. */
export function Going({ app, own: { state, acts }, run, night }: Given & { run: Run; night: Night }) {
  const isRunning = run.state === 'running'
  const spent = spentWords(run.spent, night.agent?.isPlan)
  return html`
    <div class="note plain mt8" role="status">
      <div class="row gap6">
        ${isRunning && html`<${Spin} />`}<span class="cut grow">${isRunning ? '正在整理：' : ''}${runWords(run, app.state.now)}</span>
        ${isRunning && html`<button class="btn sm" onClick=${() => acts.openLog(run.id)}>一起看</button>`}
        ${isAdmin(app) && html`<button class="btn sm ghost" disabled=${isDoing(state, 'run')} onClick=${acts.halt}>停下</button>`}
      </div>
      ${isRunning && spent && html`<div class="tiny muted mt4">到现在${spent}</div>`}
      <${NotDone} what="没有停下" failure=${state.failed.run} />
    </div>`
}

/** A run that did not come to its end: why, and what had been written by then. The knowledge is as it was. */
export function CutShort({ app, own: { state, acts }, run }: Given & { run: Run }) {
  if (run.state === 'done' || (run.state === 'halted' && !run.written?.length)) return null
  const count = run.written?.length ?? 0
  return html`
    <div class=${`note mt8 ${run.state === 'failed' ? 'warn' : 'plain'}`} role="status">
      <div>${runWords(run, app.state.now)}。${run.state === 'failed' ? '知识没有动，没读成的下次再读。' : ''}</div>
      ${run.unread.map(({ title, why }, nth) => html`<div key=${nth} class="tiny muted">${title ? `「${title}」` : '一个会话'}：${why}</div>`)}
      ${count > 0 && html`<div class="mt4">停下以前写好了 ${count} 处，没有放进来。</div>`}
      <${LeftOut} dropped=${run.dropped} />
      <${NotDone} what="没有放进来" failure=${state.failed.written} />
      <div class="row gap6 mt4">
        ${count > 0 && isAdmin(app) && html`<button class="btn sm" disabled=${isDoing(state, 'written')} onClick=${() => acts.takeWritten(run.id)}>放进来一处一处看</button>`}
        <button class="btn sm ghost" onClick=${() => acts.openLog(run.id)}>看它做了什么</button>
      </div>
    </div>`
}

// ----- 全部 -----

const matches = ({ id, when, do: act, good, kind }: Entry, words: string) => words.split(/\s+/).every((word) => `#${id} ${when} ${act} ${good} ${kind}`.toLowerCase().includes(word))

export function AllEntries({ app, own }: Given) {
  const { state, acts } = own
  return html`<${LastDone} app=${app} own=${own} inList />${app.state.beside.length === 0 && html`<${Why} own=${own} />`}<${Reading} read=${state.page} what="知识" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Groups} app=${app} own=${own} page=${page} />`}<//>`
}

function Groups({ app, own, page }: Given & { page: KnowledgePage }) {
  const { state, acts } = own
  const words = state.find.trim().toLowerCase()
  const { version } = page
  const shown = page.entries.filter((entry) => !words || matches(entry, words))
  // The repositories by name, and what is for all of them at the end.
  const groups = [...new Set(shown.map(({ repository }) => repository))].sort((a, b) => Number(a === '') - Number(b === '') || a.localeCompare(b))
  return html`
    ${!words && version && html`<div class="row gap6 mt4 inset small"><span class="muted grow">第 ${version.id} 版 · ${atTime(version.at, app.state.now)} ${version.name} ${version.words}</span><button class="link small noshrink" onClick=${() => acts.open('versions')}>以前的版本</button></div>`}
    ${!words && html`<${SkillLine} own=${own} page=${page} />`}
    ${shown.length === 0 ? html`<${Empty} title=${words ? `没有找到“${state.find.trim()}”` : '还没有知识'}>知道怎么做的话，点“记一条”。<//>`
      : groups.map((repository) => {
        const [name, rows] = [`all ${repository}`, shown.filter((entry) => entry.repository === repository).sort((a, b) => b.rank - a.rank || b.id - a.id)]
        const isFolded = !words && state.folded.includes(name)
        return html`
          <${GroupHead} key=${name} title=${repository ? nameOfRepository(repository) : '全团队（不分仓库）'} count=${rows.length} isFolded=${isFolded} onToggle=${() => acts.toggleGroup(name)} />
          ${!isFolded && rows.map((entry) => html`<${Row} key=${entry.id} app=${app} own=${own} entry=${entry} />`)}`
      })}`
}

/** How agents get at all of it, and whether they do: the skill 团队知识, this version beside the one before. */
function SkillLine({ page: { skill } }: { own: OwnHere; page: KnowledgePage }) {
  if (!skill) return null
  const { version, now, before } = skill
  if (version === 0 || !now) return html`<div class="tiny muted inset mt4">AI 靠技能“团队知识”来查这些。它还没有发布，管理员在“技能”里发布以后，大家的电脑上自己会有。</div>`
  const share = ({ looked, found }: { looked: number; found: number }) => (looked === 0 ? '还没有被查过' : `查了 ${looked} 次，找到 ${found} 次`)
  return html`<div class="tiny muted inset mt4">AI 靠技能“团队知识”第 ${version} 版来查：${share(now)}${now.useful + now.wrong > 0 ? `，说有用 ${now.useful} 次、不对 ${now.wrong} 次` : ''}。${before ? `上一版${share(before)}。` : ''}</div>`
}

/** How often an entry was looked up in the last 30 days, and what was said of it. */
export const countWords = ({ looked, useful, wrong }: Entry['counts']): string => [looked > 0 ? `查过 ${looked} 次` : '', useful > 0 ? `有用 ${useful}` : '', wrong > 0 ? `不对 ${wrong}` : ''].filter(Boolean).join(' · ')

function Row({ app, own: { acts }, entry }: Given & { entry: Entry }) {
  const key = keyOfBeside(besideEntry(entry.id))
  const top = app.state.beside.at(-1)
  const counts = countWords(entry.counts)
  return html`
    <div class=${`item ${top && keyOfBeside(top) === key ? 'cur' : ''}`} data-key=${key} ...${pressed(() => acts.openEntry(entry.id))}>
      <div class="col grow"><div class="row gap6"><span class="small muted cut grow">${entry.when}</span><${StateTag} entry=${entry} /></div><div class="lines2 anywhere">${entry.do}</div>${counts && html`<div class="tiny muted">${counts}</div>`}</div>
      ${entry.state === 'on' && html`<button class="btn sm mid" title="让一个会话照着做" onClick=${() => acts.use(entry)}>用</button>`}
    </div>`
}
