/** All bots of the team, a line for each; and making one, which begins with one press and asks for nothing first. */
import type { AllBots, BotBrief } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { Chevron } from '../../parts/icons'
import { Empty, Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { Toggle } from '../project/parts'
import type { BotActs } from './acts'
import { BotFace, BotStateWords, isReady } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }

/** Beside the switch. */
export function MakeOne({ state, acts }: Omit<Given, 'app'>) {
  const isBusy = state.doing.includes('new')
  return html`<button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.make()}>${isBusy ? '正在拿链接…' : '建一个'}</button>`
}

export function BotList({ app, state, acts }: Given) {
  return html`
    <${Reading} read=${state.all} what="机器人" retry=${() => void acts.readAll()}>${({ bots, tellsAll }: AllBots) => html`
      ${bots.some((bot) => isReady(bot) && !bot.knowsMe) && html`<div class="note plain mt8 feishu-under">有机器人还认不出你，私聊它、在群里 @ 它时，它不知道是谁在问。<button class="link inline" onClick=${() => acts.showPage('feishu', 'account')}>去“账号”登录飞书</button></div>`}
      ${bots.length === 0 ? html`<${Empty} title="还没有机器人">建一个，在飞书里点一次确认就行。拉进群，群里的人 @ 它就能问你的会话。<//>`
        : bots.map((bot, nth) => html`<${BotRow} key=${bot.id} app=${app} acts=${acts} bot=${bot} isFirst=${nth === 0} />`)}
      ${bots.some(({ knowsMe }) => knowsMe) && html`
        <div class="row gap6 mt12"><div class="col grow"><span class="small">别的会话等我批准时，也在飞书里告诉我</span>
          <span class="tiny muted">接到群里的、你私聊它时选的会话，停下来等你批准，过一分钟没人点，机器人就私聊你。打开以后，你存在团队服务器上的别的会话也这样，自动存的、只有你能看的也算。发到飞书的有：会话的标题，和它要执行的命令、或者它问你的话。</span></div>
          <${Toggle} on=${tellsAll} label="别的会话等我批准时，也在飞书里告诉我" isBusy=${state.doing.includes('tells all')} onChange=${(isOn: boolean) => void acts.tellAll(isOn)} /></div>`}
      <button class="fold mt12" onClick=${() => acts.openDialog('botSecret', { isNew: true })}>用已有的飞书应用</button>`}<//>`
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
