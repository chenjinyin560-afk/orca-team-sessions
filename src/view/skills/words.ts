/** What the page 技能 says, as plain functions: the one word at the end of a row, the facts under it, and what follows from a choice. */
import { triedWords } from '../../../host/mcp/tried-words.mjs'
import { agentOf } from '../../agents'
import type { Choices, How, Kind, LocalSkill, OnComputer, Suggestion, TeamSkill } from '../../skills/protocol'
import type { Person } from '../../protocol'
import { isServer, type Local, type Shared } from './state'

export const wordFor = (kind: Kind): string => (kind === 'mcp' ? 'MCP' : '技能')
/** In the middle of a sentence, with the words that follow: a Latin word stands apart from Chinese ones. */
export const wordIn = (kind: Kind, after = ''): string => (kind === 'mcp' ? ` MCP${after && ' '}${after}` : `技能${after}`)

/** The one state that stands at the end of a row, and in which colour. */
export function markOf(one: Local): { text: string; tone: string } | null {
  switch (one.state) {
    case 'shared': return { text: '在团队里', tone: 'ok' }
    case 'changed': return { text: '改过，团队里还是旧的', tone: 'warn' }
    case 'suggested': return { text: '等管理员看', tone: 'info' }
    case 'returned': return { text: '管理员退回了', tone: 'warn' }
    case 'update': return { text: '有新版', tone: 'info' }
    case 'installed': return { text: `${one.by?.name ?? '团队'}的`, tone: '' }
    case 'edited': return { text: '你改过', tone: '' }
    case 'stopped': return { text: '已下架', tone: '' }
    case 'taken': return { text: '已被收回', tone: 'bad' }
    case 'lacks': return { text: '只在你电脑上', tone: '' }
    default: return one.projects ? { text: `${one.projects[0]}${one.projects.length > 1 ? ` 等 ${one.projects.length} 个` : ''} 项目里的`, tone: '' } : null
  }
}

export const people = (users: Person[]): string => (users.length === 0 ? '还没有人装' : `${users.slice(0, 2).map(({ name }) => name).join('、')}${users.length > 2 ? ` 等 ${users.length} 人` : ''}装着`)

export const sizeWords = (bytes: number): string => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1_000))} KB`)

/** What there is to know of one under its name. `isShort`: in its row, where it is seen beside many others. */
export function factsOf(one: Local, isShort = false): string {
  if (isServer(one)) {
    return [isShort ? one.where : one.type === 'command' ? '启动一个程序' : '连到一个地址', one.keys.length > 0 && `填 ${one.keys.length} 个密钥`, one.login && '要登录'].filter(Boolean).join(' · ')
  }
  const { where, scripts, size, group, source } = one as LocalSkill
  return [where, scripts.length > 0 && (isShort ? `会运行 ${scripts.length} 个脚本` : `${scripts.length} 个脚本`), isShort ? group === 'source' && `${source} 来的` : size > 0 && sizeWords(size)].filter(Boolean).join(' · ')
}

/** Who shares it, and that it is not their own work, where it is not. */
export const whose = (one: Shared): string => (isServer(one) || !(one as TeamSkill).source ? one.owner : `${one.owner} 转的，${(one as TeamSkill).source} 来的`)

export function hereMark(one: Shared): { text: string; tone: string } | null {
  if (one.here === 'mine') return { text: '你自己有', tone: '' }
  if (one.here === 'update') return { text: '有新版', tone: 'info' }
  return one.here === 'no' ? null : { text: isServer(one) ? '已添加' : '已安装', tone: 'ok' }
}

/** What somebody wants of the team with it, in the middle of a sentence; and at the beginning of one. */
export const suggestedIn = ({ kind, against, isTeams, by }: Suggestion): string => (against > 0 ? wordIn(kind, '的新版') : isTeams ? '团队自带的技能' : by ? `新的${wordIn(kind)}` : '整理时提的技能')

export const suggestedWhat = (one: Suggestion): string => suggestedIn(one).trimStart()

/** What came from the team goes off this computer again, but for what everybody is to have. */
export const canRemove = (one: Local, team: Shared[]): boolean => ['installed', 'update', 'edited', 'stopped'].includes(one.state) && one.group === 'team' && !team.some(({ id, needed }) => id === one.id && needed)

/** Whether something of it runs by itself or on this computer, so that it is looked at before it is installed. */
export const isToBeSeen = (one: TeamSkill): boolean => !one.isWords

// ----- for whom, and where -----

export const agentWords = ({ agents }: How): string => (agents === 'all' ? '全部 AI' : agents.map((kind) => agentOf(kind).name).join('、'))

export function howWords(how: How, choices: Choices | null): string {
  const { where } = how
  const project = typeof where === 'object' ? choices?.workspaces.find(({ id }) => id === where.workspaceId) : undefined
  const computers = typeof where === 'object' || (how.computers.length === 1 && how.computers[0] === 'local') ? '' : how.computers.map((place) => choices?.computers.find((one) => one.place === place)?.name).filter(Boolean).join('、')
  return [agentWords(how), where === 'everywhere' ? '所有项目' : where === 'once' ? '只这一次' : `只在 ${project?.project ?? '一个项目'}${where.git === 'code' ? '，跟代码走' : ''}`, computers].filter(Boolean).join(' · ')
}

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
    if (how.computers.some((place) => place !== 'local') && typeof where === 'string') words.push('填的密钥加密以后送到那台电脑，团队服务器读不出来。')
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
