/** The sessions of this person's own further back than the first list goes, batch by batch. The first list, and how rows are made: `computers.ts` and `own-list.ts`. */
import { sessionFiles } from '../host/sessions.mjs'
import { sourceIdOf } from './agents'
import { type Computers, oldProgram } from './computers'
import type { OrcaSession, OrcaSessions } from './orca-sessions'
import { batchOf, type OlderFromProgram } from './own-list'
import type { OlderList } from './protocol'
import type { Team } from './team'

export class OlderSessions {
  readonly #team: Team
  readonly #orcaSessions: OrcaSessions
  readonly #computers: Computers
  /** Of the sessions that Orca told of, whether there is a file here that the program can read. */
  readonly #readable = new Map<string, boolean>()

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
    const hostId = await this.#computers.hostIdAt(place)
    // One more than is given tells whether there are older ones.
    const [{ older, agents, workspaces }, rowsOf, inOrca] = await Promise.all([
      this.#team.ask(hostId, 'sessions.list', { everyAgent: true, before, limit: limit + 1 }) as Promise<OlderFromProgram>, this.#computers.rows(hostId, { mayBeAway: place === 'local' }), place === 'local' ? this.#inOrca() : []
    ])
    if (!older) throw oldProgram('还不会找更早的会话')
    // Those are in its batch, or in another one: Orca can have them under another time.
    const untold = inOrca.filter(({ agent }) => agents.includes(agent.kind)).map(({ agent, id }) => sourceIdOf(agent, id)).filter((id) => this.#readable.get(id))
    return batchOf(rowsOf({ files: older, untold, workspaces }, inOrca).filter(({ updatedAt }) => updatedAt < before), limit)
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
