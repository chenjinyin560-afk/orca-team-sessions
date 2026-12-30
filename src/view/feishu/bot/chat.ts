/** What was asked and answered in one group or private chat, from the oldest to the newest, as it stands in Feishu. Where all went well nothing is said of that. */
import type { Asked, BotBrief, Chat } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useEffect, useLayoutEffect, useRef, useState, type Child } from '../../lib/preact-htm.mjs'
import { markdown, type Block, type Run } from '../../logic/markdown'
import { keyOfOwn } from '../../logic/records'
import { atTime, lasting } from '../../logic/time'
import { Avatar } from '../../parts/avatar'
import { Alarm, Gear } from '../../parts/icons'
import { Markdown } from '../../parts/markdown'
import { Reading } from '../../parts/reading'
import { BesideHead } from '../../shell/beside'
import { Going } from '../../ui/states'
import type { BotActs } from './acts'
import { BotFace, brief, JustDone, mayWords, nameOf, PlaceFace } from './parts'
import { PickForPlace } from './pick'
import { Outside } from './place'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }
type Here = Given & { chat: Chat; bot: BotBrief }

/** So near to its end, it is where the newest is: it stays there when more comes. */
const NEAR = 80
/** An answer with more signs or lines than that is folded at first. */
const [MOST_SIGNS, MOST_LINES] = [160, 4]

export function ChatBeside({ app, state, acts, id }: Given & { id: string }) {
  const { value } = state.all
  const chat = value?.chats?.find((one) => one.id === id)
  const bot = value?.bots.find((one) => one.id === chat?.bot)
  useLayoutEffect(() => {
    if (!value && !state.all.reading) void acts.readAll()
    void acts.readAsked(id)
  }, [id])
  if (!chat || !bot) return html`<${BesideHead} app=${app} title="群" /><div class="body">${value ? html`<div class="note plain mt8">机器人已经不在这里了。</div>` : html`<div class="small muted mt8" role="status">正在读取……</div>`}</div>`
  const isGroup = chat.kind === 'group'
  const { answerer } = chat
  const who = answerer ? `由${answerer.isHidden ? `${answerer.owner} 自己的会话` : `「${brief(answerer.title, 14)}」`}回答` : '还没有绑定会话'
  const facts = [isGroup ? chat.people > 0 && `${chat.people} 人` : '私聊', !chat.who?.isMe && answerer && mayWords(chat), (value?.bots.length ?? 0) > 1 && bot.name].filter(Boolean).join(' · ')
  return html`
    <${BesideHead} app=${app} title=${nameOf(chat)} mark=${html`<${PlaceFace} place=${chat} size=${28} />`} over=${facts} sub=${html`<${PickForPlace} app=${app} state=${state} acts=${acts} bot=${bot} place=${chat} quiet=${who} />`}
      more=${html`<button class="icon" title=${isGroup ? '群设置：谁能问、能不能动手' : '私聊设置'} aria-label=${isGroup ? '群设置' : '私聊设置'} onClick=${() => acts.showPlace(id)}><${Gear} /></button>`} />
    <${Said} key=${id} app=${app} state=${state} acts=${acts} chat=${chat} bot=${bot} />`
}

