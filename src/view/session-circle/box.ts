/**
 * 备好的框: what is handed to a session, as it will be sent, beside the lists. On top where it goes, under that what goes
 * along, each to be taken off, and the words, which can be changed. A new session is begun only when it is sent.
 */
import { sourceOf } from '../../agents'
import { SAID, type Along, type Ready, type Start } from '../../hand-to-session'
import type { Setup } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { SENDS, sendsOn } from '../logic/composer'
import { HEARD_TWICE } from '../logic/outgoing'
import type { Rec } from '../logic/records'
import { setupWords } from '../logic/agent-picker'
import { AgentPicker } from '../parts/agent-picker'
import { AgentMark } from '../parts/agent-marks'
import { Further } from '../parts/further'
import { Empty } from '../parts/reading'
import { BesideHead } from '../shell/beside'

const keyOf = ({ kind, id }: { kind: string; id: string }) => `${kind} ${id}`
/** What somebody else said is read in full before it goes. */
const isSaid = ({ kind, text }: Along) => kind === SAID && Boolean(text)

export function Box({ app, id }: { app: App; id: string }) {
  const { state: { circle } } = app
  const ready = circle.ready.find((one) => one.id === id)
  if (!ready) return html`<${BesideHead} app=${app} title="发出去了" /><div class="body"><${Empty} title="这里没有要发的">在“我的”里找到那个会话，看它做到哪了。<//></div>`
  return html`<${Open} key=${id} app=${app} ready=${ready} />`
}

function Open({ app, ready }: { app: App; ready: Ready }) {
  const { acts, state: { circle } } = app
  const { id, goes, along, words, state } = ready
  const field = useRef<HTMLTextAreaElement | null>(null)
  useLayoutEffect(() => {
    field.current?.focus()
    // Which other sessions it can go into, only 我的 knows.
    if (!Object.values(app.state.mine).some(({ value }) => value)) void acts.readMine()
  }, [])
  const isGoing = state === 'sending' || circle.doing.includes(`send ${id}`)
  const isMoving = circle.doing.includes(`box ${id}`)
  const isNew = goes.to === 'new'
  const agent = isNew ? goes.start.agent : goes.place.agent
  /** Sent once more to a session that is there; a new one is begun anew. */
  const isMaybeThere = state === 'unsure' && !isNew
  const canSend = words.trim() !== '' && !isGoing && !isMoving && !(isNew && !goes.start.workspace)
  const onKey = (event: KeyboardEvent) => {
    if (!sendsOn(event)) return
    event.preventDefault()
    if (canSend) acts.sendBox(id)
  }
  return html`
    <${BesideHead} app=${app} title=${ready.title} mark=${html`<span class="tool big"><${AgentMark} agent=${agent} /></span>`} sub="还没发，看一眼再发"
      actions=${html`<button class="btn sm ghost" disabled=${isGoing} onClick=${() => acts.dropBox(id)}>不发了</button>`} />
    <div class="body">
      <${Where} app=${app} ready=${ready} isGoing=${isGoing || isMoving} />
      ${along.some((one) => !isSaid(one)) && html`
        <div class="along mt12">
          ${along.filter((one) => !isSaid(one)).map((one) => html`
            <span class="tagalong" key=${keyOf(one)} title=${one.about}>
              <span class="cut">${one.name}</span>${one.mark && html`<b>${one.mark}</b>`}
              ${!one.stays && html`<button aria-label=${`不带 ${one.name}`} title="不带" disabled=${isGoing} onClick=${() => acts.changeBox(id, { along: along.filter((other) => other !== one).map(keyOf) })}>×</button>`}
            </span>`)}
        </div>`}
      <textarea class="input msg mt8" rows="6" aria-label="发话" ref=${field} readonly=${isGoing} value=${words}
        onInput=${(event: Event) => acts.typeInBox(id, (event.currentTarget as HTMLTextAreaElement).value)} onKeyDown=${onKey}></textarea>
      ${along.filter(isSaid).map((one) => html`<div class="quote mt8" key=${keyOf(one)}><b>${one.name}</b>：<span class="words">${one.text}</span></div>`)}
      ${(state === 'failed' || state === 'unsure') && ready.why && html`<div class=${`note mt8 ${state === 'failed' ? 'danger' : 'warn'}`} role="alert"><b>${state === 'failed' ? '没送到' : '不确定送到没有'}</b>：${ready.why}${isMaybeThere && `。${HEARD_TWICE}`}</div>`}
      <div class="row gap6 mt8">
        <span class="tiny muted grow hint">${isGoing ? '正在送……' : isNew && !goes.start.workspace ? '先选一个工作区' : SENDS}</span>
        <button class="btn pri sm" disabled=${!canSend} onClick=${() => acts.sendBox(id)}>${isGoing ? '正在送…' : state === 'ready' ? '发送' : isMaybeThere ? '再发一次' : '重试'}</button>
      </div>
      <div class="tiny muted mt8">点了发送，${isNew ? '新会话才启动，' : ''}Orca 的${isNew && goes.start.way === 'terminal' ? '终端' : '聊天'}会到前面来，话已经在里面。</div>
    </div>`
}

