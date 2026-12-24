/**
 * 复制会话: goes on with a copy of a session in a workspace of one's own, with an agent of one's own. The form holds only
 * what this person chose; which workspaces and agents there are is read when it opens. The work is a job of the worker's:
 * the dialog says why it did not work out and stays with what was asked for. Once the session goes on, the dialog is
 * closed (see `endsDialog`).
 */
import type { Along } from '../../hand-to-session'
import type { Gets, Setup, Way } from '../../protocol'
import type { App } from '../acts'
import type { Child } from '../lib/preact-htm.mjs'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { doingWords, goingOn } from '../logic/jobs'
import { readAs, type Rec } from '../logic/records'
import { COPY, isFilled, lastCopyOf, opened, setupIn, takeOverShown, takingOverOf, toTakeOver, workspaceIn, type Known, type TakeOverForm, type TakeOverShown, type Taken } from '../logic/take-over-form'
import { setupWords } from '../logic/agent-picker'
import { AgentPicker } from '../parts/agent-picker'
import { CopyPrompt } from '../parts/copy-prompt'
import { Choice, Dialog, Leave } from '../parts/dialog'
import { Further } from '../parts/further'
import { Linked } from '../parts/linked'
import { NotRead } from '../parts/reading'

export function TakeOverDialog({ app, rec }: { app: App; rec: Rec | undefined }) {
  const id = rec && readAs(rec)
  if (!id) {
    return html`<${Dialog} title=${COPY.name} onClose=${app.acts.closeDialog}><div class="note plain">这个会话现在不在服务器上，可能已经停止共享。回到列表再看一眼。</div><//>`
  }
  return html`<${Form} key=${rec.key} app=${app} session=${{ ...rec, id }} />`
}

function Form({ app, session }: { app: App; session: Taken }) {
  const { state, acts } = app
  /** What the copy is for, where it is for something: what is still to do stands here before anything begins. */
  const goesOn = state.dialog?.kind === 'takeOver' ? state.dialog.goesOn : undefined
  const [first] = useState(() => ({ ...opened(), ...goesOn?.form }))
  const [form, setForm] = useState(first)
  const isConnected = Boolean(state.status.value?.connects)
  const connecting = goingOn(state.jobs, 'connect', 'local')
  const job = takingOverOf(state.jobs, session)
  const { value: choices, failure } = state.workspaces
  const place = workspaceIn(form, session, { choices: choices ?? [], job })
  const placeId = place?.ready ? place.id : null
  // What was read for another workspace is not said of this one.
  const agents = state.agents.workspaceId === placeId ? state.agents : null
  const modelsOf = (agent: string) => (placeId ? state.models[`${agent} ${placeId}`] : undefined)
  const known: Known = { choices: choices ?? [], agents: agents?.value ?? null, agentsFailure: agents?.failure?.text, connected: isConnected, job, last: state.lastCopy, modelsOf: (agent) => modelsOf(agent)?.value ?? null }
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
      if (!work) return
      acts.keepLastCopy(lastCopyOf(form, session, known))
      void (goesOn ? acts.copyAs(work, goesOn) : acts.begin(work))
    }}>${shown.button.text}</button>`
  return html`
    <${Dialog} title=${shown.title} onClose=${acts.closeDialog} filled=${form !== first && isFilled(form) && job?.state !== 'running'}
      foot=${html`${shown.way && html`<${InWhat} way=${shown.way} pick=${(way: Way) => change({ way })} />`}<${Leave} isGoingOn=${job?.state === 'running'} onClose=${acts.closeDialog} />${go}`}>
      <div class="small muted">${shown.about}</div>
      ${goesOn?.said && html`<${ToDo} said=${goesOn.said} gets=${shown.gets?.chosen} isHere=${Boolean(place?.here)} />`}
      ${!choices
        ? failure ? html`<${NotRead} what="能用的工作区" failure=${failure} reading=${state.workspaces.reading} retry=${recheck} />` : html`<div class="muted small mt8" role="status">正在读取……</div>`
        : html`<${Where} app=${app} shown=${shown} isReading=${state.workspaces.reading} isGuessed=${form.workspaceId === first.workspaceId && job?.state !== 'failed'} notUpToDate=${failure?.text} recheck=${recheck} pick=${(workspaceId: string) => change({ workspaceId })} />`}
      ${shown.agents && html`<${WithWhom} agents=${shown.agents} recheck=${() => placeId && acts.readAgents(placeId)} isAsking=${Boolean(agents?.reading)}
        setupOf=${(agent: string) => setupIn(form, agent, known)} modelsOf=${modelsOf} read=${(agent: string) => placeId && acts.readModels(placeId, agent)}
        pick=${(agent: string) => change({ agent })} setUp=${(agent: string, setup: Setup) => change({ agent, setups: { ...form.setups, [agent]: setup } })} />`}
      ${shown.way?.note && html`<div class="tiny muted mt4">${shown.way.note}</div>`}
      ${shown.gets && html`<${HowMuch} gets=${shown.gets} pick=${(gets: Gets) => change({ gets })} />`}
      ${shown.problem && html`<div class="note danger mt8" role="alert"><div><${Linked} app=${app} text=${shown.problem} /></div>${shown.prompt && html`<div class="mt4"><${CopyPrompt} prompt=${shown.prompt} look="btn sm" /></div>`}</div>`}
    <//>`
}

