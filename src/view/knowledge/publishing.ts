/** What was found at night, on its way out: which of it is ticked, what comes of it, and the one press that publishes it, with the skill that every agent looks things up by. */
import type { Coming, KnowledgePage, Proposal } from '../../knowledge/protocol'
import type { Needs } from '../shell/page'
import type { createDoing } from './doing'
import type { Reading } from './reading'
import type { KnowledgeState } from './state'

/** By the agents, and by no person. */
export const isFound = ({ by, isOwn }: Pick<Proposal, 'by' | 'isOwn'>): boolean => by === null && !isOwn

/** All of it goes out where an administrator says nothing else; but what somebody says is wrong, or has changed since, only once they have said so. */
export const isTicked = ({ ticked }: Pick<KnowledgeState, 'ticked'>, { id, isOutdated, doubts }: Pick<Proposal, 'id' | 'isOutdated' | 'doubts'>): boolean => ticked[id] ?? (!isOutdated && doubts.length === 0)

export const tickedIn = (state: Pick<KnowledgeState, 'ticked'>, { proposals }: Pick<KnowledgePage, 'proposals'>): Proposal[] => proposals.filter((one) => isFound(one) && isTicked(state, one))

/** As they are on screen: what is decided about is what was seen. */
const sealsOf = (all: Proposal[]): Record<number, string> => Object.fromEntries(all.map(({ id, seal }) => [id, seal]))

/** `coming`: null until it is known for just those that are ticked. */
export type Outcome = { ticked: number; left: number; coming: Coming | null }

export function outcomeOf(state: Pick<KnowledgeState, 'ticked' | 'coming'>, page: Pick<KnowledgePage, 'proposals'>): Outcome {
  const ticked = tickedIn(state, page)
  const { value } = state.coming
  const isOfThese = value !== null && value.ids.length === ticked.length && ticked.every(({ id }) => value.ids.includes(id))
  return { ticked: ticked.length, left: page.proposals.filter(isFound).length - ticked.length, coming: isOfThese ? value : null }
}

export function createPublishing({ get, set }: Needs<KnowledgeState>, { readPage, readComing }: Pick<Reading, 'readPage' | 'readComing'>, { carryOut }: ReturnType<typeof createDoing>) {
  /** Where somebody else was at it at the same time, nothing was done, and what there is now is looked at first. */
  async function decide(deed: Parameters<typeof carryOut>[1]): Promise<void> {
    if (!await carryOut('all', deed)) await readPage()
  }
  return {
    tick(id: number, isOn: boolean): void {
      set(({ ticked }) => ({ ticked: { ...ticked, [id]: isOn } }))
      void readComing()
    },
    async publishFound(): Promise<void> {
      const { value } = get().page
      const coming = value && outcomeOf(get(), value).coming
      if (coming) await decide({ do: 'publish', seen: sealsOf(tickedIn(get(), value)), skill: coming.seal })
    },
    async leaveAll(): Promise<void> {
      const { value } = get().page
      if (value) await decide({ do: 'leaveAll', seen: sealsOf(value.proposals.filter(isFound)), draft: value.skill?.draft ?? '', why: '' })
    }
  }
}
