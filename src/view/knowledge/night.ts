/**
 * 每晚整理, beside the lists: the team server goes through the sessions by itself, and nobody's computer or account has to do with
 * it. How the last time went and what it cost, when and how much, by which agent, and whose sessions are read. From here,
 * what the agents did, line by line, for everybody.
 */
import type { KnowledgePage, Night, ReadSession, Run } from '../../knowledge/protocol'
import { Toggle } from '../feishu/project/parts'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { AgentMark } from '../parts/agent-marks'
import { NotDone } from '../parts/not-done'
import { Empty, Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { isDoing } from './acts'
import { ConnectAgent } from './connect'
import { CutShort, Going, NoNight, waitingFor } from './lists'
import { isAdmin, LastDone, LeftOut, Select, Spin, Way, type Given } from './parts'
import { amountWords, runWords, spentWords, whyNoNight } from './words'

/** Anthropic's own reads 100 at most. */
const SESSIONS = [20, 40, 80, 100]
const MONTHLY = { dollars: [10, 30, 100, 300], tokens: [20, 50, 100, 300] }

export function NightBeside({ app, own }: Given) {
  const { state, acts } = own
  const night = state.page.value?.night
  const toggle = night && (isAdmin(app) ? html`<${Toggle} on=${night.isOn} label="每晚整理" isBusy=${isDoing(state, 'night')} onChange=${(isOn: boolean) => acts.setNight({ isOn })} />` : html`<span class="small muted">${night.isOn ? '开着' : '停着'}</span>`)
  return html`
    <${BesideHead} app=${app} title="每晚整理" sub=${html`<span class="title">团队服务器每晚读一遍共享给全团队的会话，把知识写成新的一版，管理员看过差别再发布</span>`} actions=${toggle} />
    <div class="body"><${LastDone} app=${app} own=${own} /><${Reading} read=${state.page} what="知识" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Whole} app=${app} own=${own} page=${page} />`}<//></div>`
}

function Whole({ app, own, page }: Given & { page: KnowledgePage }) {
  const { state, acts } = own
  const { night } = page
  return html`
    ${(night.agent || !isAdmin(app)) && html`<${NoNight} app=${app} own=${own} night=${night} isThere />`}
    <${LastTime} app=${app} own=${own} page=${page} />
    ${isAdmin(app) ? html`<${ConnectAgent} app=${app} own=${own} agent=${night.agent} />` : night.agent && html`
      <div class="item plain first mt8 knowledge-line"><span class="tool big"><${AgentMark} agent=${{ kind: night.agent.kind, name: night.agent.name }} /></span><span class="col grow"><span>整理用的 AI：${night.agent.name}</span><span class="tiny muted">接在团队服务器上 · ${night.agent.by.name} 接的</span></span></div>`}
    <${Settings} app=${app} own=${own} night=${night} />
    <${Way} name="照什么标准" about="留什么、不留什么、写成什么样" act=${() => { app.acts.closeAllBeside(); acts.showPage('standard') }} />
    <div class="sec">我的会话给不给读</div>
    <div class="small muted inset">只读共享给全团队的。不想让它读的，关掉。</div>
    <${Reading} read=${state.reading} what="你的会话" retry=${acts.readReading}>${(sessions: ReadSession[]) => html`<${Mine} app=${app} own=${own} sessions=${sessions} />`}<//>`
}

