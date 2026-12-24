/**
 * 复制会话: goes on with a copy of a session in a workspace of one's own, with an agent of one's own. The form holds only
 * what this person chose; which workspaces and agents there are is read when it opens. The work is a job of the worker's:
 * the dialog says why it did not work out and stays with what was asked for. Once the session goes on, the dialog is
 * closed (see `endsDialog`).
 */
import type { Gets } from '../../protocol'
import type { App } from '../acts'
import type { Child } from '../lib/preact-htm.mjs'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { doingWords, goingOn } from '../logic/jobs'
import type { Rec } from '../logic/records'
import { COPY, isFilled, opened, takeOverShown, takingOverOf, toTakeOver, workspaceIn, type Known, type TakeOverForm, type TakeOverShown, type Taken } from '../logic/take-over-form'
import { CopyPrompt } from '../parts/copy-prompt'
import { Choice, Dialog, Leave } from '../parts/dialog'
import { NotRead } from '../parts/reading'

export function TakeOverDialog({ app, rec }: { app: App; rec: Rec | undefined }) {
  if (!rec?.id) {
    return html`<${Dialog} title=${COPY.name} onClose=${app.acts.closeDialog}><div class="note plain">这个会话现在不在服务器上，可能已经停止共享。回到列表再看一眼。</div><//>`
  }
  return html`<${Form} key=${rec.key} app=${app} session=${{ ...rec, id: rec.id }} />`
}

function Form({ app: { state, acts }, session }: { app: App; session: Taken }) {
  const [form, setForm] = useState(opened)
  const isConnected = Boolean(state.status.value?.connects)
  const connecting = goingOn(state.jobs, 'connect', 'local')
  const job = takingOverOf(state.jobs, session)
  const { value: choices, failure } = state.workspaces
  const place = workspaceIn(form, session, { choices: choices ?? [], job })
  const placeId = place?.ready ? place.id : null
  // What was read for another workspace is not said of this one.
  const agents = state.agents.workspaceId === placeId ? state.agents : null
  const known: Known = { choices: choices ?? [], agents: agents?.value ?? null, agentsFailure: agents?.failure?.text, connected: isConnected, job }
  const shown = takeOverShown(form, session, known)
  const recheck = () => void acts.readWorkspaces(session.project)
  const change = (what: Partial<TakeOverForm>) => setForm({ ...form, ...what })

  // Read when the dialog opens, and again once this computer is connected: its workspaces can be used from then on.
  const isFirst = useRef(true)
  useLayoutEffect(() => {
    const anew = isFirst.current
    isFirst.current = false
    // Once this drawing is done: reading changes the store, which draws anew.
    void Promise.resolve().then(() => acts.readWorkspaces(session.project, anew))
  }, [isConnected, Boolean(connecting)])
  useLayoutEffect(() => {
    if (placeId) void Promise.resolve().then(() => acts.readAgents(placeId))
  }, [placeId])

  const thisComputer = state.computers.value?.find(({ place }) => place === 'local')?.name ?? '这台电脑'
  const go = shown.connect
    ? html`<button class="btn pri" disabled=${Boolean(connecting)} onClick=${() => acts.begin({ kind: 'connect', title: thisComputer, place: 'local' })}>${connecting ? doingWords(connecting) : '连接这台电脑'}</button>`
    : html`<button class="btn pri" title=${shown.button.text} disabled=${shown.button.disabled || !choices} onClick=${() => {
      const work = toTakeOver(form, session, known)
      if (work) void acts.begin(work)
    }}>${shown.button.text}</button>`
  return html`
    <${Dialog} title=${shown.title} onClose=${acts.closeDialog} filled=${isFilled(form)}
      foot=${html`<${Leave} isGoingOn=${job?.state === 'running'} onClose=${acts.closeDialog} />${go}`}>
      <div class="small muted">${shown.about}</div>
      ${!choices
        ? failure ? html`<${NotRead} what="能用的工作区" failure=${failure} retry=${recheck} />` : html`<div class="muted small mt8" role="status">正在读取……</div>`
        : html`<${Where} shown=${shown} isReading=${state.workspaces.reading} notUpToDate=${failure?.text} recheck=${recheck} pick=${(workspaceId: string) => change({ workspaceId })} />`}
      ${shown.agents && html`<${WithWhom} agents=${shown.agents} recheck=${() => placeId && acts.readAgents(placeId)} isAsking=${Boolean(agents?.reading)} pick=${(agent: string) => change({ agent })} />`}
      ${shown.gets && html`<${HowMuch} gets=${shown.gets} pick=${(gets: Gets) => change({ gets })} />`}
      ${shown.problem && html`<div class="note danger mt8" role="alert"><div>${shown.problem}</div>${shown.prompt && html`<div class="mt4"><${CopyPrompt} prompt=${shown.prompt} look="btn sm" /></div>`}</div>`}
    <//>`
}

