/** What stands around defects and is asked for by itself, so that no list and no defect waits for it: the chat of an iteration, and who is at work. */
import type { InIteration } from '../../../feishu/project/protocol'
import type { Asking, ProjectNeeds } from './asking'

export function createAroundActs({ set, ask }: ProjectNeeds, { sameLogin }: Asking) {
  async function readGroup({ space, iteration }: InIteration): Promise<void> {
    const isSame = sameLogin()
    const answer = await ask('feishu.project.group', { space, iteration })
    if (isSame()) set(({ groups }) => ({ groups: { ...groups, [iteration]: answer.ok ? { chat: answer.value, failure: null } : { chat: groups[iteration]?.chat ?? null, failure: answer } } }))
  }

  async function readWork(numbers: string[]): Promise<void> {
    if (numbers.length === 0) return
    const isSame = sameLogin()
    const answer = await ask('feishu.project.work', { numbers })
    if (!isSame()) return
    const { work, isCut } = answer.ok ? answer.value : { work: [], isCut: true }
    // Of colleagues, what was known before stays where nobody can say anything newer.
    set((now) => ({ work: { isCut, those: [...now.work.those.filter(({ number, isMine }) => !numbers.includes(number) || (isCut && !isMine)), ...work] } }))
  }

  return { readGroup, readWork }
}
export type AroundActs = ReturnType<typeof createAroundActs>
