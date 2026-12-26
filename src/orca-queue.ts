/**
 * The queue that Orca keeps in one of its chats: what was sent while the agent was at work, and waits for its turn. It
 * is read and changed with the requests that Orca's own window sends for 排队的消息 (its source: components/native-chat/queue
 * and structured-agent-session-queued-methods.ts), so what is done here is seen there, and the other way round. Every
 * request that changes something has a name of its own: asked again under that, Orca answers what came of it the first time.
 */
import type { askRuntime } from './orca-runtime'
import type { OrcaCommandError } from './orca-command'
import { changeOf, markOfWords, type Body } from './orca-changes'

/** One message as Orca tells of it, in its order. */
export type OrcaCard = { messageId: string; position: number; body: Body; state: 'waiting' | 'returned'; paused?: true; steers?: true; queuePaused?: boolean; returnedRejection?: Rejection | null }
/** Why Orca could not start the agent, or give it a message: `kind` is its own name for that (agent-session-failure.ts in its source). */
type Rejection = { kind?: string }
/** A message that Orca has handed on, or is about to, as it starts the agent for it first. */
type Handed = { clientMessageId: string; queuedMessageId?: string; dispatchState: 'pending' | 'accepted' | 'rejected' | 'unknown'; handedOverAt?: number; rejection?: Rejection }
export type Pause = 'stopped' | 'failed' | 'restarted'
/**
 * `has`: the agent's own name for the session that this chat has now, which is another one after /clear; null where Orca does not
 * say. `stopped`: the turn that somebody stopped, if none has begun since; Orca tells of a pause only while something waits.
 */
export type OrcaQueueNow = { cards: OrcaCard[]; paused: Pause | null; fence: number | null; has: string | null; stopped: string | null }

/**
 * Why Orca did not do it. `gone`: the message is in the session. `removed`: it is not in the queue any more, and did not
 * go in. `stale`: the one it was to stand beside is not there. `changed`: its words are not those that were seen.
 * `waiting`: the agent waits for its owner. `outside`: the session is open outside Orca. `elsewhere`: the chat goes on with
 * another session by now, or nobody can say whether it does. `cleaned`: something else stands in it for a folder of that computer. `other_words`: it
 * says something else than what somebody wanted to have go in. `failed`: something else.
 */
export type NotDone = 'gone' | 'removed' | 'stale' | 'changed' | 'not_editable' | 'waiting' | 'outside' | 'elsewhere' | 'cleaned' | 'other_words' | 'failed'
export class NotDoneError extends Error {
  readonly why: NotDone

  constructor(why: NotDone, message: string = why) {
    super(message)
    this.why = why
  }
}

/** What became of a message that is not in the queue any more. `missing`: Orca does not know it, or has forgotten it. */
export type Fate = 'waits' | 'in' | 'withdrawn' | 'missing'
/** Of a message that Orca has just taken: the agent has it; it waits for its turn; the agent is only being started for it; or that did not work, and why. */
export type Begun = 'in' | 'waits' | 'starting' | { refused: string }

/** An Orca that has the queue at all, that lets its messages be changed, and moved. */
const ABLE = ['agent-session.queued-messages.v2', 'agent-session.queued-message-edit.v1', 'agent-session.queued-message-reorder.v1']
const LIMIT = 10_000
/** Among so many rows at the end of a chat is what was sent just now. */
const RECENT = 6
const NO_REASON = 'unnamed'
/** What Orca calls the reason why a message came back; '' for one that did not, or of which it does not say. */
export const whyReturned = ({ state, returnedRejection }: OrcaCard): string => (state === 'returned' && returnedRejection?.kind) || ''
/** No words have this mark: a change that goes by it changes nothing, and is told what became of the message. */
const NO_WORDS = '0'.repeat(64)
/** What Orca itself or a bot of its puts there waits out of sight in its own window, too, as long as nothing holds it. */
const ORCAS_OWN = ['bot-created', 'card-answer', 'took-over', 'automation-run']

