/** The words of the page 知识 for what it knows, apart from how they are drawn. */
import type { Deed, Done, Fields, Night, Proposal, Run, ServerAgent, Spent } from '../../knowledge/protocol'
import { atTime } from '../logic/time'

export const shorten = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most).replace(/[\ud800-\udbff]$/, '')}…` : text)

/** `git.example.com/shop/web` is called `web` where that is clear enough. */
export const nameOfRepository = (repository: string): string => (repository === '' ? '全团队' : `${repository.split('/').at(-1)} 仓库`)

/** Whose AI goes through the sessions at night: that is where they are sent to. The kinds are those of `server/knowledge/agent/kinds.mjs`. */
export const madeBy = ({ kind, name }: Pick<ServerAgent, 'kind' | 'name'>): string => ({ claude: 'Anthropic', codex: 'OpenAI' }[kind] ?? name)

export const DEEDS: Record<Proposal['what'], { name: string; tone: 'ok' | 'info' | 'bad' }> = {
  new: { name: '新的', tone: 'ok' }, change: { name: '改了', tone: 'info' }, merge: { name: '合并了', tone: 'info' }, out: { name: '去掉了', tone: 'bad' }
}

/** Why something is not wanted, in one press. The agent reads it, and proposes a line for the standard when one comes up again and again. */
export const WHYS = ['太琐碎', '不对', '已经有了', '只对一个人有用', '过时了']

/** Three fields and none of them empty: what cannot say all three is not kept. */
export const isWhole = ({ when, do: act, good }: Pick<Fields, 'when' | 'do' | 'good'>): boolean => [when, act, good].every((text) => text.trim() !== '')

/** On a button while it is at that. */
export const GOING: Record<string, string> = { 发布: '正在发布…', 提给管理员: '正在提…', 改好了: '正在改…' }

const PROPOSED = '提给管理员了，看过以后会告诉你'
/** What is said of something once it is done. */
export function doneWords(deed: Deed, { count = 0, version = 0, isProposed = false }: Done, wasOut = false): string {
  if (isProposed) return PROPOSED
  switch (deed.do) {
    case 'edit': return '发布了，装了“团队知识”的 AI 下次就用新的'
    case 'withdraw': return '撤下了，查不到它了'
    case 'takeWritten': return `${count} 处放进来了，和平时一样看差别`
    case 'publish': return version > 0 ? `发布了，“团队知识”现在是第 ${version} 版` : `发布了 ${count} 处，装了“团队知识”的 AI 下次就用新的`
    case 'putRight': return '改好了，发布的时候一起'
    case 'leave': return wasOut ? '留着，照旧用' : '不要了'
    case 'leaveAll': return '都不要，还用现在这一版'
    case 'goBack': return deed.version === 0 ? '回到还没有知识的时候了' : `回到第 ${deed.version} 版的内容了，从现在起查到的是它`
    case 'undo': return '撤回来了'
    case 'saveStandard': return '发布了，下一次整理就照它'
    case 'standardBack': return '回到那一份了，下一次整理就照它'
    case 'settleIdea': return deed.isTaken ? '发布了，下一次整理就照它' : deed.why ? '退回了，提的人看得到为什么' : '不用了'
    case 'start': return '开始了，在团队服务器上，整理好会在“要看的”里'
    case 'halt': return '停下了，知识没有动'
    case 'read': return deed.isRead ? '下次整理起会读它' : '不读了'
    case 'night': return deed.change.isOn === undefined ? '' : deed.change.isOn ? '开着了' : '停了。已经有的知识照样在用'
  }
}

const inThousands = (tokens: number) => (tokens >= 10_000 ? `${Math.round(tokens / 10_000)} 万` : `${Math.max(1, Math.round(tokens / 1_000))} 千`)

/** What a run has cost: in dollars where the agent says so. */
export function spentWords(spent: Spent | null, isPlan = false): string {
  if (!spent || (spent.input === 0 && spent.dollars === 0)) return ''
  const tokens = `读进 ${inThousands(spent.input)}、写出 ${inThousands(spent.output)} token`
  return spent.dollars > 0 && !isPlan ? `花了 $${spent.dollars.toFixed(2)}（${tokens}）` : tokens
}
/** An amount for the month: in dollars, or millions of tokens. */
export const amountWords = (amount: number, unit: ServerAgent['unit']): string => (unit === 'dollars' ? `$${Number(amount.toFixed(2))}` : `${Math.round(amount * 10) / 10} 百万 token`)

/** What a run is at, or how it ended: 排着, 在整理, 好了, 没成, 取消了. */
export function runWords(run: Run, now: number): string {
  const { state, step, progress, endedAt, askedAt, why } = run
  if (state === 'waiting') return '排着，马上开始'
  if (state === 'running') return `${progress && progress.read + progress.unread < progress.all ? `一共 ${progress.all} 个会话，读完 ${progress.read} 个${progress.unread > 0 ? `，没读成 ${progress.unread} 个` : ''}。` : ''}${step || '准备材料'}`
  const when = atTime(endedAt ?? askedAt, now)
  return state === 'done' ? `${when} 整理好了` : state === 'halted' ? `${when} 停下了，知识没有动` : `${when} 没有整理成：${why || '不知道为什么'}`
}

/** Why there is no run at night, in a few words; '' while there will be one. */
export function whyNoNight({ agent, month, monthly }: Night): string {
  if (!agent || agent.state === 'untried') return '还没有给团队服务器接上整理用的 AI，晚上不会整理。'
  if (agent.state === 'failed') return `接在团队服务器上的 ${agent.name} 用不了了，晚上不会整理。`
  return month.isOver ? `这个月${agent.unit === 'dollars' ? '花了' : '用了'} ${amountWords(month.spent, agent.unit)}，上限是 ${amountWords(monthly[agent.unit], agent.unit)}，剩下的不够再整理一次。先停下，下个月 1 日接着来。` : ''
}
