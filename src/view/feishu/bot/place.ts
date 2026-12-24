/** One line of 在哪里、谁来答: a group or somebody's private chat, who answers there and how. Unfolded, all of it is changed in its place, and holds at once. */
import type { Answerer, Bot, Place, Style } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useEffect, useState } from '../../lib/preact-htm.mjs'
import { Avatar } from '../../parts/avatar'
import { Chevron } from '../../parts/icons'
import { pressed } from '../../parts/rows'
import { Down, Group, LINE, MenuButton, Toggle, type MenuItem } from '../project/parts'
import type { BotActs, Choosing } from './acts'
import { AskedHere } from './asked'
import { BotSays, COLORS, Exchange, Pictured, REPLIES, sameLook, STYLES } from './look'
import { AnswererMark, answererFrom, brief, choiceItems, headOf, quoted, stateWords, whoFrom, whose } from './parts'
import type { BotsState } from './state'

export type Given = { app: App; state: BotsState; acts: BotActs; bot: Bot }
/** This person's own private chat before there is anything about it at the server. */
export const NOT_YET = 'own'
const TOKENS = ['{会话名}', '{项目}', '{AI}']
const MOST_HEAD = 40

/** What a place is called: a group by its name, a private chat by whose it is. */
export const nameOf = ({ kind, name, who }: Place): string => (kind === 'group' ? name || '没有名字的群' : who?.isMe ? '我的私聊' : who?.name ?? name)

/** The private chat of somebody whom the bot does not know as one of the team. */
const isOutsider = (place: Place | null): boolean => place?.kind === 'own' && place.who?.id === null

/** Who can answer here. In a group it is asked first, as others read it; in one's own chat, it is so at once. */
export function itemsFor({ app, state, acts, bot }: Given, place: Place | null): MenuItem[] {
  const isGroup = place?.kind === 'group'
  const isMine = place === null || Boolean(place.who?.isMe)
  const isOutside = isOutsider(place)
  const { choices } = state
  const pick = (choosing: Choosing) => {
    if (isGroup) return acts.openDialog('botTie', { bot: bot.id, place: place.id, choice: choosing })
    if (isMine && 'isNew' in choosing) return acts.openDialog('botBegin', { bot: bot.id, place: place?.id ?? null })
    const [who, one] = [whoFrom(choosing, choices.value), answererFrom(choosing, choices.value)]
    if (who && one) void acts.tie(bot.id, place ? { place } : { own: true }, who, isOutside ? `${nameOf(place!)} 私聊它，现在从${quoted(one, 12)}复制一份只能看的来答。` : `${isMine ? '你' : nameOf(place!)}和它的私聊，现在接着${quoted(one, 12)}。`)
  }
  const items = choiceItems({ choices: choices.value, clock: app.state.now, isReading: choices.reading, isOwn: isGroup || isOutside, isOutside, now: place?.answerer ?? null, movesTo: isGroup ? place.id : undefined, pick })
  if (!place?.answerer) return items
  const cut = isGroup ? `断开了。${nameOf(place)} 里 @ 它，它会说还没有接会话。` : '断开了。'
  return [...items, LINE, { label: isGroup ? '断开' : '不接了', danger: true, act: () => void acts.untie(bot.id, place, cut) }]
}

