/**
 * 每晚整理: the team server goes through the sessions by itself, and nobody's computer or account has to do with it. First how
 * the last time went; then a line for each thing that can be set, by which agent, for how much, which of one's own sessions are
 * read; and by which standard, as that is written for the same agent.
 */
import type { KnowledgePage, Night, ReadSession, Run, StandardPage } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { AgentMark } from '../parts/agent-marks'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { SearchBox } from '../parts/search-box'
import { Toggle } from '../parts/toggle'
import { BesideHead } from '../shell/beside'
import { keyOfBeside } from '../shell/page'
import { Field, Leads, OnOff, SaveBar, Section } from '../ui/form'
import { Further } from '../ui/list'
import { Going, Nothing, Problem } from '../ui/states'
import { besideMine, isDoing } from './acts'
import { isAdmin, LastDone, type Given } from './parts'
import { StandardLines } from './standard'
import { amountWords, goingWords, nightOf, spentWords, UNITS, whyNoNight } from './words'

export function NightPage({ app, own }: Given) {
  const { state, acts } = own
  return html`
    <div class="knowledge-page">
      <${LastDone} app=${app} own=${own} half="night" />
      <${LastDone} app=${app} own=${own} half="standard" inList />
      <${Reading} read=${state.page} what="每晚整理" retry=${acts.readPage}>${(page: KnowledgePage) => html`
        <${LastTime} app=${app} own=${own} page=${page} />
        <${Section} title="怎么整理" why="团队知识只从这里来：团队服务器每晚读共享给全团队的会话里新说的话，整理出要加、要改、要撤下的地方，管理员看过再发布。45 天没动过的、正在聊的不读。">
          ${isAdmin(app) ? html`<${Settings} own=${own} night=${page.night} />` : html`<${ByWhom} night=${page.night} />`}
          <${MineLine} app=${app} own=${own} />
        <//>`}<//>
      <${Section} title="照什么标准" why="整理的 AI 照着它做：留什么、不留什么、写成什么样。团队的人都能改，每次改都留历史，能退回。">
        <${Reading} read=${state.standard} what="标准" retry=${acts.readStandard}>${(page: StandardPage) => html`<${StandardLines} app=${app} own=${own} page=${page} />`}<//>
      <//>
    </div>`
}

function LastTime({ app, own: { state, acts }, page: { night, proposals } }: Given & { page: KnowledgePage }) {
  const { now, last } = night
  const mayStart = isAdmin(app) && !now && night.agent?.state === 'ok' && !night.month.isOver
  return html`
    <section>
      <div class="knowledge-last">
        <div class="grow">${last ? html`<${Figures} run=${last} night=${night} now=${app.state.now} />` : !now && html`<${Nothing} title="还没整理过">${whyNoNight(night) || `今晚 ${night.at} 第一次整理。`}<//>`}</div>
        ${isAdmin(app) && (night.agent || proposals.length > 0) && html`
          <div class="row gap6">
            ${now ? html`<button class="btn sm" disabled=${isDoing(state, 'run')} onClick=${acts.halt}>停下</button>` : html`<button class="btn sm" disabled=${!mayStart || isDoing(state, 'run')} onClick=${acts.start}>现在整理一次</button>`}
            ${proposals.length > 0 && html`<button class="btn sm pri" onClick=${() => acts.showPage('todo')}>去看</button>`}
          </div>`}
      </div>
      ${now && html`<${Going}>${goingWords(now)}<//>`}
      ${last && !now && html`<${Trouble} night=${night} run=${last} />`}
      <${NotDone} what=${now ? '没有停下' : '没有开始'} failure=${state.failed.run} />
    </section>`
}

/** 昨晚整理出 3 处, and under it what it read and what it cost. */
function Figures({ run: { endedAt, askedAt, read, count, spent }, night, now }: { run: Run; night: Night; now: number }) {
  const cost = spentWords(spent, night.agent?.isPlan)
  return html`<div class="feishu-name">${nightOf(endedAt ?? askedAt, now)}整理出 ${count} 处</div><div class="small muted">读了 ${read} 个会话${cost && `，花了 ${cost}`}</div>`
}

/** Why it did not come to its end, and which sessions were not read. Where all went well there is nothing. */
function Trouble({ night, run: { state, why, notOpen, unread } }: { night: Night; run: Run }) {
  const no = whyNoNight(night)
  return html`
    ${state === 'failed' && html`<${Problem} what="上次没有整理成" why=${why || '不知道为什么'}>${null}<//>`}
    ${notOpen && html`<div class="small muted">${notOpen}</div>`}
    ${unread.map(({ title, why: reason }, nth) => html`<div key=${nth} class="small muted">${title ? `「${title}」` : '一个会话'}没有读成：${reason}</div>`)}
    ${no && night.isOn && html`<${Problem} what=${no}>${null}<//>`}`
}

const ByWhom = ({ night: { isOn, at, agent, admins } }: { night: Night }) => html`
  <div class="small muted">${agent ? `${isOn ? `每晚 ${at} 整理` : '每晚整理停着'}，用 ${agent.name}，${agent.by.name} 接的。` : `要管理员来接${admins.length > 0 ? `：${admins.join('、')}` : ''}。`}</div>`

// ----- for administrators -----

/** Without an agent there is nothing yet to be turned off, or to spend. */
function Settings({ own, night }: Pick<Given, 'own'> & { night: Night }) {
  const { state, acts } = own
  const { isOn, at, agent } = night
  const isWrong = agent !== null && agent.state !== 'ok'
  return html`
    <div class="u-lines">
      ${agent && html`<${OnOff} label="每晚整理" about=${isOn ? at : '停着。已经有的知识照样在用'} on=${isOn} isBusy=${isDoing(state, 'night')} onChange=${acts.turnNight} />`}
      <${NotDone} what="没有改成" failure=${state.failed.night} />
      <${Leads} label="用哪个 AI" about=${agent ? undefined : '接一次，全团队用'} isWrong=${isWrong || !agent} onPress=${acts.chooseAgent}
        now=${agent ? html`<span class="tool"><${AgentMark} agent=${agent} /></span> ${agent.name}，${isWrong ? (agent.state === 'failed' ? '用不了了' : '还没试过') : `${agent.by.name} 接的`}` : '还没有接'} />
      ${agent && !agent.isPlan && html`<${Most} own=${own} night=${night} />`}
      ${agent?.isPlan && html`<div class="small muted">用的是团队账号的套餐，不另外花钱，每一次整理有上限。</div>`}
    </div>`
}

/** What may be spent in a month. It is changed right under the line; what was typed waits for the bar at the end of the page. */
function Most({ own: { state, acts }, night: { agent, month, monthly } }: Pick<Given, 'own'> & { night: Night }) {
  const [isAsked, setAsked] = useState(false)
  const isOpen = isAsked || state.most !== null
  const unit = agent!.unit
  const { name, gone } = UNITS[unit]
  const typed = state.most ?? String(monthly[unit])
  const flip = () => {
    if (isOpen) acts.dropMost()
    setAsked(!isOpen)
  }
  return html`
    <${Leads} label="每月最多花" about="到了就停，下个月 1 号恢复" isOpen=${isOpen} onPress=${flip} now=${`${amountWords(monthly[unit], unit)}，已经${gone} ${amountWords(month.spent, unit)}`} />
    ${isOpen && html`
      <${Field} label=${`每月上限（${name}）`} isWrong=${!isAmount(typed)} about=${isAmount(typed) ? `${unit === 'yuan' ? `已经花的照 ${agent!.name} 的官方价估。` : ''}${unit === 'tokens' ? '用了多少要等它做完一段才知道，可能多花一点。' : ''}` : '请填一个整数，比如 30。'}>
        <input class="input knowledge-most" inputmode="numeric" aria-label="每月上限" aria-invalid=${!isAmount(typed)} value=${typed} onInput=${(event: Event) => acts.typeMost((event.target as HTMLInputElement).value)} /><//>`}
    <${NotDone} what="没有保存" failure=${state.failed.most} />`
}

const isAmount = (typed: string): boolean => /^[1-9]\d*$/.test(typed.trim())

/** Stays at the end of the page while the amount for a month was changed and is not kept yet. */
export function NightFoot({ app, own: { state, acts } }: Given) {
  const night = state.page.value?.night
  if (!night || !isAdmin(app)) return null
  const now = String(night.monthly[night.agent?.unit ?? 'dollars'])
  const isChanged = state.most !== null && state.most.trim() !== now
  return html`<${SaveBar} isChanged=${isChanged} isSaving=${isDoing(state, 'most')} times=${state.timesKept} why=${isChanged && !isAmount(state.most!) ? '每月上限要是一个整数' : undefined} onCancel=${acts.dropMost} onSave=${acts.keepMost} />`
}

// ----- for everybody: which of their own sessions are read -----

function MineLine({ app, own: { state, acts } }: Given) {
  const all = state.reading.value
  const kept = all?.filter(({ isRead }) => !isRead).length ?? 0
  const open = app.state.beside.at(-1)
  return html`<${Leads} id=${keyOfBeside(besideMine)} isOn=${open !== undefined && keyOfBeside(open) === keyOfBeside(besideMine)} label="我的会话给不给读" onPress=${acts.openMine}
    now=${!all ? '' : all.length === 0 ? '没有共享给全团队的' : kept === 0 ? `${all.length} 个都给` : `${all.length - kept} 个给，${kept} 个不给`} />`
}

/** So many are drawn; the others are found, or come with a press. */
const AT_ONCE = 40

export const MineBeside = ({ app, own }: Given) => html`
  <${BesideHead} app=${app} title="我的会话给不给读" sub="只读共享给全团队的。关掉的，每晚整理时不读" />
  <div class="body"><${Reading} read=${own.state.reading} what="你的会话" retry=${own.acts.readReading}>${(sessions: ReadSession[]) => html`<${Switches} own=${own} sessions=${sessions} />`}<//></div>`

function Switches({ own: { state, acts }, sessions }: Pick<Given, 'own'> & { sessions: ReadSession[] }) {
  const [[words, most], look] = useState<[string, number]>(['', AT_ONCE])
  if (sessions.length === 0) return html`<div class="small muted">你还没有共享给全团队的会话。</div>`
  const found = sessions.filter(({ title }) => title.toLowerCase().includes(words.trim().toLowerCase()))
  return html`
    ${sessions.length > AT_ONCE && html`<${SearchBox} name="搜我的会话" hint="搜我的会话" words=${words} isSearching=${false} onType=${(typed: string) => look([typed, AT_ONCE])} onEnter=${() => {}} />`}
    <div>
      ${found.length === 0 && html`<div class="small muted">没有找到。</div>`}
      ${found.slice(0, most).map(({ id, title, agent, isRead }) => html`
        <div key=${id} class="knowledge-mine"><span class="tool"><${AgentMark} agent=${agent} /></span><span class="cut grow" title=${title}>${title}</span><${NotDone} what="没有改成" failure=${state.failed[`read ${id}`]} />
          <${Toggle} on=${isRead} label=${`每晚整理时读「${title}」`} isBusy=${isDoing(state, `read ${id}`)} onChange=${(on: boolean) => acts.setReading(id, on)} /></div>`)}
      ${found.length > most && html`<${Further} count=${found.length - most} onPress=${() => look([words, found.length])} />`}
    </div>`
}
