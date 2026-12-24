/** What the code in a session's folder lacks for whoever goes on with the session elsewhere, in words. Both panels say it with these. */
import type { Counted } from '../../protocol'

/**
 * What its owner is told once a session is shared. Empty: nothing is lacking, as far as its computer could count.
 * What the computer could not count is said to be not known; a program from before commits were counted says nothing of them.
 * @param who goes on with it elsewhere; the panel of before has another word for them
 */
export function codeCaution({ changed, unpushed, pushed }: Counted, who = '复制会话的人'): string {
  const lacking = [
    changed ? `有 ${changed} 个文件还没提交` : '',
    !unpushed ? '' : pushed === 'nowhere' ? `这个仓库没有远端，${unpushed} 个提交都只在这台电脑上` : pushed === 'never' ? `这个分支还没推过，上面 ${unpushed} 个提交只在这台电脑上` : `有 ${unpushed} 个提交还没推送`
  ].filter(Boolean)
  const unknown = [changed === null ? '没提交的文件' : '', unpushed === null ? '没推送的提交' : ''].filter(Boolean)
  return [
    lacking.length > 0 ? `${lacking.join('，')}，${who}拿不到这些改动。` : '',
    unknown.length > 0 ? `有没有${unknown.join('、')}，这次没数出来：要是有，${who}拿不到。` : ''
  ].join('')
}
