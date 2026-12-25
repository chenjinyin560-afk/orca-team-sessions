/** Puts what is handed over into a session: one that is there, wherever it is open or closed, or one that is begun for it. */
import { createHash } from 'node:crypto'
import { requireInChat } from '../../host/live-session.mjs'
import { logged } from '../../host/reports/why.mjs'
import type { OrcaWorkerApi } from 'orca/worker'
import { AgentStarter } from '../agent-starter'
import { isClaude, sourceIdOf } from '../agents'
import type { Computers } from '../computers'
import type { Place, Start } from '../hand-to-session'
import type { OrcaChats } from '../orca-chats'
import { OrcaCommandError } from '../orca-command'
import type { OrcaSessions } from '../orca-sessions'
import { placeOf } from '../places'
import type { SessionOpener } from '../session-opener'
import { mayBeDone, type Team } from '../team'
import { hasArrivedInOwn, sayInOwn } from '../worker/own-words'
import { inWordsFor } from '../worker/work'
import { SessionFinder } from './finder'
import { fileLine, lineFor } from './text'

/** Opening a closed session on another computer for a message takes a while. */
const MESSAGE_TIMEOUT = 110_000

/** `place`: null for one that was just begun in a terminal. `named`: finds the session of what was just begun; null when that is not found in time. */
export type Delivered = { place: Place | null; state: 'sent' | 'unsure'; why?: string; named?: () => Promise<Place | null> }
type Needs = { orca: OrcaWorkerApi; team: Team; computers: Computers; opener: SessionOpener; sessions: OrcaSessions; chats: OrcaChats }

export class Delivery {
  readonly #needs: Needs
  readonly #starter: AgentStarter
  readonly #finder: SessionFinder

  constructor(needs: Needs) {
    this.#needs = needs
    this.#starter = new AgentStarter(needs.orca)
    this.#finder = new SessionFinder(needs)
  }

