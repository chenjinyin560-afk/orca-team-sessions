/**
 * For tests: a chat of Orca's with its queue, asked as Orca's runtime is. It does what the real one did when it was
 * tried on Windows (1.4.320), and refuses a request whose mark does not fit what it asks for.
 */
import { createHash } from 'node:crypto'
import type { Body } from './orca-changes'
import type { askRuntime } from './orca-runtime'
import { OrcaCommandError } from './orca-command'
import type { OrcaCard, Pause } from './orca-queue'

type Asked = { envelope: { sessionId: string; clientOperationId: string; payloadFingerprint: string }; messageId: string; beforeMessageId?: string | null; afterMessageId?: string; expectedBodyFingerprint: string; text: string }

const inOrder = (value: unknown): string => (value === null || typeof value !== 'object' ? JSON.stringify(value) : Array.isArray(value) ? `[${value.map(inOrder).join(',')}]`
  : `{${Object.keys(value).sort().map((name) => `${JSON.stringify(name)}:${inOrder((value as Record<string, unknown>)[name])}`).join(',')}}`)
const hash = (value: object) => createHash('sha256').update(inOrder(value)).digest('hex')

export function standInQueue(sessionId = 'chat-1') {
  const done = new Map<string, unknown>()
  let last = 0
  const chat = {
    cards: [] as OrcaCard[],
    /** What became of those that are not in the queue any more. */
    fates: new Map<string, 'dispatched' | 'withdrawn'>(),
    /** What the agent got, in this order. */
    went: [] as string[],
    held: new Map<string, string>(),
    paused: null as Pause | null,
    /** The turn that somebody stopped, as long as none has begun since; and the agent's own name for the session that the chat has now, where Orca tells it. */
    stopped: null as string | null, has: null as string | null,
    /** It waits for its owner; or takes nothing into what it is at. */
    asks: false, takesNothing: false,
    capabilities: ['agent-session.queued-messages.v2', 'agent-session.queued-message-edit.v1', 'agent-session.queued-message-reorder.v1'],
    /** So many answers to changes get lost, after they were made. */
    loses: 0,
    /** By these requests, Orca does nothing now, and says so. */
    fails: new Set<string>(),
    asked: [] as string[],
    put(text: string, more: Partial<Body> = {}): string {
      const messageId = `${1_798_000_000_000 + ++last}-abc`
      chat.cards.push({ messageId, position: last, body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text }], ...more }, state: 'waiting' })
      return messageId
    },
    /** What the agent was at is over: the next one goes in. */
    turnEnds(): void {
      const [next] = chat.cards
      if (next && !chat.paused && !chat.held.has(next.messageId)) goIn(next)
    },
    ask: (async (method: string, params: object | undefined) => {
      chat.asked.push(method)
      if (chat.fails.has(method)) throw new OrcaCommandError('failed', method)
      if (method === 'status.get') return { capabilities: chat.capabilities }
      if (method === 'agentSession.history') return { ok: true, page: { fence: 7, queuedMessages: structuredClone(chat.cards), queuePause: chat.paused && { reason: chat.paused }, latestTurn: chat.stopped && { itemId: chat.stopped, turn: { state: 'done', outcome: 'cancellation' } } }, ...(chat.has && { providerSession: { id: chat.has } }) }
      if (method === 'agentSession.queuedMessageEditHold') return hold(params as Asked & { action: string; editId: string })
      const { envelope, ...fields } = params as Asked
      if (envelope.payloadFingerprint !== hash({ method, sessionId, fields })) return { ok: false, refusal: { code: 'agent_session_operation_conflict', message: 'The payload does not match the fingerprint.' } }
      if (!done.has(envelope.clientOperationId)) done.set(envelope.clientOperationId, change(method, fields as Asked))
      if (chat.loses > 0) {
        chat.loses--
        throw new OrcaCommandError('cut_off', 'no answer')
      }
      return done.get(envelope.clientOperationId)
    }) as unknown as typeof askRuntime
  }
  const markOf = ({ body: { from: _from, origin: _origin, ...body } }: OrcaCard) => hash({ method: 'agentSession.send', sessionId, fields: { body } })
  const goIn = (card: OrcaCard) => {
    chat.cards = chat.cards.filter((one) => one !== card)
    chat.fates.set(card.messageId, 'dispatched')
    chat.went.push(card.body.blocks[0]!.text!)
  }
  const value = (what: object) => ({ ok: true, value: what })
  const no = (message: string) => ({ ok: false, refusal: { code: 'agent_session_operation_invalid', message } })
  const goneAs = (messageId: string) => ({ disposition: chat.fates.get(messageId) ?? 'missing' })

  function hold({ messageId, editId, action, expectedBodyFingerprint }: Asked & { action: string; editId: string }): object {
    const isHeld = chat.held.get(messageId) === editId
    if (action === 'release') return isHeld && chat.held.delete(messageId), { status: 'released' }
    if (action === 'renew') return { status: isHeld ? 'held' : 'expired' }
    const card = chat.cards.find((one) => one.messageId === messageId)
    if (!card) return { status: 'gone' }
    // One name holds one message: for another one it is refused in these words.
    const isElsewhere = [...chat.held].some(([other, by]) => by === editId && other !== messageId)
    if (isElsewhere || markOf(card) !== expectedBodyFingerprint) return { status: 'changed' }
    chat.held.set(messageId, editId)
    return { status: 'held' }
  }

  function change(method: string, { messageId, beforeMessageId, afterMessageId, expectedBodyFingerprint, text }: Asked): object {
    const card = chat.cards.find((one) => one.messageId === messageId)
    if (method === 'agentSession.queuedMessagesResume') {
      chat.paused = null
      return value({ resumed: true })
    }
    if (method === 'agentSession.queuedMessageSend') {
      if (chat.asks) return no('Answer the pending request before sending this message.')
      if (!card) return no(chat.fates.get(messageId) === 'dispatched' ? 'This queued message was already sent.' : 'No queued message by that id.')
      if (chat.takesNothing) return value({ queued: { messageId } })
      goIn(card)
      return value({ submission: {} })
    }
    if (method === 'agentSession.queuedMessageDelete') {
      if (!card) return value({ deleted: false, messageId, ...goneAs(messageId) })
      chat.cards = chat.cards.filter((one) => one !== card)
      chat.held.delete(messageId)
      chat.fates.set(messageId, 'withdrawn')
      return value({ deleted: true, messageId })
    }
    if (method === 'agentSession.queuedMessageUpdate') {
      if (!card) return value({ status: 'gone', messageId, ...goneAs(messageId) })
      if (markOf(card) !== expectedBodyFingerprint) return value({ status: 'changed', messageId })
      card.body = { ...card.body, blocks: [{ type: 'text', text }] }
      return value({ status: 'updated', messageId })
    }
    if (method !== 'agentSession.queuedMessageMove') throw new OrcaCommandError('method_not_found', method)
    if (!card) return value({ messageId, status: 'gone' })
    const [rest, beside] = [chat.cards.filter((one) => one !== card), afterMessageId ?? beforeMessageId]
    if (beside === messageId) return value({ messageId, status: 'unchanged' })
    const at = beside === null ? rest.length : rest.findIndex((one) => one.messageId === beside)
    if (at === -1) return value({ messageId, status: 'stale' })
    rest.splice(at + (afterMessageId ? 1 : 0), 0, card)
    const places = chat.cards.map(({ position }) => position)
    chat.cards = rest.map((one, nth) => ({ ...one, position: places[nth]! }))
    return value({ messageId, status: 'moved' })
  }
  return chat
}
