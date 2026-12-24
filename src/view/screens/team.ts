/** 团队: who is in the team, and the sessions this person may see on the server; searching them and narrowing the list down. */
import { agentOf } from '../../agents'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { groupTeam, RUNNING, RUNNING_SHOWN, WAITING, type Group } from '../logic/groups'
import { wordsIn } from '../logic/markdown'
import { nothingFound } from '../logic/not-there'
import { clearing, onlyOf } from '../logic/offers'
import { isOnlyRead, type Rec } from '../logic/records'
import { ROLES } from '../logic/share-form'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { hasNews } from '../news'
import type { Narrowing, State, TeamList } from '../store'
import { contentsOf } from '../places'
import { Avatar } from '../parts/avatar'
import { GroupHead } from '../parts/group-head'
import { useHeldGroups } from '../parts/held-groups'
import { ListHead, type Chosen } from '../parts/list-head'
import { Facts, NowOrLast, StateMark } from '../parts/marks'
import { Empty, Reading } from '../parts/reading'
import { pressed } from '../parts/rows'
import { SearchBox } from '../parts/search-box'

const EVERY = ''

/** The search box and, under it, the filters: they stay while the list scrolls. */
export function TeamHead({ app }: { app: App }) {
  const { state, acts } = app
  const box = html`<${SearchBox} name="搜索" hint="搜对话、文件名或命令" words=${state.typed} isSearching=${isSearching(state)} onType=${acts.type} onEnter=${acts.searchNow} />`
  return html`<${ListHead} box=${box} chosen=${chosenFilters(app)} clear=${clearing(app)} isOpen=${state.isNarrowing} onToggle=${acts.toggleNarrowing}><${Filters} app=${app} /><//>`
}

/** Other words are searched for than those that the list on screen was. */
const isSearching = ({ team, search }: State) => team.reading && team.value !== null && team.value.searched !== search

function chosenFilters({ state: { narrowing: { ownerId, project, agent, running, everyones }, people }, acts }: App): Chosen[] {
  const without = (change: Narrowing) => () => acts.narrow(change)
  return [
    ownerId ? { label: people.find(({ id }) => id === ownerId)?.name ?? '某人', without: without({ ownerId: undefined }) } : null,
    project ? { label: project, without: without({ project: undefined }) } : null,
    agent ? { label: agentOf(agent).name, without: without({ agent: undefined }) } : null,
    running ? { label: '开着的', without: without({ running: undefined }) } : null,
    everyones ? { label: '含没共享的', without: without({ everyones: undefined }) } : null
  ].filter((one) => one !== null)
}

function Filters({ app: { state, acts } }: { app: App }) {
  const { ownerId, project, agent, running, everyones } = state.narrowing
  /** Those of which this panel has seen a session that is on the server. */
  const agents = new Map([...(agent ? [agentOf(agent)] : []), ...Object.values(state.records).filter(({ id }) => id !== null).map((rec) => rec.agent)].map(({ kind, name }) => [kind, name]))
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
      ${agents.size > 1 || agent ? html`
        <select class="input" aria-label="哪种工具的会话" value=${agent ?? EVERY} onChange=${(event: Event) => acts.narrow({ agent: chosen(event) || undefined })}>
          <option value=${EVERY}>所有工具</option>
          ${[...agents].toSorted(([, a], [, b]) => a.localeCompare(b)).map(([kind, name]) => html`<option key=${kind} value=${kind}>${name}</option>`)}
        </select>` : null}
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
    <${Reading} read=${state.team} what="会话列表" doing=${state.isServerSlow ? '团队服务器没有答，正在重试……' : '正在问团队服务器……'} retry=${acts.readTeam}>${(list: TeamList) => html`<${Sessions} app=${app} list=${list} />`}<//>`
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
  /** The rows are still those of the question before: of other words, another person, another project. */
  const isOutdated = state.search !== list.searched || state.narrowing !== list.narrowed
  const sought = wordsIn(list.searched)
  const rows = (keys: string[]) => recs(keys).map((rec) => html`<${SessionRow} key=${rec.key} app=${app} rec=${rec} excerpt=${list.excerpts[rec.key]} sought=${sought} />`)

  const next = list.searched ? [{ name: '', keys: listed.map(({ key }) => key) }] : groupTeam(listed, recs(list.active), state.now)
  const { box, groups } = useHeldGroups(next, contentsOf(state, 'team'))

  /** All in one row of siblings: a row that goes to another group is the same row there. */
  const group = ({ name, keys }: Group) => {
    const id = `team ${name}`
    const isFolded = state.folded.includes(id)
    const isLong = name === RUNNING && keys.length > RUNNING_SHOWN
    const head = html`<${GroupHead} key=${id} title=${name} count=${keys.length} tone=${name === WAITING ? 'warn' : ''} isFolded=${isFolded} onToggle=${() => acts.toggleGroup(id)} />`
    if (isFolded) return [head]
    if (!isLong) return [head, ...rows(keys)]
    const more = html`<button key="more" class="fold" aria-expanded=${state.allRunning} onClick=${acts.toggleAllRunning}>${state.allRunning ? `▾ 只看前 ${RUNNING_SHOWN} 个` : `▸ 还有 ${keys.length - RUNNING_SHOWN} 个正在运行`}</button>`
    return [head, ...rows(state.allRunning ? keys : keys.slice(0, RUNNING_SHOWN)), more]
  }
  const body = () => {
    if (listed.length === 0 && (list.searched || recs(list.active).length === 0)) return html`<${NothingFound} app=${app} searched=${list.searched} />`
    if (list.searched) {
      return html`
        <div class="sec"><span class="cut" title=${list.searched}>搜“${list.searched}”</span>${list.isCut ? `先显示 ${listed.length} 个` : `找到 ${listed.length} 个`}
          <span class="grow"></span><button class="btn sm ghost" onClick=${acts.clearSearch}>× 不搜了</button></div>
        ${groups.flatMap(({ keys }) => rows(keys))}`
    }
    return groups.flatMap(group)
  }
  return html`
    ${isOutdated && state.team.reading && html`<div class="asking" role="status"><span>${isSearching(state) && state.search ? `正在搜索“${state.search}”……` : '正在读取……'}</span></div>`}
    <div class=${isOutdated ? 'outdated' : ''} ref=${box}>${body()}</div>
    ${state.older.failure && html`<div class="note danger mt8" role="alert">没读到更早的会话：${state.older.failure.text}</div>`}
    ${(list.isCut || state.older.reading || state.older.failure) && html`
      <button class="btn sm ghost mt8" disabled=${state.older.reading} onClick=${acts.showOlder}>${state.older.reading ? '正在读取…' : '更早的会话'}</button>`}
    <div class="tiny muted mt12">这里是你看得到的、存在团队服务器上的会话。程序自动跑出来的不列。</div>`
}

