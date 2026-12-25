/**
 * The bots of Feishu's that this person has connected to the team server, a line for each; the two ways to one more; and the Bots that
 * Orca itself has, which can answer in Feishu by one of those. Feishu tells nobody which apps somebody has made there.
 */
import type { AllBots, BotBrief, OrcaBot, OwnOrcaBots } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { Chevron } from '../../parts/icons'
import { Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { Toggle } from '../project/parts'
import type { BotActs } from './acts'
import { BotFace, BotStateWords, isReady, Robot } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }

/** Two ways to one more, side by side: each says what it takes. */
function OneMore({ state, acts }: Omit<Given, 'app'>) {
  const isBusy = state.doing.includes('new')
  return html`
    <div class="sec">再接一个</div>
    <div class="feishu-ways-in">
      <button class="feishu-way-in" disabled=${isBusy} onClick=${() => void acts.make()}><b>${isBusy ? '正在拿链接…' : '建一个新的'}</b><span class="small muted">用飞书扫一次码，一分钟就好</span></button>
      <button class="feishu-way-in" disabled=${isBusy} onClick=${() => void acts.pick()}><b>接一个已有的</b><span class="small muted">在飞书的页面里，从你自己的应用里选一个</span></button>
    </div>
    <div class="small muted mt4">扫不了码，或者那一页里没有它：<button class="link inline" onClick=${() => acts.openDialog('botSecret', { isNew: true })}>自己填 App ID 和 App Secret</button></div>`
}

/** Orca's own Bots are something else than Feishu's: to answer there, one needs a bot of Feishu's. */
function OrcaBots({ state, acts, all }: Omit<Given, 'app'> & { all: AllBots }) {
  return html`
    <div class="sec">你的 Orca Bot</div>
    <div class="small muted inset">Orca 里的 Bot 和飞书机器人是两样东西。让它在飞书里答，要给它建一个飞书机器人：点了就建，扫一次码。你的 Orca 要开着它才答。</div>
    <${Reading} read=${state.orcaBots} what="Orca 里的 Bot" retry=${() => void acts.readOrcaBots()}>${({ bots, why }: OwnOrcaBots) => (
      bots === null ? html`<div class="note plain mt8">${why}。<button class="link inline" disabled=${state.orcaBots.reading} onClick=${() => void acts.readOrcaBots()}>再问一次</button></div>`
        : bots.length === 0 ? html`<div class="small muted inset mt8">你在 Orca 里还没有 Bot。</div>`
          : bots.map((one) => html`<${OrcaBotRow} key=${one.id} state=${state} acts=${acts} one=${one} by=${all.orcaBots.find(({ key }) => key === `orca-bot:${one.id}`)?.by} />`))}<//>`
}

function OrcaBotRow({ state, acts, one, by }: Omit<Given, 'app'> & { one: OrcaBot & { isPaused: boolean }; by?: { id: string; name: string } }) {
  return html`
    <div class="item plain feishu-add"><span class="tool big"><${Robot} /></span>
      <div class="col grow"><span class="t cut">${one.name}</span><span class="small muted">${by ? `用「${by.name}」在飞书里答` : one.isPaused ? '在 Orca 里停着。先在那边让它继续，再来接' : '还没有在飞书里'}</span></div>
      ${by ? html`<button class="btn sm" onClick=${() => void acts.show(by.id)}>去看</button>`
        : !one.isPaused && html`<button class="btn sm" disabled=${state.doing.includes('new')} onClick=${() => void acts.makeFor(one)}>让它在飞书里答</button>`}
    </div>`
}

export function BotList({ app, state, acts }: Given) {
  return html`
    <${Reading} read=${state.all} what="机器人" retry=${() => void acts.readAll()}>${(all: AllBots) => html`
      <div class="small muted mt8 feishu-under">这里是你接进来的机器人，只有你看得到、能改；拉进群以后，群里的人都能问它。登录飞书是为了看迭代、认出你是谁，列不出你建过的机器人。要看你建过的，点下面“接一个已有的”，在飞书的页面里选。</div>
      ${all.bots.some((bot) => isReady(bot) && !bot.knowsMe) && html`<div class="note plain mt8 feishu-under">有机器人还认不出你，私聊它、在群里 @ 它时，它不知道是谁在问。<button class="link inline" onClick=${() => acts.showPage('feishu', 'account')}>去“账号”登录飞书</button></div>`}
      ${all.bots.length === 0 ? html`<div class="small">还没有接进来的。接好以后拉进群，群里的人 @ 它就能问你的会话。</div>`
        : all.bots.map((bot, nth) => html`<${BotRow} key=${bot.id} app=${app} acts=${acts} bot=${bot} isFirst=${nth === 0} />`)}
      <${OneMore} state=${state} acts=${acts} />
      <${OrcaBots} state=${state} acts=${acts} all=${all} />
      ${all.bots.some(({ knowsMe }) => knowsMe) && html`
        <div class="row gap6 mt12"><div class="col grow"><span class="small">别的会话等我批准时，也在飞书里告诉我</span>
          <span class="tiny muted">接到群里的、你私聊它时选的会话，停下来等你批准，过一分钟没人点，机器人就私聊你。打开以后，你存在团队服务器上的别的会话也这样，自动存的、只有你能看的也算。发到飞书的有：会话的标题，和它要执行的命令、或者它问你的话。</span></div>
          <${Toggle} on=${all.tellsAll} label="别的会话等我批准时，也在飞书里告诉我" isBusy=${state.doing.includes('tells all')} onChange=${(isOn: boolean) => void acts.tellAll(isOn)} /></div>`}`}<//>`
}

function BotRow({ app, acts, bot, isFirst }: { app: App; acts: BotActs; bot: BotBrief; isFirst: boolean }) {
  const { id, name, answers, bare, says } = bot
  const top = app.state.beside.at(-1)
  const does = [answers > 0 && `${answers} 个群有会话在答`, says > 0 && `说 ${says} 个迭代的变化`].filter(Boolean).join('，') || '还没接上会话'
  return html`
    <div class=${`item ${isFirst ? 'first' : ''} ${top?.kind === 'bot' && top.id === id ? 'cur' : ''}`} data-key=${`feishu bot ${id}`} ...${pressed(() => void acts.show(id))}>
      <${BotFace} of=${bot} />
      <div class="col grow">
        <div class="row gap6"><span class="t cut grow">${name}</span><${BotStateWords} of=${bot} /></div>
        <div class="small muted cut">${does}</div>
        ${bare > 0 && html`<div class="tiny warnfg">${bare} 个群还没有接会话</div>`}
      </div>
      <span class="muted mid"><${Chevron} /></span>
    </div>`
}
