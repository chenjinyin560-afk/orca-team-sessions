/**
 * What Orca knows of the agents' sessions on the computer it runs on: its history lists those of every agent it supports,
 * and of those that run in it now it says what they are at. Only the worker can ask Orca; the program on a computer cannot.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import type { HostResult } from 'orca/host'
import type { OrcaWorkerApi } from 'orca/worker'
import { momentOf } from '../host/sessions.mjs'
import { agentOf, isClaude, nameOf, sourceIdOf } from './agents'
import type { Told } from './in-workspace'
import { folderOf, placeOf, projectOf } from './places'
import type { Agent, InOrca, ListedSession, OrcaList, SessionState } from './protocol'

/** As many as Orca gives at most, of all or of one workspace. There is no way to ask for the ones after that. */
const MOST = 200
/** The first time, Orca goes through the files of every agent, which may take long: Claude's sessions are not to wait for that. */
const PATIENCE = 3_000
/** What the agents are at has mostly come by the time that Orca has listed their sessions; if not, it is waited for this long and no longer: it can follow. */
const PATIENCE_FOR_STATES = 300
/** For older ones somebody waits, and a list that left some out would never say so. Orca itself gives the panel up after 30 s. */
const LONG_PATIENCE = 20_000
/** Orca reads many files for each workspace, and what was not used for long does not change. */
const KEPT = 10 * 60_000
/** `blocked` and `waiting` both mean that the agent needs a person; which of the two it is depends on the agent. */
const STATES = { working: 'working', blocked: 'waiting', waiting: 'waiting', done: 'idle' } as const

/** `workspaceId`: where Orca can open it; null when its folder is in none of its workspaces, and then nobody says the project either. */
export type OrcaSession = Pick<ListedSession, 'id' | 'agent' | 'title' | 'project' | 'branch' | 'state' | 'updatedAt' | 'messages' | 'workspaceId' | 'inChat'>
/** Where a session is open in Orca; `terminalId` is null when Orca names no terminal, as for a session in one of its chats. */
export type Place = { workspaceId: string; terminalId: string | null }
type Listed = HostResult<'agent.listSessions'>['sessions'][number]
type Workspace = HostResult<'workspace.list'>['workspaces'][number]
type Agents = HostResult<'agents.list'>['agents']
/** One whose agent needs a person now. `id`: as its agent calls it. `title`: '' where Orca has none. `place`: the computer that its workspace is on, see `placeOf`. */
export type Waiting = { agent: Agent; id: string; title: string; since: number; place: string; workspaceId: string | null; terminalId: string | null }
/** By session, where it is open, and what its agent is at. */
type Open = Map<string, Place & { state: SessionState }>
/** By workspace. */
type Projects = Map<string | null, { project: string }>
/** There are only `sessions` when Orca has listed them. */
export type Found = { orca: OrcaList; sessions: OrcaSession[] }

export const ELSEWHERE: Found = { orca: { kind: 'elsewhere' }, sessions: [] }

export class OrcaSessions {
  readonly #orca: OrcaWorkerApi
  readonly #tell: () => void
  readonly #patience: number
  readonly #longPatience: number
  /** What came of asking last, for the sessions and for what they are at: each stands while Orca is slow to say something newer. */
  #listed: { orca: OrcaList; sessions: Listed[]; projects: Projects } = { orca: { kind: 'reading' }, sessions: [], projects: new Map() }
  #states: Open = new Map()
  /** What it gave for each of its workspaces, which reaches further back, and when it was asked for that. */
  #ofWorkspaces: { at: number; sessions: Promise<OrcaSession[]> } | null = null
  /** Which session each pane had, and what that was at, when Orca told of it last: it does with every step that an agent takes, and does not say of which kind that is. */
  readonly #heard = new Map<string, string>()