function NothingFound({ app: { state, acts }, searched }: { app: App; searched: string }) {
  const isNarrowed = Object.keys(state.narrowing).length > 0
  if (searched || isNarrowed) {
    const person = state.people.find(({ id }) => id === state.narrowing.ownerId)
    const { title, text } = nothingFound(searched, state.narrowing, person ? { name: person.name, isMe: person.id === state.status.value?.me?.id } : null)
    return html`
      <${Empty} title=${title}>
        ${text}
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
function SessionRow({ app: { state, acts }, rec, excerpt, sought }: { app: App; rec: Rec; excerpt?: string; sought: string[] }) {
  const isOpen = state.open === rec.key
  const isNew = !isOpen && hasNews(rec, state.seen)
  const person = state.people.find(({ id }) => id === rec.ownerId)
  const marks = html`
    ${rec.mine && rec.visibility === 'private' && html`<span class="chip" title="还没有给同事看。要给，打开它再点上面的“共享”。">只有我能看</span>`}
    ${!rec.canOpen && html`<span class="chip" title=${`${rec.owner} 没有把它共享给你。你是管理员，所以看得到标题。`}>没共享，只能看到标题</span>`}
    ${rec.canOpen && isOnlyRead(rec) && html`<span class="chip" title=${`${rec.owner} 只让你看。要往里发话，请他在共享设置里选“${ROLES.edit.label}”。`}>只能看</span>`}`
  return html`
    <div class=${`item ${rec.canOpen ? '' : 'plain'} ${isOpen ? 'cur' : ''} ${isNew ? 'new' : ''}`} data-key=${rec.key} aria-current=${isOpen ? 'true' : undefined}
      ...${rec.canOpen ? pressed(() => acts.openSession(rec.key)) : { 'aria-disabled': 'true' }} ...${menuOn({ kind: 'session', key: rec.key, where: 'team' }, state.menu)}>
      <${Avatar} id=${rec.ownerId} name=${rec.owner} online=${person?.online} />
      <div class="col grow">
        <div class="row gap6"><span class="t cut grow" title=${rec.title}>${rec.title}</span>${isNew && html`<span class="unseen" role="img" aria-label="有新内容" title="你上次看过以后，又有新内容"></span>`}${state.showing.includes(rec.key) && html`<span class="tiny muted" role="status">正在打开…</span>`}<${StateMark} rec=${rec} /></div>
        ${rec.canOpen && html`<${NowOrLast} rec=${rec} excerpt=${excerpt} sought=${sought} draft=${isOpen || !rec.id ? '' : state.drafts[rec.id]} />`}
        <${Facts} rec=${rec} now=${state.now} more=${marks} />
      </div>
      <${More} />
    </div>`
}
