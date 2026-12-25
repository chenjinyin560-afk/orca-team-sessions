/**
 * The bots of Feishu's that this person has connected to the team server, each with the groups and private chats that it is
 * in, and the two ways to one more. Feishu tells nobody which apps somebody has made there: they are chosen on its own page.
 */
import type { AllBots, BotBrief, Chat } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { keyOfBeside } from '../../shell/page'
import { Row } from '../../ui/list'
import { KINDS, type BotActs } from './acts'
import { BotFace, BotStateWords, calledIn, isBare, isReady, mayWords, PlaceFace, Plus, whoIsAskedAbout } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }

const Square = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z" /></svg>`

/** One more, of one's own making or one that is there already: each says what it takes. */
function OneMore({ state, acts }: Omit<Given, 'app'>) {
  const isBusy = state.doing.includes('new')
  const way = (Mark: unknown, name: string, about: string, act: () => unknown) => html`
    <div class="item u-row" aria-disabled=${isBusy} ...${pressed(() => { if (!isBusy) void act() })}><span class="u-lead"><span class="feishu-more"><${Mark} /></span></span>
      <div class="u-words"><div class="t">${name}</div><div class="u-sub">${about}</div></div></div>`
  return html`
    <div class="feishu-ones">
      ${way(Plus, isBusy ? '正在拿链接…' : '建一个机器人', '用飞书扫一次码，一分钟就好', acts.make)}
      ${way(Square, '接一个已有的机器人', '你建过的应用都列在飞书那一页里，选一个就接上', acts.pick)}
    </div>
    <div class="small muted mt8">扫不了码，或者那一页里没有它：<button class="link inline" onClick=${() => acts.openDialog('botSecret', { isNew: true })}>自己填 App ID 和 App Secret</button></div>`
}

export function BotList({ app, state, acts }: Given) {
  return html`
    <${Reading} read=${state.all} what="机器人" retry=${() => void acts.readAll()}>${({ bots, chats = [] }: AllBots) => html`
      <div class="small muted mt8 feishu-under">${bots.length === 0 ? '还没有接进来的机器人。接好以后拉进群，群里的人 @ 它，就由你选的会话回答。' : '你的飞书机器人，只有你看得到、改得了。点机器人选一个会话，群和私聊都跟着它；点群或私聊可以单独改。'}</div>
      <${WhoKnowsNot} acts=${acts} bots=${bots.filter((bot) => isReady(bot) && !bot.knowsMe && !whoIsAskedAbout(bot))} />
      ${bots.map((bot) => html`<${BotRow} key=${bot.id} app=${app} acts=${acts} bot=${bot} chats=${chats.filter((chat) => chat.bot === bot.id)} />`)}
      <${OneMore} state=${state} acts=${acts} />
`}<//>`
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
    : html`<button class="link inline" onClick=${() => acts.showPage('feishu', 'account')}>去“账号”登录飞书</button>`}</div>`
}

function BotRow({ app, acts, bot, chats }: { app: App; acts: BotActs; bot: BotBrief; chats: Chat[] }) {
  const { id, name, says } = bot
  const top = app.state.beside.at(-1)
  const isOn = (kind: string, one: string) => top?.kind === kind && top.id === one
  const does = [chats.length > 0 && `在 ${chats.length} 个群和私聊里`, says > 0 && `说 ${says} 个迭代的变化`].filter(Boolean).join('，') || '还没有群和私聊'
  return html`
    <section class="feishu-one-bot" aria-label=${name}>
      <${Row} id=${keyOfBeside({ page: 'feishu', kind: KINDS.bot, id })} isOn=${isOn(KINDS.bot, id)} lead=${html`<${BotFace} of=${bot} />`} title=${name} sub=${does} acts=${html`<${BotStateWords} of=${bot} />`} open=${() => void acts.show(id)} />
      ${isReady(bot) && chats.map((chat) => html`<${Row} key=${chat.id} id=${keyOfBeside({ page: 'feishu', kind: KINDS.place, id: chat.id })} isOn=${isOn(KINDS.place, chat.id)} lead=${html`<${PlaceFace} place=${chat} size=${22} />`}
        title=${calledIn(chat)} at=${chat.kind === 'group' && chat.people > 0 ? `${chat.people} 人` : ''} sub=${html`<div class="cut">${whoAnswers(chat)}</div>`} open=${() => acts.showPlace(chat.id)} />`)}
    </section>`
}

/** In one line: what people get there, and from whom. */
function whoAnswers(chat: Chat) {
  const { answerer, follows, isTold, waitsForOk } = chat
  if (waitsForOk) return html`<span class="warnfg">有公司外面的人，等你说能不能答</span>`
  if (isBare(chat)) return html`<span class="warnfg">还没选会话</span>`
  if (!answerer) return isTold && '只说迭代的变化'
  return [mayWords(chat), follows && '跟着机器人', answerer.isHidden ? `${answerer.owner} 自己的会话` : answerer.title].filter(Boolean).join(' · ')
}
