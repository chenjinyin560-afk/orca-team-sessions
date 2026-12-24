/**
 * 标准: the team's own text about what is worth keeping, under fixed headings, for all repositories and with an addition for
 * each. Every member writes in it; what they write is tried on a few sessions first, if they like, and counts from the next run.
 */
import { differenceOf } from '../../../host/knowledge/standard.mjs'
import type { StandardChange, StandardPage, StandardTrial } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { ago, atTime } from '../logic/time'
import { AgentMark } from '../parts/agent-marks'
import { Avatar } from '../parts/avatar'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { isDoing } from './acts'
import { IdeaCard } from './cards'
import { isAdmin, LastDone, LeftOut, Select, Spin, type Given, type OwnHere } from './parts'
import type { StandardDraft } from './state'
import { DEEDS, GOING, nameOfRepository, spentWords } from './words'

const MOST_PICKED = 5
const Lock = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></svg>`

export function Standard({ app, own }: Given) {
  const { state, acts } = own
  return html`<${LastDone} app=${app} own=${own} inList /><${Reading} read=${state.standard} what="标准" retry=${acts.readStandard}>${(page: StandardPage) => html`<${Whole} app=${app} own=${own} page=${page} />`}<//>`
}

function Whole({ app, own, page }: Given & { page: StandardPage }) {
  const { state, acts } = own
  const { draft, standardOf } = state
  const repositories = [...new Set([...page.additions.map(({ repository }) => repository), ...state.page.value?.repositories ?? []])]
  const added = new Set(page.additions.map(({ repository }) => repository))
  const newest = page.history[0]
  return html`
    <div class="small mt8 inset">整理的 AI 照着它做：留什么、不留什么、怎么合并、写成什么样。管理员改，别人能提改法，从下一次整理开始算。<span class="muted">想改某一条知识，直接去改那一条；在这里写“把某句改成某句”没有用。</span></div>
    <div class="knowledge-fixed mt8"><span class="small muted">这几条不能改</span>${page.fixed.map((one) => html`<div key=${one}><${Lock} /><span>${one}</span></div>`)}</div>
    <div class="row gap6 mt12">
      <${Select} label="哪个仓库的标准" value=${standardOf} options=${[{ id: '', name: '所有仓库' }, ...repositories.map((id) => ({ id, name: `${nameOfRepository(id)}${added.has(id) ? '（另加了几句）' : ''}` }))]} pick=${acts.showStandardOf} />
      <span class="grow"></span>${!draft && html`<button class="btn sm" onClick=${acts.beginDraft}>${isAdmin(app) ? '改' : '提个改法'}</button>`}
    </div>
    ${standardOf && html`<div class="tiny muted inset mt4">在“所有仓库”的上面，${nameOfRepository(standardOf)}再加这几句。</div>`}
    ${draft ? html`<${Writing} app=${app} own=${own} page=${page} draft=${draft} />` : html`<${Shown} page=${page} repository=${standardOf} />`}
    ${page.ideas.map((idea) => html`<${IdeaCard} key=${idea.id} app=${app} own=${own} idea=${idea} headings=${Object.fromEntries(page.headings.map(({ id, name }) => [id, name]))} />`)}
    ${newest && html`<div class="row gap6 mt12 inset small"><span class="muted grow anywhere">${newest.name} ${ago(newest.at, app.state.now)}${newest.words}</span><button class="link small noshrink" onClick=${() => acts.open('standards')}>谁改过什么</button></div>`}
    ${page.trials.map((trial) => html`<${Trial} key=${trial.id} trial=${trial} now=${app.state.now} />`)}`
}

function Shown({ page: { standard, additions, headings }, repository }: { page: StandardPage; repository: string }) {
  if (repository) {
    const text = additions.find((one) => one.repository === repository)?.text
    return html`<div class=${`mt8 inset knowledge-text ${text ? '' : 'muted small'}`}>${text || '这个仓库没有另加。'}</div>`
  }
  return html`<div class="mt8 inset">${headings.map(({ id, name }) => html`<div key=${id}><div class="knowledge-heading">${name}</div><div class=${`knowledge-text ${standard[id].trim() ? '' : 'muted small'}`}>${standard[id].trim() || '没有写。'}</div></div>`)}</div>`
}

/** With a repository's addition in it. What is empty is none. */
const withAddition = (draft: StandardDraft, repository: string, text: string): StandardDraft => ({
  ...draft, additions: [...draft.additions.filter((one) => one.repository !== repository), { repository, text }]
})

