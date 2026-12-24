/**
 * Goes on with a session in a new one of any agent that Orca can start. The workspace's computer leaves the conversation
 * there as a file, and Orca starts the agent with a prompt that points to it, as Orca itself hands a session off. The
 * original is left alone.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { hasEnded } from './agent-ended'
import { CLAUDE } from './agents'
import type { Target } from './computers'
import { wayInto } from './places'
import type { Agent, Person, Session, TakenOver } from './protocol'
import { mayBeDone, type Team } from './team'
import { until } from './until'

/** Orca waits a minute for an agent to be ready for its prompt, and then only notes that it did not get it. */
const BEGIN_LIMIT = 75_000
/** After so long without a sign of the agent it is looked, each time, whether that has ended already. */
const LOOK_AFTER = 10_000
/**
 * The folder that a program from before is told to write a copy for Claude into, as it does not know `record`. There is
 * no such folder, so it says so and does nothing; no other says that of this one.
 */
const FOR_OLDER = '?record'

/** What a computer left for an agent, and what differs in the code there. */
type Left = { prompt: string; warnings: string[] }

export class HandOffs {
  readonly #orca: OrcaWorkerApi
  readonly #team: Team
  /** What was left for an agent that did not start. `updatedAt`: when something was last said in the session it is of. */
  readonly #unstarted = new Map<string, Left & { updatedAt: number }>()

  constructor(orca: OrcaWorkerApi, team: Team) {
    this.#orca = orca
    this.#team = team
  }

  /**
   * When the agent does not start, or ends at once, what was left for it is there all the same, and the session's owner has heard of it:
   * the next try uses that, for whichever agent, unless something was said in the session since.
   */
  async begin(session: Session, target: Target, agent: Agent, gets: 'latest' | 'full'): Promise<TakenOver> {
    const { workspace } = target
    const key = `${session.id} ${workspace.id} ${gets}`
    const unstarted = this.#unstarted.get(key)
    const left = unstarted?.updatedAt === session.updatedAt ? unstarted : { updatedAt: session.updatedAt, ...await this.#leave(session, target, gets) }
    this.#unstarted.set(key, left)
    const { prompt, warnings } = left
    const terminalId = await this.#start(workspace.id, agent, prompt)
    if (!terminalId) return { warnings, handedOff: { agent, began: 'no', prompt } }
    const began = await this.#begins(workspace.id, terminalId)
    if (began !== 'ended') this.#unstarted.delete(key)
    // What is given back is kept in Orca's storage until somebody has read it, and it has a colleague's words in it.
    return { warnings, handedOff: { agent, began, ...(began !== 'yes' && { prompt }) } }
  }

  /** Has the workspace's computer write the conversation into a file there. */
  async #leave(session: Session, { workspace, hostId }: Target, gets: 'latest' | 'full'): Promise<Left> {
    const { id, project, mine } = session
    const people = (await this.#team.link.call('GET', '/api/users')).map(({ name }: Person) => name)
    const record = { folder: workspace.folder, gets, project, agent: CLAUDE.name, people, isMine: mine, isSameFolder: await this.#wasIn(session, hostId, workspace.folder) }
    return this.#team.ask(hostId, 'takeover', { sharedId: id, cwd: FOR_OLDER, record }).catch((error: Error) => {
      if (error.message.includes(FOR_OLDER)) {
        throw new Error('那台电脑上的程序是旧版，还不会给别的 AI 工具留记录。到“设置和成员 → 我的电脑”里点它旁边的“更新”；那里没有“更新”的话，要请管理员先更新团队服务器')
      }
      if (!mayBeDone(error)) throw error
      throw new Error(`${error.message}。AI 工具还没有启动，再点一次就行`)
    })
  }

  /** Whether a session was in this very folder: only one's own can have been, on the computer that it is on. Not known is not so. */
  async #wasIn({ mine, hostId, sourceId }: Session, there: string, folder: string): Promise<boolean> {
    if (!mine || hostId !== there) return false
    return this.#team.ask(there, 'session.state', { sessionId: sourceId }).then(({ cwd }) => wayInto(folder, cwd) === '', () => false)
  }

  /** Its terminal, in front; null when Orca did not start it. A terminal that did not come to the front runs all the same. */
  async #start(workspaceId: string, agent: Agent, prompt: string): Promise<string | null> {
    const started = await this.#orca.host.call('agent.launch', { workspaceId, agent: agent.kind, prompt }).catch((error: Error) => {
      this.#orca.log(`Orca 没有启动 ${agent.kind}：${error.message}`)
      return null
    })
    if (!started) return null
    await this.#orca.host.call('terminal.focus', { terminalId: started.terminalId }).catch((error: Error) => this.#orca.log(`没能转到 ${agent.kind} 的终端：${error.message}`))
    return started.terminalId
  }

  /**
   * Whether the agent is seen to work, which it does once it has its prompt. Orca tells a plugin nothing else of that: it
   * notes a prompt that did not arrive in the plugin's log alone. An agent that does not say what it is at is never seen.
   * One that ended is told from one that waits: into the shell that is left nobody must paste the prompt.
   */
  async #begins(workspaceId: string, terminalId: string): Promise<'yes' | 'unsure' | 'ended'> {
    const isWorking = async () => (await this.#orca.host.call('agents.list', { workspaceId })).agents.some((one) => one.terminalId === terminalId && one.state === 'working')
    try {
      for (const end = Date.now() + BEGIN_LIMIT; Date.now() < end;) {
        if (await until(LOOK_AFTER, isWorking)) return 'yes'
        if (await this.#hasEnded(terminalId)) return 'ended'
      }
    } catch (error) {
      this.#orca.log(`没能问到那个 AI 工具在不在干活：${(error as Error).message}`)
    }
    return 'unsure'
  }

  /** Where the terminal cannot be read, it is not known to have ended. */
  #hasEnded(terminalId: string): Promise<boolean> {
    return hasEnded(terminalId).catch((error: Error) => {
      this.#orca.log(`没能看那个终端里还有没有 AI 工具：${error.message}`)
      return false
    })
  }
}
