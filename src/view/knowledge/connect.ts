/**
 * 用哪个 AI 账号, for administrators, once for the whole team, in a drawer: which one, with what it signs in, and then the server tries
 * it, in earnest: it has to answer, and it must not get out of the folder that it is given. What is typed here goes to the server and
 * is not shown again, not here either.
 */
import type { AgentSetup, ServerAgent } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { AgentMark } from '../parts/agent-marks'
import { copy } from '../parts/code'
import { Choice, Dialog } from '../parts/dialog'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { Field, Form, Held } from '../ui/form'
import { Going, Hint, Problem } from '../ui/states'
import { isDoing } from './acts'
import type { Given } from './parts'

type Setup = Given & { setup: AgentSetup }
const BUSY = { installing: '服务器正在下载和安装，要几分钟。这一页可以关，它自己接着装。', signing: '等你在浏览器里点同意。', trying: '服务器正在试：叫它回答，再看它出不出得了给它的文件夹。要一两分钟。' }

export function ChooseAgent({ app, own }: Given) {
  const { state, acts } = own
  const agent = state.page.value?.night.agent ?? null
  return html`
    <${Dialog} title="用哪个 AI 账号" sub="接一次，全团队用。用团队的，不要用谁自己的账号" isDrawer onClose=${app.acts.closeDialog}>
      <${Reading} read=${state.agent} what="服务器上的 AI" retry=${acts.readAgent}>${(setup: AgentSetup) => html`<${Inside} app=${app} own=${own} setup=${setup} agent=${agent} />`}<//>
    <//>`
}

function Inside({ app, own, setup, agent }: Setup & { agent: ServerAgent | null }) {
  const { hasRoom, busy, failed } = setup
  if (!hasRoom) return html`<${Problem} what="这台团队服务器接不了 AI" why="它没有存东西的文件夹。">${null}<//>`
  return html`
    <${Form}>
      ${agent && html`<${Connected} app=${app} own=${own} setup=${setup} agent=${agent} />`}
      ${busy ? html`<${Busy} own=${own} busy=${busy} />` : html`
        ${failed && html`<${Problem} what="没接上" why=${failed}>${null}<//>`}
        <${NotDone} what="没有做成" failure=${own.state.failed.agent} />
        <${Another} key=${agent?.kind ?? ''} own=${own} setup=${setup} isChange=${agent !== null} />`}
    <//>`
}

/** The one that is connected, and the way to take it off again: what is known stays. */
function Connected({ app, own: { state, acts }, setup: { now, kinds, busy }, agent }: Setup & { agent: ServerAgent }) {
  const [isAsking, ask] = useState(false)
  const isBusy = busy !== null || isDoing(state, 'agent')
  const way = kinds.find(({ kind }) => kind === agent.kind)?.ways.find(({ id }) => id === now?.way)?.name ?? ''
  const isOk = agent.state === 'ok'
  const about = isOk ? `${way} · ${agent.by.name} 接的${now?.triedAt ? ` · ${atTime(now.triedAt, app.state.now)} 试过` : ''}` : now?.why || '还没有试过'
  return html`
    <${Field} label="现在用的">
      <${Held} label="整理用的 AI" lead=${html`<span class="tool big"><${AgentMark} agent=${agent} /></span>`} about=${about} isWrong=${!isOk}
        change=${html`${!isOk && html`<button class="btn sm" disabled=${isBusy} onClick=${() => acts.connect({ do: 'try' })}>再试</button>`}<button class="btn sm ghost" disabled=${isBusy} onClick=${() => ask(true)}>断开</button>`}>${agent.name}<//>
      ${isAsking && html`<${Hint} tone="warn" act=${html`<button class="btn sm" onClick=${() => ask(false)}>不断开</button><button class="btn sm danger" onClick=${() => { ask(false); void acts.connect({ do: 'disconnect' }) }}>断开</button>`}>断开以后晚上不再整理，已经有的知识不动。<//>`}
    <//>`
}