/** `place`: null for this person's own chat, while there is nothing about it yet. */
export function PlaceRow({ place, ...given }: Given & { place: Place | null }) {
  const { state, acts, app } = given
  const me = app.state.status.value!.me!
  const [id, at] = [place?.id ?? NOT_YET, place?.answerer ?? null]
  const [isGroup, isMine] = [place?.kind === 'group', place === null || Boolean(place.who?.isMe)]
  const isOpen = at !== null && state.row === id
  const isBusy = state.doing.includes(`tie ${id}`)
  const may = place?.may ?? true
  const isUnclear = isGroup && place!.isExternal === null
  const bare = place?.isExternal ? '有公司外面的人，先不能接' : isUnclear ? '正在问飞书，群里有没有公司外面的人' : place?.isTold ? '只说迭代的变化' : '还没有接会话'
  /** The one that this person most likely means. */
  const usual = isMine || isGroup ? state.choices.value?.sessions.find((one) => one.isMine && !(isGroup && one.answersIn)) : undefined
  const items = () => itemsFor(given, place)
  const isPressable = may && !place?.isExternal && !isUnclear
  const face = isGroup ? html`<span class="tool big"><${Group} /></span>` : html`<${Avatar} id=${isMine ? me.id : place!.who!.id ?? place!.id} name=${isMine ? me.name : nameOf(place!)} />`
  return html`
    <div class=${`item feishu-place ${isOpen ? 'cur' : ''} ${at ? '' : 'plain'}`} ...${at ? { ...pressed(() => acts.toggleRow(id)), 'aria-expanded': isOpen } : {}}>
      ${face}
      <div class="col grow">
        <div class="row gap6"><span class="t cut grow">${place ? nameOf(place) : '我的私聊'}</span>${at && html`<span class="tiny muted noshrink">${REPLIES[place!.reply].name}</span>`}</div>
        ${at ? html`<div class="row gap4 small"><${AnswererMark} one=${at} /><span class="cut" title=${at.title}>${at.kind === 'new' ? at.title : whose(at)}</span><span class="muted noshrink">${stateWords(at)}</span></div>`
          : html`<div class=${`small ${place?.isTold || isUnclear ? 'muted' : 'warnfg'}`}>${bare}</div>`}
      </div>
      ${at ? html`<span class=${`muted mid feishu-turn ${isOpen ? 'on' : ''}`}><${Chevron} /></span>`
        : isPressable && html`<span class="feishu-split mid">
            ${usual && html`<button class="btn sm" disabled=${isBusy} title=${`接上「${brief(usual.title)}」`} onClick=${() => connectUsual(given, place, usual.key)}>${isBusy ? '正在接…' : '接上'}</button>`}
            <${MenuButton} label="选一个会话" look="btn sm" items=${items} disabled=${isBusy}><${Down} /><//></span>`}
    </div>
    ${isOpen && html`<${Unfolded} ...${given} place=${place} />`}`
}

function connectUsual(given: Given, place: Place | null, key: string): void {
  const { acts, state: { choices }, bot } = given
  if (place?.kind === 'group') return acts.openDialog('botTie', { bot: bot.id, place: place.id, choice: { session: key } })
  const [who, one] = [whoFrom({ session: key }, choices.value), answererFrom({ session: key }, choices.value)]
  if (who && one) void acts.tie(bot.id, place ? { place } : { own: true }, who, `你和它的私聊，现在接着${quoted(one, 12)}。`)
}

function Unfolded({ place, ...given }: Given & { place: Place }) {
  const { app, state, acts, bot } = given
  const { may, by, reply } = place
  const at = place.answerer!
  const [isGroup, isMine] = [place.kind === 'group', Boolean(place.who?.isMe)]
  const isBusy = state.doing.includes(`look ${place.id}`)
  const put = (part: Parameters<BotActs['look']>[1]) => void acts.look(place, part)
  const lets = [...(at.isMine ? ['你'] : []), ...(at.lets ?? [])]
  /** One that is not for the whole team becomes so by it: that is said first. */
  const turnHands = (hands: boolean) => (hands && at.isForTeam === false ? acts.openDialog('botTie', { bot: bot.id, place: place.id, choice: { session: at.key }, hands: true }) : put({ hands }))
  const go = isGroup ? place.link : null // the private chat has its one button on top
  useEffect(() => { if (isOutsider(place) && at.isMine) void acts.readAsked(place.id) }, [place.id])
  return html`
    <div class="feishu-opened">
      <div class="row gap6"><span class="small muted noshrink">谁来答</span>
        <div class="grow">${may ? html`<${MenuButton} label="换一个来答" look="feishu-pull" side="left" disabled=${state.doing.includes(`tie ${place.id}`)} items=${() => itemsFor(given, place)}><span class="t cut">${at.kind === 'new' ? at.title : whose(at, 16)}</span><${Down} /><//>` : html`<span class="t">${whose(at, 16)}</span>`}</div>
        ${go ? html`<button class="btn sm" onClick=${() => void acts.open(go)}>去飞书看</button>` : !isGroup && !isMine && at.kind === 'session' && !at.isHidden && !isOutsider(place) && html`<button class="btn sm" onClick=${() => acts.openSession(at.key)}>看他问了什么</button>`}
      </div>
      ${!may ? html`<div class="small muted mt8">${place.who?.id && !isMine ? `${place.who.name} 自己在面板里改。` : `${by ?? at.owner} 接的，只有他和管理员能改。`}</div>` : html`
        <div class="lbl">怎么回</div>
        <div class="feishu-pics two" role="radiogroup" aria-label="怎么回">${(['thread', 'quote'] as const).map((one) => html`
          <${Pictured} key=${one} isOn=${reply === one} name=${REPLIES[one].name} about=${isGroup ? REPLIES[one].about : REPLIES[one].inOwn} disabled=${isBusy} onPick=${() => put({ reply: one })}><${Exchange} of=${bot} isGroup=${isGroup} reply=${one} /><//>`)}</div>
        ${isGroup && at.kind === 'session' && html`
          <div class="row gap6 mt12"><div class="col grow"><span class="small">群里能叫它动手</span><span class="tiny muted">${place.hands ? (at.isMine ? `能叫的：${lets.join('、')}` : `能叫的：${at.owner} 让他发话的人`) : `${at.onlyAnswers === 'asked' ? '现在只回答：每一句后面都叮嘱它别动代码，这种 AI 关不掉工具，不敢保证' : '现在只回答，不动代码'}${place.mayHands ? '' : `。要开的话，只有 ${at.owner} 能开`}`}</span></div>
            ${(place.mayHands || place.hands) && html`<${Toggle} on=${place.hands} label="群里能叫它动手" isBusy=${isBusy} onChange=${turnHands} />`}</div>`}
        ${isGroup && html`<${AsksFirst} place=${place} at=${at} isBusy=${isBusy} put=${put} />`}
        <button class="fold mt12" aria-expanded=${state.isFine} onClick=${acts.toggleFine}><span class="tri">${state.isFine ? '▾' : '▸'}</span>细调：样式、消息头</button>
        ${state.isFine && html`<${Fine} key=${place.id} ...${given} place=${place} isBusy=${isBusy} />`}`}
      ${isOutsider(place) && at.isMine && html`
        <div class="small muted mt12">他不在团队里，所以从这个会话复制一份只能看的来答他：他问的不进会话，也叫不动它做事。下面这些只有你和管理员看得到。</div>
        <${AskedHere} app=${app} state=${state} acts=${acts} place=${place.id} />`}
      ${!isGroup && !isMine && !at.isHidden && !isOutsider(place) && html`<div class="small muted mt12">他在飞书里只看得到自己的。会话是同一个：你和能看它的人都看得到他问了什么；接到同一个会话的人，AI 会记得彼此说过的话。</div>`}
    </div>`
}

/** Whether people whom the owner has not let in are answered at once. They are where a copy answers that can only look; where the agent can do something, they never are, and it is chosen whether the owner is asked about them. */
function AsksFirst({ place, at, isBusy, put }: { place: Place; at: Answerer; isBusy: boolean; put: (part: Parameters<BotActs['look']>[1]) => void }) {
  const [you, he] = at.isMine ? ['你', '你'] : [` ${at.owner} `, '他']
  const isCopy = !place.hands && at.onlyAnswers !== 'asked'
  const on = isCopy ? place.asksFirst : place.strangers
  const about = isCopy ? (on ? '没同意过的人问了，等点了头才答' : `现在群里每个人都能问，直接答，用${you}的额度`)
    : `${place.hands ? '能动手' : at.kind === 'bot' ? 'Orca Bot 能动手' : `${at.agent.name} 关不掉工具，可能会动手`}，所以不会直接答他们${on ? '' : `：现在是告诉他们，这里只答${he}同意过的人`}`
  return html`
    <div class="row gap6 mt8"><div class="col grow"><span class="small">${you}没同意过的人来问，先问${he}</span><span class="tiny muted">${about}。认得出的人问单子到哪了、能不能测，照单子答，不用问谁</span></div>
      ${(!isCopy || place.mayHands || !on) && html`<${Toggle} on=${on} label="没同意过的人先问主人" isBusy=${isBusy} onChange=${(isOn: boolean) => put(isCopy ? { asksFirst: isOn } : { strangers: isOn })} />`}</div>`
}

function Fine({ place, acts, bot, isBusy }: Given & { place: Place; isBusy: boolean }) {
  const at = place.answerer!
  const [head, setHead] = useState(place.head)
  const { style, color } = place
  const put = (part: Parameters<BotActs['look']>[1]) => void acts.look(place, part)
  /** While it is written, only the picture changes; it holds as soon as the field is left. */
  const keep = (words: string) => { if (words.trim() !== place.head) put({ head: words }) }
  const add = (token: string) => {
    const words = `${head}${head ? ' · ' : ''}${token}`
    setHead(words)
    keep(words)
  }
  const others = bot.groups.filter((one) => one.id !== place.id && !sameLook(one, place)).length
  const cannotStream = bot.setup?.lacks?.some((one) => one.includes('流式'))
  return html`
    <div class="lbl">样式</div>
    <div class="feishu-pics three" role="radiogroup" aria-label="样式">${(Object.keys(STYLES) as Style[]).map((one) => html`
      <${Pictured} key=${one} isOn=${style === one} name=${STYLES[one].name} about=${STYLES[one].about} disabled=${isBusy} onPick=${() => put({ style: one })}><${BotSays} of=${bot} style=${one} head=${`${at.owner} 的 AI`} color=${color} answer="改好了。" isWorking=${one === 'stream'} isStill /><//>`)}</div>
    ${style === 'stream' && cannotStream && html`<div class="small warnfg mt4">还少一项权限，先按“分步折叠”发。补一次授权就有了。</div>`}
    <div class="lbl">消息头</div>
    <div class="feishu-look"><${BotSays} of=${bot} style=${style} head=${headOf(head, at)} color=${color} answer="改好了，测试过了。" /></div>
    <div class="feishu-headbox mt4"><span class="chip">${at.owner} 的 AI</span><input class="input" aria-label="消息头" maxlength=${MOST_HEAD} value=${head} placeholder="后面写什么" onInput=${(event: Event) => setHead((event.target as HTMLInputElement).value)} onChange=${(event: Event) => keep((event.target as HTMLInputElement).value)} /></div>
    <div class="row gap6 mt4 wrap">
      ${TOKENS.map((token) => html`<button key=${token} class="chip" disabled=${head.includes(token) || isBusy} onClick=${() => add(token)}>+ ${token.slice(1, -1)}</button>`)}
      ${style !== 'plain' && COLORS.map(({ id, name }) => html`<button key=${id} class=${`feishu-swatch ${id} ${color === id ? 'on' : ''}`} title=${name} aria-label=${`颜色：${name}`} aria-pressed=${color === id} disabled=${isBusy} onClick=${() => put({ color: id })}></button>`)}
    </div>
    ${place.kind === 'group' && bot.may && bot.groups.length > 1 && html`<div class="mt12"><button class="btn sm" disabled=${isBusy || others === 0} onClick=${() => void acts.likeThis(bot.id, place, bot.groups.length)}>${others === 0 ? '所有群都是这个样子' : '所有群都用这个样子'}</button></div>`}`
}
