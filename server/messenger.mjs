/** Brings people's messages to the computer a session runs on. */
import { randomUUID } from 'node:crypto'
import { readable, Refusal, text } from './http.mjs'

/** Added to why a message did not get through. */
const WORDS = { notStarted: '这条没有送进去', unsure: '不确定送到没有' }
const MAX_MESSAGE = 20_000
/** Sending again happens within minutes. */
const REMEMBERED = 1_000

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, noteVisit: Function,
 *   access: ReturnType<typeof import('./access.mjs').createAccess> }} server */
export function createMessenger({ store, live, noteVisit, access }) {
  /** Session id -> how opening it goes. Every message comes through here, so nobody else opens one. */
  const openings = new Map()
  /** The last messages that got into a session, as far as the server heard. */
  const arrived = new Set()
  return { send }

  /**
   * When this fails, the message is not in the session and will not be, except with the code `timeout`, or `unsure`
   * from the computer: then it may be. Sent again under the same `messageId`, it is not typed twice, but `repeated`.
   */
  async function send(user, session, body) {
    // Whoever takes someone else's id for a message does not keep that one from arriving.
    const messageId = `${user.id} ${body.messageId ? text(body.messageId, 'messageId') : randomUUID()}`
    const message = { from: user.name, text: wordsFrom(body.text), messageId }
    const answer = await typeInto(session, message, () => requireStillAllowed(user, session))
    if (isNews(messageId)) noteVisit(user, session, 'message', `${user.name} 在「${session.title}」里发了一条消息`, `${message.text.length} 个字`)
    return { repeated: Boolean(answer?.repeated) }
  }

  /**
   * Whether this is the first time that the server hears of a message that it is in its session. One that is sent
   * again because its author did not hear so is the same message, and its owner was told of it.
   */
  function isNews(messageId) {
    if (arrived.has(messageId)) return false
    arrived.add(messageId)
    if (arrived.size > REMEMBERED) arrived.delete(arrived.values().next().value)
    return true
  }

  /** What someone wrote to a session. Whoever wrote it reads why it is not taken. */
  function wordsFrom(typed) {
    const words = readable(typed)
    if (!words) throw new Refusal(400, 'bad_input', '消息里没有字，写点什么再发')
    if (words.length > MAX_MESSAGE) throw new Refusal(400, 'bad_input', `消息太长了：有 ${words.length} 个字，最多 ${MAX_MESSAGE} 个，请分成几条发`)
    return words
  }

  /** A closed session is opened by its owner's Orca first: once, for all messages that come meanwhile. */
  async function typeInto(session, message, requireAllowed) {
    // `mustClaim` tells the computer to ask before it types; older servers do not have that.
    const say = () => live.call(`host:${session.hostId}`, 'say', { sessionId: session.sourceId, ...message, mustClaim: true }, { mayStart: requireAllowed, words: WORDS })
    if (!openings.has(session.id)) {
      try {
        return await say()
      } catch (error) {
        if (error.code !== 'closed' || !live.isOpen(`user:${session.ownerId}`)) throw error
      }
    }
    await (openings.get(session.id) ?? open(session))
    requireAllowed() // a computer with an older program does not ask
    return say()
  }

  function open({ id, hostId, sourceId, ownerId }) {
    const opening = live.call(`user:${ownerId}`, 'open', { hostId, sessionId: sourceId })
      .catch((error) => {
        throw error.code === 'timeout' ? new Refusal(422, 'not_opened', `对方的 Orca 没有及时打开这个会话，${WORDS.notStarted}`) : error
      })
      .finally(() => openings.delete(id))
    openings.set(id, opening)
    return opening
  }

  /**
   * Between sending a message and typing it, a lot can change: its author can have left the team, or the login that
   * it came from can have ended; its owner can have stopped it, or gone on with the session somewhere else.
   * @param {{ id: string, hostId: string, sourceId: string }} sent the session as it was when the message came: on
   *   that computer, and into that file there, it is about to be typed
   */
  function requireStillAllowed(user, sent) {
    const author = store.whoHas(user.token)
    if (author?.hasLeft) throw new Refusal(403, 'forbidden', `你已经不在团队里，${WORDS.notStarted}`)
    if (!author) throw notStarted('发这条消息的登录已经失效')
    const session = stillOpenTo(user, sent.id)
    if (session.hostId !== sent.hostId) throw notStarted('主人换到另一台电脑上接着用这个会话了')
    if (session.sourceId !== sent.sourceId) throw notStarted('主人把这个聊天回退了')
  }

  /** The session as it is now, if this person may still write into it. */
  function stillOpenTo(user, sessionId) {
    try {
      return access.allowed(user, sessionId, 'edit')
    } catch ({ status, code }) {
      throw new Refusal(status, code, `${code === 'forbidden' ? '主人已经改成只能看' : '这个会话已经停止共享'}，${WORDS.notStarted}`)
    }
  }
}

/** With this code, no other program on that computer is asked to bring the message either. */
const notStarted = (why) => new Refusal(409, 'not_started', `${why}，${WORDS.notStarted}`)