function LastTime({ app, own, page }: Given & { page: KnowledgePage }) {
  const { state, acts } = own
  const { night } = page
  const { now, last } = night
  if (now) return html`<${Going} app=${app} own=${own} run=${now} night=${night} />`
  const left = waitingFor(app, page)
  const mayStart = isAdmin(app) && !whyNoNight(night)
  if (!last && !mayStart) return null
  return html`
    ${last && html`<${CutShort} app=${app} own=${own} run=${last} />`}
    <div class="card mt8">
      <div class="row gap6">
        ${last && html`<span class="tool big"><${AgentMark} agent=${last.agent} /></span>`}
        <div class="col grow"><b class="anywhere">${last ? runWords(last, app.state.now) : '还没有整理过'}</b><span class="small muted">${last?.state === 'done' ? (left > 0 ? `还有 ${left} 处没人看` : '都看过了') : night.isFirst ? '第一次只读 10 个会话，看着好再多读' : ''}</span></div>
        ${mayStart && html`<button class="btn sm" disabled=${isDoing(state, 'run')} onClick=${acts.start}>现在整理一次</button>`}
      </div>
      <${NotDone} what="没有开始" failure=${state.failed.run} />
      ${last && html`<${What} run=${last} isPlan=${night.agent?.isPlan ?? false} />`}
      <div class="row gap12 mt8 wrap">
        ${last && html`<button class="link small" onClick=${() => acts.openLog(last.id)}>看它怎么整理的</button>`}
        ${left > 0 && html`<button class="link small" onClick=${() => { app.acts.closeAllBeside(); acts.showPage('todo') }}>看差别</button>`}
        <button class="link small" onClick=${() => acts.open('versions', true)}>以前的版本</button>
      </div>
    </div>`
}

/** What was read, what it cost, and what the agent has to say besides. */
function What({ run, isPlan }: { run: Run; isPlan: boolean }) {
  const { read, partly, left, unread, note, spent, dropped, state, notOpen } = run
  const cost = spentWords(spent, isPlan)
  if (state !== 'done') return cost && html`<div class="small muted mt8">${cost}</div>`
  return html`
    <div class="small mt8">读了 ${read} 个会话${partly > 0 ? `，其中 ${partly} 个太长，只读了前面一段，下次接着读` : ''}${left > 0 ? `，还有 ${left} 个下次读` : ''}。${cost}</div>
    ${notOpen && html`<div class="small muted mt4">${notOpen}</div>`}
    ${unread.map(({ title, why }, nth) => html`<div key=${nth} class="tiny muted">${title ? `「${title}」` : '一个会话'}没有读：${why}</div>`)}
    ${note && html`<div class="small muted mt4 words">${note}</div>`}
    <${LeftOut} dropped=${dropped} />`
}

function Settings({ app, own: { state, acts }, night }: Given & { night: Night }) {
  const mayChange = isAdmin(app)
  const { agent, month, monthly } = night
  const unit = agent?.unit ?? 'dollars'
  const models = state.agent.value?.kinds.find(({ kind }) => kind === agent?.kind)?.models ?? []
  const with_ = (all: number[], now: number) => [...new Set([...all, now])].sort((a, b) => a - b)
  type Line = { name: string; about?: string; value: string; options: { id: string; name: string }[]; pick: (id: string) => unknown }
  const lines: Line[] = [
    ...(mayChange && models.length > 0 ? [{ name: '用哪个模型', value: night.model, options: [{ id: '', name: '它自己的默认' }, ...models], pick: (model: string) => acts.setNight({ model }) }] : []),
    { name: '几点', value: night.at, options: night.times.map((at) => ({ id: at, name: `每晚 ${at}` })), pick: (at) => acts.setNight({ at }) },
    { name: '每次最多读', value: String(night.sessions), options: with_(SESSIONS, night.sessions).map((one) => ({ id: String(one), name: `${one} 个会话` })), pick: (sessions) => acts.setNight({ sessions: Number(sessions) }) },
    ...(agent?.isPlan ? [] : [{
      name: '每月最多花', about: agent ? `这个月${unit === 'dollars' ? '花了' : '用了'} ${amountWords(month.spent, unit)}。到了就停，下个月 1 日接着来` : undefined, value: String(monthly[unit]),
      options: with_(MONTHLY[unit], monthly[unit]).map((one) => ({ id: String(one), name: amountWords(one, unit) })), pick: (amount: string) => acts.setNight(unit === 'dollars' ? { monthlyDollars: Number(amount) } : { monthlyTokens: Number(amount) })
    }])
  ]
  return html`
    ${lines.map(({ name, about, value, options, pick }, nth) => html`
      <div key=${name} class=${`item plain knowledge-line ${nth === 0 ? 'first mt8' : ''}`}><span class="col grow"><span>${name}</span>${about && html`<span class="tiny muted">${about}</span>`}</span>
        ${mayChange ? html`<${Select} label=${name} value=${value} options=${options} pick=${pick} />` : html`<span class="small muted noshrink">${options.find(({ id }) => id === value)?.name}</span>`}</div>`)}
    ${agent?.isPlan && html`<div class="tiny muted inset mt4">用的是团队账号的套餐，不另外花钱。</div>`}
    ${agent && !agent.isPlan && unit === 'tokens' && html`<div class="tiny muted inset mt4">${agent.name} 用了多少，要等它做完一段才知道，所以可能多花一点。在它的后台也设一个每月上限，才卡得死。</div>`}
    <${NotDone} what="没有改成" failure=${state.failed.night} />
    ${!mayChange && html`<div class="tiny muted inset mt4">这几样由管理员改。</div>`}`
}

