/**
 * The chats that Orca has of its own, in which a session goes on as it does in a terminal: which of them has it, how a
 * past session comes to be in one, and how that comes to the front. Orca's window does the same for whoever presses a past
 * session there (ai-vault-session-resume-in-chat-launch.ts in its source), and so does this, with the requests that the
 * window sends. No list of agents or versions stands here: Orca is asked, and says no where it has no way.
 */
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { askOrca, OrcaCommandError, worktreeOf } from './orca-command'
import { askRuntime } from './orca-runtime'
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

/** What Orca gives as the reason for a no; only the few that something else is done about are read. */
type Refusal = { code?: string; message?: string; details?: { reason?: string; otherFolder?: boolean; owner?: { sessionId?: string; workspaceId?: string } } }
type Created = { ok: true } | { ok: false; refusal?: Refusal }
type Revealed = { ok: true; workspaceId: string } | { ok: false; refusal?: Refusal }

/** What an Orca says of itself that knows how to go on with a past session in a chat. An older one could take the request and begin a chat with nothing in it. */
const GOES_ON = 'agent-session.structured.resume-history.v1'
/** With these nobody can say whether the session is in a chat now: Orca did not answer in time, or does not know itself. */
const MAYBE_OPEN = ['cut_off', 'agent_session_ownership_unknown', 'agent_session_operation_unknown']
/** An agent is started for it, and all that was said is read: a long session takes a while. */
const OPEN_LIMIT = 40_000
const LIMIT = 10_000
/** What Orca's window needs to take in what is new, mostly less. */
const A_MOMENT = 300

/** What this asks: Orca's command where that has a word for it, and else the runtime behind it. Tests have their own. */
export const ORCA = { askOrca, askRuntime }

export class OrcaChats {
  readonly #orca: typeof ORCA
  readonly #log: (line: string) => void

  constructor(orca: typeof ORCA, log: (line: string) => void) {
    this.#orca = orca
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
    if (!isPlainId(sessionId)) return null
    const show = (id: string) => this.#orca.askOrca<{ kind: string; places: { worktreeId: string; title?: string | null }[] }>('agent', 'show', id)
    const said = await show(sessionId).then(() => null, (error: Error & { code?: string }) => error)
    if (said?.code !== 'agent_provider_id') {
      if (said && said.code !== 'agent_unknown' && said.code !== 'agent_invalid_id') this.#log(`没能问 Orca 会话 ${sessionId} 在不在聊天里：${said.message}`)
      return null
    }
    for (const [address, id] of said.message.matchAll(/orca_session_id:([\w-]+)/g)) {
      const found = await show(address).catch(() => null)
      if (found?.kind !== 'chat') continue
      const [open] = found.places
      return { id, workspaceId: open?.worktreeId ?? null, title: open?.title ?? null }
    }
    return null
  }

  /** Whether `open` would do it, without doing it. @returns why not; null when nothing is known to be in the way */
  async wouldNot(agent: string, sessionId: string, workspaceId: string): Promise<NoChatError | null> {
    try {
      await this.#requireAble()
      const { supported } = await this.#orca.askRuntime<{ supported: boolean }>('agentSession.createSupport', { worktree: worktreeOf(workspaceId), agent, resumeFrom: { providerSessionId: sessionId } }, LIMIT)
      return supported ? null : new NoChatError('cannot')
    } catch (error) {
      return error instanceof NoChatError ? error : this.#whyNot(refusalIn(error as OrcaCommandError), agent, sessionId)
    }
  }

  /**
   * Goes on with a past session in a chat of this workspace, all that was said before in it. Nothing comes to the front by
   * that. If a chat has the session already, that one is the answer. An Orca that was asked and did not answer in time, or
   * that does not know, may have done it: it is looked for, and never asked a second time.
   * @throws NoChatError when it is in no chat, and anything else when it may be in one
   */
  async open(agent: string, sessionId: string, workspaceId: string): Promise<Chat> {
    await this.#requireAble()
    const id = randomUUID()
    const said = await this.#orca.askRuntime<Created>('agentSession.create', creation(id, { worktree: worktreeOf(workspaceId), agent, resumeFrom: { providerSessionId: sessionId } }), OPEN_LIMIT)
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

  /** Puts words into a chat as a person does: Orca starts its agent if it rests, and has them wait while it is at work. */
  async say({ id }: Pick<Chat, 'id'>, words: string): Promise<void> {
    await this.#orca.askOrca('agent', 'send', `orca_session_id:${id}`, '--text', words)
  }

  async #requireAble(): Promise<void> {
    const { capabilities } = await this.#orca.askRuntime<{ capabilities?: string[] }>('status.get', undefined, LIMIT).catch((error: Error) => {
      this.#log(`没能直接问 Orca 会不会把以前的会话开成聊天：${error.message}`)
      throw new NoChatError('trouble', '插件没能和 Orca 说上话')
    })
    if (!capabilities?.includes(GOES_ON)) throw new NoChatError('trouble', '这个版本的 Orca 还不会把以前的会话开成聊天')
  }

  #whyNot({ code, message, details }: Refusal, agent: string, sessionId: string): NoChatError {
    if (code === 'structured_agent_session_unsupported') return new NoChatError('cannot')
    if (details?.otherFolder) return new NoChatError('folder')
    if (details?.reason === 'conversationHeldElsewhere') return new NoChatError('running')
    this.#log(`Orca 没有把 ${agent} 会话 ${sessionId} 开成聊天：${code} ${details?.reason ?? ''} ${message ?? ''}`)
    return new NoChatError('trouble', details?.reason === 'transcriptNotFound' ? 'Orca 没找到它的记录' : details?.reason === 'transcriptUnreadable' ? 'Orca 读不了它的记录' : 'Orca 没有答应')
  }
}

/** Orca says no in its answer, or as an error that has the same in it. */
const refusalIn = ({ code, message, data }: OrcaCommandError): Refusal => ({ code, message, ...(data as { refusal?: Refusal } | undefined)?.refusal })

/** A request as Orca wants it for what must not be done twice: with a name of its own, and with a mark that says what exactly was asked for (structured-agent-session-mutation.ts in its source). */
function creation(sessionId: string, fields: Record<string, unknown>) {
  const payloadFingerprint = createHash('sha256').update(inOrder({ method: 'agentSession.create', sessionId, fields })).digest('hex')
  return { envelope: { sessionId, clientOperationId: `${Date.now()}-${randomUUID().replaceAll('-', '')}`, expectedRuntimeFence: null, payloadFingerprint }, ...fields }
}

/** JSON with the names of every object in the order of the alphabet, so that both sides count the same mark. */
function inOrder(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(inOrder).join(',')}]`
  return `{${Object.entries(value).toSorted(([one], [other]) => (one < other ? -1 : 1)).map(([name, held]) => `${JSON.stringify(name)}:${inOrder(held)}`).join(',')}}`
}