function Writing({ app, own: { state, acts }, page, draft }: Given & { page: StandardPage; draft: StandardDraft }) {
  const [isTrying, setTrying] = useState(false)
  const [why, setWhy] = useState('')
  const mayDecide = isAdmin(app)
  const yes = mayDecide ? '发布' : '提给管理员'
  const repository = state.standardOf
  const isSaving = isDoing(state, 'standard')
  const isSame = JSON.stringify([draft.standard, textsOf(draft.additions)]) === JSON.stringify([page.standard, textsOf(page.additions)])
  /** Somebody else has saved since this was begun. */
  const theirs = page.id !== draft.basedOn ? page.history[0] : null
  const box = (label: string, value: string, rows: number, put: (text: string) => void) => html`<textarea class="input" rows=${rows} aria-label=${label} value=${value} onInput=${(event: Event) => put((event.target as HTMLTextAreaElement).value)}></textarea>`
  return html`
    ${repository
      ? html`<div class="mt8">${box(`只对${nameOfRepository(repository)}的话`, draft.additions.find((one) => one.repository === repository)?.text ?? '', 6, (text) => acts.typeDraft((now) => withAddition(now, repository, text)))}</div>`
      : page.headings.map(({ id, name, about }) => html`
        <div key=${id}><div class="lbl">${name}</div><div class="tiny muted">${about}</div>${box(name, draft.standard[id], 4, (text) => acts.typeDraft((now) => ({ ...now, standard: { ...now.standard, [id]: text } })))}</div>`)}
    ${theirs && html`
      <div class="note warn mt8" role="alert">
        <b>你写的时候，${theirs.name} 也改了标准：${theirs.words}。</b>先看看改了什么，要留的抄进来。
        <div class="row gap6 mt4"><button class="btn sm" onClick=${() => acts.open('standards')}>看改了什么</button><button class="btn sm ghost" onClick=${acts.overTheirs}>看过了，用我写的</button></div>
      </div>`}
    ${!mayDecide && html`<div class="lbl">为什么这样改</div><input class="input" aria-label="为什么这样改" placeholder="管理员看得到" value=${why} onInput=${(event: Event) => setWhy((event.target as HTMLInputElement).value)} />`}
    <${NotDone} what="没有做成" failure=${theirs ? undefined : state.failed.standard} />
    <div class="row gap6 mt8">
      <button class="btn sm pri" disabled=${isSame || isSaving || theirs !== null || (!mayDecide && !why.trim())} onClick=${() => acts.saveStandard(why)}>${isSaving ? GOING[yes] : yes}</button>
      ${mayDecide && html`<button class="btn sm" aria-expanded=${isTrying} disabled=${isSame} onClick=${() => setTrying(!isTrying)}>先试一下</button>`}
      <button class="btn sm ghost" disabled=${isSaving} onClick=${acts.dropDraft}>取消</button>
    </div>
    ${isTrying && html`<${Picking} own=${{ state, acts }} page=${page} onBegun=${() => setTrying(false)} />`}`
}

const textsOf = (additions: StandardDraft['additions']) => additions.filter(({ text }) => text.trim()).map(({ repository, text }) => [repository, text.trim()]).sort()

/** A few sessions, over which both texts are gone by. Nothing that comes of it is kept. */
function Picking({ own: { state, acts }, page, onBegun }: { own: OwnHere; page: StandardPage; onBegun: () => void }) {
  const { picked } = state
  const isBusy = isDoing(state, 'try')
  const begin = async () => {
    await acts.tryStandard()
    onBegun()
  }
  return html`
    <div class="card knowledge-card">
      <b>挑几个会话，两种标准各整理一遍</b>
      <div class="small muted">只是试，不进知识。最多 ${MOST_PICKED} 个，挑你知道里面有什么的。在团队服务器上试，也算进这个月的花费。</div>
      ${page.sessions.length === 0 && html`<div class="small mt8">还没有共享给全团队的会话。</div>`}
      <div class="knowledge-pick mt8">${page.sessions.map(({ id, title, owner, agent }) => html`
        <button key=${id} class=${`opt ${picked.includes(id) ? 'on' : ''}`} role="checkbox" aria-checked=${picked.includes(id)} disabled=${!picked.includes(id) && picked.length >= MOST_PICKED} onClick=${() => acts.pick(id)}>
          <span class="r sq"></span><span class="tool"><${AgentMark} agent=${agent} /></span><span class="cut grow">${title}</span><span class="tiny muted noshrink">${owner}</span>
        </button>`)}</div>
      <${NotDone} what="没有开始" failure=${state.failed.try} />
      <div class="row gap6 mt8"><button class="btn sm pri" disabled=${isBusy || picked.length === 0} onClick=${begin}>${isBusy ? '正在开始…' : `试这 ${picked.length} 个`}</button></div>
    </div>`
}

