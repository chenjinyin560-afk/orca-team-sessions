/**
 * The chats that Orca has of its own, in which a session goes on as it does in a terminal: which of them has it, how a
 * past session comes to be in one, and how that comes to the front. Orca's window does the same for whoever presses a past
 * session there (ai-vault-session-resume-in-chat-launch.ts in its source), and so does this, with the requests that the
 * window sends. No list of agents or versions stands here: Orca is asked, and says no where it has no way.
 */
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { logged, wentWrong } from '../host/reports/why.mjs'
import { changeOf } from './orca-changes'
import { askOrca, OrcaCommandError, worktreeOf } from './orca-command'
import { OrcaQueue } from './orca-queue'
import { askRuntime } from './orca-runtime'
import type { Setup } from './protocol'
import { isPlainId } from './session-line'

/** A chat of Orca's: what Orca calls it, the workspace in which it is open, null once its tab is closed, and what the tab is called. */
export type Chat = { id: string; workspaceId: string | null; title: string | null }

/**
 * `cannot`: Orca has no chats for this agent, or none where the workspace is. `folder`: the agent goes on only in the
 * folder that the session is about, and the workspace is not that one, nor around it. `running`: a terminal of Orca's has
 * the session, as Orca sees it. `trouble`: anything else, in words that stand after 因为.
 */
export type WhyNoChat = 'cannot' | 'folder' | 'running' | 'trouble'

/** The session is in no chat, and nothing was begun: it may go on somewhere else. */
export class NoChatError extends Error {
  readonly why: WhyNoChat

  constructor(why: WhyNoChat, message = '') {
    super(message)
    this.why = why
  }
}

/** Orca took the words, and could not start the agent of the chat, or give them to it: they are not in the session, and wait nowhere. */
export class NotStartedError extends Error {
  /** Orca's own name for why. */
  readonly refused: string

  constructor(refused: string) {
    super(`Orca did not get the words to the agent: ${refused}`)
    this.refused = refused
  }
}

/** What Orca gives as the reason for a no; only the few that something else is done about are read. */
type Refusal = { code?: string; message?: string; details?: { reason?: string; otherFolder?: boolean; owner?: { sessionId?: string; workspaceId?: string } } }
type Created = { ok: true } | { ok: false; refusal?: Refusal }
/** Of words that a chat took: under which name, in which chat; an older Orca does not say. */
type Taken = { receipt?: { chat?: { sessionId: string; operationId: string } } } | null
type Revealed = { ok: true; workspaceId: string } | { ok: false; refusal?: Refusal }

/** What an Orca says of itself that knows how to go on with a past session in a chat. An older one could take the request and begin a chat with nothing in it. */
const GOES_ON = 'agent-session.structured.resume-history.v1'
/** With these nobody can say whether the session is in a chat now: Orca did not answer in time, or does not know itself. */
const MAYBE_OPEN = ['cut_off', 'agent_session_ownership_unknown', 'agent_session_operation_unknown']
/** An agent is started for it, and all that was said is read: a long session takes a while. */
const OPEN_LIMIT = 40_000
/** What Orca answers of an agent that it does not have like that: these codes are its own. */
const SAID = /^agent_/
const LIMIT = 10_000
/** So often, and for so long at most, it is looked whether the agent has words that a chat took: mostly it is there at once, or cannot be started, which Orca knows within a second. */
const [LOOK_EVERY, START_LIMIT] = [250, 20_000]
/** What Orca's window needs to take in what is new, mostly less. */
const A_MOMENT = 300

/** What this asks: Orca's command where that has a word for it, and else the runtime behind it. Tests have their own. */
export const ORCA = { askOrca, askRuntime }

/** What Orca calls it that it cannot start the agent of a chat for want of its place: the folder is gone, or the workspace was taken out of Orca. */
const PLACE_GONE = 'launchFolderMissing'
/** The chats that said so when somebody wrote into them last, by Orca's names for them, whichever part of the worker that was. */
const lost = new Set<string>()

export class OrcaChats {
  readonly #orca: typeof ORCA
  readonly #queue: OrcaQueue
  readonly #log: (line: string) => void

  constructor(orca: typeof ORCA, log: (line: string) => void) {
    this.#orca = orca
    this.#queue = new OrcaQueue(orca.askRuntime)
    this.#log = log
  }

