/**
 * What Orca knows of the agents' sessions on the computer it runs on: its history lists those of every agent it supports,
 * and of those that run in it now it says what they are at. Only the worker can ask Orca; the program on a computer cannot.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import type { HostResult } from 'orca/host'
import type { OrcaWorkerApi } from 'orca/worker'
import { agentOf, nameOf } from './agents'
import type { InOrca, ListedSession, OrcaList, SessionState } from './protocol'

/** As many as Orca gives at most. There is no way to ask for the ones after that. */
const MOST = 200
/** The first time, Orca goes through the files of every agent, which may take long: Claude's sessions are not to wait for that. */
const PATIENCE = 3_000
/** What the agents are at has mostly come by the time that Orca has listed their sessions; if not, it is waited for this long and no longer: it can follow. */
const PATIENCE_FOR_STATES = 300
/** `blocked` and `waiting` both mean that the agent needs a person; which of the two it is depends on the agent. */
const STATES = { working: 'working', blocked: 'waiting', waiting: 'waiting', done: 'idle' } as const

/** `workspaceId`: where Orca can open it; null when its folder is in none of its workspaces. */
export type OrcaSession = Pick<ListedSession, 'id' | 'agent' | 'title' | 'branch' | 'state' | 'updatedAt' | 'messages' | 'workspaceId'>
/** Where a session is open in Orca; `terminalId` is null when Orca names no terminal, as for a session in one of its chats. */
export type Place = { workspaceId: string; terminalId: string | null }
type Listed = HostResult<'agent.listSessions'>['sessions'][number]
/** By session, where it is open, and what its agent is at. */
type Open = Map<string, Place & { state: SessionState }>
/** There are only `sessions` when Orca has listed them. */
export type Found = { orca: OrcaList; sessions: OrcaSession[] }

export const ELSEWHERE: Found = { orca: { kind: 'elsewhere' }, sessions: [] }

export class OrcaSessions {
  readonly #orca: OrcaWorkerApi
  readonly #tell: () => void
  readonly #patience: number
  /** What came of asking last, for the sessions and for what they are at: each stands while Orca is slow to say something newer. */
  #listed: { orca: OrcaList; sessions: Listed[] } = { orca: { kind: 'reading' }, sessions: [] }
  #states: Open = new Map()
  /** Which session each pane had, and what that was at, when Orca told of it last: it does with every step that an agent takes, and does not say of which kind that is. */
  readonly #heard = new Map<string, string>()

  /** `tell` is called when there is something new to list: an agent is at something else, or what Orca said after it was waited for is not what was given out meanwhile. */
  constructor(orca: OrcaWorkerApi, tell: () => void, patience = PATIENCE) {
    this.#orca = orca
    this.#tell = tell
    this.#patience = patience
    orca.events.on('agent.status.changed', ({ paneKey, sessionId, state }) => {
      const now = `${sessionId} ${state}`
      if (!sessionId || this.#heard.get(paneKey) === now) return
      this.#heard.set(paneKey, now)
      tell()
    })
  }

  /** Never fails: `orca` says how it went. Whoever is told asks again, and Orca may be as slow then: telling them what they were given already would go on without end. */
  async list(): Promise<Found> {
    const listing = this.#list()
    const all = Promise.all([listing, this.#open().then((open) => { this.#states = open })])
    await Promise.race([all, listing.then(() => wait(PATIENCE_FOR_STATES)), wait(this.#patience)])
    const given = this.#found()
    void all.then(() => {
      if (!isDeepStrictEqual(this.#found(), given)) this.#tell()
    })
    return given
  }

  #found(): Found {
    const { orca, sessions } = this.#listed
    return { orca, sessions: sessions.map((session) => fromOrca(session, this.#states)) }
  }

  /** Where a session is open now; null when it is closed, or Orca does not say. */
  async whereIs({ agent, sessionId }: InOrca): Promise<Place | null> {
    return placeIn(await this.#open(), agent, sessionId) ?? null
  }

  /** Whether Orca knows of a session in this terminal now, whichever it is. */
  async hasAgentIn(terminalId: string): Promise<boolean> {
    return [...(await this.#open()).values()].some((place) => place.terminalId === terminalId)
  }

  /**
   * Whether Orca lists a session as open in this workspace, on whichever computer. It tells of one as soon as it has
   * resumed that in a terminal, and lists it only from when the agent there has told of it: most do with the first words
   * that are said to them.
   */
  async lists(sessionId: string, workspaceId: string): Promise<boolean> {
    const { agents } = await this.#orca.host.call('agents.list', { workspaceId }).catch(() => ({ agents: [] }))
    return agents.some((one) => one.sessionId === sessionId)
  }

  async #list(): Promise<void> {
    try {
      const { sessions, truncated } = await this.#orca.host.call('agent.listSessions', { limit: MOST })
      this.#listed = { orca: { kind: 'listed', more: truncated }, sessions }
    } catch (error) {
      this.#orca.log(`Orca 没有列出会话：${(error as Error).message}`)
      this.#listed = { orca: whyNot(error as Error), sessions: [] }
    }
  }

  /**
   * The sessions that are open in this computer's workspaces, and what they are at. Orca is asked about each workspace in
   * which something is open. When it does not say, the list is there all the same.
   */
  async #open(): Promise<Open> {
    const { host } = this.#orca
    const unsaid = (error: Error) => {
      this.#orca.log(`Orca 没有说会话正在做什么：${error.message}`)
      return []
    }
    const workspaces = await host.call('workspace.list', { includeStatus: true }).then((answer) => answer.workspaces, unsaid)
    const open = workspaces.filter(({ hostId, status }) => (hostId ?? 'local') === 'local' && status && status.state !== 'inactive')
    const agents = await Promise.all(open.map(async ({ id }) => {
      const { agents: inIt } = await host.call('agents.list', { workspaceId: id }).catch((error: Error) => ({ agents: unsaid(error) }))
      return inIt.map(({ agent, sessionId, terminalId, state }) => ({ agent, sessionId, place: { workspaceId: id, terminalId, state: STATES[state] } }))
    }))
    return new Map(agents.flat().flatMap(({ agent, sessionId, place }) => (sessionId ? [[nameOf(agent, sessionId), place] as const] : [])))
  }
}

/** Does not keep the worker alive. */
const wait = (ms: number) => sleep(ms, undefined, { ref: false })

function fromOrca({ sessionId, agent, title, branch, updatedAt, messageCount, running, workspaceId }: Listed, open: Open): OrcaSession {
  return {
    id: sessionId, agent: agentOf(agent), title, ...(branch && { branch }), updatedAt, messages: messageCount, workspaceId,
    // Orca's list does not say of a session in WSL that it runs; what its agent is at is known all the same.
    state: placeIn(open, agent, sessionId)?.state ?? (running ? 'idle' : 'closed')
  }
}

/** One that Orca names no agent for may be this one: it is not to be started a second time. */
const placeIn = (open: Open, agent: string, sessionId: string) => open.get(nameOf(agent, sessionId)) ?? open.get(nameOf(null, sessionId))

function whyNot({ code, message }: Error & { code?: string }): OrcaList {
  if (code === 'unknown_method') return { kind: 'old' }
  if (code === 'capability_denied' || code === 'consent_required') return { kind: 'not_allowed' }
  return { kind: 'failed', why: message }
}