const WORDS: Record<StandardTrial['state'], string> = { waiting: '排着', running: '正在试', done: '试好了', failed: '没有试成', halted: '停下了' }

function Trial({ trial: { state, step, why, titles, outcomes, askedAt, spent }, now }: { trial: StandardTrial; now: number }) {
  const isGoing = state === 'waiting' || state === 'running'
  return html`
    <div class="card knowledge-card">
      <div class="row gap6">${isGoing && html`<${Spin} />`}<b class="grow">试一下：${WORDS[state]}</b><span class="tiny muted">${atTime(askedAt, now)}</span></div>
      <div class="tiny muted cut">${titles.map((title) => `「${title}」`).join('')}</div>
      ${isGoing && step && html`<div class="small mt4">${step}</div>`}
      ${why && html`<div class="small mt4 warnfg">${why}</div>`}
      ${outcomes.length > 0 && html`
        <div class="knowledge-sides mt8">${outcomes.map(({ name, changes, dropped }) => html`
          <div key=${name}>
            <div class="strong small">${name}，${changes.length} 处</div>
            ${changes.map((one, nth) => html`<div key=${nth} class="knowledge-give"><span class=${`knowledge-tag ${DEEDS[one.what].tone}`}>${DEEDS[one.what].name}</span> ${one.when ? `${one.when} → ${one.do}` : one.why}</div>`)}
            <${LeftOut} dropped=${dropped} />
          </div>`)}</div>
        <div class="tiny muted mt8">只是试，没有进知识。${spentWords(spent)}</div>`}
    </div>`
}

/** Beside the lists: every change of it, what differs, and the way back. */
export function StandardHistory({ app, own }: Given) {
  const { state, acts } = own
  return html`
    <${BesideHead} app=${app} title="标准改过什么" sub="改动都留着，能回到任何一次" />
    <div class="body"><${LastDone} app=${app} own=${own} /><${Reading} read=${state.standard} what="标准" retry=${acts.readStandard}>${(page: StandardPage) => html`
      ${page.history.map((one, nth) => html`<${Change} key=${one.id} own=${own} one=${one} now=${app.state.now} isNow=${nth === 0} mayDecide=${isAdmin(app)} />`)}
      <div class=${`item plain ${page.history.length === 0 ? 'first' : ''}`}><div class="col grow"><div>最早的一份</div><div class="tiny muted">装好时就有的，照一次真的整理写的</div></div>
        ${page.history.length > 0 ? isAdmin(app) && html`<button class="btn sm mid" disabled=${isDoing(state, 'standard 0')} onClick=${() => acts.standardBack(0)}>回到这一份</button>` : html`<span class="knowledge-tag ok mid">在用</span>`}</div>`}<//>
    </div>`
}

function Change({ own: { state, acts }, one, now, isNow, mayDecide }: { own: OwnHere; one: StandardChange; now: number; isNow: boolean; mayDecide: boolean }) {
  const [isOpen, setOpen] = useState(isNow)
  const { id, userId, name, at, words, repository, before, after } = one
  const lines = isOpen ? differenceOf(before, after).filter(({ how, line }) => how !== 'same' && line.trim()) : []
  return html`
    <div class=${`item plain ${isNow ? 'first' : ''}`}>
      <${Avatar} id=${userId} name=${name} />
      <div class="col grow">
        <div class="tiny muted">${name} · ${atTime(at, now)}${repository && ` · ${nameOfRepository(repository)}`}</div>
        <button class="link knowledge-more" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${words}</button>
        ${isOpen && html`<div class="mt4">${lines.map(({ line, how }, nth) => html`<div key=${nth} class=${`small anywhere ${how === 'in' ? 'knowledge-in' : 'knowledge-was'}`}>${line}</div>`)}${lines.length === 0 && html`<span class="small muted">字面上没有差别</span>`}</div>`}
        <${NotDone} what="没有回去" failure=${state.failed[`standard ${id}`]} />
      </div>
      ${isNow ? html`<span class="knowledge-tag ok mid">在用</span>` : mayDecide && html`<button class="btn sm mid" disabled=${isDoing(state, `standard ${id}`)} onClick=${() => acts.standardBack(id)}>回到这一份</button>`}
    </div>`
}