/** Into which session, and for a new one with what it begins. What is chosen here is proposed the next time. */
function Where({ app, ready: { id, goes }, isGoing }: { app: App; ready: Ready; isGoing: boolean }) {
  const { acts, state } = app
  const isNew = goes.to === 'new'
  // Where none could be guessed, that is the first thing to do.
  const [isPicking, setPicking] = useState(isNew && !goes.start.workspace)
  useLayoutEffect(() => {
    if (isPicking) void acts.readWorkspaces('')
  }, [isPicking])
  const others = Object.values(state.records).filter((rec) => rec.mine && rec.own && rec.state !== 'closed' && !(goes.to === 'place' && goes.place.title === rec.title)).toSorted((one, other) => other.updatedAt - one.updatedAt).slice(0, 12)
  const pick = (event: Event) => {
    const { value } = event.currentTarget as HTMLSelectElement
    const rec = others.find(({ key }) => key === value)
    if (rec) acts.changeBox(id, { into: intoRec(rec) })
    else if (value === 'new' && !isNew) acts.changeBox(id, { into: 'new' })
  }
  return html`
    <div class="row gap6 wrap">
      <span class="small muted">发到</span>
      <select class="input grow" aria-label="发到哪个会话" disabled=${isGoing} value=${isNew ? 'new' : 'place'} onChange=${pick}>
        ${goes.to === 'place' && html`<option value="place">「${goes.place.title}」</option>`}
        <option value="new">一个新的会话</option>
        ${others.map((rec) => html`<option key=${rec.key} value=${rec.key}>「${rec.title}」· ${rec.agent.name}</option>`)}
      </select>
      ${isNew && html`<button class="btn sm" aria-expanded=${isPicking} disabled=${isGoing} onClick=${() => setPicking(!isPicking)}>交给 ${goes.start.agent.name} ▾</button>`}
    </div>
    ${isNew && isPicking && html`<${StartPicker} app=${app} start=${goes.start} pick=${(start: Start) => acts.changeBox(id, { start })} />`}`
}

/** As “我的” knows it, for whoever hands something to it. */
export const intoRec = (rec: Rec) => ({
  session: { workspaceId: rec.workspaceId ?? null, agent: rec.agent.kind, sessionId: sourceOf(rec.own!.id).id, title: rec.title, hostId: rec.own!.hostId }
})

function StartPicker({ app, start, pick }: { app: App; start: Start; pick: (start: Start) => void }) {
  const { state, acts } = app
  const { workspace, agent, way, setup } = start
  const choices = state.workspaces.value ?? []
  const at = workspace?.id ?? null
  const agents = at !== null && state.agents.workspaceId === at ? state.agents.value : null
  useLayoutEffect(() => {
    if (at) void acts.readAgents(at)
  }, [at])
  const noChat = agents?.find(({ kind }) => kind === agent.kind)?.noChat
  const shownWay = noChat ? 'terminal' : way
  return html`
    <div class="card mt8">
      <label class="lbl" for="circle-where">工作区</label>
      <select id="circle-where" class="input" value=${at ?? ''} onChange=${(event: Event) => {
        const one = choices.find(({ id }) => id === (event.currentTarget as HTMLSelectElement).value)
        if (one) pick({ ...start, workspace: { id: one.id, name: `${one.project} / ${one.name}` } })
      }}>
        ${!choices.some(({ id }) => id === at) && html`<option value=${at ?? ''}>${workspace?.name ?? (state.workspaces.reading ? '正在读取……' : '选一个工作区')}</option>`}
        ${choices.map((one) => html`<option key=${one.id} value=${one.id}>${one.project} / ${one.name}${one.branch && one.branch !== one.name ? `（${one.branch}）` : ''}${one.computer ? ` · ${one.computer}` : ''}</option>`)}
      </select>
      <${Further} words=${setupWords(setup).join(' · ')}>
        ${agents && html`
          <${AgentPicker} label="用哪个 AI 工具" fixed="" agents=${agents.map((one) => ({ kind: one.kind, name: one.name, isOwn: false }))} chosen=${agent} setup=${setup} setupOf=${(kind: string) => (kind === agent.kind ? setup : {})}
            modelsOf=${(kind: string) => state.models[`${kind} ${at}`]} read=${(kind: string) => at && acts.readModels(at, kind)}
            pick=${(kind: string, chosen: Setup) => {
              const one = agents.find((other) => other.kind === kind)
              if (one) pick({ ...start, agent: { kind: one.kind, name: one.name }, setup: chosen, way: one.noChat ? 'terminal' : way })
            }} />`}
        <div class="lbl">打开方式</div>
        <div class="seg sm" role="radiogroup" aria-label="打开方式">
          ${(['chat', 'terminal'] as const).map((one) => html`<button key=${one} role="radio" aria-checked=${shownWay === one} class=${shownWay === one ? 'on' : ''} disabled=${one === 'chat' && Boolean(noChat)} onClick=${() => pick({ ...start, way: one })}>${one === 'chat' ? '聊天' : '终端'}</button>`)}
        </div>
      <//>
    </div>`
}
