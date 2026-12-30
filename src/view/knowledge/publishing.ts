/** What was found at night, on its way out: which of it is ticked, what comes of it, and the one press that publishes it, with the skill that every agent looks things up by. */
import type { Coming, Deed, KnowledgePage, Proposal } from '../../knowledge/protocol'
import type { Needs } from '../shell/page'
import type { createDoing } from './doing'
import type { Reading } from './reading'
import type { KnowledgeState } from './state'

/** All of it goes out where an administrator says nothing else; but what has changed since, only once they have said so, and what lacks something not before that is filled in. A tick is for what stood there: with other words in it, it is ticked or not anew. */
export const isTicked = ({ ticked }: Pick<KnowledgeState, 'ticked'>, { id, isOutdated, lacks, seal }: Pick<Proposal, 'id' | 'isOutdated' | 'lacks' | 'seal'>): boolean => lacks.length === 0 && (ticked[id]?.seal === seal ? ticked[id].isOn : !isOutdated)

export const tickedIn = (state: Pick<KnowledgeState, 'ticked'>, { proposals }: Pick<KnowledgePage, 'proposals'>): Proposal[] => proposals.filter((one) => isTicked(state, one))

/** As they are on screen: what is decided about is what was seen. */
const sealsOf = (all: Proposal[]): Record<number, string> => Object.fromEntries(all.map(({ id, seal }) => [id, seal]))

/** `coming`: null until it is known for just those that are ticked. */
export function outcomeOf(state: Pick<KnowledgeState, 'ticked' | 'coming'>, page: Pick<KnowledgePage, 'proposals'>): { ticked: Proposal[]; coming: Coming | null } {
  const ticked = tickedIn(state, page)
  const { value } = state.coming
  const isOfThese = value !== null && value.ids.length === ticked.length && ticked.every(({ id }) => value.ids.includes(id))
  return { ticked, coming: isOfThese ? value : null }
}

export function createPublishing({ get, set }: Needs<KnowledgeState>, { readPage, readComing, readVersions }: Pick<Reading, 'readPage' | 'readComing' | 'readVersions'>, { carryOut }: ReturnType<typeof createDoing>) {
  /** Where somebody else was at it at the same time, nothing was done, and what there is now is looked at first. */
  async function decide(deed: Deed): Promise<void> {
    await (await carryOut('todo', 'all', deed) ? readVersions() : readPage())
  }
  return {
    tick({ id, seal }: Proposal, isOn: boolean): void {
      set(({ ticked }) => ({ ticked: { ...ticked, [id]: { isOn, seal } } }))
      void readComing()
    },
    async publishFound(): Promise<void> {
      const { value } = get().page
      const coming = value && outcomeOf(get(), value).coming
      if (coming) await decide({ do: 'publish', seen: sealsOf(tickedIn(get(), value)), skill: coming.seal })
    },
    async leaveAll(): Promise<void> {
      const { value } = get().page
      if (value) await decide({ do: 'leaveAll', seen: sealsOf(value.proposals), draft: value.skill?.draft ?? '' })
    }
  }
}
