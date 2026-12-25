/** The sessions of this person's own further back than the first list goes, batch by batch. The first list, and how rows are made: `computers.ts` and `own-list.ts`. */
import { sessionFiles } from '../host/sessions.mjs'
import { sourceIdOf } from './agents'
import { type Computers, oldProgram } from './computers'
import type { OrcaSession, OrcaSessions } from './orca-sessions'
import { batchOf, type OlderFromProgram } from './own-list'
import type { OlderList } from './protocol'
import type { Team } from './team'

/** One batch follows the other within so long: how the rows of a computer are made is asked for once for them. */
const SAME_FOR = 2_000
type Around = { hostId: string; rowsOf: Awaited<ReturnType<Computers['rows']>> }

export class OlderSessions {
  readonly #team: Team
  readonly #orcaSessions: OrcaSessions
  readonly #computers: Computers
  /** Of the sessions that Orca told of, whether there is a file here that the program can read. */
  readonly #readable = new Map<string, boolean>()
  /** By the place of the computer. */
  readonly #around = new Map<string, { at: number; answer: Promise<Around> }>()

  constructor(team: Team, orcaSessions: OrcaSessions, computers: Computers) {
    this.#team = team
    this.#orcaSessions = orcaSessions
    this.#computers = computers
  }

  /**
   * Those of every agent that were last used before a moment, `limit` of them: what the program there reads and, for the
   * computer that Orca runs on, what Orca gives for each of its workspaces. The next ones are asked for by the moment of the
   * last, which has the session's name in it as far as a number can (`momentOf`). Where more than a batch have the very same
   * one, as from a program that gives whole milliseconds only, they come together, however many they are: none is left out.
   */
  async list(place: string, before: number, limit: number): Promise<OlderList> {
    const batch = await this.#batch(place, before, limit)
    return batch.sessions.length === 0 && batch.more ? this.list(place, before, limit * 2) : batch
  }

  async #batch(place: string, before: number, limit: number): Promise<OlderList> {
    const { hostId, rowsOf } = await this.#aroundOf(place)
    // One more than is given tells whether there are older ones.
    const [{ older, agents, workspaces, alsoHere }, inOrca] = await Promise.all([
      this.#team.ask(hostId, 'sessions.list', { everyAgent: true, before, limit: limit + 1 }) as Promise<OlderFromProgram>, place === 'local' ? this.#inOrca() : []
    ])
    if (!older) throw oldProgram('还不会找更早的会话')
    // Those are in its batch, or in another one: Orca can have them under another time.
    const untold = inOrca.filter(({ agent }) => agents.includes(agent.kind)).map(({ agent, id }) => sourceIdOf(agent, id)).filter((id) => this.#readable.get(id))
    const batch = batchOf(rowsOf({ files: older, untold, workspaces, alsoHere }, inOrca).filter(({ updatedAt }) => updatedAt < before), limit)
    return place === 'local' ? { ...batch, sessions: await this.#computers.rewound.without(batch.sessions) } : batch
  }

  #aroundOf(place: string): Promise<Around> {
    const before = this.#around.get(place)
    if (before && performance.now() - before.at < SAME_FOR) return before.answer
    const answer = this.#computers.hostIdAt(place).then(async (hostId) => ({ hostId, rowsOf: await this.#computers.rows(hostId, { mayBeAway: place === 'local' }) }))
    this.#around.set(place, { at: performance.now(), answer })
    answer.catch(() => this.#around.delete(place)) // the next one asks again
    return answer
  }

  /** What Orca can tell of; and it is found out which of it the program here can read by itself. That takes a look at every file, so not for each batch. */
  async #inOrca(): Promise<OrcaSession[]> {
    const sessions = await this.#orcaSessions.older()
    const unknown = sessions.map(({ agent, id }) => sourceIdOf(agent, id)).filter((id) => !this.#readable.has(id))
    if (unknown.length === 0) return sessions
    const files = new Map((await sessionFiles(unknown)).map((file) => [file.id, file]))
    for (const id of unknown) this.#readable.set(id, files.has(id) && !files.get(id).isUnreadable)
    return sessions
  }
}