function Mine({ app, own: { state, acts }, sessions }: Given & { sessions: ReadSession[] }) {
  if (sessions.length === 0) return html`<div class="row gap6 mt8 inset"><span class="grow small">你还没有共享给全团队的会话。</span><button class="btn sm" onClick=${() => { app.acts.closeAllBeside(); app.acts.showPage('sessions') }}>去共享一个</button></div>`
  return sessions.map(({ id, title, agent, isRead }, nth) => html`
    <div key=${id} class=${`item plain ${nth === 0 ? 'first' : ''}`}>
      <span class="tool big"><${AgentMark} agent=${agent} /></span><div class="col grow mid"><span class="cut">${title}</span><${NotDone} what="没有改成" failure=${state.failed[`read ${id}`]} /></div>
      <${Toggle} on=${isRead} label=${`给读：${title}`} isBusy=${isDoing(state, `read ${id}`)} onChange=${(on: boolean) => acts.setReading(id, on)} />
    </div>`)
}

/** What the agents did in one run on the server, line by line, while it goes on and afterwards. It stays at the end while more comes, unless somebody has scrolled up. */
export function LogBeside({ app, own, id }: Given & { id: number }) {
  const { state, acts } = own
  const night = state.page.value?.night
  const run = [night?.now, night?.last].find((one) => one?.id === id)
  const isRunning = run?.state === 'running'
  const box = useRef<HTMLElement | null>(null)
  const isAtEnd = useRef(true)
  const count = state.log.run === id ? state.log.value?.lines.length ?? 0 : 0
  useLayoutEffect(() => {
    if (isAtEnd.current && box.current && isRunning) box.current.scrollTop = box.current.scrollHeight
  }, [count])
  const onScroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = box.current!
    isAtEnd.current = scrollHeight - scrollTop - clientHeight < 40
  }
  const cost = run && spentWords(run.spent, night?.agent?.isPlan)
  return html`
    <${BesideHead} app=${app} title=${run ? `每晚整理 · ${atTime(run.beganAt ?? run.askedAt, app.state.now)}` : '每晚整理'} mark=${run && html`<span class="tool big"><${AgentMark} agent=${run.agent} /></span>`} sub="团队服务器上 · 谁都能看"
      actions=${isRunning && isAdmin(app) && html`<button class="btn sm" disabled=${isDoing(state, 'run')} onClick=${acts.halt}>停下</button>`}>
      ${run && html`<div class="row gap12 small mt8 wrap"><span>${isRunning && run.progress ? (run.progress.read > 0 ? `读完 ${run.progress.read} 个，一共 ${run.progress.all} 个` : '刚开始') : runWords(run, app.state.now)}</span>${cost && html`<span class="muted">${cost}</span>`}</div>`}
    <//>
    <div class="body" ref=${box} onScroll=${onScroll}>
      <${Reading} read=${state.log} what="这次的过程" retry=${() => acts.readLog(id)}>${({ lines, why }: { lines: { id: number; text: string }[]; why: string }) => (lines.length === 0
        ? html`<${Empty} title=${why || (run?.state === 'waiting' ? '还没有开始' : isRunning ? '刚开始' : '没有记录')} />`
        : lines.map((line) => html`<div key=${line.id} class=${`knowledge-log ${line.text.startsWith('·') ? 'muted small' : ''}`}>${line.text}</div>`))}<//>
      ${isRunning && html`<div class="row gap6 small muted inset mt8"><${Spin} />${run!.step}</div>`}
    </div>`
}

