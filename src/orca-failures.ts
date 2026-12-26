/**
 * Why an agent in one of Orca's chats gave no answer, as Orca says it in that chat. Mostly the agent's own program writes that into
 * the file of the session, too, where this computer's program reads it. Not always: an agent that did not even start writes nothing,
 * and neither do the programs of some others. Orca tells a plugin only that a turn ended badly; why, its chat tells.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../host/reports/why.mjs'
import type { OrcaChats } from './orca-chats'
import type { askRuntime } from './orca-runtime'
import type { OrcaSessions } from './orca-sessions'

/** `id`: what the server calls the session. `resetsAt`: when there is something to use again, where Orca knows that. */
export type FailedInOrca = { id: string; text: string; at: number; resetsAt?: number }
/** A row of a chat, as far as it is read here (agent-journal-status-item-fields.ts and agent-session-failure.ts in Orca's source). */
type Row = { observedAt: number; agentId?: string; body: { kind: string; role?: string; text?: string; failure?: { kind?: string; detail?: { text?: string; audience?: string }; usageLimit?: { resetsAt?: number } } } }
type Needs = { orca: OrcaWorkerApi; sessions: Pick<OrcaSessions, 'sourceIdsOf'>; chats: Pick<OrcaChats, 'find'>; ask: typeof askRuntime }

const LIMIT = 10_000
/** Behind the reason can stand what Orca adds to a turn that ended. */
const LAST = 10
/** The agent goes on by itself after this. */
const GOES_ON = 'providerRetrying'

export class OrcaFailures {
  readonly #needs: Needs
  readonly #tell: () => void
  /** By what the agent calls its session. */
  readonly #failed = new Map<string, Omit<FailedInOrca, 'id'>>()

  /** `tell` is called when it is said of another session than before. */
  constructor(needs: Needs, tell: () => void) {
    this.#needs = needs
    this.#tell = tell
    needs.orca.events.on('agent.status.changed', ({ sessionId, state, mainAgent }) => {
      if (!sessionId) return
      if (state === 'done' && mainAgent?.outcome === 'failure') return void this.#look(sessionId)
      if (this.#failed.delete(sessionId)) tell()
    })
  }

  /** Those whose last turn came to no answer, and in which nothing has begun since. */
  async all(): Promise<FailedInOrca[]> {
    const found = await Promise.all([...this.#failed].map(async ([sessionId, failed]) => (await this.#needs.sessions.sourceIdsOf(sessionId)).map((id) => ({ id, ...failed }))))
    return found.flat()
  }

  /** One in a terminal has no chat that says why. Never fails. */
  async #look(sessionId: string): Promise<void> {
    const { orca, chats, ask } = this.#needs
    try {
      const chat = await chats.find(sessionId)
      const answer = chat && await ask<{ page: { items?: Row[] } }>('agentSession.history', { sessionId: chat.id, direction: 'tail', limit: LAST }, LIMIT)
      const failed = answer && failureIn(answer.page.items ?? [])
      if (!failed) return
      this.#failed.set(sessionId, failed)
      this.#tell()
    } catch (error) {
      wentWrong(orca.log, '没能问 Orca 这个会话为什么没有答成', error)
    }
  }
}

/** The last row that says why, unless somebody has said something since. What a subagent came to is no answer that is missing. */
export function failureIn(rows: Row[]): Omit<FailedInOrca, 'id'> | null {
  const at = rows.findLastIndex(({ agentId, body }) => !agentId && body.kind === 'status' && body.failure && body.failure.kind !== GOES_ON)
  if (at === -1 || rows.slice(at).some(({ body }) => body.role === 'user')) return null
  const { observedAt, body: { text = '', failure } } = rows[at]
  // The agent's own words, where Orca has them: a log is not for people.
  const words = failure?.detail?.audience === 'person' && failure.detail.text || text
  const resetsAt = failure?.usageLimit?.resetsAt
  return words ? { text: words, at: observedAt, ...(typeof resetsAt === 'number' && { resetsAt }) } : null
}