  /**
   * Which chat of Orca's has a session, or ever had it: Orca opens none of those in a terminal. It tells a plugin of that
   * neither beforehand nor when it refuses, and does not refuse at all while the chat is open in that very workspace: two
   * would write into one session then. Its command tells: it does not take the agent's name for a session, and says which
   * one of its own to use instead.
   * @returns null when no chat has it, or that could not be found out
   */
  async find(sessionId: string): Promise<Chat | null> {
    return this.which(sessionId).catch((error: Error) => {
      wentWrong(this.#log, `没能问 Orca 会话 ${sessionId} 在不在聊天里`, error)
      return null
    })
  }

  /** The same for whoever has to know the difference. @returns null when no chat has it @throws when that could not be found out */
  async which(sessionId: string): Promise<Chat | null> {
    if (!isPlainId(sessionId)) return null
    const show = (id: string) => this.#look<{ kind: string; places: { worktreeId: string; title?: string | null }[] }>('show', id)
    const said = await show(sessionId).then(() => null, (error: Error & { code?: string }) => error)
    const unlessNone = (error: Error & { code?: string }) => {
      if (error.code !== 'agent_unknown' && error.code !== 'agent_invalid_id') throw error
      return null
    }
    if (said?.code !== 'agent_provider_id') return said && unlessNone(said)
    for (const [address, id] of said.message.matchAll(/orca_session_id:([\w-]+)/g)) {
      const found = await show(address).catch(unlessNone)
      if (found?.kind !== 'chat') continue
      const [open] = found.places
      return { id, workspaceId: open?.worktreeId ?? null, title: open?.title ?? null }
    }
    return null
  }

  /**
   * Asks Orca itself, as its command does, and not by that: each command is a program of its own that takes most of a second to start, and for one message into
   * a chat this is asked four times. Where Orca is not reached like that, or says nothing that is an answer to this, its command has the last word.
   */
  #look<T>(what: 'show' | 'read', id: string): Promise<T> {
    return this.#orca.askRuntime<T>(`agent.${what}`, { id }, LIMIT).catch((error: OrcaCommandError) => {
      if (SAID.test(error.code)) throw error
      return this.#orca.askOrca<T>('agent', what, id)
    })
  }

  /** Whether nothing is in a chat any more, as after all of it was taken back. Never where Orca leaves something out, or does not say. */
  async isEmpty({ id }: Pick<Chat, 'id'>): Promise<boolean> {
    return this.#look<{ entries?: unknown[]; limited?: boolean }>('read', `orca_session_id:${id}`).then(({ entries, limited }) => entries?.length === 0 && limited === false, (error: Error) => {
      wentWrong(this.#log, '没能问 Orca 聊天里还有没有内容', error)
      return false
    })
  }

  /** Whether Orca has a chat for this agent in a workspace, to begin anew in; also where Orca cannot be asked, as it is tried then. */
  async has(agent: string, workspaceId: string): Promise<boolean> {
    return this.#orca.askRuntime<{ supported: boolean }>('agentSession.createSupport', { worktree: worktreeOf(workspaceId), agent }, LIMIT).then(({ supported }) => supported, (error: Error) => {
      wentWrong(this.#log, `没能问 Orca 有没有 ${agent} 的聊天`, error)
      return true
    })
  }

  /**
   * Goes on with a past session in a chat of this workspace, all that was said before in it. Nothing comes to the front by
   * that. If a chat has the session already, that one is the answer. An Orca that was asked and did not answer in time, or
   * that does not know, may have done it: it is looked for, and never asked a second time.
   * @throws NoChatError when it is in no chat, and anything else when it may be in one
   */
  async open(agent: string, sessionId: string, workspaceId: string, { model, effort }: Setup = {}): Promise<Chat> {
    await this.#requireAble()
    const id = randomUUID()
    const options = model && { options: { model: model.id, ...(effort && { effort: effort.id }) } }
    const said = await this.#orca.askRuntime<Created>('agentSession.create', changeOf('agentSession.create', id, { worktree: worktreeOf(workspaceId), agent, resumeFrom: { providerSessionId: sessionId }, ...options }, null), OPEN_LIMIT)
      .catch((error: OrcaCommandError) => error)
    if ('ok' in said && said.ok) return { id, workspaceId, title: null }
    const refusal = 'ok' in said ? said.refusal ?? {} : refusalIn(said)
    const { owner } = refusal.details ?? {}
    const has = owner?.sessionId ? { id: owner.sessionId, workspaceId: owner.workspaceId ?? null, title: null } : await this.find(sessionId)
    if (has) return has
    if (MAYBE_OPEN.includes(refusal.code ?? '')) throw new OrcaCommandError('cut_off', refusal.message ?? refusal.code!)
    throw this.#whyNot(refusal, agent, sessionId)
  }

  /** Has its tab there again, if that was closed. @returns the workspace that it is in */
  async reopen({ id }: Chat): Promise<string> {
    const said = await this.#orca.askRuntime<Revealed>('agentSession.reveal', { sessionId: id }, LIMIT)
    if (!said.ok) throw new Error(`${said.refusal?.code} ${said.refusal?.message}`)
    return said.workspaceId
  }

  /**
   * Of the tabs of its workspace, which Orca's window has to show by now, its own comes to the front. Orca's window does
   * that only once it has the tab, which takes a moment longer when that was opened anew. Of an asking that came too early
   * it says nothing; that a tab is the active one, Orca says also when its window never heard of it.
   */
  async select({ id }: Chat, workspaceId: string): Promise<void> {
    const activate = () => this.#orca.askRuntime('session.tabs.activate', { worktree: worktreeOf(workspaceId), tabId: `agent-session:${id}` }, LIMIT)
    await activate()
    await sleep(A_MOMENT)
    await activate()
  }

  /**
   * Puts words into a chat as a person does: Orca starts its agent if it rests, and has them wait while it is at work.
   * @throws NotStartedError when that agent cannot be started, as where its folder is gone; the words are taken back then, as
   *   nobody would see them there
   */
  async say({ id }: Pick<Chat, 'id'>, words: string): Promise<Taken> {
    lost.delete(id)
    const said = await this.#orca.askOrca<Taken>('agent', 'send', `orca_session_id:${id}`, '--text', words)
    const { sessionId, operationId } = said?.receipt?.chat ?? {}
    if (sessionId && operationId) await this.#requireBegun(sessionId, operationId).catch((error: Error) => {
      if (error instanceof NotStartedError && error.refused === PLACE_GONE) lost.add(id)
      throw error
    })
    return said
  }

  /**
   * A page that the agent of a chat has put into it, by its bare name (`::orca-visual`), as Orca's own window asks for it. Orca reads nothing but
   * what is in the folder of that chat, and says by a name of its own why it has none.
   */
  visual({ id }: Pick<Chat, 'id'>, about: { file: string; knownRevision?: string }): Promise<object> {
    return this.#orca.askRuntime('agentSession.readVisual', { sessionId: id, ...about }, LIMIT)
  }

  /** A picture that such a page names. Without `sharedCopy` Orca would read any picture of this computer for it, which is right for its owner alone. */
  visualImage({ id }: Pick<Chat, 'id'>, about: { src: string; knownRevision?: string; offset?: number; maxBytes?: number }): Promise<{ ok: boolean; base64?: string }> {
    return this.#orca.askRuntime('agentSession.readVisualImage', { sessionId: id, ...about, sharedCopy: true }, LIMIT)
  }

  /** Whether the last words that were for this chat did not get in for want of its place. */
  isLost({ id }: Pick<Chat, 'id'>): boolean {
    return lost.has(id)
  }

  /** Orca answers as soon as it has the words, and starts the agent only then. Where it cannot be asked how that goes, or that takes long, its first answer counts. */
  async #requireBegun(chatId: string, messageId: string): Promise<void> {
    for (const end = Date.now() + START_LIMIT; Date.now() < end; await sleep(LOOK_EVERY)) {
      const begun = await this.#queue.begunWith(chatId, messageId).catch((error: Error) => {
        wentWrong(this.#log, '没能问 Orca 话送到了没有', error)
        return 'in' as const
      })
      if (begun === 'starting') continue
      if (typeof begun === 'string') return
      await this.#queue.remove(chatId, messageId).catch((error: Error) => wentWrong(this.#log, '没送进去的那条还留在 Orca 的聊天里', error))
      throw new NotStartedError(begun.refused)
    }
  }

  async #requireAble(): Promise<void> {
    const { capabilities } = await this.#orca.askRuntime<{ capabilities?: string[] }>('status.get', undefined, LIMIT).catch((error: Error) => {
      wentWrong(this.#log, '没能直接问 Orca 会不会把以前的会话开成聊天', error)
      throw new NoChatError('trouble', '插件没能和 Orca 说上话')
    })
    if (!capabilities?.includes(GOES_ON)) throw new NoChatError('trouble', '这个版本的 Orca 还不会把以前的会话开成聊天')
  }

  #whyNot({ code, message, details }: Refusal, agent: string, sessionId: string): NoChatError {
    if (code === 'structured_agent_session_unsupported') return new NoChatError('cannot')
    if (details?.otherFolder) return new NoChatError('folder')
    if (details?.reason === 'conversationHeldElsewhere') return new NoChatError('running')
    logged(this.#log, `Orca 没有把 ${agent} 会话 ${sessionId} 开成聊天：${code} ${details?.reason ?? ''} ${message ?? ''}`, { what: `Orca 没有把 ${agent} 会话 ${sessionId} 开成聊天`, error: { code: [code, details?.reason].filter(Boolean).join(' '), message } })
    return new NoChatError('trouble', details?.reason === 'transcriptNotFound' ? 'Orca 没找到它的记录' : details?.reason === 'transcriptUnreadable' ? 'Orca 读不了它的记录' : 'Orca 没有答应')
  }
}

/** Orca says no in its answer, or as an error that has the same in it. */
const refusalIn = ({ code, message, data }: OrcaCommandError): Refusal => ({ code, message, ...(data as { refusal?: Refusal } | undefined)?.refusal })
