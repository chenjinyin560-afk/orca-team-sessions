/** What is said about an account that is nearly used up: in 要做的, in a session that runs on it, and once another one was chosen. */
import type { OtherAccount, Short, Switched } from '../../accounts/protocol'

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]
/** For each span: what is called by it, over which time the estimate was made, and how exact a time that is worth. */
const SPANS: Record<Short['span'], { name: string; lately: string; step: number }> = {
  hours: { name: '', lately: '最近两小时', step: 10 * MINUTE }, week: { name: '这周的额度', lately: '最近两天', step: HOUR }, month: { name: '这个月的额度', lately: '最近一周', step: HOUR }
}
const MOST_NAMED = 3
const TITLE = 12

/** A time to come: 15:20, 明天 9:00, 12 月 28 日 9:00. */
export function whenComes(at: number, now: number): string {
  const [then, midnight] = [new Date(at), new Date(now).setHours(24, 0, 0, 0)]
  const time = `${then.getHours()}:${String(then.getMinutes()).padStart(2, '0')}`
  return at < midnight ? time : at < midnight + DAY ? `明天 ${time}` : `${then.getMonth() + 1} 月 ${then.getDate()} 日 ${time}`
}

/** Claude 的「工作」账号, Claude 的「工作」账号这周的额度; without a name, as where there is only one, Claude 的额度, Claude 这周的额度. */
const whose = ({ agent, name, of, span }: Short): string => `${agent.name} ${name ? `的「${name}」账号${SPANS[span].name}` : SPANS[span].name || '的额度'}${of ? `（${of}）` : ''}`

const brief = (title: string): string => `「${[...title].length > TITLE ? `${[...title].slice(0, TITLE).join('')}…` : title}」`

/** The sentence of its row. What is not known of the end, it does not say. */
export function endWords(short: Short, now: number): string {
  const { left, span, endsAt } = short
  const { step } = SPANS[span]
  if (left <= 0) return `${whose(short)}用完了`
  return endsAt === null ? `${whose(short)}快用完了` : `${whose(short)}，照这个速度 ${whenComes(Math.max(now, Math.floor(endsAt / step) * step), now)} 用完`
}

/** Under it: when it begins anew, what the time is worth, and what runs on it. */
export function aboutWords({ agent, left, span, endsAt, backAt, sessions, unsure }: Short, now: number): string {
  const named = sessions.slice(0, MOST_NAMED).map(({ title }) => brief(title)).join('')
  return [
    backAt !== null && `${whenComes(backAt, now)} 恢复。`,
    left > 0 && endsAt !== null && `几点用完，是照${SPANS[span].lately}的用法估的。`,
    sessions.length > 0 && `用着它的：${named}${sessions.length > MOST_NAMED ? `等 ${sessions.length} 个` : ''}${unsure > 0 ? '。' : ''}`,
    unsure > 0 && `${sessions.length > 0 ? '另有' : '有'} ${unsure} 个开着的 ${agent.name} 会话，不知道用的是不是这个账号`
  ].filter(Boolean).join('')
}

export const leftWords = ({ left }: OtherAccount): string => (left === null ? '不知道还剩多少' : `还剩 ${left}%`)
export const nameWords = ({ id, name }: OtherAccount): string => name || (id === null ? '电脑上本来登录的那个' : '没有名字的账号')

/** What choosing another one does to what is open, said before it is done. */
export const whatFollows = ({ agent, follows }: Short): string => (follows
  ? '还是原来那个会话，内容都在。聊天里开着的，下一句起用新账号；终端里开着的，Orca 会在它的窗口里问你要不要换。'
  : `只有以后新开的 ${agent.name} 会话用新账号，已经开着的还用原来的。`)

/** Once it is done. */
export function doneWords({ agent, follows, sessions }: Short, other: OtherAccount, { goOn, inChats, inTerminals, apart }: Switched): string {
  const [name, left] = [`「${nameWords(other)}」账号`, other.left === null ? '' : `，还剩 ${other.left}%`]
  if (!follows) return `以后新开的 ${agent.name} 会话用${name}${left}。已经开着的还用原来的。`
  const which = inTerminals + apart.length > 0 ? `聊天里开着的 ${inChats} 个会话` : inChats > 1 || sessions.length !== 1 ? `这 ${inChats} 个会话` : brief(sessions[0].title)
  return [
    inChats > 0 ? `${which}下一句起用${name}${left}。` : `${agent.name} 换成${name}了${left}。`,
    goOn > 0 && `停在上限的 ${goOn} 个已经接着做了。`,
    inTerminals > 0 && `终端里开着的 ${inTerminals} 个，看一眼 Orca 的窗口：它会问你要不要换。`,
    apart.length > 0 && `${apart.slice(0, MOST_NAMED).map(brief).join('')}${apart.length > MOST_NAMED ? `等 ${apart.length} 个` : ''}换账号后接不上：新账号读不到原来的内容。要用新账号接着做，得另开一份：在它的 ⋯ 里点“复制会话”；或者换回来。`
  ].filter(Boolean).join('')
}