  /** `tell` is called when there is something new to list: an agent is at something else, or what Orca said after it was waited for is not what was given out meanwhile. */
  constructor(orca: OrcaWorkerApi, tell: () => void, patience = PATIENCE, longPatience = LONG_PATIENCE) {
    this.#orca = orca
    this.#tell = tell
    this.#patience = patience
    this.#longPatience = longPatience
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
    const { orca, sessions, projects } = this.#listed
    return { orca, sessions: sessions.map((session) => fromOrca(session, projects, this.#states)) }
  }

  /**
   * All that Orca can tell of, in no order: besides the newest of all, the newest of each workspace on this computer. One
   * can be there twice, also as it was before it was used again. The moments that they were used at are each their own, as
   * a list goes on by them.
   */
  async older(): Promise<OrcaSession[]> {
    if (!this.#ofWorkspaces || Date.now() - this.#ofWorkspaces.at > KEPT) this.#ofWorkspaces = { at: Date.now(), sessions: this.#askForEach() }
    const inTime = await Promise.race([this.#ofWorkspaces.sessions, wait(this.#longPatience)])
    if (!inTime) throw new Error('Orca 还在找其他 AI 工具更早的会话，过一会儿再试一次')
    return [...inTime, ...this.#found().sessions].map((session) => ({ ...session, updatedAt: momentOf(session.updatedAt, sourceIdOf(session.agent, session.id)) }))
  }

  /** Where a session is open now; null when it is closed, or Orca does not say. */
  async whereIs({ agent, sessionId }: InOrca): Promise<Place | null> {
    return placeIn(await this.#open(), agent, sessionId) ?? null
  }

  /**
   * The sessions of all agents but Claude that are open in Orca now, by the names they have on the server. `isInChat`: in
   * one of its chats, and not in a terminal.
   */
  async openOnes(): Promise<{ id: string; state: SessionState; isInChat: boolean }[]> {
    return [...await this.#open()].flatMap(([name, { state, terminalId }]) => {
      const [kind, ...id] = name.split(' ')
      if (isClaude(agentOf(kind)) || kind === 'null') return []
      return kindsOf(kind).map((one) => ({ id: sourceIdOf(agentOf(one), id.join(' ')), state, isInChat: terminalId === null }))
    })
  }

  /** What the server calls a session that is open in Orca now, by what its agent calls it: of whichever agents it may be one. */
  async sourceIdsOf(sessionId: string): Promise<string[]> {
    return [...(await this.#open()).keys()].flatMap((name) => {
      const [kind, ...id] = name.split(' ')
      return id.join(' ') === sessionId && kind !== 'null' ? kindsOf(kind).map((one) => sourceIdOf(agentOf(one), sessionId)) : []
    })
  }

  /**
   * Those of all agents that wait for a person, in the workspaces of every computer that this Orca reaches. Fails when Orca
   * does not even say which those are: that none waits would not be true. `unsaid`: the workspaces of which it did not say it.
   */
  async waiting(): Promise<{ waiting: Waiting[]; unsaid: string[] }> {
    const { workspaces } = await this.#orca.host.call('workspace.list', { includeStatus: true })
    const unsaid: string[] = []
    const agents = await this.#agentsOf(workspaces, (error, { id }) => {
      unsaid.push(id)
      return this.#unsaid(error)
    })
    const waiting = agents.flatMap(({ agent, sessionId, title, state, stateStartedAt, terminalId, workspace }) => (
      agent && sessionId && STATES[state] === 'waiting' ? [{ agent: agentOf(agent), id: sessionId, title: title ?? '', since: stateStartedAt, place: placeOf(workspace), workspaceId: workspace.id, terminalId }] : []
    ))
    return { waiting, unsaid }
  }

  /** Whether a session still waits for its owner in this terminal. Fails when Orca does not say: another one can be in it by now. */
  async waitsIn({ workspaceId, terminalId }: Place, { agent, sessionId }: Pick<InOrca, 'agent' | 'sessionId'>): Promise<boolean> {
    const { agents } = await this.#orca.host.call('agents.list', { workspaceId })
    return agents.some((one) => one.terminalId === terminalId && Boolean(one.sessionId) && nameOf(one.agent, one.sessionId!) === nameOf(agent, sessionId) && STATES[one.state] === 'waiting')
  }

  /** The workspaces on the computer that this Orca runs on, WSL apart; undefined when it does not say. */
  async workspacesHere(): Promise<Told[] | undefined> {
    const { workspaces } = await this.#orca.host.call('workspace.list').catch(() => ({ workspaces: null }))
    return workspaces?.filter((one) => placeOf(one) === 'local').map((one) => ({ name: one.name, project: projectOf(one), branch: one.branch ?? '', folder: folderOf(one) }))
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
      const [{ sessions, truncated }, projects] = await Promise.all([this.#orca.host.call('agent.listSessions', { limit: MOST }), this.#projects()])
      this.#listed = { orca: { kind: 'listed', more: truncated }, sessions, projects }
    } catch (error) {
      this.#orca.log(`Orca 没有列出会话：${(error as Error).message}`)
      this.#listed = { orca: whyNot(error as Error), sessions: [], projects: new Map() }
    }
  }

  /** What project each workspace is of. When Orca does not say, its sessions are listed without one. */
  #projects(): Promise<Projects> {
    return this.#orca.host.call('workspace.list').then(({ workspaces }) => new Map(workspaces.map((one) => [one.id, { project: projectOf(one) }])), () => new Map())
  }

  /** One workspace that Orca says nothing of does not hide what is in the others. */
  async #askForEach(): Promise<OrcaSession[]> {
    const { host } = this.#orca
    const unsaid = (error: Error) => {
      this.#orca.log(`Orca 没有列出工作区里更早的会话：${error.message}`)
      return []
    }
    const [workspaces, open, projects] = await Promise.all([host.call('workspace.list').then((answer) => answer.workspaces, unsaid), this.#open(), this.#projects()])
    const found = await Promise.all(workspaces.filter(isHere).map(({ id }) => host.call('agent.listSessions', { workspaceId: id, limit: MOST }).then(({ sessions }) => sessions, unsaid)))
    return found.flat().map((session) => fromOrca(session, projects, open))
  }

  /**
   * The sessions that are open in this computer's workspaces, and what they are at. Orca is asked about each workspace in
   * which something is open. When it does not say, the list is there all the same.
   */
  async #open(): Promise<Open> {
    const agents = await this.#agentsIn(isHere)
    return new Map(agents.flatMap(({ agent, sessionId, terminalId, state, workspace }) => (sessionId ? [[nameOf(agent, sessionId), { workspaceId: workspace.id, terminalId, state: STATES[state] }] as const] : [])))
  }

  /** What Orca tells of the agents in each of these workspaces in which something is open; what it does not say of one does not hide the others. */
  async #agentsIn(isWanted: (workspace: Workspace) => boolean): Promise<(Agents[number] & { workspace: Workspace })[]> {
    const workspaces = await this.#orca.host.call('workspace.list', { includeStatus: true }).then((answer) => answer.workspaces, this.#unsaid)
    return this.#agentsOf(workspaces.filter(isWanted))
  }

  readonly #unsaid = (error: Error): [] => {
    this.#orca.log(`Orca 没有说会话正在做什么：${error.message}`)
    return []
  }

  async #agentsOf(workspaces: Workspace[], unsaid: (error: Error, workspace: Workspace) => [] = this.#unsaid): Promise<(Agents[number] & { workspace: Workspace })[]> {
    const open = workspaces.filter(({ status }) => status && status.state !== 'inactive')
    const agents = await Promise.all(open.map(async (workspace) => {
      const inIt = await this.#orca.host.call('agents.list', { workspaceId: workspace.id }).then((answer) => answer.agents, (error: Error) => unsaid(error, workspace))
      return inIt.map((one) => ({ ...one, workspace }))
    }))
    return agents.flat()
  }
}

/** Of which version of OpenCode a session is, is not known here (`nameOf`). */
const kindsOf = (kind: string): string[] => (kind === 'opencode' ? ['opencode', 'opencode2'] : [kind])

const isHere = ({ hostId }: { hostId: string | null }) => (hostId ?? 'local') === 'local'

/** Does not keep the worker alive. */
const wait = (ms: number) => sleep(ms, undefined, { ref: false })

function fromOrca({ sessionId, agent, title, branch, updatedAt, messageCount, running, workspaceId }: Listed, projects: Projects, open: Open): OrcaSession {
  const [of, place] = [agentOf(agent), placeIn(open, agent, sessionId)]
  return {
    id: sessionId, agent: of, title, ...projects.get(workspaceId), ...(branch && { branch }), updatedAt, messages: messageCount, workspaceId,
    // Orca's list does not say of a session in WSL that it runs; what its agent is at is known all the same. One that does
    // not run in Orca can be open in any other terminal: of Claude's, the plugin's own program knows that.
    state: place?.state ?? (running ? 'idle' : isClaude(of) ? 'closed' : 'unknown'), ...(place && { inChat: place.terminalId === null })
  }
}

/** One that Orca names no agent for may be this one: it is not to be started a second time. */
const placeIn = (open: Open, agent: string, sessionId: string) => open.get(nameOf(agent, sessionId)) ?? open.get(nameOf(null, sessionId))

function whyNot({ code, message }: Error & { code?: string }): OrcaList {
  if (code === 'unknown_method') return { kind: 'old' }
  if (code === 'capability_denied' || code === 'consent_required') return { kind: 'not_allowed' }
  return { kind: 'failed', why: message }
}
