/** 消息: every group and private chat with a bot of this person's, the last spoken in first, as in any messenger. */
import type { AllBots, BotBrief, Chat } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { atTime } from '../../logic/time'
import { Reading } from '../../parts/reading'
import { SearchBox } from '../../parts/search-box'
import { keyOfBeside } from '../../shell/page'
import { Row } from '../../ui/list'
import { Nothing } from '../../ui/states'
import { KINDS, type BotActs } from './acts'
import { isBare, isReady, nameOf, PlaceFace } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }

/** What was asked last there got no answer, or nobody is there to give one. */
export const isWrong = (chat: Chat): boolean => (chat.kind === 'group' && isBare(chat)) || ['off', 'failed', 'unsure'].includes(chat.last?.how ?? '')

export function ChatSearch({ state, acts }: Omit<Given, 'app'>) {
  return html`<div class="row feishu-head"><${SearchBox} name="搜群和人" hint="搜群和人" words=${state.sought} isSearching=${false} onType=${(words: string) => acts.seek(words)} onEnter=${() => {}} /></div>`
}

export function ChatList({ app, state, acts }: Given) {
  return html`<${Reading} read=${state.all} what="群和私聊" rows=${5} retry=${() => void acts.readAll()}>${({ bots, chats = [] }: AllBots) => {
    const ready = bots.filter(isReady)
    const all = chats.filter(({ bot }) => ready.some(({ id }) => id === bot)).toSorted((one, other) => (other.last?.at ?? 0) - (one.last?.at ?? 0))
    if (all.length === 0) {
      return ready.length === 0 ? html`<${Nothing} title="还没有消息" act=${html`<button class="btn sm pri" onClick=${() => acts.showPage('feishu', 'bots')}>去接一个机器人</button>`}>接一个飞书机器人，选一个会话，再把它拉进群。群里的人 @ 它问的，和它的回答，都在这里。<//>`
        : html`<${Nothing} title="还没有群和私聊">在飞书里打开一个群，点右上角“设置 → 群机器人 → 添加机器人”，搜「${ready[0].name}」加进去。加好以后，这里自己会多一行。<//>`
    }
    const words = state.sought.trim().toLowerCase()
    const found = all.filter((chat) => `${nameOf(chat)} ${chat.last?.name ?? ''}`.toLowerCase().includes(words))
    if (found.length === 0) return html`<div class="small muted mt8">没有找到，换个词试试。</div>`
    return found.map((chat) => html`<${ChatRow} key=${chat.id} app=${app} acts=${acts} chat=${chat} bot=${ready.length > 1 ? ready.find(({ id }) => id === chat.bot) : undefined} />`)
  }}<//>`
}

/** `bot`: which one, where there are several. */
function ChatRow({ app, acts, chat, bot }: { app: App; acts: BotActs; chat: Chat; bot?: BotBrief }) {
  const { id, kind, last, unseen } = chat
  const top = app.state.beside.at(-1)
  const said = !last ? '还没有消息' : kind === 'group' ? `${last.name}：${last.words}` : last.words
  return html`
    <${Row} id=${keyOfBeside({ page: 'feishu', kind: KINDS.chat, id })} isOn=${top?.kind === KINDS.chat && top.id === id} open=${() => acts.showChat(id)} title=${nameOf(chat)} at=${last ? atTime(last.at, app.state.now).replace('今天 ', '') : ''}
      lead=${html`<span class="feishu-lead"><${PlaceFace} place=${chat} size=${34} />${isWrong(chat) && html`<i class="feishu-wrong" role="img" aria-label="有问题没答上" title="有问题没答上"></i>`}</span>`}
      sub=${html`${bot && html`<div class="tiny cut">${bot.name}</div>`}<div class="feishu-last"><span class="cut grow">${said}</span>${unseen > 0 && html`<span class="feishu-count" aria-label=${`${unseen} 条没看过`}>${unseen > 99 ? '99+' : unseen}</span>`}</div>`} />`
}