/** Which workspace the copy goes to, or what to do first where none can be used. */
function Where({ shown, isReading, notUpToDate, recheck, pick }: { shown: TakeOverShown; isReading: boolean; notUpToDate?: string; recheck: () => void; pick: (id: string) => void }) {
  if (shown.connect) return html`<div class="note plain mt12">${shown.connect}</div>`
  if (shown.nothing) return html`<div class="note warn mt12"><div>${shown.nothing}</div><div class="mt4"><${Again} isAsking=${isReading} onPress=${recheck} /></div></div>`
  const { options, chosen } = shown.places
  return html`
    <${OneOf} label="复制到哪个工作区" options=${options} chosen=${chosen} placeholder=${shown.placeholder} pick=${pick} />
    ${notUpToDate && html`<div class="tiny muted mt4" role="status">没读到现在有哪些工作区：${notUpToDate}</div>`}
    ${shown.advice && html`<div class="small muted mt8">${shown.advice}</div>`}
    ${shown.recheck && html`<div class="small mt4"><${Again} isAsking=${isReading} onPress=${recheck} /></div>`}
    ${shown.notes.map((note) => html`<div key=${note} class="note warn mt8">${note}</div>`)}`
}

/** Which agent goes on with it, of those that Orca can start there. */
function WithWhom({ agents: { options, chosen, isReading, note }, isAsking, recheck, pick }: { agents: NonNullable<TakeOverShown['agents']>; isAsking: boolean; recheck: () => void; pick: (kind: string) => void }) {
  return html`
    ${options.length > 0 ? html`<${OneOf} label="用哪个 AI 工具" options=${options} chosen=${chosen} pick=${pick} />` : html`<div class="lbl">用哪个 AI 工具</div>`}
    ${isReading && html`<div class="muted small" role="status">正在看那台电脑上装了哪些……</div>`}
    ${note && html`<div class="note warn mt4"><div>${note}</div><div class="mt4"><${Again} isAsking=${isAsking} onPress=${recheck} /></div></div>`}`
}

/** How much of the conversation the agent gets, and what follows from it. */
function HowMuch({ gets: { options, chosen }, pick }: { gets: NonNullable<TakeOverShown['gets']>; pick: (gets: Gets) => void }) {
  return html`
    <div class="lbl">带上多少对话</div>
    <div role="radiogroup" aria-label="带上多少对话">
      ${options.map(({ id, label, about }) => html`<${Choice} key=${id} on=${id === chosen} title=${label} about=${about} onPick=${() => pick(id)} />`)}
    </div>`
}

type Option = { id: string; label: string; disabled?: boolean }

/** One of several; where only one can be chosen, and it is, there is nothing to open. */
function OneOf({ label, options, chosen, placeholder, pick }: { label: string; options: Option[]; chosen: string | null; placeholder?: string; pick: (id: string) => void }): Child {
  const usable = options.filter(({ disabled }) => !disabled)
  const only = usable.length === 1 && usable[0].id === chosen ? usable[0] : null
  return html`
    <div class="lbl">${label}</div>
    ${only ? html`<div class="card small" style="overflow-wrap:anywhere">${only.label}</div>` : html`
      <select class="input wide" aria-label=${label} title=${options.find(({ id }) => id === chosen)?.label} value=${chosen ?? ''} onChange=${(event: Event) => pick((event.target as HTMLSelectElement).value)}>
        ${!chosen && html`<option value="" disabled>${placeholder}</option>`}
        ${options.map(({ id, label: words, disabled }) => html`<option key=${id} value=${id} disabled=${disabled}>${words}</option>`)}
      </select>`}`
}

const Again = ({ isAsking, onPress }: { isAsking: boolean; onPress: () => void }) => html`<button class="link" disabled=${isAsking} onClick=${onPress}>${isAsking ? '正在读取……' : '重新检查'}</button>`
