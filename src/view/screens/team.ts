/** 团队: who is in the team, and the sessions this person may see on the server; searching them and narrowing the list down. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { groupTeam, RUNNING_SHOWN } from '../logic/groups'
import { clearing, onlyOf } from '../logic/offers'
import type { Rec } from '../logic/records'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import type { Narrowing, TeamList } from '../store'
import { Avatar } from '../parts/avatar'
import { Funnel, Search } from '../parts/icons'
import { OfferButton } from '../parts/offer-button'
import { Facts, NowOrLast, StateMark } from '../parts/marks'
import { Empty, Reading } from '../parts/reading'

const EVERY = ''

/** The search box and, under it, the filters: they stay while the list scrolls. */
export function TeamHead({ app: { state, acts } }: { app: App }) {
  const chosen = chosenFilters(state.narrowing, state.people)
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.isComposing) acts.searchNow()
  }
  return html`
    <div class="row gap6 mt8">
      <div class="searchbox grow">
        <span class="muted"><${Search} /></span>
        <input type="search" aria-label="搜索" placeholder="搜对话、文件名或命令" value=${state.typed}
          onInput=${(event: Event) => acts.type((event.target as HTMLInputElement).value)} onKeyDown=${onKey} />
        <button class="link" onClick=${acts.searchNow}>搜</button>
      </div>
      <button class=${`icon ${state.isNarrowing || chosen.length > 0 ? 'on' : ''}`} title=${state.isNarrowing ? '收起筛选' : '筛选'} aria-label=${state.isNarrowing ? '收起筛选' : '筛选'}
        aria-expanded=${state.isNarrowing} onClick=${acts.toggleNarrowing}><${Funnel} /></button>
    </div>
    ${state.isNarrowing ? html`<${Filters} app=${{ state, acts }} />` : chosen.length > 0 && html`
      <div class="filters">
        ${chosen.map(({ label, without }) => html`<button key=${label} class="chip" title="去掉这个筛选" onClick=${() => acts.narrow(without)}>${label} ×</button>`)}
        ${chosen.length > 1 && html`<${OfferButton} offer=${clearing({ state, acts })} look="ghost" />`}
      </div>`}`
}

/** The filters that are set, each with what the list is asked for without it. */
function chosenFilters({ ownerId, project, running, everyones }: Narrowing, people: { id: string; name: string }[]): { label: string; without: Narrowing }[] {
  return [
    ownerId ? { label: people.find(({ id }) => id === ownerId)?.name ?? '某人', without: { ownerId: undefined } } : null,
    project ? { label: project, without: { project: undefined } } : null,
    running ? { label: '开着的', without: { running: undefined } } : null,
    everyones ? { label: '含没共享的', without: { everyones: undefined } } : null
  ].filter((one) => one !== null)
}

function Filters({ app: { state, acts } }: { app: App }) {
  const { ownerId, project, running, everyones } = state.narrowing
  const chosen = (event: Event) => (event.target as HTMLSelectElement).value
  return html`
    <div class="filters">
      <select class="input" aria-label="谁的会话" value=${ownerId ?? EVERY} onChange=${(event: Event) => acts.narrow({ ownerId: chosen(event) || undefined })}>
        <option value=${EVERY}>所有人</option>
        ${state.people.map(({ id, name }) => html`<option key=${id} value=${id}>${name}</option>`)}
      </select>
      <select class="input" aria-label="哪个项目" value=${project ?? EVERY} onChange=${(event: Event) => acts.narrow({ project: chosen(event) || undefined })}>
        <option value=${EVERY}>所有项目</option>
        ${state.projects.map((name) => html`<option key=${name} value=${name}>${name}</option>`)}
      </select>
      <select class="input" aria-label="哪些会话" value=${everyones ? 'everyones' : running ? 'running' : EVERY}
        onChange=${(event: Event) => acts.narrow({ running: chosen(event) === 'running' || undefined, everyones: chosen(event) === 'everyones' || undefined })}>
        <option value=${EVERY}>所有状态</option>
        <option value="running">开着的</option>
        ${state.status.value?.me?.isAdmin && html`<option value="everyones">含没共享的（只有标题）</option>`}
      </select>
    </div>`
}

export function Team({ app }: { app: App }) {
  const { state, acts } = app
  return html`
    <${People} app=${app} />
    <${Reading} read=${state.team} what="会话列表" retry=${acts.readTeam}>${(list: TeamList) => html`<${Sessions} app=${app} list=${list} />`}<//>`
}

/**
 * Everyone in the team, for every member: a dot says who has a computer connected, and beside it how many of their
 * sessions run, of those this person may see. A press lists that person's sessions only; another one, everybody's again.
 */
function People({ app: { state, acts } }: { app: App }) {
  if (state.people.length === 0) return null
  const chosen = state.narrowing.ownerId
  return html`
    <div class="people" role="group" aria-label="团队成员">
      <div class="faces">${state.people.map(({ id, name, online, running }) => {
        const only = onlyOf({ state, acts }, { id, name })
        return html`
          <button key=${id} class=${`person ${chosen === id ? 'on' : ''}`} aria-pressed=${chosen === id} title=${chosen === id ? `再点一次，${only.name}` : only.name} onClick=${only.act} ...${menuOn({ kind: 'member', id }, state.menu)}>
            <${Avatar} id=${id} name=${name} size=${26} online=${online} />
            <span class="name cut">${name}</span>
            ${running > 0 && html`<span class="runs">${running} 个在运行</span>`}
          </button>`
      })}</div>
      <button class="link small everyone" onClick=${() => acts.openDialog({ kind: 'people' })}>全部 ${state.people.length} 人</button>
    </div>`
}

