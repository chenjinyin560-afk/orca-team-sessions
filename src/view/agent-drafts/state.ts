/** What agents wrote down for this person to send, as the panel has it; see `src/cli/protocol.ts`. */
import type { AgentDraft, AgentDraftState } from '../../cli/protocol'
import type { Failure } from '../../protocol'

export type AgentDraftsState = {
  /** The newest first. */
  drafts: AgentDraft[]
  /** Why these are not what is there now. */
  unread: Failure | null
  /** By number, the words as this person has changed them just now. `seal`: of what they had before them; under anything else the same words might say something else. */
  typed: Record<number, { seal: string; text: string }>
  /** Of those in `typed`, the ones that could not be kept: they are gone with the panel. */
  notKept: number[]
  /** What was pressed and goes on. */
  doing: string[]
}

export const initialAgentDrafts = (): AgentDraftsState => ({ drafts: [], unread: null, typed: {}, notKept: [], doing: [] })

const OPEN: AgentDraftState[] = ['waiting', 'sending', 'failed', 'unsure']
export const isOpen = ({ state }: AgentDraft): boolean => OPEN.includes(state)

/** The words that would go out now. */
export function wordsIn({ typed }: AgentDraftsState, draft: AgentDraft): string {
  const own = typed[draft.id]
  return own?.seal === draft.seal ? own.text : draft.typed ?? draft.text
}

/** What this person had made of the words before the agent wrote others: they say which it is to be, and nothing is sent before that. Null where there is nothing to say. */
export function wordsBefore({ typed }: AgentDraftsState, { id, seal, typedBefore }: AgentDraft): string | null {
  const own = typed[id]
  return own !== undefined && own.seal !== seal ? own.text : typedBefore ?? null
}
