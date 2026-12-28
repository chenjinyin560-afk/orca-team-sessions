/** What of the code in a session's folder whoever goes on with the session elsewhere would not have, in words. */
import type { Counted } from '../../protocol'

/**
 * For its owner, before they share it. Empty where there is nothing that they could do about it: there is nothing to push, the repository has
 * nowhere to push it to, or its computer could not count.
 */
export function notPushedWords({ changed, unpushed, pushed }: Counted): string {
  if (pushed !== 'before' && pushed !== 'never') return ''
  const lacking = [changed ? `${changed} 个文件没提交` : '', unpushed ? `${unpushed} 个提交没推送` : ''].filter(Boolean)
  return lacking.length > 0 ? `你电脑上有 ${lacking.join('、')}，接管的人拿不到。要他接着改代码，先推上去。` : ''
}
