/** Brings teammates' messages into this computer's sessions, and what its owner writes on another computer: one after the other, each once, and only while it still should be. */
import { isClaude, sourceOf } from './agents.mjs'
import { claudeDirs } from './files.mjs'
import { isUnclear } from './link.mjs'
import { say } from './live-session.mjs'
import { onOneLine, signed } from './message.mjs'
import { DeliveryError, NO_ANSWER, STILL_NOT_KNOWN } from './not-delivered.mjs'
import { sayInChat } from './orca-chat.mjs'
import { isSaidSince } from './said-since.mjs'

/** The server answers this at once, or not at all. */
const CLAIM_LIMIT = 10_000
/** Sending again happens within minutes. */
const REMEMBERED = 1_000

export class Inbox {
  #link
  #library
  #chats
  #whereIs
  /** Session id -> when the last message for it is through, however that goes. */
  #turns = new Map()
  /** The last messages that got in, and of each, whether it waited there and under which name: see `say`. */
  #typed = new Map()
  /** The last ones that Orca was told to send off and did not say of whether it did; since when. */
  #unanswered = new Map()

  /**
   * @param {{ link: import('./link.mjs').ServerLink, library: import('./library.mjs').Library, chats?: import('./live-session.mjs').Chats,
   *   whereIs?: (sessionId: string) => Promise<import('./live-session.mjs').Place> }} options `chats`, `whereIs`: see `placeOf` in live-session.mjs
   */
  constructor({ link, library, chats, whereIs }) {
    this.#link = link
    this.#library = library
    this.#chats = chats
    this.#whereIs = whereIs
  }

  /**
   * @param {{ sessionId: string, text: string, from: string, own?: boolean, isUnshared?: boolean, messageId?: string, mustClaim?: boolean }} message
   *   `own`: the session's owner wrote it. Older servers do not say that, give it no id, and cannot be asked whether it still should be typed.
   *   `isUnshared`: it is for one that its owner alone knows of; no other may be written into that is not shared
   * @param {string} callId the server's request for this
   * @returns {Promise<{ repeated: true, queued?: string } | { queued: string | null } | undefined>} `queued`: see `say`. Of one that is sent
   *   again, only that it waited there when it got in: whether it does still, whoever keeps the queue knows
   */
  take({ sessionId, text, from, own = false, isUnshared = false, messageId, mustClaim = false }, callId) {
    return this.#inTurn(sessionId, async () => {
      if (this.#typed.has(messageId)) { // its author did not hear that it arrived
        const waited = this.#typed.get(messageId)
        return { repeated: true, ...(waited && { queued: waited }) }
      }
      if (!this.#library.sharedIdOf(sessionId) && !(own && isUnshared)) throw new Error('这个会话没有共享')
      if (this.#unanswered.has(messageId)) return this.#whetherThere(messageId, sessionId, signed(from, text))
      const began = Date.now()
      const claim = async (said) => mustClaim && this.#claim(callId, said)
      const queued = await this.#say(sessionId, { text, from, own }, claim).catch((error) => {
        if (messageId && error instanceof DeliveryError && error.message === NO_ANSWER) this.#remember(this.#unanswered, messageId, began)
        if (own && error instanceof DeliveryError) error.message = error.toOwner
        throw error
      })
      if (messageId) this.#remember(this.#typed, messageId, queued)
      if (queued !== undefined) return { queued } // it waits there, or went straight in
    })
  }

  /**
   * What the owner of a session hands to it at this very computer, shared or not. It goes the same way as a colleague's
   * message, in turn with those: what is in front in a terminal is looked at right before each key.
   * @param {string} sessionId @param {string} text @param {() => Promise<unknown>} [claim] see `say`
   */
  takeOwn(sessionId, text, claim = async () => {}) {
    return this.#inTurn(sessionId, () => this.#say(sessionId, { text, from: '', own: true }, claim).catch((error) => {
      if (error instanceof DeliveryError) error.message = error.toOwner
      throw error
    }))
  }

  /**
   * It is sent again, and can be in the session since the first time: so it is looked for there, and never put in once more. In a
   * terminal its lines went in as one.
   */
  async #whetherThere(messageId, sessionId, words) {
    const since = this.#unanswered.get(messageId)
    const isThere = isClaude(sourceOf(sessionId).agent) && (await Promise.all([words, onOneLine(words)].map((one) => isSaidSince(claudeDirs(), sessionId, one, since)))).some(Boolean)
    if (!isThere) throw new DeliveryError('unsure', STILL_NOT_KNOWN)
    this.#remember(this.#typed, messageId, undefined)
    return { repeated: true }
  }

  /** @returns see `say` */
  async #say(sessionId, message, claim) {
    const chats = this.#chats
    if (!isClaude(sourceOf(sessionId).agent)) return sayInChat(sessionId, message, { running: (await this.#library.running()).get(sessionId), chats, claim })
    return say(claudeDirs(), sessionId, message, { lastPlace: this.#library.lastPlaceOf(sessionId), claim, chats, whereIs: this.#whereIs })
  }

  /** From here on, the message's author is told that it may have arrived; before, that it did not. @param {{ into: 'chat' | 'terminal', again?: true }} said see `say` */
  async #claim(callId, said) {
    try {
      await this.#link.call('POST', `/api/calls/${callId}/claim`, said, { timeout: CLAIM_LIMIT })
    } catch (error) {
      if (!isUnclear(error)) throw error
      throw new DeliveryError('not_claimed', '那台电脑和服务器的连接断了，这条没有送进去', error.message)
    }
  }

  #remember(all, messageId, what) {
    all.set(messageId, what)
    if (all.size > REMEMBERED) all.delete(all.keys().next().value)
  }

  /** Messages for one session go in one after the other: each looks first whether the input box is empty. */
  #inTurn(sessionId, work) {
    const turn = (this.#turns.get(sessionId) ?? Promise.resolve()).then(work)
    const ended = turn.catch(() => {}).then(() => {
      if (this.#turns.get(sessionId) === ended) this.#turns.delete(sessionId)
    })
    this.#turns.set(sessionId, ended)
    return turn
  }
}
