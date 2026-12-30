/**
 * Whether an agent asks its owner before it does something, in words: for the owner before they share its session, and for a
 * colleague before they write into it. Both read the same of the same session.
 */
import type { Asking } from '../../protocol'

/** Claude Code's permission modes, and what each means once a colleague has it do something. `who`: its owner, as whoever reads it calls them. */
const MODES = new Map<string, (who: string) => string>(Object.entries({
  bypassPermissions: (who: string) => `它会直接做，不问${who}`,
  auto: (who: string) => `它大多数事不会先问${who}，自己判断`,
  acceptEdits: (who: string) => `它改文件不会先问${who}，运行命令一般会先问`,
  default: (who: string) => `它运行命令、改文件以前一般会先问${who}`,
  plan: (who: string) => `它运行命令、改文件以前会先问${who}`,
  dontAsk: (who: string) => `它不会先问${who}，${who}没有提前允许的就不做`
}))

export const isModeKnown = (asking: Asking | null | undefined): boolean => Boolean(asking?.isOpen && MODES.has(asking.mode))

/** @param asking null when its computer did not say */
export function asksWords(asking: Asking | null, who: string): string {
  if (asking && !asking.isOpen) return `会话现在关着，打开以后它问不问${who}，看${who}的 Orca 怎么设。`
  return `${MODES.get(asking?.mode ?? '')?.(who) ?? `它会不会先问${who}，这里看不出来`}。`
}
