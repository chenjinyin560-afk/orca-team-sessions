/** For whom something is installed, where, and on which computers: the three questions, as fields of a drawer. What follows from the answers stands under them in a sentence, before anything is done. */
import type { Choices, How, Kind } from '../../skills/protocol'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { Choice, Tick } from '../parts/dialog'
import { Picker } from '../parts/picker'
import type { Own } from '../shell/page'
import { Field } from '../ui/form'
import { Problem, Waiting } from '../ui/states'
import type { SkillsActs } from './acts'
import type { SkillsState } from './state'
import { whatFollows } from './words'

type Given = { own: Own<SkillsState, SkillsActs>; kind: Kind; how: How; onPick: (how: How) => void; from?: { agent?: string; workspaceId?: string }; isMoving?: boolean }

/** Whether it can be done like that: at least one agent is to have it. */
export const isComplete = ({ agents }: How): boolean => agents === 'all' || agents.length > 0

export function HowFields(given: Given) {
  const { state: { choices }, acts } = given.own
  useEffect(() => { if (!choices.reading) void acts.readChoices() }, [])
  if (choices.value) return html`<${Fields} ...${given} all=${choices.value} />`
  return choices.failure ? html`<${Problem} what="不知道能装到哪里" why=${choices.failure.text}><button class="btn sm" disabled=${choices.reading} onClick=${() => void acts.readChoices()}>重新读取</button><//>` : html`<${Waiting} rows=${3} what="能装到哪里" />`
}

function Fields({ own: { acts }, all, kind, how, onPick, from, isMoving = false }: Given & { all: Choices }) {
  const { agents, where, computers } = how
  const project = typeof where === 'object' ? where : null
  const [isInGit, setInGit] = useState(false)
  useEffect(() => {
    setInGit(false)
    if (project) void acts.ask('skills.isInGit', { workspaceId: project.workspaceId }).then((answer) => setInGit(answer.ok && answer.value))
  }, [project?.workspaceId])
  const put = (change: Partial<How>) => onPick({ ...how, ...change })
  const place = project ? all.workspaces.find(({ id }) => id === project.workspaceId)?.place : computers[0]
  const computer = all.computers.find((one) => one.place === place) ?? all.computers[0]
  const isFirst = (one: boolean, other: boolean) => Number(other) - Number(one)
  const can = computer.agents.filter((one) => kind === 'skill' || computer.withServers.includes(one.kind)).toSorted((one, other) => isFirst(one.kind === from?.agent, other.kind === from?.agent))
  const workspaces = all.workspaces.filter(({ place: at }) => kind === 'skill' || all.computers.some((one) => one.place === at && one.withServers.length > 0)).toSorted((one, other) => isFirst(one.id === from?.workspaceId, other.id === from?.workspaceId))
  /** With all of them ticked, one that is installed later has it as well. */
  const flip = (agent: string) => {
    const now = agents === 'all' ? can.map((one) => one.kind) : agents
    const next = now.includes(agent) ? now.filter((one) => one !== agent) : [...now, agent]
    put({ agents: can.every((one) => next.includes(one.kind)) ? 'all' : next })
  }
  const toggle = (at: string) => {
    const next = computers.includes(at) ? computers.filter((one) => one !== at) : [...computers, at]
    if (next.length > 0) put({ computers: next })
  }
  const nameOf = (at: string) => all.computers.find((one) => one.place === at)?.name ?? at
  return html`
    ${where !== 'once' && html`
      <${Field} label="给哪些 AI" isWrong=${!isComplete(how)} about=${isComplete(how) ? null : '至少选一种'}>
        <div class="skills-ticks" role="group" aria-label="给哪些 AI">${can.map(({ kind: one, name }) => html`<${Tick} key=${one} on=${agents === 'all' || agents.includes(one)} title=${name} onChange=${() => flip(one)} />`)}</div>
      <//>`}
    <${Field} label="装在哪">
      <div role="radiogroup" aria-label="装在哪">
        <${Choice} on=${where === 'everywhere'} title="所有项目" about="以后每个会话都能用" onPick=${() => put({ where: 'everywhere' })} />
        ${workspaces.length > 0 && html`<${Choice} on=${project !== null} title="只这个项目" about="只在选的项目里能用" onPick=${() => put({ where: project ?? { workspaceId: workspaces[0].id, git: 'mine' } })} />`}
        ${!isMoving && html`<${Choice} on=${where === 'once'} title="只这一次" about=${kind === 'mcp' ? '只给新开的一个 Claude 终端' : '不装，只带进一个会话'} onPick=${() => put({ where: 'once' })} />`}
      </div>
      ${project && html`
        <${Picker} label="哪个项目" value=${project.workspaceId} pick=${(workspaceId: string) => put({ where: { ...project, workspaceId } })} find="搜项目"
          groups=${[{ title: '', options: workspaces.map(({ id, name, project: of, place: at }) => ({ id, name: of, more: [name !== of && name, at !== 'local' && nameOf(at)].filter(Boolean).join(' · ') || undefined })) }]} />
        ${isInGit && html`<${Tick} on=${project.git === 'code'} title="跟着代码一起给大家" about="会出现在 Git 的改动里；不勾就只有你有" onChange=${(isOn: boolean) => put({ where: { ...project, git: isOn ? 'code' : 'mine' } })} />`}`}
    <//>
    ${where === 'everywhere' && all.computers.length > 1 && html`
      <${Field} label="哪台电脑">
        <div class="skills-ticks" role="group" aria-label="哪台电脑">${all.computers.map(({ place: at, name, isReady, why }) => html`<${Tick} key=${at} on=${computers.includes(at)} title=${name} about=${isReady ? undefined : why} disabled=${!isReady && !computers.includes(at)} onChange=${() => toggle(at)} />`)}</div>
      <//>`}
    <div class="small muted">${isComplete(how) && whatFollows(how, all, kind)}</div>`
}