function Said({ app, state, acts, chat, bot }: Here) {
  const box = useRef<HTMLElement | null>(null)
  const isAtEnd = useRef(true)
  const read = state.asked?.place === chat.id ? state.asked.read : null
  const all = read?.value ?? null
  const newest = all?.[0]
  // What came while somebody reads further up does not move it from under their eyes.
  useLayoutEffect(() => { if (box.current && isAtEnd.current) box.current.scrollTop = box.current.scrollHeight }, [newest?.id, newest?.how])
  useEffect(() => { if (newest && chat.unseen > 0) void acts.seen(chat, newest.at) }, [newest?.id, chat.unseen])
  const onScroll = ({ currentTarget }: Event) => {
    const { scrollTop, scrollHeight, clientHeight } = currentTarget as HTMLElement
    isAtEnd.current = scrollHeight - scrollTop - clientHeight < NEAR
  }
  return html`
    <div class="body feishu-chat" ref=${box} onScroll=${onScroll}>
      <${JustDone} state=${state} acts=${acts} bot=${bot.id} />
      ${chat.kind === 'group' && chat.waitsForOk && html`<div class="mt8"><${Outside} state=${state} acts=${acts} place=${chat} /></div>`}
      ${read && html`<${Reading} read=${read} what="这里的消息" rows=${4} retry=${() => void acts.readAsked(chat.id)}>${(asks: Asked[]) => (asks.length === 0
        ? html`<div class="small muted feishu-nothing">${chat.kind === 'group' ? `这个群里还没有人 @ ${bot.name}。它只看得到 @ 它的话。` : '还没有私聊消息。'}</div>`
        : html`<ol aria-label=${`${nameOf(chat)}的消息`}>${asks.toReversed().map((ask) => html`<${Exchanged} key=${ask.id} app=${app} state=${state} acts=${acts} chat=${chat} bot=${bot} ask=${ask} />`)}</ol>`)}<//>`}
    </div>`
}

/** One question, and under it the answer, or why there is none. */
function Exchanged({ ask, ...here }: Here & { ask: Asked }) {
  const { app: { state: { now } }, acts, bot } = here
  const { who, at, words, how, why, answer } = ask
  const isGoingOn = ['sending', 'going', 'line'].includes(how)
  const says = (body: Child) => html`<div class="feishu-one-said"><${BotFace} of=${bot} /><div class="grow"><b class="small">${bot.name}</b>${body}</div></div>`
  return html`
    <li>
      <div class="feishu-one-said"><${Avatar} id=${who.id ?? who.name} name=${who.name} />
        <div class="grow"><div class="row gap8"><b class="small">${who.name}</b><time class="tiny muted">${atTime(at, now).replace('今天 ', '')}</time></div>
          <div class="feishu-words">${words}</div><${NotAnswered} ...${here} ask=${ask} /></div></div>
      ${isGoingOn ? says(html`<${Going}>${how === 'line' ? '前面还有别的在问，排着' : '正在回答…'} ${now - at > 10_000 && lasting(at, now)}<//>`)
        : (how === 'ok' || how === 'unsent') && says(html`<${Answer} text=${answer || '答了'} onLink=${(link: string) => void acts.open(link)} />${how === 'unsent' && html`<div class="small warnfg">${why ? `还没发到飞书。${why}` : '还没发到飞书，连上了自己会发。'}</div>`}`)}
    </li>`
}

/** Only where it went wrong: why, and what can be done about it now. */
function NotAnswered({ app, state, acts, chat, bot, ask }: Here & { ask: Asked }) {
  const { id, how, why, detail, answerer } = ask
  const line = (words: Child, act: Child = null) => html`<div class="feishu-not" role="status"><${Alarm} /><span class="grow anywhere">${words}${detail && html`<span class="feishu-why">${detail}</span>`}</span>${act}</div>`
  const again = html`<button class="btn sm" disabled=${state.doing.includes(`ask ${id}`)} onClick=${() => void acts.again(id)}>重新发送</button>`
  const choose = html`<${PickForPlace} app=${app} state=${state} acts=${acts} bot=${bot} place=${chat} quiet="选一个会话" />`
  if (how === 'off') return line(`没送进去：${answerer && !ask.isMine ? `${answerer.owner} 的` : '你的'}电脑没连上`, again)
  if (how === 'failed') return line(`没答成：${why || '不知道为什么'}`, chat.answerer ? again : choose)
  if (how === 'unsure') return line('不确定送进去没有。再发一次的话，要是上一句其实进去了，AI 会听到两遍', html`<button class="btn sm" disabled=${state.doing.includes(`ask ${id}`)} onClick=${() => void acts.again(id)}>再发一次</button>${answerer?.isSession && html`<button class="btn sm" onClick=${() => acts.openSession(answerer.here ? keyOfOwn(app.state.status.value!.me!.id, answerer.here) : answerer.key)}>打开会话</button>`}`)
  if (how === 'left' && !answerer) return chat.answerer ? line('那时候还没有绑定会话，没有人答', again) : line(chat.kind === 'group' ? '这个群还没有绑定会话' : '机器人还没有绑定会话', choose)
  if (how === 'left') return html`<div class="small muted">没有答：${why || '没理'}</div>`
  return how === 'held' && html`<div class="small muted">等他在飞书里选一个会话</div>`
}

const wordsOf = (runs: Run[]): string => runs.map(({ text }) => text).join('')
const plainOf = (one: Block): string => (one.kind === 'list' ? one.items.map(wordsOf).join('；') : one.kind === 'table' ? one.rows.map((row) => row.map(wordsOf).join(' ')).join('；') : wordsOf(one.runs))

/** A long one is folded to its first words. */
function Answer({ text, onLink }: { text: string; onLink: (link: string) => void }) {
  const [isOpen, setOpen] = useState(false)
  const isLong = text.length > MOST_SIGNS || text.trim().split('\n').length > MOST_LINES
  return html`
    <div class="feishu-answer">
      ${isLong && !isOpen ? html`<div class="lines2">${markdown(text).map(plainOf).join(' ')}</div>` : html`<${Markdown} text=${text} sought=${[]} onLink=${onLink} />`}
      ${isLong && html`<button class="link small" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '展开全文'}</button>`}
    </div>`
}
