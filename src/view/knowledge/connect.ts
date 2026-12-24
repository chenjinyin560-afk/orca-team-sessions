/**
 * 给服务器接上 AI, for administrators, once for the whole team: which one, with what it signs in, and then the server tries it, in
 * earnest: it has to answer, and it must not get out of the folder that it is given. What is typed here goes to the server and is not
 * shown again, not here either.
 */
import type { AgentSetup, ServerAgent } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { AgentMark } from '../parts/agent-marks'
import { copy } from '../parts/code'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { Switch } from '../shell/switch'
import { isDoing } from './acts'
import { Spin, type Given, type OwnHere } from './parts'

const BUSY = { installing: '服务器正在下载和安装，要几分钟……', signing: '等你在浏览器里点同意……', trying: '服务器正在试：叫它回答，再看它出不出得了给它的文件夹。一两分钟……' }

export function ConnectAgent({ app, own, agent }: Given & { agent: ServerAgent | null }) {
  const { state, acts } = own
  return html`<${Reading} read=${state.agent} what="服务器上的 AI" retry=${acts.readAgent}>${(setup: AgentSetup) => html`<${Connected} app=${app} own=${own} agent=${agent} setup=${setup} />`}<//>`
}

function Connected({ app, own, agent, setup }: Given & { agent: ServerAgent | null; setup: AgentSetup }) {
  const { state, acts } = own
  const [isChanging, setChanging] = useState(false)
  const { now, busy, failed, hasRoom } = setup
  if (!hasRoom) return html`<div class="note warn mt8">这台团队服务器没有存东西的文件夹，接不了 AI。</div>`
  if (busy) return html`<${Busy} busy=${busy} />`
  const isBusy = isDoing(state, 'agent')
  const isOk = agent?.state === 'ok'
  if (!agent || !now || isChanging) return html`<${Form} own=${own} setup=${setup} isChange=${agent !== null} onClose=${() => setChanging(false)} />`
  const way = setup.kinds.find(({ kind }) => kind === agent.kind)?.ways.find(({ id }) => id === now.way)?.name ?? ''
  return html`
    <div class="item plain first mt8 knowledge-line">
      <span class="tool big"><${AgentMark} agent=${{ kind: agent.kind, name: agent.name }} /></span>
      <span class="col grow"><span>整理用的 AI：${agent.name}</span><span class="tiny muted">接在团队服务器上，用${way} · ${agent.by.name} 接的${isOk && now.triedAt ? ` · ${atTime(now.triedAt, app.state.now)} 试过` : ''}</span></span>
      ${!isOk && html`<button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.connect({ do: 'try' })}>再试</button>`}
      <button class=${`btn sm ${isOk ? '' : 'pri'}`} disabled=${isBusy} onClick=${() => setChanging(true)}>换一个</button>
    </div>
    ${(!isOk || failed) && html`<div class="note danger mt4" role="alert">没接上：${isOk ? failed : now.why || failed || '还没有试过'}</div>`}
    <${NotDone} what="没有做成" failure=${state.failed.agent} />`
}

function Busy({ busy: { what, link, code } }: { busy: NonNullable<AgentSetup['busy']> }) {
  const [isCopied, setCopied] = useState(false)
  return html`
    <div class="card mt8" role="status">
      <div class="row gap6"><${Spin} /><span class="grow">${BUSY[what]}</span></div>
      ${what === 'signing' && link && html`
        <div class="small mt8">用浏览器打开这个链接，登录团队账号，核对上面的码是不是 <b class="mono">${code}</b>，是就点同意。点完不用回来按，这里自己会变。</div>
        <pre class="code whole">${link}</pre>
        <div class="row gap6"><button class="btn sm" onClick=${() => setCopied(copy(link))}>复制链接</button>${isCopied && html`<span class="tiny muted">已复制</span>`}</div>`}
    </div>`
}

function Form({ own: { state, acts }, setup, isChange, onClose }: { own: OwnHere; setup: AgentSetup; isChange: boolean; onClose: () => void }) {
  const [kind, setKind] = useState(setup.kinds[0].kind)
  const [wayId, setWay] = useState('')
  const [secret, setSecret] = useState('')
  const def = setup.kinds.find((one) => one.kind === kind)!
  const way = def.ways.find(({ id }) => id === wayId) ?? def.ways[0]
  const { program } = def
  const isBusy = isDoing(state, 'agent')
  const go = async () => {
    const isTaken = await acts.connect({ do: 'connect', kind, way: way.id, ...(way.isLink ? {} : { secret }) })
    setSecret('')
    if (isTaken) onClose()
  }
  return html`
    <div class="card mt8">
      <b>${isChange ? '换一个 AI' : '给服务器接上 AI'}</b><div class="small muted">接一次，全团队用。用团队的，不要用谁自己的账号。${isChange ? '接好之前，照旧用现在这个。' : ''}</div>
      <div class="lbl">用哪个</div>
      <${Switch} label="用哪个" halves=${setup.kinds.map((one) => ({ id: one.kind, name: `${one.name}${one.isAdvised ? '（推荐）' : ''}` }))} value=${kind} pick=${(id: string) => { setKind(id); setWay(''); setSecret('') }} />
      <div class="tiny muted mt4">${def.about}</div>
      ${def.isLooking ? html`<div class="row gap6 small muted mt8"><${Spin} />正在看服务器上有没有它的程序……</div>` : !program?.isEnough ? html`
        <div class="note plain mt8">${program ? `服务器上的 ${def.name} 是 ${program.version}，太旧了，管不住它。` : `服务器上还没有 ${def.name} 的程序。`}装一份 ${def.installs}，只放在团队服务器自己的文件夹里，不动那台机器上别的东西。
          <div class="mt4"><button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.connect({ do: 'install', kind })}>装上</button></div></div>` : html`
        <div class="lbl">怎么接</div>
        <${Switch} label="怎么接" halves=${def.ways.map(({ id, name }) => ({ id, name }))} value=${way.id} pick=${(id: string) => { setWay(id); setSecret('') }} />
        <div class="tiny muted mt4">${way.about}</div>
        ${way.isLink ? html`<div class="mt8"><button class="btn sm pri" disabled=${isBusy} onClick=${go}>拿一个登录链接</button></div>` : html`
          <div class="row gap6 mt8"><input class="input grow" type="password" autocomplete="off" aria-label=${`${def.name} 的${way.name}`} placeholder=${way.hint} value=${secret} onInput=${(event: Event) => setSecret((event.target as HTMLInputElement).value)} />
            <button class="btn pri" disabled=${isBusy || !secret.trim()} onClick=${go}>接上，试一下</button></div>
          <div class="tiny muted mt4">加密存在团队服务器上，存好以后面板里谁也看不到。能登录服务器那台机器的人拿得到。</div>`}`}
      ${setup.failed && html`<div class="note danger mt8" role="alert">没接上：${setup.failed}</div>`}
      <${NotDone} what="没接上" failure=${state.failed.agent} />
      ${isChange && html`<button class="btn sm ghost mt8" onClick=${onClose}>不换了</button>`}
    </div>`
}
