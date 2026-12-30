/**
 * Keeps this computer's program told which sessions Orca has open here, of all agents but Claude: nothing in their files
 * says so, and that program cannot ask Orca. Colleagues see by this what such a session is at, and whether their words
 * get into it; and of all agents, which came to no answer, and why. The same goes for the workspaces here: this person's Orca on another computer lists the sessions by them.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaFailures } from './orca-failures'
import type { OrcaSessions } from './orca-sessions'
import type { Team } from './team'

/** The program takes it for so for a minute, see `Library.hear`: then it says that nobody knows. */
const AGAIN = 25_000
/** An agent at work is at something else every moment. */
const NOT_BEFORE = 1_000

export class OrcaWord {
  readonly #sessions: Pick<OrcaSessions, 'openOnes' | 'workspacesHere'>
  readonly #team: Pick<Team, 'readsHere' | 'hearOrca'>
  readonly #failures: Pick<OrcaFailures, 'all'>
  readonly #timer: NodeJS.Timeout
  /** What was asked for last, until it was passed on; `again`: something changed since. */
  #asking: { again: boolean } | null = null

  constructor(sessions: Pick<OrcaSessions, 'openOnes' | 'workspacesHere'>, team: Pick<Team, 'readsHere' | 'hearOrca'>, failures: Pick<OrcaFailures, 'all'> = { all: async () => [] }) {
    this.#sessions = sessions
    this.#failures = failures
    this.#team = team
    this.#timer = setInterval(() => void this.pass(), AGAIN).unref()
  }

  stop(): void {
    clearInterval(this.#timer)
  }

  /** Something may be open now that was not, or at something else. */
  async pass(): Promise<void> {
    if (this.#asking) return void (this.#asking.again = true)
    if (!this.#team.readsHere) return
    const asking = this.#asking = { again: false }
    const [open, workspaces, failed] = await Promise.all([this.#sessions.openOnes(), this.#sessions.workspacesHere(), this.#failures.all()])
    this.#team.hearOrca(open, workspaces, failed)
    await sleep(NOT_BEFORE, undefined, { ref: false })
    this.#asking = null
    if (asking.again) await this.pass()
  }
}
