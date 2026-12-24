/** What is done on 标准, by which the agents go at night: it is written, tried on a few sessions, published or proposed, and an older one is taken again. */
import type { Needs } from '../shell/page'
import type { createDoing } from './doing'
import type { Reading } from './reading'
import type { KnowledgeState, StandardDraft } from './state'

export function createStandardActs({ get, set }: Needs<KnowledgeState>, { readStandard }: Pick<Reading, 'readStandard'>, { carryOut, without }: ReturnType<typeof createDoing>) {
  /** @param why of whoever is no administrator: what for */
  async function saveStandard(why = ''): Promise<void> {
    const { draft } = get()
    if (!draft) return
    if (await carryOut('standard', { do: 'saveStandard', ...draft, why })) set({ draft: null })
    // Also when it did not work: somebody else may have changed it meanwhile, and then this person sees what.
    await readStandard()
  }

  /** What somebody else has written meanwhile was seen; what is written here takes its place. */
  function overTheirs(): void {
    const { value } = get().standard
    if (value) set(({ draft, failed }) => ({ draft: draft && { ...draft, basedOn: value.id }, failed: without(failed, 'standard') }))
  }

  async function tryStandard(): Promise<void> {
    const { draft, picked, standard } = get()
    const now = standard.value
    if (!now || picked.length === 0) return
    const { standard: text, additions } = draft ?? now
    if (await carryOut('try', { do: 'tryStandard', standard: text, additions, sessionIds: picked })) await readStandard()
  }

  return {
    beginDraft(): void {
      const { value } = get().standard
      if (value) set(({ draft }) => ({ draft: draft ?? { standard: value.standard, additions: value.additions, basedOn: value.id } }))
    },
    typeDraft: (change: (draft: StandardDraft) => StandardDraft) => set(({ draft }) => ({ draft: draft && change(draft) })),
    showStandardOf: (standardOf: string) => set({ standardOf }),
    dropDraft: () => set(({ failed }) => ({ draft: null, failed: without(failed, 'standard') })),
    saveStandard, tryStandard, overTheirs,
    pick: (sessionId: string) => set(({ picked }) => ({ picked: picked.includes(sessionId) ? picked.filter((one) => one !== sessionId) : [...picked, sessionId].slice(-5) })),
    standardBack: (id: number) => carryOut(`standard ${id}`, { do: 'standardBack', id }).then(readStandard),
    settleIdea: (id: number, isTaken: boolean, why = '') => carryOut(`idea ${id}`, { do: 'settleIdea', id, isTaken, why }).then(readStandard)
  }
}
