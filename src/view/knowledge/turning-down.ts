/** Turning something down on the page 知识: what was found or proposed, or an entry that is wrong; and why, which the agents and whoever proposed it read. */
import type { Entry, Proposal } from '../../knowledge/protocol'
import type { Needs } from '../shell/page'
import type { createDoing } from './doing'
import type { Reading } from './reading'
import type { KnowledgeState } from './state'

export function createTurningDown({ get, set, ask, panel }: Needs<KnowledgeState>, { readPage, isAdmin }: Pick<Reading, 'readPage' | 'isAdmin'>, { act, say, carryOut }: ReturnType<typeof createDoing>) {
  /** What the agents found is turned down at once; why is asked after that, and can be left unsaid. A member who proposed something is to hear why: so that is asked first. */
  async function leave(proposal: Proposal): Promise<void> {
    const { id, what, isOwn, by, when } = proposal
    const wasOut = what === 'out'
    const isTheirs = by !== null && by.id !== panel().status.value?.me?.id
    const name = when ?? get().page.value?.entries.find((one) => one.id === proposal.entries[0])?.when ?? ''
    if (isTheirs) return set({ asking: { key: `return ${id}`, name, text: null } })
    if (!await carryOut(`proposal ${id}`, { do: 'leave', id, why: '' }, wasOut) || wasOut || isOwn) return
    set({ asking: { key: `proposal ${id}`, name, text: null } })
  }

  async function sayWrong({ id, when }: Pick<Entry, 'id' | 'when'>, sessionId?: string): Promise<void> {
    if (await carryOut(`entry ${id}`, { do: 'wrong', id, why: '', ...(sessionId && { sessionId }) })) set({ asking: { key: `entry ${id}`, name: when, text: null } })
  }

  /** What was found at night is not theirs to turn down: they say what is wrong with it, and an administrator reads that before it goes out. */
  const doubt = ({ id }: Proposal) => set({ asking: { key: `doubt ${id}`, name: '', text: null } })

  /** An administrator takes it out; anybody else proposes that, and says why. */
  async function withdraw({ id, when }: Entry): Promise<void> {
    if (isAdmin()) return void await carryOut(`entry ${id}`, { do: 'withdraw', id, why: '' })
    set({ asking: { key: `out ${id}`, name: when, text: '' } })
  }

  /** `why`: in one press, or a few words; '' for somebody who does not want to say. */
  async function giveWhy(why: string): Promise<void> {
    const { asking } = get()
    const words = why.trim()
    set({ asking: null })
    if (!asking || !words) return
    const [what, id] = [asking.key.split(' ')[0], Number(asking.key.split(' ')[1])]
    // Of these nothing is done before that is said.
    if (what === 'return') return void await carryOut(`proposal ${id}`, { do: 'leave', id, why: words })
    if (what === 'doubt') return void await carryOut(`proposal ${id}`, { do: 'doubt', id, why: words })
    if (what === 'out') return void await carryOut(`entry ${id}`, { do: 'withdraw', id, why: words })
    if (await act('why', () => ask('knowledge.do', { do: what === 'entry' ? 'wrong' : 'leave', id, why: words }))) say('记下了，整理的 AI 看得到')
    if (what === 'entry') await readPage()
  }

  const typeWhy = (text: string) => set(({ asking }) => ({ asking: asking && { ...asking, text } }))

  return { leave, sayWrong, doubt, withdraw, giveWhy, typeWhy }
}
