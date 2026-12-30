/**
 * A session whose folder is gone goes on in another workspace, with all that was said in it, and stays the session that it was
 * for whoever has something to do with it: with it go those that it is shared with, the group that it answers in, and the
 * iterations that it is told of. Nobody chooses the place: it is another checkout of the same repository. Where Orca has none,
 * words do not get in, as the agent would work on whatever else is in front; its owner can press, and sees where it opens then.
 * That it goes on there stands in the conversation from then on, for everybody who reads it: see host/moved.mjs.
 *
 * The same for one whose folder is there, and whose chat has lost its workspace: Orca knows a workspace by a name of its own,
 * which is another one when the folder is added anew, and lets no second chat go on with a session. It stays in its folder.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { logged } from '../host/reports/why.mjs'
import { sourceOf } from '../host/agents.mjs'
import { folderOf, placeOf } from './places'
import { NoWayInError, type SessionOpener } from './session-opener'
import { NotOpenedError, type Workspace } from './session-starter'
import type { Team } from './team'

type Needs = { orca: Pick<OrcaWorkerApi, 'host' | 'log'>; team: Pick<Team, 'placeLike' | 'moveTo' | 'tell'>; opener: Pick<SessionOpener, 'needsPlace' | 'openBehind'> }
/** `said`: the very words that stand in the conversation. */
type Moved = { goesOnIn: string; said: string; workspace: Workspace }

const CHAT_ANEW = '它原来那个聊天的工作区从 Orca 里去掉过，Orca 打不开那个聊天了。换了一个聊天接着用，以前说的都在'

/** As the line under the title of a session has it, see `wordsOf` in view/logic/own-view.ts. */
const placeIn = ({ project, name }: Workspace) => (project && project !== name ? `${project} · ${name}` : name)

export class MovesOn {
  readonly #needs: Needs
  /** One of these at a time for each session: everybody who writes meanwhile waits for the same. */
  readonly #moving = new Map<string, Promise<Moved>>()

  constructor(needs: Needs) {
    this.#needs = needs
  }

  /** Whether a session of this computer that is closed can go on only somewhere else. */
  isStranded(sourceId: string): Promise<boolean> {
    const { agent, id } = sourceOf(sourceId)
    return this.#needs.opener.needsPlace({ agent: agent.kind, sessionId: id })
  }

  /** The same, and there is no place for it that needs no choice: its owner has to say. */
  async needsOwner(sourceId: string): Promise<boolean> {
    return await this.isStranded(sourceId) && await this.#placeFor(sourceId) === null
  }

  /**
   * For words: it goes on without anything coming to the front. `staysIn`: as for a press.
   * @returns what it is called from now on, and whether a chat has it
   * @throws NoWayInError where Orca has no other workspace of its repository
   */
  async forWords(sourceId: string, staysIn?: string): Promise<{ goesOnIn: string; isInChat: boolean }> {
    const { goesOnIn, workspace } = await this.#move(sourceId, async () => { throw new NoWayInError('gone') }, staysIn)
    const { agent, id } = sourceOf(goesOnIn)
    return { goesOnIn, isInChat: await this.#needs.opener.openBehind(agent.kind, id, async () => ({ workspaceId: workspace.id, isOpen: false }), () => {}) }
  }

  /**
   * Its owner pressed: it is to be opened there, in the workspace in front where there is no other one of its repository. `said`:
   * for where they pressed, as they need not have the conversation before them. `staysIn`: the workspace that its own folder has
   * now, of one whose folder is there.
   */
  async forPress(sourceId: string, staysIn?: string): Promise<{ workspaceId: string; sessionId: string; said: string }> {
    const { goesOnIn, said, workspace } = await this.#move(sourceId, () => this.#inFront(), staysIn)
    return { workspaceId: workspace.id, sessionId: sourceOf(goesOnIn).id, said }
  }

  #move(sourceId: string, otherwise: () => Promise<Workspace>, staysIn?: string): Promise<Moved> {
    const moving = this.#moving.get(sourceId) ?? (staysIn ? this.#moveChat(sourceId, staysIn) : this.#moveNow(sourceId, otherwise)).finally(() => this.#moving.delete(sourceId))
    this.#moving.set(sourceId, moving)
    return moving
  }

  async #moveNow(sourceId: string, otherwise: () => Promise<Workspace>): Promise<Moved> {
    const { orca, team } = this.#needs
    const workspace = await this.#placeFor(sourceId) ?? await otherwise()
    const { goesOnIn, said } = await team.moveTo(sourceId, folderOf(workspace), placeIn(workspace))
    logged(orca.log, `会话 ${sourceId} 的文件夹不在了，接着在 ${folderOf(workspace)} 里用，现在是 ${goesOnIn}`, { what: '会话的文件夹不在了，换了一个文件夹接着用', level: 'info' })
    team.tell({ what: 'agents' })
    return { goesOnIn, said, workspace }
  }

  async #moveChat(sourceId: string, staysIn: string): Promise<Moved> {
    const { orca, team } = this.#needs
    const workspace = (await this.#here()).find(({ id }) => id === staysIn)
    if (!workspace) throw new NotOpenedError('它的工作区刚刚又从 Orca 里去掉了。再点一次')
    const { goesOnIn } = await team.moveTo(sourceId, null, placeIn(workspace))
    logged(orca.log, `会话 ${sourceId} 的聊天没有了工作区，换了一个聊天接着用，现在是 ${goesOnIn}`, { what: '聊天的工作区从 Orca 里去掉了，换了一个聊天接着用', level: 'info' })
    team.tell({ what: 'agents' })
    return { goesOnIn, said: CHAT_ANEW, workspace }
  }

  async #placeFor(sourceId: string): Promise<Workspace | null> {
    const here = await this.#here()
    const folder = await this.#needs.team.placeLike(sourceId, here.map(folderOf))
    return here.find((one) => folderOf(one) === folder) ?? null
  }

  async #inFront(): Promise<Workspace> {
    const [here, inFront] = [await this.#here(), await this.#needs.orca.host.call('workspace.readContext')]
    const workspace = here.find(({ id }) => id === inFront?.workspaceId) ?? here[0]
    if (!workspace) throw new NotOpenedError('Orca 里没有打开这台电脑上的工作区，没有地方开它。先在 Orca 里打开随便一个文件夹，再点一次')
    return workspace
  }

  async #here(): Promise<Workspace[]> {
    const { workspaces } = await this.#needs.orca.host.call('workspace.list', { includeStatus: true })
    return workspaces.filter((one) => placeOf(one) === 'local')
  }
}
