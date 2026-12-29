/** The words of the page 知识 for what it knows, apart from how they are drawn. */
import type { Deed, Done, EntryChange, KnowledgePage, Night, Proposal, Run, ServerAgent, Spent, Texts } from '../../knowledge/protocol'
import { atTime, dayOf } from '../logic/time'

export const shorten = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most).replace(/[\ud800-\udbff]$/, '')}…` : text)

/** `git.example.com/shop/web` is called `web` where that is clear enough. */
export const nameOfRepository = (repository: string): string => (repository === '' ? '所有仓库' : repository.split('/').at(-1)!)

/** Whose AI goes through the sessions at night: that is where they are sent to. The kinds are those of `server/knowledge/agent/kinds.mjs`. */
export const madeBy = ({ kind, name }: Pick<ServerAgent, 'kind' | 'name'>): string => ({ claude: 'Anthropic', codex: 'OpenAI' }[kind] ?? name)

export const TEXTS: Record<keyof Texts, string> = { when: '什么时候', do: '照这个做', good: '怎样算成了' }
export const NAMES = Object.keys(TEXTS) as (keyof Texts)[]

/** `unit`: as they are counted at the end of the page. */
/** `name`: over one of them that is open; `short`: in its row. */
export const DEEDS: Record<Proposal['what'], { name: string; short: string; does: string; unit: string }> = {
  new: { name: '要新加的', short: '新加', does: '新增', unit: '条' }, change: { name: '要改几个字', short: '改字', does: '改', unit: '条' }, merge: { name: '几条并成一条', short: '合并', does: '合并', unit: '处' }, out: { name: '建议撤下', short: '撤下', does: '撤下', unit: '条' }
}
/** 新增 2 条，改 1 条. */
export const countWords = (all: Pick<Proposal, 'what'>[]): string => (Object.keys(DEEDS) as Proposal['what'][]).flatMap((what) => {
  const count = all.filter((one) => one.what === what).length
  return count > 0 ? [`${DEEDS[what].does} ${count} ${DEEDS[what].unit}`] : []
}).join('，')

/** Three fields and none of them empty: what cannot say all three is not kept. */
export const isWhole = (texts: Texts): boolean => NAMES.every((name) => texts[name].trim() !== '')

/** What one writing of an entry has made another of it. `before`: the one before; undefined for the first. */
export function changeWords(now: EntryChange, before: EntryChange | undefined): string {
  if (now.state === 'no') return '撤下'
  if (!before) return '第一版'
  if (before.state === 'no') return '又放上了'
  const changed = NAMES.filter((name) => now[name] !== before[name]).map((name) => `“${TEXTS[name]}”`)
  return changed.length > 0 ? `改了${changed.join('、')}` : '字没有改'
}

/** What an entry is about: the head that it stands under in the list. */
export const groupOf = ({ groups }: Pick<KnowledgePage, 'groups'>, id: number): string => groups.find(({ ids }) => ids.includes(id))?.name ?? ''

/** Nobody's computer gets it unasked the first time; from then on it is changed by itself. */
export const FIRST_TIME = '每个人第一次要自己在“技能”里点一下“安装”，以后自动换新版。'

/** What is said of something once it is done. */
export function doneWords(deed: Deed, { count = 0, version = 0 }: Done, wasOut = false): string {
  switch (deed.do) {
    case 'edit': return '改好了，装了“团队知识”的 AI 下次就用新的'
    case 'withdraw': return '撤下了，查不到它了'
    case 'back': return '退回去了，装了“团队知识”的 AI 下次就用这一版'
    case 'publish': {
      const published = count > 0 ? `已发布 ${count} 处` : '已发布'
      if (version === 1) return `${published}，技能“团队知识”有了第 1 版。${FIRST_TIME}`
      return `${published}${version > 0 ? `，技能“团队知识”换成第 ${version} 版` : ''}。装了“团队知识”的 AI 下次就用新的`
    }
    case 'putRight': return '改好了，发布的时候一起'
    case 'leave': return wasOut ? '留着，照旧用' : '不要了'
    case 'leaveAll': return '都不要了，还用现在这一版'
    case 'goBack': return deed.version === 0 ? '回到还没有知识的时候了' : `回到第 ${deed.version} 版了，从现在起查到的是它`
    case 'undo': return '撤销了'
    case 'saveStandard': return '保存了，下一次整理就照它'
    case 'standardBack': return '退回去了，下一次整理就照它'
    case 'start': return '开始了，整理好会在“要看的”里'
    case 'halt': return '停下了。已经写好的在“要看的”里'
    case 'read': case 'night': return ''
  }
}

const inThousands = (tokens: number) => (tokens >= 10_000 ? `${Math.round(tokens / 10_000)} 万` : `${Math.max(1, Math.round(tokens / 1_000))} 千`)
/** What a run has used, in one amount: in money where the agent says it, and where an account is paid by the month, in tokens. '' while nothing is known. */
export function spentWords(spent: Spent | null, isPlan = false): string {
  if (!spent || spent.input + spent.output + spent.dollars === 0) return ''
  if (spent.yuan) return spent.yuan < 0.01 ? '不到 ¥0.01' : `¥${spent.yuan.toFixed(2)}`
  return spent.dollars > 0 && !isPlan ? `$${spent.dollars.toFixed(2)}` : `${inThousands(spent.input + spent.output)} token`
}
/** An amount for the month: in money, or millions of tokens. */
export const amountWords = (amount: number, unit: ServerAgent['unit']): string => (unit === 'tokens' ? `${Math.round(amount * 10) / 10} 百万 token` : `${unit === 'dollars' ? '$' : '¥'}${Number(amount.toFixed(2))}`)
/** What the most for a month is written in, and how one says that so much is gone. */
export const UNITS: Record<ServerAgent['unit'], { name: string; gone: string }> = { dollars: { name: '美元', gone: '花了' }, yuan: { name: '元', gone: '花了' }, tokens: { name: '百万 token', gone: '用了' } }

/** What came before breakfast was made last night. */
export const nightOf = (at: number, now: number): string => (dayOf(at, now) === '今天' && new Date(at).getHours() < 9 ? '昨晚' : `${atTime(at, now)} `)

/** What the run that goes on is at. */
export function goingWords({ state, step, progress }: Pick<Run, 'state' | 'step' | 'progress'>): string {
  if (state === 'waiting') return '排着，马上开始'
  const read = progress && progress.read + progress.unread < progress.all ? `一共 ${progress.all} 个会话，读完 ${progress.read} 个${progress.unread > 0 ? `，没读成 ${progress.unread} 个` : ''}。` : ''
  return `正在整理：${read}${step || '准备材料'}`
}

/** Why there is no run at night, in a few words; '' while there will be one. */
export function whyNoNight({ isOn, agent, month, monthly }: Night): string {
  if (!agent || agent.state === 'untried') return '还没有给团队服务器接上整理用的 AI，晚上不会整理。'
  if (agent.state === 'failed') return `接在团队服务器上的 ${agent.name} 用不了了，晚上不会整理。`
  if (!isOn) return '每晚整理停着。'
  return month.isOver ? `这个月${UNITS[agent.unit].gone} ${amountWords(month.spent, agent.unit)}，上限是 ${amountWords(monthly[agent.unit], agent.unit)}，剩下的不够再整理一次。下个月 1 日接着来。` : ''
}
