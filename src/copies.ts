/**
 * Goes on with a session as it is: the workspace's computer writes it into the files of its agent, and Orca opens it there. For
 * the agents that the program on a computer can write for, see `goesOnAsItIs`; for any other, see hand-offs.ts.
 */
import type { How } from './agent-starter'
import { isClaude } from './agents'
import type { Begins, Copied, Target } from './computers'
import type { HandOffs } from './hand-offs'
import type { TakenOver } from './protocol'
import type { SessionOpener } from './session-opener'
import { mayBeDone, type Team } from './team'

/** A session as a computer wrote it into its own files, to be continued there; and what differs in the code there. */
export type Copy = { sessionId: string; warnings: string[] }
/** What goes on with a session of an agent's in a terminal, where Orca could not. */
const RESUMES: Record<string, string> = { claude: 'claude --resume', codex: 'codex resume' }

export class Copies {
  readonly #team: Team
  readonly #opener: SessionOpener
  readonly #handOffs: HandOffs
  /** Copies that Orca has not opened, by session and workspace. `updatedAt`: when something was last said in the session they are of. */
  readonly #unopened = new Map<string, Copy & { updatedAt: number }>()

  constructor(team: Team, opener: SessionOpener, handOffs: HandOffs) {
    this.#team = team
    this.#opener = opener
    this.#handOffs = handOffs
  }

  /**
   * The workspace's computer writes the session into its files, then Orca opens it there with its agent, like any other of this
   * person's. When Orca cannot, the copy is there all the same, and the session's owner has heard of it: the next try opens
   * that one, unless something was said in the session since.
   * @returns null where that computer cannot write one of this agent's
   */
  async begin(session: Copied, target: Target, { way, setup }: How, begins: Begins): Promise<TakenOver | null> {
    const { id, updatedAt, agent } = session
    const { workspace, hostId, where } = target
    const key = `${id} ${workspace.id}`
    const unopened = this.#unopened.get(key)
    const copy = unopened?.updatedAt === updatedAt ? unopened : isClaude(agent) ? await this.#forClaude(hostId, id, workspace.folder, where) : await this.#handOffs.write(session, target)
    if (!copy) return null
    this.#unopened.set(key, { ...copy, updatedAt })
    const place = { session: { workspaceId: workspace.id, agent: agent.kind, sessionId: copy.sessionId }, hostId }
    await begins(place)
    const found = await this.#opener.open(place.session, way, setup).catch((error: Error) => {
      throw new Error(`对话已经带到${where}，但 Orca 没能打开它：${error.message}。再点一次会接着打开这一份；也可以在那个工作区的终端里运行 ${RESUMES[agent.kind]} ${copy.sessionId}`, { cause: error })
    })
    if (isClaude(agent) && !found?.isChat && await this.#opener.hasEndedAtOnce(place.session)) {
      throw new Error(`对话已经带到${where}，但终端里的 Claude 刚打开就退出了，原因写在那个终端里。写着没有找到这个会话（No conversation found）的，是 Orca 现在用的那个 Claude 账号读不到它：在 Orca 里把账号换成“系统默认”，再点一次，会接着打开这一份`)
    }
    this.#unopened.delete(key)
    return { warnings: copy.warnings, opened: found?.isChat ? 'chat' : 'terminal', place, ...(found?.said && { said: found.said }) }
  }

  /** Has a computer write a session into its files. Whoever does not hear how that went is told that the copy may be there all the same, and how to find it. */
  async #forClaude(hostId: string, id: string, folder: string, where: string): Promise<Copy> {
    return this.#team.takeOver(hostId, id, { cwd: folder }).catch((error: Error) => {
      if (!mayBeDone(error)) throw error
      throw new Error(`${error.message}。可能已经带过去了，或者过一会儿才好：在${where}的终端里运行 claude --resume，有“接自”开头的会话就是它；没有的话再点一次`, { cause: error })
    })
  }
}
