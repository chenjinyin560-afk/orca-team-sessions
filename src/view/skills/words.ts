/** What the page 技能 says, as plain functions: the words in a row, and what follows from a choice. */
import { triedWords } from '../../../host/mcp/tried-words.mjs'
import { agentOf } from '../../agents'
import type { Choices, How, InstalledNow, Kind, LocalSkill, OnComputer, Suggestion, TeamSkill } from '../../skills/protocol'
import type { Person } from '../../protocol'
import type { Tone } from '../ui/states'
import { isServer, type Local, type Shared } from './state'

export const wordFor = (kind: Kind): string => (kind === 'mcp' ? 'MCP' : '技能')
/** In the middle of a sentence, with the words that follow: a Latin word stands apart from Chinese ones. */
const wordIn = (kind: Kind, after = ''): string => (kind === 'mcp' ? ` MCP${after && ' '}${after}` : `技能${after}`)

/** Who decides what goes into the team: by their names, as long as those are few. */
export const deciders = (admins: Person[]): string => (admins.length === 0 ? '管理员' : admins.length < 3 ? admins.map(({ name }) => name).join('、') : `${admins[0].name} 等 ${admins.length} 位管理员`)

/** What the button says that hands in what is this person's: an administrator publishes it, anybody else hands it in to them. */
export const giveWord = (isAdmin: boolean, isUpdate: boolean): string => (!isAdmin ? '提给管理员' : isUpdate ? '发布新版' : '发布给团队')

export type Mark = { text: string; tone: Tone }
/** How one on this computer stands with the team, in a few words; undefined where there is nothing to say. */
export const standingOf = (one: Local, shared: Shared | undefined): Mark | undefined => ({
  shared: { text: '团队在用', tone: 'muted' }, changed: { text: '改过，还没发布', tone: 'warn' }, suggested: { text: '等管理员看', tone: 'muted' }, returned: { text: '退回了', tone: 'warn' },
  update: { text: `有新版，第 ${shared?.version ?? ''} 版`, tone: 'warn' }, edited: { text: '你改过', tone: 'muted' }, stopped: { text: '已下架', tone: 'muted' }, lacks: { text: '只在你电脑上能用', tone: 'muted' }
} as Partial<Record<Local['state'], Mark>>)[one.state]
/** All that is to be known of it, on its own page; nothing where all is as it should be. */
export const marksOf = (one: Local, shared: Shared | undefined): Mark[] => (
  [shared?.isTeams && ofTeam, standingOf(one, shared), !shared?.isTeams && runs(isServer(one) ? one.type === 'command' : (one as LocalSkill).scripts.length > 0)].filter((mark): mark is Mark => Boolean(mark))
)
/** The same of one that the team has. */
export const marksOfShared = (one: Shared): Mark[] => [
  one.isTeams && ofTeam, one.here === 'update' && { text: `有新版，第 ${one.version} 版`, tone: 'warn' as const }, !one.isTeams && runs(isServer(one) ? one.card.type === 'command' : (one as TeamSkill).scripts.length > 0)
].filter((mark): mark is Mark => Boolean(mark))
export const ofTeam: Mark = { text: '团队自带', tone: 'info' }
const runs = (does: boolean): Mark | false => does && { text: '会运行程序', tone: 'muted' }

/** Who shared it, and from where it is, where that is not their own work. It is said like this wherever it is said. */
export function whose(one: Shared): string {
  const source = isServer(one) ? '' : (one as TeamSkill).source
  return one.isTeams ? ofTeam.text : `分享者：${one.owner}${source ? `（从 ${source} 转来）` : ''}`
}

