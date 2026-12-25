/** What is done on 标准, by which the agents go at night: it is written, published or proposed, and an older one is taken again. */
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

  return {
    beginDraft(): void {
      const { value } = get().standard
      if (value) set(({ draft }) => ({ draft: draft ?? { standard: value.standard, additions: value.additions, basedOn: value.id } }))
    },
    typeDraft: (change: (draft: StandardDraft) => StandardDraft) => set(({ draft }) => ({ draft: draft && change(draft) })),
    showStandardOf: (standardOf: string) => set({ standardOf }),
    dropDraft: () => set(({ failed }) => ({ draft: null, failed: without(failed, 'standard') })),
    saveStandard, overTheirs,
    standardBack: (id: number) => carryOut(`standard ${id}`, { do: 'standardBack', id }).then(readStandard),
    settleIdea: (id: number, isTaken: boolean, why = '') => carryOut(`idea ${id}`, { do: 'settleIdea', id, isTaken, why }).then(readStandard)
  }
}
