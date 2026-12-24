/**
 * What “我的” says besides its rows: which sessions were looked for and which were not, where the list ends, and why
 * less can be done with a session that only Orca lists.
 */
import { CLAUDE, goesOnByName, IN_HISTORY, isTraced } from '../../agents'
import type { OrcaList } from '../../protocol'
import type { Rec } from './records'

const OTHERS = '其他 AI 工具（比如 Codex）的会话'
/** The program on a computer lists this many of its sessions. */
const READ_AT_MOST = 100

/** Why Claude's sessions are the only ones here; nothing to say once Orca has listed those of every agent. `place`: the computer they are on. */
export function onlyClaudes(orca: OrcaList, place: string): string {
  switch (orca.kind) {
    case 'listed': return ''
    case 'reading': return `Orca 还在找${OTHERS}，找完会自己出现在这里。`
    case 'old': return `现在只看得到 Claude 的会话：你的 Orca 版本太旧，还不会把${OTHERS}告诉插件。更新 Orca 以后再看。`
    case 'not_allowed': return `现在只看得到 Claude 的会话：Orca 没有允许这个插件看${OTHERS}。到 Orca 的“设置 → 插件”里批准以后再看。`
    case 'failed': return `现在只看得到 Claude 的会话：这次没能从 Orca 拿到${OTHERS}（${orca.why}）。`
    case 'elsewhere': return place.startsWith('wsl:')
      ? `这里只有 Claude 的会话。WSL 里${OTHERS}，在写着“这台”的那台电脑的列表里。`
      : `这里只有 Claude 的会话。Orca 只把它所在那台电脑上的会话告诉插件，别的电脑上${OTHERS}这里看不到。`
  }
}

/** Where the list ends though there may be more. `read`: how many sessions the program on the computer listed. */
export function endsOf(read: number, orca: OrcaList): string[] {
  return [
    read >= READ_AT_MOST ? `插件只读这台电脑最近用过的 ${READ_AT_MOST} 个 Claude 会话，更早的不能在这里共享。` : '',
    orca.kind === 'listed' && orca.more ? 'Orca 一次最多列出 200 个会话，可能还有更早的没列在这里。' : ''
  ].filter(Boolean)
}

/** Why a press could not open it, in a few words for its row and in full; nothing when there is a way. What else may stand in the way shows when it is pressed. */
export function whyNotOpened({ agent, workspaceId }: Rec): { words: string; why: string } | null {
  if (isTraced(agent.kind) || (workspaceId && goesOnByName(agent.kind))) return null
  if (!goesOnByName(agent.kind)) return { words: '插件打不开', why: `Orca 不替插件打开 ${agent.name} 的会话。${IN_HISTORY}。` }
  return { words: '不在 Orca 的工作区里', why: `它的文件夹没有加到 Orca 里，插件又读不懂 ${agent.name} 的记录，不知道是哪个文件夹。先在 Orca 里打开它原来的文件夹，再回来点它；或者${IN_HISTORY}。` }
}

/** Under the line that holds what Orca's bots ran, once it is unfolded: what that is, and where it is switched off. The names are the ones in Orca's own windows. */
export const BY_BOTS = '这些是 Orca 的机器人定时自己跑的，不是你开的。不想要，就在那个机器人的“Bot 设置”里关掉“巡视”（Look around）和“记忆维护”（Tidy-up）。你自己的会话正好叫这两个名字的，也在这里。'

/** Said once over the rows: what cannot be done with those that only Orca lists. Of one of Claude's there is another reason than of the rest. */
export function notShared(listed: Rec[]): string[] {
  const names = [...new Set(listed.filter(({ agent }) => agent.kind !== CLAUDE.kind).map(({ agent }) => agent.name))]
  return [
    names.length > 0 ? `${names.slice(0, 3).join('、')}${names.length > 3 ? ' 等' : ''} 的会话点开以后在 Orca 里看，还不能共享给同事。` : '',
    listed.some(({ agent }) => agent.kind === CLAUDE.kind) ? `没有“共享”按钮的 Claude 会话，插件没读到：可能不在最近的 ${READ_AT_MOST} 个里，可能是程序自己跑的，也可能在 WSL 里（到那台 WSL 电脑的列表里共享）。` : ''
  ].filter(Boolean)
}
