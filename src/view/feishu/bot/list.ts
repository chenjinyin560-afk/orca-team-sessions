/**
 * The bots of Feishu's that this person has connected to the team server, and the ways to one more. Feishu tells nobody which apps somebody has made there: they are chosen on its own page.
 */
import type { AllBots, BotBrief } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { MenuButton } from '../../parts/pop'
import { Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { keyOfBeside } from '../../shell/page'
import { Row } from '../../ui/list'
import { Nothing } from '../../ui/states'
import { KINDS, type BotActs } from './acts'
import { BotFace, BotStateWords, isReady, Plus, whoIsAskedAbout } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }

const Key = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3" /></svg>`
const Square = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" /></svg>`

/** One more, of one's own making or one that is there already. */
const waysTo = (acts: BotActs) => [
  { name: '建一个机器人', about: '用飞书扫一次码，一分钟就好', Mark: Plus, act: () => void acts.make() },
  { name: '接一个已有的机器人', about: '你建过的应用都列在飞书那一页里，选一个就接上', Mark: Square, act: () => void acts.pick() },
  { name: '自己填 App ID 和 App Secret', about: '扫不了码，或者那一页里没有它', Mark: Key, act: () => acts.openDialog('botSecret', { isNew: true }) }
]

/** Beside the switch of the page, once there is one: before that, the ways to it are the page itself. */
export function BotTools({ state, acts }: Omit<Given, 'app'>) {
  if (!state.all.value?.bots.length) return null
  const isBusy = state.doing.includes('new')
  return html`<${MenuButton} label="接一个机器人" look="btn" disabled=${isBusy} items=${() => waysTo(acts).map(({ name, act }) => ({ label: name, act }))}>${isBusy ? '正在拿链接…' : '添加'}<//>`
}

export function BotList({ app, state, acts }: Given) {
  const isBusy = state.doing.includes('new')
  return html`
    <${Reading} read=${state.all} what="机器人" retry=${() => void acts.readAll()}>${({ bots, chats = [] }: AllBots) => (bots.length === 0 ? html`
      <${Nothing} title="还没有机器人">接好以后拉进群，群里的人 @ 它，就由你选的会话回答。<//>
      ${waysTo(acts).map(({ name, about, Mark, act }) => html`
        <div key=${name} class="item u-row" aria-disabled=${isBusy} ...${pressed(() => { if (!isBusy) act() })}><span class="u-lead"><span class="feishu-more"><${Mark} /></span></span>
          <div class="u-words"><div class="t">${name}</div><div class="u-sub">${about}</div></div></div>`)}` : html`
      <${WhoKnowsNot} acts=${acts} bots=${bots.filter((bot) => isReady(bot) && !bot.knowsMe && !whoIsAskedAbout(bot))} />
      ${bots.map((bot) => html`<${BotRow} key=${bot.id} app=${app} acts=${acts} bot=${bot} count=${chats.filter((chat) => chat.bot === bot.id).length} />`)}`)}<//>`
}

/** `bots`: those that do not know this person. Of one that has looked for them already they are signed in, or have said that it was somebody else: then signing in is not what helps. */
function WhoKnowsNot({ acts, bots }: { acts: BotActs; bots: BotBrief[] }) {
  if (bots.length === 0) return null
  const one = bots.find(({ unknown: { why } }) => why !== '')
  const scan = ({ id }: BotBrief) => {
    void acts.show(id)
    void acts.signIn(id)
  }
  return html`<div class="note plain mt8 feishu-under">有机器人还认不出你，私聊它、在群里 @ 它时，它不知道是谁在问。${one
    ? html`<button class="link inline" onClick=${() => scan(one)}>用你自己的飞书扫一次「${one.name}」的码</button>`
    : html`<button class="link inline" onClick=${() => acts.showPage('feishu', 'account')}>去设置里登录飞书</button>`}</div>`
}

/** `count`: in how many groups and private chats it is. What goes on in each of them, 消息 has; what holds there, the bot itself. */
function BotRow({ app, acts, bot, count }: { app: App; acts: BotActs; bot: BotBrief; count: number }) {
  const { id, name, says } = bot
  const top = app.state.beside.at(-1)
  const does = [count > 0 && `在 ${count} 个群和私聊里`, says > 0 && `说 ${says} 个迭代的变化`].filter(Boolean).join('，') || '还没有群和私聊'
  return html`<${Row} id=${keyOfBeside({ page: 'feishu', kind: KINDS.bot, id })} isOn=${top?.kind === KINDS.bot && top.id === id} lead=${html`<${BotFace} of=${bot} />`} title=${name} sub=${does} is=${html`<${BotStateWords} of=${bot} />`} open=${() => void acts.show(id)} />`
}
