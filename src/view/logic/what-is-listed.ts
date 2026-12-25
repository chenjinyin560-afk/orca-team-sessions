/**
 * What “我的” says besides its rows where some are missing that there could be, and why a session cannot be opened in Orca
 * from here.
 */
import { agentOf, goesOnByName, IN_HISTORY, isTraced } from '../../agents'
import type { AgentList, OwnList } from '../../protocol'
import type { Rec } from './records'

/** Those whose sessions the program on the computer reads, in words: for one that does not read them all. */
export const readHere = ({ agents }: Pick<OwnList, 'agents'>): string => agents.map((kind) => agentOf(kind).name).join('、')

/** What Orca would add to the sessions that the program on the computer has read, and why it did not. Of another computer it never tells anything, and nothing is missing there that could be had. */
export function onlyRead({ orca }: Pick<OwnList, 'orca'>): string {
  const only = '这里只有插件自己读到的会话，看不出哪些在 Orca 里开着'
  switch (orca.kind) {
    case 'listed': case 'elsewhere': return ''
    case 'reading': return 'Orca 还在找会话，找完会自己补到这里。'
    case 'old': return `${only}：你的 Orca 版本太旧，还不会把会话告诉插件。更新 Orca 以后再看。`
    case 'not_allowed': return `${only}：Orca 没有允许这个插件看会话。到 Orca 左边的“插件”里批准以后再看。`
    case 'failed': return `${only}：这次没能从 Orca 拿到会话（${orca.why}）。`
  }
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