/** What a colleague wrote about what is still to do, and when the agent gets to read it. */
function ToDo({ said, gets, isHere }: { said: Along; gets?: string | null; isHere: boolean }) {
  const when = !gets ? '' : gets !== 'exact' ? '点了复制，AI 一开始就会读到这几句，标明是他说的。' : isHere ? '复制好以后，这几句写在框里，你看过再发。'
    : '原样复制到别的电脑上的，这几句插件送不进去，要你自己对它说。想让它一开始就读到，选“最新状态”。'
  return html`<div class="quote mt8"><b>${said.name}</b>：<span class="words">${said.text}</span></div>${when && html`<div class="tiny muted">${when}</div>`}`
}

/** Which workspace the copy goes to, or what to do first where none can be used. `isGuessed`: nobody chose it; then its name is enough until somebody wants another one. */
function Where({ app, shown, isReading, isGuessed, notUpToDate, recheck, pick }: { app: App; shown: TakeOverShown; isReading: boolean; isGuessed: boolean; notUpToDate?: string; recheck: () => void; pick: (id: string) => void }) {
  const [isChoosing, setChoosing] = useState(false)
  if (shown.connect) return html`<div class="note plain mt12">${shown.connect}</div>`
  if (shown.nothing) return html`<div class="note warn mt12"><div><${Linked} app=${app} text=${shown.nothing} /></div><div class="mt4"><${Again} isAsking=${isReading} onPress=${recheck} /></div></div>`
  const { options, chosen } = shown.places
  const guess = isGuessed && !isChoosing && options.length > 1 ? options.find(({ id }) => id === chosen) : undefined
  return html`
    ${guess ? html`<div class="lbl">复制到</div><div class="card small row gap6"><span class="grow anywhere">${guess.label}</span><button class="link" onClick=${() => setChoosing(true)}>换一个</button></div>`
      : html`<${OneOf} label="复制到哪个工作区" options=${options} chosen=${chosen} placeholder=${shown.placeholder} pick=${pick} />`}
    ${notUpToDate && html`<div class="tiny muted mt4" role="status">没读到现在有哪些工作区：${notUpToDate}</div>`}
    ${shown.advice && html`<div class="small muted mt8">${shown.advice}</div>`}
    ${shown.recheck && html`<div class="small mt4"><${Again} isAsking=${isReading} onPress=${recheck} /></div>`}
    ${shown.notes.map((note) => html`<div key=${note} class="note warn mt8">${note}</div>`)}`
}

/** Which agent goes on with it, of those that Orca can start there. Its model stays as it was the last time, or as the agent has it, unless somebody wants another one. */
function WithWhom({ agents: { options, chosen, setup, fixed, isReading, note }, isAsking, recheck, setupOf, modelsOf, read, pick, setUp }: {
  agents: NonNullable<TakeOverShown['agents']>; isAsking: boolean; recheck: () => void
  setupOf: (agent: string) => Setup; modelsOf: (agent: string) => unknown; read: (agent: string) => void; pick: (kind: string) => void; setUp: (kind: string, setup: Setup) => void
}) {
  return html`
    ${chosen ? html`
      <${OneOf} label="用哪个 AI 工具" options=${options.map(({ kind, name, isOwn }) => ({ id: kind, label: `${name}${isOwn ? '（原来用的）' : ''}` }))} chosen=${chosen.kind} pick=${pick} />
      <${Further} words=${fixed ? '' : setupWords(setup).join(' · ')}>
        <${AgentPicker} key=${chosen.kind} label="模型" agents=${options.filter(({ kind }) => kind === chosen.kind)} chosen=${chosen} setup=${setup} fixed=${fixed} setupOf=${setupOf} modelsOf=${modelsOf} read=${read} pick=${setUp} />
      <//>` : html`<div class="lbl">用哪个 AI 工具</div>`}
    ${isReading && html`<div class="muted small" role="status">正在看那台电脑上装了哪些……</div>`}
    ${note && html`<div class="note warn mt4"><div>${note}</div><div class="mt4"><${Again} isAsking=${isAsking} onPress=${recheck} /></div></div>`}`
}

const WAYS: { way: Way; name: string }[] = [{ way: 'chat', name: '聊天' }, { way: 'terminal', name: '终端' }]

/** In one of Orca's chats or in a terminal, in the words and the order that Orca has for it: as the last time, said beside the button; a press there changes it. */
function InWhat({ way: { chosen, chat }, pick }: { way: NonNullable<TakeOverShown['way']>; pick: (way: Way) => void }) {
  const [isOpen, setOpen] = useState(false)
  const said = `开在${WAYS.find(({ way }) => way === chosen)!.name}里`
  if (!chat) return html`<span class="first tiny muted mid">${said}</span>`
  if (!isOpen) return html`<button class="first link small mid" title="打开方式：点一下能改" onClick=${() => setOpen(true)}>${said} ▾</button>`
  return html`
    <div class="first row gap6" role="radiogroup" aria-label="打开方式">
      ${WAYS.map(({ way, name }) => html`<button key=${way} class=${`chip ${way === chosen ? 'on' : ''}`} role="radio" aria-checked=${way === chosen} onClick=${() => { pick(way); setOpen(false) }}>${name}</button>`)}
    </div>`
}

/** How much of the conversation the agent gets, and what follows from it. */
function HowMuch({ gets: { options, chosen, note }, pick }: { gets: NonNullable<TakeOverShown['gets']>; pick: (gets: Gets) => void }) {
  return html`
    <div class="lbl">带上多少对话</div>
    ${note && html`<div class="tiny muted">${note}</div>`}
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
