/**
 * What “我的” says besides its rows: which sessions were looked for and which were not, how many there are, and why
 * less can be done with a session that only Orca lists.
 */
import { agentOf, goesOnByName, IN_HISTORY, isTraced, whyNotRead } from '../../agents'
import type { AgentList, OwnList } from '../../protocol'
import { BY_BOTS, BY_PROGRAMS } from './groups'
import type { Rec } from './records'
import { dateOf } from './time'

/** Those whose sessions the program on the computer reads, in words: for one that does not read them all. */
export const readHere = ({ agents }: Pick<OwnList, 'agents'>): string => agents.map((kind) => agentOf(kind).name).join('、')

/** What Orca would add to the sessions that the program on the computer has read, and why it did not. Of another computer it never tells anything, and nothing is missing there that could be had. */
export function onlyRead({ orca }: Pick<OwnList, 'orca'>): string {
  const only = '这里只有插件自己读到的会话，看不出哪些在 Orca 里开着'
  switch (orca.kind) {
    case 'listed': case 'elsewhere': return ''
    case 'reading': return 'Orca 还在找会话，找完会自己补到这里。'
    case 'old': return `${only}：你的 Orca 版本太旧，还不会把会话告诉插件。更新 Orca 以后再看。`
    case 'not_allowed': return `${only}：Orca 没有允许这个插件看会话。到 Orca 的“设置 → 插件”里批准以后再看。`
    case 'failed': return `${only}：这次没能从 Orca 拿到会话（${orca.why}）。`
  }
}

/** How many of them there are, or were found; `since`: how far back was looked, null for all the way. */
export function countWords(found: number, isNarrowed: boolean, since: number | null, now: number): string {
  if (!isNarrowed) return `${since === null ? '一共' : '最近的'} ${found} 个会话`
  return `找到 ${found} 个，${since === null ? '全都找过了' : `已经找到 ${dateOf(since, now)}`}`
}

/** The names of the agents of which it went like this. */
const namesOf = (others: OwnList['others'], how: AgentList['kind']): string => Object.entries(others).filter(([, { kind }]) => kind === how).map(([kind]) => agentOf(kind).name).join('、')

/** Why the sessions of other agents than Claude could not be read, or not all; nothing when they were. Where Orca lists them, too, they are there all the same. `name`: what the computer is called where several are listed. */
export function aboutOthers({ agents, others, isOld = undefined }: Pick<OwnList, 'agents' | 'others' | 'isOld'>, place: string, name = '这台电脑'): string[] {
  const isHere = place === 'local'
  const [notYet, off, blind] = (['old_server', 'off', 'no_database'] as const).map((how) => namesOf(others, how))
  return [
    isOld && `${name}上的程序是旧版，只会读 ${readHere({ agents })} 的会话。到右上角的“设置和成员 → 我的电脑”里点“更新”，以后别的 AI 工具的会话也能在这里看到、共享。`,
    notYet && `团队服务器更新以后才能共享 ${notYet} 的会话${isHere ? '' : `，${name}上的到那时才列得出来`}。`,
    off && `团队服务器上共享 ${off} 会话这一块被管理员关掉了，现在不能共享${isHere ? '' : '，这里也列不出来'}。`,
    blind && `${name}上有 ${blind} 的会话，但是读不了：它们存在数据库里，要 Node 22.13 或更新的版本。${isHere ? '更新 Orca 以后再看。' : '那台电脑装上以后，断开再连接一次。'}`,
    ...Object.entries(others).map(([kind, how]) => (how.kind === 'read' && how.unreadable > 0
      ? `${name === '这台电脑' ? '' : `${name}上`}还有 ${how.unreadable} 个 ${agentOf(kind).name} 会话这里读不了，不能共享，里面可能有程序自己跑的：它们是压缩起来存的，要 Node 22.15 或更新的版本才打得开。${isHere ? '更新 Orca 以后再看。' : '那台电脑装上以后，断开再连接一次。'}` : ''))
  ].filter((words) => Boolean(words)) as string[]
}

/**
 * Why a press could not open one's own session in Orca, in a few words for its row and in full; nothing when there is a
 * way. Of one that Orca did not list it is not known whether its folder is in a workspace, and what else may stand in the
 * way shows when it is pressed.
 */
export function whyNotOpened({ agent, workspaceId, own }: Rec): { words: string; why: string } | null {
  if (isTraced(agent.kind) || (workspaceId && goesOnByName(agent.kind))) return null
  if (!goesOnByName(agent.kind)) return { words: '插件打不开', why: `Orca 不替插件打开 ${agent.name} 的会话。${IN_HISTORY}。` }
  if (own && workspaceId === undefined) return null
  return { words: '不在 Orca 的工作区里', why: `它的文件夹没有加到 Orca 里，${agent.name} 的会话只能在它自己的工作区里接着打开。先在 Orca 里打开它原来的文件夹，再回来点它；或者${IN_HISTORY}。` }
}

/** Under the head of a group of these, once it is unfolded: what they are; and of a bot's, where it is switched off, with the names that are in Orca's own windows. */
export const ABOUT_RUNS: Record<string, string> = {
  [BY_BOTS]: '这些是 Orca 的机器人定时自己跑的，不是你开的。不想要，就在那个机器人的“Bot 设置”里关掉“巡视”（Look around）和“记忆维护”（Tidy-up）。你自己的会话正好叫这两个名字的，也在这里。',
  [BY_PROGRAMS]: '这些是脚本或别的程序用命令跑的（比如 codex exec、claude -p），不是你自己聊的。能打开看，不能共享给同事。'
}

/**
 * Said once over the rows: why those that only Orca lists cannot be shared. Either nothing of ours can read what their
 * agent keeps, or it can, and has not read these. Where the program or the team server does not do it, `aboutOthers` says why.
 */
export function notShared(listed: Rec[], { agents, others }: Pick<OwnList, 'agents' | 'others'>): string[] {
  const names = (recs: Rec[]) => [...new Set(recs.map(({ agent }) => agent.name))].join('、')
  const unknown = names(listed.filter(({ agent }) => whyNotRead(agent.kind)))
  const missed = names(listed.filter(({ agent }) => agents.includes(agent.kind) && (others[agent.kind]?.kind ?? 'read') === 'read'))
  return [
    unknown && `${unknown} 的会话点开以后在 Orca 里看，还不能共享给同事。`,
    missed && `没有“共享”按钮的 ${missed} 会话，插件没读到。Windows 上多半是在 WSL 里开的：到那台 WSL 电脑的列表里共享。`
  ].filter(Boolean)
}
