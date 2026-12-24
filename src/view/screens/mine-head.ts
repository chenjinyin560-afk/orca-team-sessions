/** Over the list of 我的: the box that narrows its rows, what else they can be narrowed down by and how they are put, and how many there are. */
import { agentOf } from '../../agents'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { clearingOwn } from '../logic/offers'
import { groupRuns, inWorkspace, NO_WORKSPACE } from '../logic/groups'
import { knownSince, listedOf, lookedAt } from '../logic/own-computers'
import { foundOwn, hadThemselves, idOf, isFolded, isNarrowed, knownOwn, type At, type OwnView } from '../logic/own-view'
import type { Rec } from '../logic/records'
import { countWords } from '../logic/what-is-listed'
import { AgentMark } from '../parts/agent-marks'
import { ListHead, type Chosen } from '../parts/list-head'
import { SearchBox } from '../parts/search-box'

const AT: Record<At, string> = { waiting: '在等我', running: '在跑', resting: '开着，没在跑', closed: '关着' }
/** With its branch, where that is not what it is called. */
const withBranch = (name: string, branch = '') => (branch && !name.endsWith(branch) ? `${name}（${branch}）` : name)

/** The workspaces that there are to choose from, in the project that was chosen: the value that `OwnView` has for each, and what it is called. */
function workspacesIn(known: Rec[], { project, workspace }: OwnView): [value: string, label: string][] {
  const there = known.filter((rec) => rec.workspace !== undefined && (project === '' || rec.project === project))
  const named = new Map(there.flatMap((rec) => (rec.workspace ? [[inWorkspace(rec), withBranch(inWorkspace(rec), rec.workspace.branch)] as const] : [])))
  // What was chosen stays there to be seen, though nothing in it is known here.
  if (workspace !== '' && workspace !== NO_WORKSPACE && !named.has(workspace)) named.set(workspace, workspace)
  const inNone = workspace === NO_WORKSPACE || there.some((rec) => rec.workspace === null)
  return [...[...named].toSorted(([a], [b]) => a.localeCompare(b, 'zh-CN', { numeric: true })), ...(inNone ? [[NO_WORKSPACE, NO_WORKSPACE] as [string, string]] : [])]
}

/** To what ran by itself, opened. It stands after the last row, and as long as older ones come in before it nobody gets there by scrolling. */
function toRuns({ state, acts }: App): void {
  const first = groupRuns(foundOwn(state))[0].name
  if (isFolded(first, state)) acts.toggleGroup(idOf(first, state.ownView))
  const head = document.querySelector<HTMLElement>('.left .group.runs')!
  head.scrollIntoView({ block: 'start' })
  head.focus({ preventScroll: true })
}

export function MineHead({ app }: { app: App }) {
  const { state, acts } = app
  const { own: { typed, reading, isStopped }, ownView: view } = state
  if (listedOf(state).length === 0) return null
  const known = knownOwn(state)
  if (known.length === 0 && knownSince(state) === null) return null // nothing to look through: the screen says so
  /** Those that there are, and those that were chosen, though none of theirs is known here. */
  const agents = new Map([...view.agents.map(agentOf), ...known.map(({ agent }) => agent)].map(({ kind, name }) => [kind, name]))
  const projects = [...new Set([view.project, ...known.map(({ project }) => project)])].filter(Boolean).toSorted((a, b) => a.localeCompare(b))
  const workspaces = workspacesIn(known, view)
  const withAgent = (kind: string) => acts.viewOwn({ agents: view.agents.includes(kind) ? view.agents.filter((one) => one !== kind) : [...view.agents, kind] })
  const [found, since] = [foundOwn(state), knownSince(state)]
  const ran = found.length - hadThemselves(found).length
  const chosen: Chosen[] = [
    ...view.agents.map((kind) => ({ label: agents.get(kind)!, without: () => withAgent(kind) })),
    ...(view.project ? [{ label: view.project, without: () => acts.viewOwn({ project: '' }) }] : []),
    ...(view.workspace ? [{ label: view.workspace, without: () => acts.viewOwn({ workspace: '' }) }] : []),
    ...(view.at ? [{ label: AT[view.at], without: () => acts.viewOwn({ at: '' }) }] : [])
  ]
  const isLooking = isNarrowed(view) && reading && !isStopped
  const select = (name: string, value: string, options: [value: string, label: string][], choose: (value: string) => void) => html`
    <select class="input" aria-label=${name} value=${value} onChange=${(event: Event) => choose((event.target as HTMLSelectElement).value)}>
      ${options.map(([one, label]) => html`<option key=${one} value=${one}>${label}</option>`)}
    </select>`
  const box = html`<${SearchBox} name="找我的会话" hint="搜标题、分支、项目、工作区、工具" words=${typed ?? view.words} isSearching=${isLooking && view.words !== ''} onType=${acts.typeOwn} onEnter=${acts.narrowNow} />`
  return html`
    <${ListHead} box=${box} chosen=${chosen} clear=${clearingOwn(app)} isOpen=${state.isNarrowing} onToggle=${acts.toggleNarrowing}>
      <div class="filters" role="group" aria-label="哪些工具的会话">
        ${[...agents].map(([kind, name]) => html`
          <button key=${kind} class=${`chip big ${view.agents.includes(kind) ? 'on' : ''}`} aria-pressed=${view.agents.includes(kind)} onClick=${() => withAgent(kind)}>
            <span class="tool"><${AgentMark} agent=${{ kind, name }} /></span>${name}</button>`)}
      </div>
      <div class="filters">
        ${select('哪个项目', view.project, [['', '所有项目'], ...projects.map((name): [string, string] => [name, name])], (project) => acts.viewOwn({ project, workspace: '' }))}
        ${workspaces.length > 0 && select('哪个工作区', view.workspace, [['', '所有工作区'], ...workspaces], (workspace) => acts.viewOwn({ workspace }))}
        ${select('现在怎样', view.at, [['', '所有状态'], ...Object.entries(AT)], (at) => acts.viewOwn({ at: at as OwnView['at'] }))}
      </div>
      <div class="filters">
        ${select('怎么分组', view.by, [['time', '按时间分组'], ...(lookedAt(state).length > 1 || view.by === 'computer' ? [['computer', '按电脑分组'] as [string, string]] : []), ['project', '按项目和工作区分组'], ['agent', '按工具分组']], (by) => acts.viewOwn({ by: by as OwnView['by'] }))}
        ${select('怎么排序', view.order, [['used', '最近的在前'], ['title', '按标题排']], (order) => acts.viewOwn({ order: order as OwnView['order'] }))}
      </div>
    <//>
    <div class="row gap6 tiny muted counted">
      <span class="grow" role="status">${countWords(found.length, isNarrowed(view), since, state.now)}</span>
      ${ran > 0 && html`<button class="link" title="它们收在列表最后，点一下过去看" onClick=${() => toRuns(app)}>${ran} 个是自动跑的</button>`}
      ${isLooking && html`<button class="link" onClick=${acts.stopLooking}>停</button>`}
      ${isNarrowed(view) && !isLooking && since !== null && html`<button class="link" onClick=${acts.lookOn}>接着找</button>`}
      ${isNarrowed(view) && html`<button class="link" onClick=${acts.showAllOwn}>看全部</button>`}
    </div>`
}
