/** The small things that the screens of the bots are made of, and the words that several of them use. */
import type { Answerer, Bot, BotBrief, Choice, Choices, Who } from '../../../feishu/bot/protocol'
import { html, useState, type Child } from '../../lib/preact-htm.mjs'
import { hueOf } from '../../logic/people'
import { ago } from '../../logic/time'
import { AgentMark } from '../../parts/agent-marks'
import { LINE, type MenuItem } from '../project/parts'
import { inShort } from '../project/words'
import type { Choosing } from './acts'

export const Robot = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v4M5 7h14v11H5zM9 21v-3M15 21v-3" /><circle cx="9.5" cy="12" r="1" /><circle cx="14.5" cy="12" r="1" /></svg>`
export const Plus = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>`
/** The picture that it has in Feishu, or one of ours until that is there. It is square: at a glance it is no person. */
export const BotFace = ({ of: { id, picture }, size = 28 }: { of: { id: string; picture?: string | null }; size?: number }) => (picture
  ? html`<img class="ava feishu-face" src=${picture} alt="" style=${`width:${size}px;height:${size}px`} />`
  : html`<span class="ava feishu-face" style=${`width:${size}px;height:${size}px;background:hsl(${hueOf(id)} 58% 46%)`}><${Robot} /></span>`)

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

// ----- words -----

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
export function headOf(head: string, { owner, title, project, agent, kind }: Answerer): string {
  const rest = head.replaceAll('{会话名}', () => brief(title, 16)).replaceAll('{项目}', () => project).replaceAll('{AI}', () => (kind === 'bot' ? 'Orca Bot' : kind === 'new' ? 'AI' : agent.name)).trim()
  return `${owner} 的 AI${rest && ` · ${rest}`}`
}

export const AnswererMark = ({ one }: { one: Answerer }) => html`<span class="tool">${one.kind === 'session' ? html`<${AgentMark} agent=${one.agent} />` : one.kind === 'bot' ? html`<${Robot} />` : html`<${Plus} />`}</span>`

/** How a bot is, at the end of its row and under its name. */
export function BotStateWords({ of: { state: { is, why }, step, lacking, knowsMe } }: { of: Pick<BotBrief, 'state' | 'step' | 'lacking' | 'knowsMe'> }) {
  const [words, tone] = is === 'stopped' ? ['停着', 'muted']
    : step === 'confirm' || step === 'refused' || step === 'expired' ? ['还没建好', 'warnfg']
      : is === 'refused' || is === 'locked' ? ['密钥不能用了', 'dangerfg']
        : step === 'admin' ? ['等管理员批准', 'warnfg']
          : !isInUse({ step, knowsMe }) ? ['还差几步', 'warnfg']
            : lacking > 0 ? ['要补一次授权', 'warnfg']
              : is === 'online' ? ['在线', 'okfg'] : is === 'away' ? ['连不上飞书', 'dangerfg'] : ['正在连', 'muted']
  return html`<span class=${`tiny noshrink ${tone}`} title=${why || undefined}>${words}</span>`
}

// ----- choosing who answers -----

/** So many of those that are on this computer only stand in a list: the last used, behind the shared ones. */
const MOST_LOCAL = 12
export const offered = (sessions: Choice[]): Choice[] => [...sessions.filter(({ isLocal }) => !isLocal), ...sessions.filter(({ isLocal }) => isLocal).slice(0, MOST_LOCAL)]

/** What there is to choose from while it is still asked for, or could not be read. */
const waitingFor = (why: string): MenuItem => ({ label: '一个会话', why, act() {} })

/** Why this one cannot answer somebody outside the team: only a copy that can do nothing but read speaks to them. The same as `whyNotThere` in server/feishu/bot/rules.mjs. */
export const notForOutsiders = ({ kind, agent, onlyAnswers }: Pick<Choice, 'kind' | 'agent' | 'onlyAnswers'>): string | undefined => (onlyAnswers !== 'asked' ? undefined
  : `${kind === 'new' ? '新开的会话能动手' : kind === 'bot' ? 'Orca Bot 能动手，在这里拦不住' : `${agent.name} 没有只能看、不能改的打开方式`}，不能拿来答团队外的人`)

/** What stands behind the name of a session in a menu: by which agent, where, and when something was said in it last. */
export const sessionItem = ({ agent, project, at }: Choice, clock: number, first = ''): { mark: Child; more: string } => ({ mark: html`<${AgentMark} agent=${agent} />`, more: [first, project, at ? ago(at, clock) : ''].filter(Boolean).join(' · ') })

/**
 * The menu of those who can answer in a place. `isOwn`: only those of this person, as others read the answers; else also
 * those of colleagues that they may write into. `now`: who does. `movesTo`: a group, as a session that answers in another one
 * moves there. `mayBegin`: whether a new session can be chosen, which nothing keeps from doing more than answering.
 * `isOutside`: it is for somebody outside the team. `clock`: the time it is.
 */
export function choiceItems({ choices, isReading, isOwn, now, clock, movesTo, mayBegin = true, isOutside = false, pick }: {
  choices: Choices | null; clock: number; isReading: boolean; isOwn: boolean; now: Answerer | null; movesTo?: string; mayBegin?: boolean; isOutside?: boolean; pick: (choosing: Choosing, one: Choice | null) => void
}): MenuItem[] {
  const marked = (key: string) => (now?.key === key ? '✓ ' : '')
  const whyNot = (choosing: Choosing) => (isOutside ? notForOutsiders(answererFrom(choosing, choices)!) : undefined)
  const begin: MenuItem[] = mayBegin ? [LINE, { label: '新开一个', why: whyNot({ isNew: true }), act: () => pick({ isNew: true }, null) }] : []
  if (!choices) return [waitingFor(isReading ? '正在看你有哪些会话……' : '没能读到你有哪些会话，过一会儿再点'), ...begin]
  const sessions = choices.sessions.filter(({ isMine }) => isMine || !isOwn).map((one): MenuItem => {
    const moves = movesTo && one.answersIn && one.answersIn.id !== movesTo ? `从 ${one.answersIn.name} 搬过来` : ''
    return { ...sessionItem(one, clock, moves), label: `${marked(one.key)}${one.isMine ? '' : `${one.owner} 的`}${one.title}`, why: whyNot({ session: one.key }), act: () => pick({ session: one.key }, one) }
  })
  const bots: MenuItem[] = choices.bots === null ? [{ label: '我的 Orca Bot', why: choices.whyNoBots, act() {} }]
    : choices.bots.map(({ id, name }) => ({ label: `${marked(`orca-bot:${id}`)}我的 Orca Bot「${inShort(name, 14)}」`, why: whyNot({ orcaBot: id }), act: () => pick({ orcaBot: id }, null) }))
  return [...sessions, ...bots, ...(sessions.length + bots.length > 0 ? begin : begin.slice(1))]
}

/** How the worker is told of whom somebody chose; null: that one is not there any more. */
export function whoFrom(choosing: Choosing, choices: Choices | null): Who | null {
  if ('isNew' in choosing) return { session: 'new' }
  if ('orcaBot' in choosing) {
    const orcaBot = choices?.bots?.find(({ id }) => id === choosing.orcaBot)
    return orcaBot ? { orcaBot } : null
  }
  const one = choices?.sessions.find(({ key }) => key === choosing.session)
  return one ? (one.isLocal && one.here ? { local: one.here } : { session: one.key }) : null
}

/** Whether people write into the session itself there, which all of the team can see then: where the agent can be made to do something, or cannot be kept to a copy that only looks. As `whyNotThere` in server/feishu/bot/rules.mjs. */
export const isWrittenInto = (one: Choice, hands: boolean): boolean => one.kind === 'new' || (one.kind === 'session' && (hands || one.onlyAnswers === 'asked'))

/** What was chosen, as it can be spoken of before the server knows it. */
export function answererFrom(choosing: Choosing, choices: Choices | null): Choice | null {
  if ('session' in choosing) return choices?.sessions.find(({ key }) => key === choosing.session) ?? null
  const base = { owner: '', ownerId: '', project: '', isMine: true, agent: { kind: 'claude', name: 'AI' }, state: null, isAway: false, onlyAnswers: 'asked' as const, answersIn: null }
  if ('isNew' in choosing) return { ...base, key: 'new:', kind: 'new', title: '' }
  const bot = choices?.bots?.find(({ id }) => id === choosing.orcaBot)
  return bot ? { ...base, key: `orca-bot:${bot.id}`, kind: 'bot', title: bot.name } : null
}
