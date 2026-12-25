/** The small things that the screens of the bots are made of, and the words that several of them use. */
import type { Answerer, Bot, BotBrief, Chat, Choices, Place, Who } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useState, type Child } from '../../lib/preact-htm.mjs'
import { hueOf, letterOf } from '../../logic/people'
import { AgentMark } from '../../parts/agent-marks'
import { Avatar } from '../../parts/avatar'
import { inShort } from '../project/words'
import type { BotActs } from './acts'
import type { BotsState } from './state'

export const Robot = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v4M5 7h14v11H5zM9 21v-3M15 21v-3" /><circle cx="9.5" cy="12" r="1" /><circle cx="14.5" cy="12" r="1" /></svg>`
export const Plus = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>`
/** The picture that it has in Feishu, or one of ours until that is there. It is square: at a glance it is no person. */
export const BotFace = ({ of: { id, picture }, size = 28 }: { of: { id: string; picture?: string | null }; size?: number }) => (picture
  ? html`<img class="ava feishu-face" src=${picture} alt="" style=${`width:${size}px;height:${size}px`} />`
  : html`<span class="ava feishu-face" style=${`width:${size}px;height:${size}px;background:hsl(${hueOf(id)} 58% 46%)`}><${Robot} /></span>`)

/** Whose place it is, at a glance: a person is round, as everywhere, and a group is square, with its first letter. */
export function PlaceFace({ place: { id, kind, name, who }, size = 28 }: { place: Pick<Place, 'id' | 'kind' | 'name' | 'who'>; size?: number }) {
  if (kind === 'own') return html`<${Avatar} id=${who?.id ?? id} name=${who?.name || name} size=${size} />`
  return html`<span class="ava feishu-face" aria-hidden="true" style=${`width:${size}px;height:${size}px;font-size:${Math.round(size * 0.46)}px;background:hsl(${hueOf(id)} 52% 45%)`}>${letterOf([...name][0] ?? '')}</span>`
}

/** Before that it can neither hear anybody nor look for them. */
export const isReady = ({ step }: Pick<BotBrief, 'step'>): boolean => !['confirm', 'refused', 'expired', 'check', 'admin'].includes(step ?? '')
/** It can be used as it is: it knows whoever made it. What `step` still has then is only the way into a group. */
export const isInUse = ({ step, knowsMe }: Pick<BotBrief, 'step' | 'knowsMe'>): boolean => !step || (knowsMe && isReady({ step }))

/** Whom this person is asked about, whether it was them who agreed in Feishu that the bot is made. */
export const whoIsAskedAbout = ({ pressed, setup }: Pick<BotBrief, 'pressed'> & { setup?: Bot['setup'] }) => pressed ?? setup?.pressed ?? null

export function Fold({ title, children }: { title: string; children?: Child }) {
  const [isOpen, setOpen] = useState(false)
  return html`
    <button class="fold mt8" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><span class="tri">${isOpen ? '▾' : '▸'}</span>${title}</button>
    ${isOpen && html`<div class="mt4">${children}</div>`}`
}

/** What was done last to this bot, with the way to take it back, on top of whatever of it is open. */
export function JustDone({ state, acts, bot }: { state: BotsState; acts: BotActs; bot: string }) {
  const { justDone } = state
  if (justDone?.bot !== bot) return null
  return html`
    <div class="note ok row gap6" role="status"><span class="grow">${justDone.words}</span>
      ${justDone.undo && html`<button class="link" disabled=${state.doing.includes('undo')} onClick=${() => void acts.takeBack()}>撤销</button>`}<button class="link muted" onClick=${acts.forgetDone}>知道了</button></div>`
}

// ----- words -----

/** What a place is called: a group by its name, a private chat by whose it is. */
export const nameOf = ({ kind, name, who }: Pick<Place, 'kind' | 'name' | 'who'>): string => (kind === 'group' ? name || '没有名字的群' : who?.isMe ? '我' : who?.name || name)
/** The same in a sentence, or in a list where groups stand as well. */
export const calledIn = (place: Pick<Place, 'kind' | 'name' | 'who'>): string => (place.kind === 'group' ? nameOf(place) : `和${nameOf(place)}的私聊`)
/** The private chat of somebody whom the bot does not know as one of the team. */
export const isOutsider = ({ kind, who }: Pick<Place, 'kind' | 'who'>): boolean => kind === 'own' && who?.id === null
/** What people get there who are not its owner, and in their own private chat, what they do. An agent that nothing keeps from doing more is never said to only answer. */
export const mayWords = ({ kind, who, canAct, answerer }: Pick<Chat, 'kind' | 'who' | 'canAct' | 'answerer'>): string => (
  canAct || who?.isMe ? '能动手' : answerer?.onlyAnswers !== 'asked' ? '只回答' : kind === 'own' ? '不答他' : '只答点名的人'
)
/** Nobody answers there who is asked, and somebody could be. */
export const isBare = ({ answerer, isTold, waitsForOk }: Pick<Chat, 'answerer' | 'isTold' | 'waitsForOk'>): boolean => Boolean(waitsForOk) || (!answerer && !isTold)

/** A session's name in a sentence: what stands before the first colon, as that is mostly what it is about. */
export const brief = (title: string, most = 14): string => inShort(title.split(/[：:]/)[0] || title, most)
export const quoted = ({ kind, title }: Pick<Answerer, 'kind' | 'title'>, most = 14): string => (kind === 'new' ? '新开的会话' : `${kind === 'bot' ? ' Orca Bot' : ''}「${brief(title, most)}」`)
/** Whose it is as well, where it is not this person's. */
export const whose = (one: Answerer, most = 14): string => (one.isHidden ? `${one.owner} 自己的会话` : `${one.isMine ? '' : `${one.owner} 的`}${quoted(one, most)}`.trim())

export function stateWords({ kind, state, isAway }: Answerer): string {
  if (kind === 'new') return ''
  if (kind === 'bot') return 'Orca 开着就在'
  if (isAway) return '电脑没连上'
  return state === 'working' || state === 'starting' ? '正在运行' : state === 'waiting' ? '等批准' : state === 'closed' ? '关着，有人问会打开' : '停着'
}

/** What stands over an answer, as the server puts it together when it sends one (`headWords` in server/feishu/bot/words.mjs): here for the picture of it, while somebody still writes. */
export function headOf(head: string, { owner, title, project, agent, kind, here }: Answerer): string {
  // Of a session that is only on its owner's computer the server knows neither.
  const rest = head.replaceAll('{会话名}', () => (here ? '' : brief(title, 16))).replaceAll('{项目}', () => (here ? '' : project)).replaceAll('{AI}', () => (kind === 'bot' ? 'Orca Bot' : kind === 'new' ? 'AI' : agent.name)).replace(/^[\s·]+|[\s·]+$/g, '')
  return `${owner} 的 AI${rest && ` · ${rest}`}`
}

export const AnswererMark = ({ one }: { one: Answerer }) => html`<span class="tool">${one.kind === 'session' ? html`<${AgentMark} agent=${one.agent} />` : one.kind === 'bot' ? html`<${Robot} />` : html`<${Plus} />`}</span>`

/** How a bot is, at the end of its row and under its name. */
export function BotStateWords({ of: { state: { is, why, usedUp }, step, lacking, knowsMe } }: { of: Pick<BotBrief, 'state' | 'step' | 'lacking' | 'knowsMe'> }) {
  const [words, tone] = is === 'stopped' ? ['停用了', 'muted']
    : step === 'confirm' || step === 'refused' || step === 'expired' ? ['还没建好', 'warnfg']
      : is === 'refused' || is === 'locked' ? ['密钥不能用了', 'dangerfg']
        : usedUp ? ['飞书次数用完了', 'dangerfg']
          : step === 'admin' ? ['等管理员批准', 'warnfg']
            : !isInUse({ step, knowsMe }) ? ['还差几步', 'warnfg']
              : lacking > 0 ? ['要补一次授权', 'warnfg']
                : is === 'online' ? ['已连接', 'okfg'] : is === 'away' ? ['连不上飞书', 'dangerfg'] : ['正在连', 'muted']
  return html`<span class=${`tiny noshrink feishu-is ${tone}`} title=${usedUp || why || undefined}>${words}</span>`
}

// ----- choosing who answers -----

/** Of one that nothing keeps to answering, for whoever is about to choose it: anybody can, and this is what comes of it. The same as `howFor` in server/feishu/bot/rules.mjs. */
export const whomItAnswers = ({ onlyAnswers }: Pick<Answerer, 'onlyAnswers'>): string => (onlyAnswers === 'asked' ? '只答你和你点名的人' : '')

/** How the worker is told of a session or an Orca Bot by its key, and what it is called; null: that one is not there any more. */
export function whoIs(key: string, choices: Choices | null): { who: Who; one: Pick<Answerer, 'kind' | 'title' | 'onlyAnswers'> } | null {
  const orcaBot = choices?.bots?.find(({ id }) => key === `orca-bot:${id}`)
  if (orcaBot) return { who: { orcaBot }, one: { kind: 'bot', title: orcaBot.name, onlyAnswers: 'asked' } }
  const one = choices?.sessions.find((session) => session.key === key)
  return one ? { who: one.isLocal && one.here ? { local: one.here } : { session: one.key }, one } : null
}

/** Before a session could answer in Feishu without that, a group that it was connected to opened it to the whole team; and stopping did not close it. */
export function ForTeam({ app, of }: { app: App; of: Answerer }): Child {
  if (!of.isMine || !of.isForTeam) return null
  return html`<div class="small warnfg">这个会话现在全团队能看。在飞书里答，不用共享它。<button class="link inline" onClick=${() => app.acts.openDialog({ kind: 'share', key: of.key })}>改回来</button></div>`
}