function Busy({ own: { state, acts }, busy: { what, link, code, megabytes, minutes } }: Pick<Given, 'own'> & { busy: NonNullable<AgentSetup['busy']> }) {
  const [isCopied, setCopied] = useState(false)
  const soFar = [megabytes ? `已经下载 ${megabytes} MB` : '', minutes ? `过了 ${minutes} 分钟` : ''].filter(Boolean).join('，')
  return html`
    <div>
      <${Going}>${BUSY[what]}${soFar && `${soFar}。`}<//>
      ${what === 'signing' && html`
        ${link && html`<div class="small mt8">用浏览器打开这个链接，登录团队账号，核对上面的码是不是 <b class="mono">${code}</b>，是就点同意。点完这里自己会变。</div><pre class="code whole">${link}</pre>`}
        <div class="row gap6">${link && html`<button class="btn sm" onClick=${() => setCopied(copy(link))}>${isCopied ? '已复制' : '复制链接'}</button>`}
          <button class="btn sm ghost" disabled=${isDoing(state, 'agent')} onClick=${() => acts.connect({ do: 'cancel' })}>取消登录</button></div>`}
    </div>`
}

function Another({ own: { state, acts }, setup, isChange }: Pick<Given, 'own'> & { setup: AgentSetup; isChange: boolean }) {
  const [kind, setKind] = useState(setup.kinds[0].kind)
  const [wayId, setWay] = useState('')
  const [secret, setSecret] = useState('')
  const def = setup.kinds.find((one) => one.kind === kind)!
  const way = def.ways.find(({ id }) => id === wayId) ?? def.ways[0]
  const { program } = def
  const isBusy = isDoing(state, 'agent')
  const go = async () => {
    await acts.connect({ do: 'connect', kind, way: way.id, ...(way.isLink ? {} : { secret }) })
    setSecret('')
  }
  return html`
    <${Field} label=${isChange ? '换成' : '用哪个'} about=${isChange && '接好之前，照旧用现在这个。'}><div role="radiogroup" aria-label="用哪个">${setup.kinds.map((one) => html`
      <${Choice} key=${one.kind} on=${one.kind === kind} title=${`${one.name}${one.isAdvised ? '（推荐）' : ''}`} about=${one.about} onPick=${() => { setKind(one.kind); setWay(''); setSecret('') }} />`)}</div><//>
    ${def.whyNot ? html`<${Hint}>${def.whyNot}。<//>` : def.isLooking ? html`<${Going}>正在看服务器上有没有它的程序…<//>` : !program?.isEnough ? html`
      <${Hint} act=${html`<button class="btn sm pri" disabled=${isBusy} onClick=${() => acts.connect({ do: 'install', kind })}>装上</button>`}>${program ? `服务器上的 ${def.name} 是 ${program.version}，${def.isExact ? '没有试过管不管得住' : '太旧了，管不住它'}。` : `服务器上还没有 ${def.name} 的程序。`}装一份 ${def.installs}，只放在团队服务器自己的文件夹里${def.size ? `，${def.size}，要几分钟。中途断了，再点一次“装上”就接着装` : ''}。<//>` : html`
      <${Field} label="怎么接"><div role="radiogroup" aria-label="怎么接">${def.ways.map(({ id, name, about }) => html`<${Choice} key=${id} on=${id === way.id} title=${name} about=${about} onPick=${() => { setWay(id); setSecret('') }} />`)}</div><//>
      ${way.isLink ? html`<div><button class="btn sm pri" disabled=${isBusy} onClick=${go}>拿一个登录链接</button></div>` : html`
        <${Field} label=${way.name} about="加密存在团队服务器上，存好以后面板里谁也看不到。能登录服务器那台机器的人拿得到。">
          <div class="row gap6"><input class="input grow" type="password" autocomplete="off" aria-label=${`${def.name} 的${way.name}`} placeholder=${way.hint} value=${secret} onInput=${(event: Event) => setSecret((event.target as HTMLInputElement).value)} />
            <button class="btn sm pri" disabled=${isBusy || !secret.trim()} onClick=${go}>接上，试一下</button></div><//>`}`}`
}