type Turn = { state?: string; outcome?: string; steered?: boolean }
type Page = { submissions?: Handed[]; queuedMessages?: OrcaCard[] | null; queuePause?: { reason: Pause } | null; fence?: number; latestTurn?: { itemId: string; turn: Turn } | null }
type Answered<T> = { ok: true; value: T } | { ok: false; refusal?: { code?: string; message?: string } }
type Gone = { disposition?: 'dispatched' | 'withdrawn' | 'missing' }

const FATES = { dispatched: 'in', withdrawn: 'withdrawn', missing: 'missing' } as const
const fateIn = ({ disposition = 'missing' }: Gone): Fate => FATES[disposition] ?? 'missing'
const goneAs = (gone: Gone) => new NotDoneError(gone.disposition === 'dispatched' ? 'gone' : 'removed')

/** `cancellation`: a person stopped it, or closed its chat meanwhile. One that Orca ended itself to take a newer message is none. */
const stoppedIn = ({ latestTurn }: Page): string | null => (latestTurn && latestTurn.turn.state !== 'running' && latestTurn.turn.outcome === 'cancellation' && !latestTurn.turn.steered ? latestTurn.itemId : null)

export class OrcaQueue {
  readonly #ask: typeof askRuntime
  /** What each chat was told to go by last; older versions of Orca want to hear that with every change. */
  readonly #fences = new Map<string, number | null>()

  constructor(ask: typeof askRuntime) {
    this.#ask = ask
  }

  /** Whether this Orca has queues that can be told of and changed. */
  async isThere(): Promise<boolean> {
    const { capabilities = [] } = await this.#ask<{ capabilities?: string[] }>('status.get', undefined, LIMIT)
    return ABLE.every((one) => capabilities.includes(one))
  }

  /** What waits in a chat now. Reading starts no agent, and keeps none running. */
  async read(chatId: string): Promise<OrcaQueueNow> {
    const { page, providerSession } = await this.#ask<{ page: Page; providerSession?: { id: string } }>('agentSession.history', { sessionId: chatId, direction: 'tail', limit: 1 }, LIMIT)
    const fence = page.fence ?? null
    this.#fences.set(chatId, fence)
    const cards = (page.queuedMessages ?? []).toSorted((one, other) => one.position - other.position)
    return { cards: cards.filter(({ state, paused, queuePaused, body }) => state === 'returned' || paused || queuePaused || !ORCAS_OWN.includes(body.origin ?? '')), paused: page.queuePause?.reason ?? null, fence, has: providerSession?.id ?? null, stopped: stoppedIn(page) }
  }

  /** Orca takes a message before the agent of the chat is there, and what comes of starting that stands in the chat alone. */
  async begunWith(chatId: string, messageId: string): Promise<Begun> {
    const { page } = await this.#ask<{ page: Page }>('agentSession.history', { sessionId: chatId, direction: 'tail', limit: RECENT }, LIMIT)
    this.#fences.set(chatId, page.fence ?? null)
    const card = page.queuedMessages?.find((one) => one.messageId === messageId)
    const handed = page.submissions?.findLast((one) => messageId === one.clientMessageId || messageId === one.queuedMessageId)
    if (card?.state === 'returned') return { refused: whyReturned(card) || NO_REASON }
    if (handed?.dispatchState === 'rejected' && !card) return { refused: handed.rejection?.kind ?? NO_REASON }
    if (card) return card.paused || card.queuePaused || page.queuePause || page.latestTurn?.turn.state === 'running' ? 'waits' : 'starting'
    return handed?.dispatchState === 'pending' && !handed.handedOverAt ? 'starting' : 'in'
  }

  /**
   * Has a message go into what the agent is at, before all others. It does not end that.
   * @returns `next`: the agent takes nothing just now, and gets it as soon as it does
   */
  async sendNow(chatId: string, messageId: string): Promise<'in' | 'next'> {
    const said = await this.#change<{ queued?: object }>(chatId, 'agentSession.queuedMessageSend', { messageId })
    return said.queued ? 'next' : 'in'
  }

