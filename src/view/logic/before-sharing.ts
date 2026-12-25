/**
 * What this person reads in the form before they share a session: in three sentences at most what others get to see and,
 * where somebody may write into it, what that has their own agent do. The rest is there for whoever asks.
 */
import type { Access, Agent, Asking } from '../../protocol'
import { asksWords, isModeKnown } from './asks-first'
import { named } from './people'
import type { FormShown } from './share-form'

/** By what Orca calls each choice there. With `各智能体自己的设置` Claude Code 2.1.358 begins in `auto`, and seldom asks. */
const IN_ORCA = '以后打开的，在 Orca 的“设置 → 智能体”里看“权限”：“完全访问”（旧一点的 Orca 叫“Yolo”）从不先问你，Orca 默认是这样；“替我批准”和“各智能体自己的设置”多半也不问'

/** `seen` and `left` always, `acts` only where somebody may write into it. `more`: a line for each thing there is to add about that. */
export type Told = { seen: string; left: string; acts: string; more: string[] }

/** @param asking undefined while its computer is asked; null when that did not say */
export function toldBefore(agent: Agent, { access, colleagues, stillWrite = [] }: { access: Pick<Access, 'visibility' | 'role'> } & Pick<FormShown, 'colleagues'> & Partial<Pick<FormShown, 'stillWrite'>>, asking: Asking | null | undefined): Told {
  const isTeam = access.visibility === 'team'
  const writers = isTeam ? (access.role === 'edit' ? '谁' : named(stillWrite.map(({ name }) => name))) : access.visibility === 'people' ? named(colleagues.filter(({ role }) => role === 'edit').map(({ name }) => name)) : ''
  return {
    seen: isTeam ? '大家看得到整段对话，以后说的也看得到，以后加入团队的人也一样。' : '他们看得到整段对话，以后说的也看得到。',
    left: '里面有它读过的文件和命令的输出，密钥和密码会先去掉，但不保证一个不漏：很敏感的请不要共享。',
    acts: writers && `${writers}说一句，你的 ${agent.name} 就在你的电脑上动手，用你的额度；${asking === undefined ? '正在看它会不会先问你……' : asksWords(asking, '你')}`,
    more: writers ? [
      ...(isModeKnown(asking) ? [`问不问你，看的是最近一次有人在这个会话里说话时的设置。要换，${asking?.inChat ? '在它的聊天里，到输入框那里选权限' : '在它的终端里按 Shift+Tab'}；换了以后，要等下一句话这里才看得出来。`] : []),
      `${IN_ORCA}。要它先问你，选“请求批准”，再重新打开这个会话。`
    ] : []
  }
}
