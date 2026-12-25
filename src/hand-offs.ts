/**
 * Goes on with a session in a new one of any agent that Orca can start. The workspace's computer leaves the conversation
 * there as a file, and Orca starts the agent with a prompt that points to it, as Orca itself hands a session off. The
 * original is left alone.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { promptInALine } from '../host/hand-off-prompt.mjs'
import { AgentStarter, type How } from './agent-starter'
import type { Copied, Target } from './computers'
import type { Copy } from './copies'
import { wayInto } from './places'
import type { Agent, Person, TakenOver } from './protocol'
import { mayBeDone, type Team } from './team'
import { isUnshared } from './unshared'

/**
 * The folder that a program from before is told to write a copy for Claude into, as it does not know `record`. There is
 * no such folder, so it says so and does nothing; no other says that of this one.
 */
const FOR_OLDER = '?record'

/** What a computer left for an agent, where, and what differs in the code there. */
type Left = { prompt: string; file: string; warnings: string[] }
const keyOf = ({ id }: Copied, { workspace }: Target) => `${id} ${workspace.id}`

export class HandOffs {
  readonly #team: Team
  readonly #starter: AgentStarter
  /** What was left for an agent that did not start. `updatedAt`: when something was last said in the session it is of. */
  readonly #unstarted = new Map<string, Left & { updatedAt: number }>()

  constructor(orca: OrcaWorkerApi, team: Team) {
    this.#team = team
    this.#starter = new AgentStarter(orca)
  }

  /**
   * When the agent does not start, or ends at once, what was left for it is there all the same, and the session's owner has heard of it:
   * the next try uses that, for whichever agent, unless something was said in the session since. `begins` is asked right before the agent is started.
   */
  async begin(session: Copied, target: Target, agent: Agent, how: How, begins: () => Promise<void>): Promise<TakenOver> {
    const { workspace } = target
    const key = keyOf(session, target)
    const unstarted = this.#unstarted.get(key)
    const left = unstarted?.updatedAt === session.updatedAt ? unstarted : { updatedAt: session.updatedAt, ...await this.#leave<Left>(session, target) }
    this.#unstarted.set(key, left)
    const { prompt, file, warnings } = left
    await begins()
    const { began, opened, said, chat, terminalId } = await this.#starter.start(workspace.id, agent, { prompt, line: async () => promptInALine(file) }, how)
    if (began !== 'no' && began !== 'ended') this.#unstarted.delete(key)
    // What is given back is kept in Orca's storage until somebody has read it, and it has a colleague's words in it.
    return { warnings, opened, ...(chat ? { place: { chat } } : terminalId && { place: { terminalId, workspaceId: workspace.id } }), ...(said && { said }), handedOff: { agent, began, ...(began !== 'yes' && { prompt }) } }
  }

  /**
   * Has the workspace's computer write the conversation as a session of its agent's own. Where that agent has no folder there, or
   * the program is one from before, it left a record all the same, which the next `begin` uses.
   * @returns null then
   */
  async write(session: Copied, target: Target): Promise<Copy | null> {
    const left = await this.#leave<Left | Copy>(session, target, { asItIs: session.agent.kind })
    if ('sessionId' in left) return left
    this.#unstarted.set(keyOf(session, target), { updatedAt: session.updatedAt, ...left })
    return null
  }

  /** Has the workspace's computer write the conversation into a file there. */
  async #leave<Written>(session: Copied, { workspace, hostId }: Target, how: { asItIs?: string } = {}): Promise<Written> {
    const { id, project, mine, agent } = session
    // Whichever agent it is of, colleagues can have written into it, and what they wrote has their name in front; not into one that is on no server.
    const people = isUnshared(id) ? [] : (await this.#team.link.call('GET', '/api/users')).map(({ name }: Person) => name)
    // `gets`: a program from before lets the agent choose otherwise how much of it to read.
    const record = { folder: workspace.folder, gets: 'full', project, agent: agent.name, people, isMine: mine, isSameFolder: await this.#wasIn(session, hostId, workspace.folder), ...how }
    return this.#team.takeOver(hostId, id, { cwd: FOR_OLDER, record }).catch((error: Error) => {
      if (error.message.includes(FOR_OLDER)) {
        throw new Error('那台电脑上的程序是旧版，还不会给别的 AI 工具留记录。到“设置和成员 → 我的电脑”里点它旁边的“更新”；那里没有“更新”的话，要请管理员先更新团队服务器')
      }
      if (!mayBeDone(error)) throw error
      throw new Error(`${error.message}。AI 工具还没有启动，再点一次就行`)
    })
  }

  /** Whether a session was in this very folder: only one's own can have been, on the computer that it is on. Not known is not so. */
  async #wasIn({ mine, hostId, sourceId }: Copied, there: string, folder: string): Promise<boolean> {
    if (!mine || hostId !== there) return false
    return this.#team.ask(there, 'session.state', { sessionId: sourceId }).then(({ cwd }) => wayInto(folder, cwd) === '', () => false)
  }
}