  /** `before`: null is the end of the queue. */
  async move(chatId: string, messageId: string, where: { beforeMessageId: string | null } | { afterMessageId: string }): Promise<void> {
    const { status } = await this.#change<{ status: 'moved' | 'unchanged' | 'gone' | 'stale' }>(chatId, 'agentSession.queuedMessageMove', { messageId, ...where })
    if (status === 'stale') throw new NotDoneError('stale')
    if (status === 'gone') throw new NotDoneError(await this.fateOf(chatId, messageId) === 'in' ? 'gone' : 'removed')
  }

  async remove(chatId: string, messageId: string): Promise<void> {
    const said = await this.#change<{ deleted: boolean } & Gone>(chatId, 'agentSession.queuedMessageDelete', { messageId })
    if (!said.deleted) throw goneAs(said)
  }

  /** Lets a queue go on that was paused. */
  async resume(chatId: string): Promise<void> {
    await this.#change(chatId, 'agentSession.queuedMessagesResume', {})
  }

  /** While somebody changes a message, neither it goes in nor any behind it: for two minutes, and again so long each time that they say so. */
  async hold(chatId: string, { messageId, body }: OrcaCard, editId: string): Promise<string> {
    const seen = markOfWords(chatId, body)
    const { status } = await this.#ask<{ status: string }>('agentSession.queuedMessageEditHold', { sessionId: chatId, messageId, editId, action: 'acquire', expectedBodyFingerprint: seen }, LIMIT)
    if (status === 'held') return seen
    if (status === 'gone') throw new NotDoneError(await this.fateOf(chatId, messageId) === 'in' ? 'gone' : 'removed')
    throw new NotDoneError(status === 'not-editable' ? 'not_editable' : 'changed')
  }

  /** @returns false when the two minutes were over: it may have gone in, or say something else by now */
  async holdOn(chatId: string, messageId: string, editId: string): Promise<boolean> {
    const { status } = await this.#ask<{ status: string }>('agentSession.queuedMessageEditHold', { sessionId: chatId, messageId, editId, action: 'renew' }, LIMIT)
    return status === 'held'
  }

  async letGo(chatId: string, messageId: string, editId: string): Promise<void> {
    await this.#ask('agentSession.queuedMessageEditHold', { sessionId: chatId, messageId, editId, action: 'release' }, LIMIT)
  }

  /** Gives a message other words, if it still has those that were `seen`. */
  async change(chatId: string, messageId: string, seen: string, text: string): Promise<void> {
    const said = await this.#change<{ status: string } & Gone>(chatId, 'agentSession.queuedMessageUpdate', { messageId, expectedBodyFingerprint: seen, text })
    if (said.status === 'gone') throw goneAs(said)
    if (said.status === 'changed') throw new NotDoneError('changed')
    if (said.status === 'not-editable') throw new NotDoneError('not_editable')
  }

  /** What became of a message, found out by a change that cannot be made. */
  async fateOf(chatId: string, messageId: string): Promise<Fate> {
    const said = await this.#change<{ status: string } & Gone>(chatId, 'agentSession.queuedMessageUpdate', { messageId, expectedBodyFingerprint: NO_WORDS, text: '-' })
    return said.status === 'gone' ? fateIn(said) : 'waits'
  }

  /** Asked a second time when the answer was lost: Orca knows the change by its name, and does not make it twice. */
  async #change<T>(chatId: string, method: string, fields: Record<string, unknown>): Promise<T> {
    const asked = changeOf(method, chatId, fields, this.#fences.get(chatId) ?? null)
    const ask = () => this.#ask<Answered<T>>(method, asked, LIMIT)
    const said = await ask().catch((error: OrcaCommandError) => {
      if (error.code !== 'cut_off') throw error
      return ask()
    })
    if (said.ok) return said.value
    const { code = '', message = '' } = said.refusal ?? {}
    if (/pending request/i.test(message)) throw new NotDoneError('waiting', message)
    if (/already sent/i.test(message)) throw new NotDoneError('gone', message)
    if (/withdrawn|no queued message/i.test(message)) throw new NotDoneError('removed', message)
    throw new NotDoneError('failed', `${method}：${code}`) // its words can have those of the message in them
  }
}