export const sizeWords = (bytes: number): string => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1_000))} KB`)

/** What somebody wants of the team, to be said after their name: 李工 提了一个技能. What no person wrote, the agent did that reads sessions at night. */
export const suggestedWhat = ({ kind, against, by }: Suggestion): string => (by ? `提了${against > 0 ? wordIn(kind, '的新版') : `一个${wordIn(kind)}`}` : `整理的 AI 写的${against > 0 ? '新的一版' : ''}`)

/** What came from the team goes off this computer again. */
/** It came back from an administrator: who that was and why, where they have written it. */
export const returnedWords = ({ why }: Local): string => why || '管理员退回了，没有写原因'
export const canRemove = (one: Local): boolean => ['installed', 'update', 'edited', 'stopped'].includes(one.state) && one.group === 'team'

/** An agent can use it now, on every computer that it was for, and nothing is left for this person to do or to know. */
export const isUsable = (done: InstalledNow[]): boolean => done.every(({ put, tried, note }) => put && put.way !== 'paste' && !(put.way === 'files' && put.skipped.length > 0) && !note && (tried === null || (tried.kind !== 'login' && triedWords(tried).isGood)))

/** What became of one that was to be added, in the words that stand over how it went. */
export function addedWords(done: InstalledNow[]): string {
  const has = (what: (one: InstalledNow) => boolean) => done.some(what)
  if (!has(({ put }) => put !== null)) return '没有加上'
  if (has(({ put }) => put === null)) return '有的电脑没加上'
  if (has(({ put }) => put?.way === 'paste')) return '还差一步：自己粘贴'
  if (has(({ tried }) => tried?.kind === 'login')) return '加上了，还要登录'
  if (has(({ tried }) => tried !== null && !triedWords(tried).isGood)) return '加上了，现在还用不了'
  return has(({ tried }) => tried === null) ? '加上了，还没有试过' : '能用了'
}

// ----- for whom, and where -----

/** It goes to another computer than this one, also: what is filled in gets there over the team server, which cannot read it. */
export const goesFurther = ({ where, computers }: How, choices: Choices | null): boolean => (where === 'once' ? false : where === 'everywhere' ? computers.some((place) => place !== 'local') : choices?.workspaces.find(({ id }) => id === where.workspaceId)?.place !== 'local')

/** What comes of a choice, before anything is done: when sessions have it, who else gets it, and what Git sees of it. */
export function whatFollows(how: How, choices: Choices, kind: Kind): string {
  const { agents, where } = how
  if (where === 'once') return kind === 'mcp' ? '不添加，只在新开的这一个 Claude 终端里有。别的 AI 和 Orca 的聊天没有这种开法。' : '不装，只带进一个会话里用这一次。'
  const has = (agent: string) => agents === 'all' || agents.includes(agent)
  const here = choices.computers.find(({ place }) => place === (typeof where === 'object' ? choices.workspaces.find(({ id }) => id === where.workspaceId)?.place : how.computers[0]))
  const project = typeof where === 'object' ? choices.workspaces.find(({ id }) => id === where.workspaceId)?.project ?? '项目' : ''
  const words: string[] = []
  if (kind === 'mcp') {
    words.push(agents === 'all' && where === 'everywhere' && choices.hasOrcaList && how.computers.includes('local') ? '加进 Orca 自己的列表，Orca 里的 AI 都能用。' : '写进每种 AI 自己的配置文件。')
    words.push('新的对话马上有，开着的要重开才有。')
    if (typeof where === 'object') words.push(where.git === 'code' ? `会出现在 ${project} 的 Git 改动里。密钥不写进去，写的是环境变量的名字，每个人在自己电脑上设。` : `只有你有，不进 Git。`)
    return words.join('')
  }
  words.push(has('claude') || has('codex') ? `开着的 ${['claude', 'codex'].filter(has).map((agent) => agentOf(agent).name).join('、')} 会话马上就有${agents === 'all' || agents.some((agent) => agent !== 'claude' && agent !== 'codex') ? '，别的要重开' : ''}。` : '重开会话后一定有。')
  const onlyShared = agents === 'all' ? [] : (here?.agents ?? []).filter(({ kind: agent, reads }) => reads === 'shared' && agents.includes(agent))
  if (onlyShared.length > 0) {
    const others = (here?.agents ?? []).filter(({ kind: agent }) => agent !== 'claude' && !has(agent)).map(({ name }) => name)
    if (others.length > 0) words.push(`${others.join('、')} 也读得到：它们读同一个文件夹。`)
  }
  if (typeof where === 'object') words.push(where.git === 'code' ? `会出现在 ${project} 的 Git 改动里，你提交以后大家都有。` : `放在 ${project} 里，只有你有，不进 Git。`)
  return words.join('')
}

/** Of several computers, those where it did not work, each with why; '' when it did everywhere. */
export const notOn = (done: OnComputer[]): string => done.filter(({ text }) => text !== null).map(({ name, text }) => (done.length === 1 ? text : `${name}：${text}`)).join('；')

export { triedWords }
