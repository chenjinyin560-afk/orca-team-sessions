/**
 * For whom something is installed, where, and on which computers. A press on 安装 takes what was chosen last; ▾ beside it
 * opens this in place. What follows from the choice stands under it in a sentence, before anything is done.
 */
import type { Choices, How, Kind } from '../../skills/protocol'
import { html, useEffect, useState, type Child } from '../lib/preact-htm.mjs'
import { AgentMark } from '../parts/agent-marks'
import { Chevron } from '../parts/icons'
import { NotRead } from '../parts/reading'
import type { Own } from '../shell/page'
import { Switch } from '../shell/switch'
import type { SkillsActs } from './acts'
import type { SkillsState } from './state'
import { whatFollows } from './words'

type Mine = Own<SkillsState, SkillsActs>

/** `first`: the agent and the workspace of the session that this is done from; they stand in front. */
export function Where({ own: { state: { choices }, acts }, kind, value, onPick, button, onGo, first, isMoving = false }: {
  own: Mine; kind: Kind; value: How; onPick: (how: How) => void; button?: string; onGo?: () => void; first?: { agent?: string; workspaceId?: string }; isMoving?: boolean
}) {
  useEffect(() => { if (!choices.value && !choices.reading) void acts.readChoices() }, [])
  if (!choices.value) return html`<div class="skills-where">${choices.failure ? html`<${NotRead} what="能装到哪里" failure=${choices.failure} reading=${choices.reading} retry=${acts.readChoices} />` : html`<div class="small muted" role="status">正在看这台电脑上有哪些 AI……</div>`}</div>`
  return html`<${Chooser} all=${choices.value} acts=${acts} kind=${kind} value=${value} onPick=${onPick} button=${button} onGo=${onGo} first=${first} isMoving=${isMoving} />`
}

function Chooser({ all, acts, kind, value, onPick, button, onGo, first, isMoving }: {
  all: Choices; acts: SkillsActs; kind: Kind; value: How; onPick: (how: How) => void; button?: string; onGo?: () => void; first?: { agent?: string; workspaceId?: string }; isMoving: boolean
}) {
  const { where } = value
  const project = typeof where === 'object' ? where : null
  const [isInGit, setInGit] = useState<boolean | null>(null)
  useEffect(() => {
    setInGit(null)
    if (project) void acts.ask('skills.isInGit', { workspaceId: project.workspaceId }).then((answer) => setInGit(answer.ok ? answer.value : false))
  }, [project?.workspaceId])
  const put = (change: Partial<How>) => onPick({ ...value, ...change })
  const place = project ? all.workspaces.find(({ id }) => id === project.workspaceId)?.place : value.computers[0]
  const computer = all.computers.find((one) => one.place === place) ?? all.computers[0]
  const agents = computer.agents.filter((one) => kind === 'skill' || computer.withServers.includes(one.kind)).toSorted((one, other) => Number(other.kind === first?.agent) - Number(one.kind === first?.agent))
  const workspaces = all.workspaces.filter(({ place: at }) => kind === 'skill' || all.computers.some((one) => one.place === at && one.withServers.length > 0)).toSorted((one, other) => Number(other.id === first?.workspaceId) - Number(one.id === first?.workspaceId))
  const chosen = value.agents === 'all' ? [] : value.agents
  const flip = (one: string) => {
    const next = chosen.includes(one) ? chosen.filter((each) => each !== one) : [...chosen, one]
    put({ agents: next.length > 0 ? next : 'all' })
  }
  const kinds = [{ id: 'everywhere', name: '所有项目' }, ...(workspaces.length > 0 ? [{ id: 'project', name: '只这个项目' }] : []), ...(isMoving ? [] : [{ id: 'once', name: '只这一次' }])]
  const goTo = (id: string) => put({ where: id === 'project' ? { workspaceId: workspaces[0].id, git: 'mine' } : id as 'everywhere' | 'once' })
  const toggle = (at: string) => {
    const next = value.computers.includes(at) ? value.computers.filter((one) => one !== at) : [...value.computers, at]
    if (next.length > 0) put({ computers: next })
  }
  return html`
    <div class="skills-where">
      ${where !== 'once' && html`
        <div class="small muted">给哪些 AI</div>
        <div class="row gap4 wrap mt4">
          <button class=${`chip big ${value.agents === 'all' ? 'on' : ''}`} aria-pressed=${value.agents === 'all'} onClick=${() => put({ agents: 'all' })}>全部装了的</button>
          ${agents.map(({ kind: one, name }) => html`<button key=${one} class=${`chip big ${chosen.includes(one) ? 'on' : ''}`} aria-pressed=${chosen.includes(one)} title=${name} aria-label=${name} onClick=${() => flip(one)}><span class="tool"><${AgentMark} agent=${{ kind: one, name }} /></span></button>`)}
        </div>`}
      <div class="small muted mt8">装在哪</div>
      <div class="mt4"><${Switch} label="装在哪" small halves=${kinds} value=${project ? 'project' : where} pick=${goTo} /></div>
      ${project && html`
        <select class="input wide mt4" aria-label="哪个项目" value=${project.workspaceId} onChange=${(event: Event) => put({ where: { ...project, workspaceId: (event.target as HTMLSelectElement).value } })}>
          ${workspaces.map(({ id, name, project: of, place: at }) => html`<option key=${id} value=${id}>${of}${name && name !== of ? ` / ${name}` : ''}${at === 'local' ? '' : `（${all.computers.find((one) => one.place === at)?.name ?? at}）`}</option>`)}
        </select>
        ${isInGit && html`<div class="mt4"><${Switch} label="给谁" small halves=${[{ id: 'mine', name: '只我自己用' }, { id: 'code', name: '跟代码一起给大家' }]} value=${project.git} pick=${(git: string) => put({ where: { ...project, git: git as 'mine' | 'code' } })} /></div>`}`}
      ${typeof where === 'string' && where !== 'once' && all.computers.length > 1 && html`
        <div class="small muted mt8">哪台电脑</div>
        <div class="row gap4 wrap mt4">
          ${all.computers.map(({ place: at, name, isReady, why }) => html`<button key=${at} class=${`chip big ${value.computers.includes(at) ? 'on' : ''}`} aria-pressed=${value.computers.includes(at)} disabled=${!isReady && !value.computers.includes(at)} title=${why} onClick=${() => toggle(at)}>${name}</button>`)}
        </div>
        ${all.computers.some(({ isReady }) => !isReady) && html`<div class="tiny muted mt4">${all.computers.filter(({ isReady }) => !isReady).map(({ name, why }) => `${name}：${why}`).join('；')}</div>`}`}
      <div class="small mt8">${whatFollows(value, all, kind)}</div>
      ${button && html`<button class="btn sm pri mt8" onClick=${onGo}>${where === 'once' ? '用这一次' : button}</button>`}
    </div>`
}

/** A button, and beside it the one that opens the choice under its row. */
export function SplitButton({ own: { state, acts }, id, name, words, onPress }: { own: Mine; id: string; name: string; words: string; onPress: () => void }): Child {
  const doing = state.doing[id]
  return html`
    <span class="skills-split">
      <button class="btn sm" disabled=${Boolean(doing)} onClick=${onPress}>${doing ?? words}</button>
      <button class="btn sm" title="给谁、装在哪" aria-label=${`${name} 给谁、装在哪`} aria-expanded=${state.choosing?.id === id} onClick=${() => acts.choose(id)}><${Chevron} /></button>
    </span>`
}