  /** Whether an agent there can open files of this computer. */
  async isHere(goes: Place | Start): Promise<boolean> {
    if ('chat' in goes) return true
    if ('session' in goes && goes.hostId && goes.hostId !== this.#needs.team.hostId) return false
    const id = 'session' in goes ? goes.session.workspaceId : goes.workspace?.id
    const { workspaces } = await this.#needs.orca.host.call('workspace.list')
    const workspace = workspaces.find((one) => one.id === id)
    return workspace ? placeOf(workspace) === 'local' : true
  }

  /** @param id its name in the box: tried again with the same words, it does not get there twice @param claim see `Hands.hand` @throws when it is surely not in there, with words for this person */
  async into(place: Place, text: string, behind: boolean, id: string, claim: () => Promise<void>): Promise<Delivered> {
    if ('chat' in place) {
      await claim()
      await this.#say(place.chat, text)
      // What was said there is there, whether that works or not.
      if (!behind) await this.show(place).catch((error: Error) => logged(this.#needs.orca.log, error.message, { what: '话送到了，没能切到那个会话', error }))
      return { place, state: 'sent' }
    }
    const { session, hostId } = place
    const { opener, team, computers, chats, sessions } = this.#needs
    const sourceId = sourceIdOf(place.agent, session.sessionId)
    if (hostId && hostId !== team.hostId) return this.#throughServer(place, hostId, sourceId, text, id, claim)
    // Why it could not be opened is said as to a colleague, but it is its owner who reads it here.
    if (behind && hostId) await computers.open(hostId, sourceId).catch((error: Error) => { throw new Error(inWordsFor({ mine: true, owner: '' }, error.message), { cause: error }) })
    else await (hostId ? computers.show(hostId, sourceId) : opener.open(session))
    // The chat that had it before is found as well while it runs in a terminal, and is not the place for words then.
    const isInTerminal = async () => Boolean((await sessions.whereIs(session))?.terminalId)
    const chat = await isInTerminal() ? null : await chats.find(session.sessionId)
    if (chat) {
      await claim()
      // That took a moment, in which its owner can have gone on with another session there. In a terminal it is looked at right before each key.
      await requireInChat(chat.id, async () => (await isInTerminal() ? undefined : (await chats.find(session.sessionId))?.id))
      await this.#say(chat.id, text)
      return { place, state: 'sent' }
    }
    if (!isClaude(place.agent)) throw new Error(`Orca 没有把它开成聊天，话送不进终端里的 ${place.agent.name}，所以没有送。直接到那个终端里说，或者换到一个新的会话`)
    // It goes on in a terminal: Orca has no chat for it, or this person had it opened there. What is typed there goes to
    // whatever is in front, so there is one way in for all words, the one that looks before each key (host/typing.mjs).
    if (team.hostId) await computers.open(team.hostId, sourceId) // waits until Claude, just begun maybe, takes words
    await team.intoOwn(sourceId, await lineFor(text), claim, nameOf(id, hostId, sourceId, text)).catch((error: Error & { code?: string }) => {
      throw error.code === 'unsure' ? Object.assign(new Error(error.message), { isUnsure: true }) : error
    })
    return { place, state: 'sent' }
  }

  /** See `Hands.whatBecame`. A chat that has no session by a name cannot be looked into. @param id its name in the box */
  async whatBecame(place: Place, id: string, { text, at }: { text: string; at: number }): Promise<'in' | 'lost' | null> {
    if ('chat' in place) return null
    const { team, computers } = this.#needs
    const [{ hostId }, sourceId] = [place, sourceIdOf(place.agent, place.session.sessionId)]
    const isFar = Boolean(hostId) && hostId !== team.hostId
    if (!isFar && await team.isInOwn(sourceId, text, at)) return 'in'
    const [messageId, sharedId] = [nameOf(id, hostId, sourceId, text), isFar ? await computers.sharedIdOf(sourceId, hostId!) : null]
    const { hasArrived, lost } = await (sharedId ? team.link.call('POST', `/api/sessions/${sharedId}/messages/arrived`, { messageId, text }) : hasArrivedInOwn(team, { hostId: isFar ? hostId! : null, sourceId }, messageId))
    return hasArrived === true ? 'in' : lost ? 'lost' : null
  }

  async begin(start: Start, title: string, text: string, behind: boolean): Promise<Delivered & { said: string }> {
    const { agent, way, setup, workspace } = start
    const line = async () => (await this.isHere(start) ? fileLine(text) : null)
    const { began, said, chat, terminalId } = await this.#starter.start(workspace!.id, agent, { prompt: text, line }, { way, setup, behind })
    if (began === 'no') throw new Error(`Orca 没有启动 ${agent.name}，原因记在 Orca 左边“插件 → 团队会话”的日志里。换一个 AI 工具，或者过一会儿再点一次`)
    if (began === 'ended') throw new Error(`${agent.name} 一启动就退出了，原因写在刚打开的终端里。弄好以后再点一次`)
    const where = chat ? { chat } : terminalId ? { terminalId, workspaceId: workspace!.id } : null
    const named = async (): Promise<Place | null> => {
      const session = where && await this.#finder.find(where, agent.kind)
      return session && { agent, title, session, hostId: this.#needs.team.hostId }
    }
    return {
      place: chat ? { agent, title, chat } : null, said, ...(where && { named }), state: began === 'yes' ? 'sent' : 'unsure',
      ...(began === 'unsure' && { why: `${agent.name} 开了，但没看到它开始干活，可能没收到。到「${workspace!.name}」里看一眼：没有收到的话再点一次发送` })
    }
  }

  /** Brings it to the front. @throws with words for whoever pressed */
  async show(place: Place): Promise<void> {
    const { opener, computers } = this.#needs
    const shown = 'chat' in place ? opener.showChat(place.chat) : place.hostId ? computers.show(place.hostId, sourceIdOf(place.agent, place.session.sessionId)) : opener.open(place.session)
    await shown.catch((error: Error) => { throw new Error(`没能切到「${place.title}」：${error.message}`, { cause: error }) })
  }

  async #say(id: string, text: string): Promise<void> {
    await this.#needs.chats.say({ id }, text).catch((error: Error) => {
      if (error instanceof OrcaCommandError && error.code === 'cut_off') throw Object.assign(new Error('Orca 没有及时回答，这句话可能已经在聊天里了。先看一眼，没有的话再点一次'), { isUnsure: true })
      throw new Error(`Orca 没有收下这句话：${error.message}`)
    })
  }

  /** It is on another computer of this person's: what goes there goes through the team server. Of a session that nobody shared it passes the words on, and keeps none of them. */
  async #throughServer(place: Place, hostId: string, sourceId: string, text: string, id: string, claim: () => Promise<void>): Promise<Delivered> {
    const { team, computers } = this.#needs
    const sharedId = await computers.sharedIdOf(sourceId, hostId)
    const messageId = nameOf(id, hostId, sourceId, text)
    await claim()
    const words = { text, messageId }
    const said = sharedId ? team.link.call('POST', `/api/sessions/${sharedId}/messages`, words, { timeout: MESSAGE_TIMEOUT }) : sayInOwn(team, computers, { hostId, sourceId }, words, { timeout: MESSAGE_TIMEOUT })
    await said.catch((error: Error) => { throw Object.assign(error, { isUnsure: mayBeDone(error) }) })
    return { place, state: 'sent' }
  }
}

/** By which the computer of a session knows it when it comes again. The same words into another session are another message: whoever had the first would be taken for having these. */
const nameOf = (id: string, hostId: string | null | undefined, sourceId: string, text: string): string => (
  `hand ${id} ${createHash('sha256').update(JSON.stringify([hostId ?? null, sourceId, text])).digest('hex').slice(0, 16)}`
)
