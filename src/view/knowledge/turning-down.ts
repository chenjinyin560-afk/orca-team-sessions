/** Something that was found is not wanted: it goes at once, and why is asked after that, which can be left unsaid. The agents read it the next time. */
import type { Proposal } from '../../knowledge/protocol'
import type { Needs } from '../shell/page'
import type { createDoing } from './doing'
import type { KnowledgeState } from './state'

export function createTurningDown({ get, set, ask }: Needs<KnowledgeState>, { act, say, carryOut, without }: ReturnType<typeof createDoing>) {
  async function leave({ id, what, when = '' }: Proposal): Promise<void> {
    const wasOut = what === 'out'
    if (await carryOut(`proposal ${id}`, { do: 'leave', id, why: '' }, wasOut) && !wasOut) set({ asking: { id, name: when, text: null } })
  }

  /** `why`: in one press, or a few words; '' for somebody who does not want to say. What does not get through stands there still, to be sent again. */
  async function giveWhy(why: string): Promise<void> {
    const { asking } = get()
    const words = why.trim()
    if (!asking || !words) return set(({ failed }) => ({ asking: null, failed: without(failed, 'why') }))
    const isDone = await act('why', () => ask('knowledge.do', { do: 'leave', id: asking.id, why: words }))
    set(({ asking: now }) => (now?.id === asking.id ? { asking: isDone ? null : { ...now, text: words } } : {}))
    if (isDone) say('记下了，整理的 AI 看得到')
  }

  return { leave, giveWhy, typeWhy: (text: string) => set(({ asking }) => ({ asking: asking && { ...asking, text } })) }
}