function Sessions({ app, list }: { app: App; list: TeamList }) {
  const { state, acts } = app
  const recs = (keys: string[]) => keys.map((key) => state.records[key]).filter(Boolean)
  const listed = recs(list.listed)
  const isAsking = state.team.reading && state.search !== list.searched
  const rows = (group: Rec[]) => group.map((rec) => html`<${SessionRow} key=${rec.key} app=${app} rec=${rec} excerpt=${list.excerpts[rec.key]} />`)
  const section = (title: string, group: Rec[], tone = '') => group.length > 0 && html`<div class=${`sec ${tone}`}>${title}<span class="n">${group.length}</span></div>${rows(group)}`
  const body = () => {
    if (listed.length === 0 && (list.searched || recs(list.active).length === 0)) return html`<${NothingFound} app=${app} searched=${list.searched} />`
    if (list.searched) {
      return html`
        <div class="sec">${listed.length >= state.limit ? `先显示 ${listed.length} 个` : `找到 ${listed.length} 个`}
          <span class="grow"></span><button class="btn sm ghost" onClick=${acts.clearSearch}>× 不搜了</button></div>
        ${rows(listed)}`
    }
    const { waiting, running, days } = groupTeam(listed, recs(list.active), state.now)
    const first = state.allRunning ? running : running.slice(0, RUNNING_SHOWN)
    return html`
      ${section('等人确认', waiting, 'warn')}
      ${section('正在运行', first.length === running.length ? running : [])}
      ${running.length > first.length && html`
        <div class="sec">正在运行<span class="n">${running.length}</span></div>${rows(first)}
        <button class="fold" onClick=${acts.showAllRunning}>▸ 还有 ${running.length - first.length} 个正在运行</button>`}
      ${days.map(([day, group]) => section(day, group))}`
  }
  return html`
    ${isAsking && html`<div class="small muted mt8" role="status">${state.search ? '正在搜索……' : '正在读取……'}</div>`}
    ${body()}
    ${state.older.failure && html`<div class="note danger mt8" role="alert">没读到更早的会话：${state.older.failure.text}</div>`}
    ${(listed.length >= state.limit || state.older.reading || state.older.failure) && html`
      <button class="btn sm ghost mt8" disabled=${state.older.reading} onClick=${acts.showOlder}>${state.older.reading ? '正在读取…' : '更早的会话'}</button>`}
    <div class="tiny muted mt12">这里是你看得到的、存在团队服务器上的会话。程序自动跑出来的不列。</div>`
}

function NothingFound({ app: { state, acts }, searched }: { app: App; searched: string }) {
  const isNarrowed = Object.keys(state.narrowing).length > 0
  if (searched || isNarrowed) {
    return html`
      <${Empty} title=${searched ? `没有找到“${searched}”` : '没有符合筛选的会话'}>
        ${searched && '在你看得到的会话里搜过了：同事共享给你的，和你自己存在服务器上的。换个词试试，文件名和命令也能搜。'}
        <div class="mt12"><button class="btn sm" onClick=${acts.clearAll}>清除搜索和筛选</button></div>
      <//>`
  }
  const isAlone = state.people.length <= 1
  const isAdmin = state.status.value?.me?.isAdmin
  return html`
    <${Empty} title=${isAlone ? '团队里还只有你' : '还没有人共享会话'}>
      ${isAlone ? `${isAdmin ? '邀请同事加入' : '等管理员邀请同事加入'}，他们共享的会话会出现在这里。` : '共享一个你的会话，同事就能在这里看到、一起操作，或者复制一份接着做。'}
      <div class="row gap6 mt12" style="justify-content:center;flex-wrap:wrap">
        ${isAlone && isAdmin && html`<button class="btn sm pri" onClick=${acts.inviteColleague}>邀请同事</button>`}
        <button class="btn sm" onClick=${() => acts.showTab('mine')}>共享我的会话</button>
      </div>
    <//>`
}

/** One session someone may see. One that is not shared with them shows its title and nothing else, and does not open. */
function SessionRow({ app: { state, acts }, rec, excerpt }: { app: App; rec: Rec; excerpt?: string }) {
  const open = () => rec.canOpen && acts.openSession(rec.key)
  const onKey = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    open()
  }
  const person = state.people.find(({ id }) => id === rec.ownerId)
  const marks = html`
    ${rec.mine && rec.visibility === 'private' && html`<span class="chip">只有我能看</span>`}
    ${!rec.canOpen && html`<span class="chip">没共享，只能看到标题</span>`}
    ${rec.canOpen && !rec.canEdit && html`<span class="chip">只能看</span>`}`
  return html`
    <div class=${`item ${rec.canOpen ? '' : 'plain'} ${state.open === rec.key ? 'cur' : ''}`} data-key=${rec.key} role=${rec.canOpen ? 'button' : undefined} tabindex=${rec.canOpen ? 0 : undefined}
      aria-disabled=${rec.canOpen ? undefined : 'true'} aria-current=${state.open === rec.key ? 'true' : undefined} onClick=${open} onKeyDown=${onKey} ...${menuOn({ kind: 'session', key: rec.key, where: 'team' }, state.menu)}>
      <${Avatar} id=${rec.ownerId} name=${rec.owner} online=${person?.online} />
      <div class="col grow">
        <div class="row gap6"><span class="t cut grow" title=${rec.title}>${rec.title}</span><${StateMark} rec=${rec} /></div>
        ${rec.canOpen && html`<${NowOrLast} rec=${rec} excerpt=${excerpt} />`}
        <${Facts} rec=${rec} now=${state.now} more=${marks} />
      </div>
      <${More} />
    </div>`
}
