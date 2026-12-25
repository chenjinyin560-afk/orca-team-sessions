/**
 * This person's own sessions that wait for them right now, on whichever computer their Orca has them open: the lists and the page of a session say so. Most
 * people share few of their sessions, and of the others no list tells before it is looked at. Orca says of its agents that
 * one needs a person; what for, the session's file says, where it is on this computer. The team server is asked which of
 * them it has, as for every list, and is told nothing of them; while it is away, they are here all the same.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { claudeDirs } from '../host/files.mjs'
import { runningSessions } from '../host/live-session.mjs'
import { wentWrong } from '../host/reports/why.mjs'
import { CLAUDE, isClaude, nameOf, sourceIdOf } from './agents'
import type { Computers } from './computers'
import type { OrcaSessions, Waiting } from './orca-sessions'
import type { FileSession } from './own-list'
import type { InOrca, ListedSession, OpenAt, WaitingHere } from './protocol'
import type { Team } from './team'
import { unsharedId } from './unshared'

const NO_TITLE = '没有标题'

export class WaitingInOrca {
  readonly #orca: OrcaWorkerApi
  readonly #team: Pick<Team, 'hostId' | 'alsoHere' | 'aboutWaiting'>
  readonly #sessions: Pick<OrcaSessions, 'waiting' | 'waitsIn'>
  readonly #computers: Pick<Computers, 'rows' | 'hostIds'>
  /** Since when one was seen to wait, where nothing else says so. */
  #since = new Map<string, number>()

  constructor(orca: OrcaWorkerApi, team: Pick<Team, 'hostId' | 'alsoHere' | 'aboutWaiting'>, sessions: Pick<OrcaSessions, 'waiting' | 'waitsIn'>, computers: Pick<Computers, 'rows' | 'hostIds'>) {
    this.#orca = orca
    this.#team = team
    this.#sessions = sessions
    this.#computers = computers
  }

  /** As rows of 我的, those on the server among them: whoever reads them knows a session by the same name from any list. */
  async list(): Promise<WaitingHere> {
    const claudes = await this.#claudes()
    const { waiting: inOrca, unsaid } = await this.#sessions.waiting().catch((error: Error) => {
      if (claudes.length === 0) throw error
      wentWrong(this.#orca.log, 'Orca 没有说哪些会话在等人', error)
      return { waiting: [], unsaid: null }
    })
    const known = new Set(inOrca.map(({ agent, id }) => nameOf(agent.kind, id)))
    const all = [...inOrca, ...claudes.filter(({ agent, id }) => !known.has(nameOf(agent.kind, id)))]
    if (all.length === 0) return { sessions: [], unsaid }
    const hostIds = await this.#computers.hostIds()
    const byPlace = [...Map.groupBy(all, ({ place }) => place)]
    return { sessions: (await Promise.all(byPlace.map(([place, there]) => this.#rowsOf(place, hostIds.get(place) ?? null, there)))).flat(), unsaid }
  }

  /**
   * Brings the terminal to the front in which a session waits, or where that is not known, its workspace. It is looked at once
   * more, as what was listed can be over: only to a terminal in which this very session waits now is anybody led, who would
   * else allow a step of another one.
   */
  async goTo({ workspaceId, terminalId }: OpenAt, session: Pick<InOrca, 'agent' | 'sessionId'>): Promise<null> {
    if (!terminalId) return this.#toFront(() => this.#orca.host.call('workspace.open', { workspaceId }))
    const waits = await this.#sessions.waitsIn({ workspaceId, terminalId }, session).catch((error: Error) => {
      wentWrong(this.#orca.log, `没查到 ${session.agent} 会话 ${session.sessionId} 还在不在等人`, error)
      throw new Error('没查到它还在不在等你，所以没有切过去。再试一次，或者到 Orca 里看一眼', { cause: error })
    })
    if (!waits) throw new Error('它在那里已经不等你了。到 Orca 里看一眼')
    return this.#toFront(() => this.#orca.host.call('terminal.focus', { terminalId }))
  }

  async #toFront(bring: () => Promise<unknown>): Promise<null> {
    await bring().catch((error: Error) => {
      throw new Error(`Orca 没有切过去：${error.message}。到 Orca 里看一眼`, { cause: error })
    })
    return null
  }

  /** Claude Code notes itself that it waits, also where it runs in no terminal of Orca's. */
  async #claudes(): Promise<Waiting[]> {
    const running = await runningSessions(claudeDirs()).catch(() => new Map<string, { state: string }>())
    const waiting = [...running].filter(([, { state }]) => state === 'waiting').map(([id]) => id)
    this.#since = new Map(waiting.map((id) => [id, this.#since.get(id) ?? Date.now()]))
    return waiting.map((id) => ({ agent: CLAUDE, id, title: '', since: this.#since.get(id)!, place: 'local', workspaceId: null, terminalId: null }))
  }

  async #rowsOf(place: string, hostId: string | null, waiting: Waiting[]): Promise<ListedSession[]> {
    const read = place === 'local' ? (await Promise.all(waiting.map((one) => this.#read(one)))).filter((one) => one !== null) : []
    const isRead = new Set(read.map(({ id }) => id))
    const doing = new Map(read.map((one) => [one.id, one.doing]))
    const others = waiting.filter((one) => !isRead.has(sourceIdOf(one.agent, one.id)))
    const rowsOf = await this.#computers.rows(hostId ?? '', { mayBeAway: true })
    const rows = rowsOf({ files: read, untold: [], alsoHere: this.#team.alsoHere }, others.map(({ id, agent, title, since, workspaceId, terminalId }) => (
      { id, agent, title: title || NO_TITLE, state: 'waiting' as const, updatedAt: since, workspaceId, inChat: terminalId === null }
    )))
    const at = new Map(waiting.map((one) => [sourceIdOf(one.agent, one.id), one]))
    return rows.map((row): ListedSession => {
      const { workspaceId = null, terminalId = null, since } = at.get(row.id) ?? {}
      // It waits where Orca sees it, and not on whichever computer the server goes by: a session can be on two of them, open on
      // one and closed on the other. What neither a program has read nor the server has, only Orca can open.
      const there = row.hostId === null ? null : hostId
      // Orca goes to a terminal by itself. A chat, and what Orca named no place of, the way through that computer finds.
      const isAt = workspaceId !== null && (terminalId !== null || there === null) ? { workspaceId, terminalId } : null
      return { ...row, state: 'waiting', doing: doing.get(row.id) ?? row.doing, hostId: (there ?? row.hostId) || null, here: there !== null, isAt, waitsFrom: since, ...(workspaceId !== null && { workspaceId }), ...(place !== 'local' && hostId !== null && row.sharedId === null && { onlyOn: hostId }), ...(isRead.has(row.id) && { ownId: unsharedId({ hostId: null, sourceId: row.id }) }) }
    })
  }

  /** What its file says; null for one that the program here cannot read. */
  async #read({ agent, id, since, workspaceId, terminalId }: Waiting): Promise<FileSession | null> {
    const sourceId = sourceIdOf(agent, id)
    try {
      const about = await this.#team.aboutWaiting(sourceId)
      // Claude Code writes down when it came to the step. Of the others Orca knows best since when they wait.
      // Whether it runs in a chat there decides whether words can be left for it meanwhile: unsaid, its page would lose the box until it is read anew.
      return { ...about, id: sourceId, state: 'waiting', ...(workspaceId !== null && { inChat: terminalId === null }), ...(!isClaude(agent) && { updatedAt: since }) }
    } catch (error) {
      wentWrong(this.#orca.log, `没能读在等你的 ${agent.kind} 会话 ${id}`, error)
      return null
    }
  }
}
