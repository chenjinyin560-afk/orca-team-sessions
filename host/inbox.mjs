/** Brings teammates' messages into this computer's sessions: one after the other, each once, and only while it still should be. */
import { claudeDirs } from './files.mjs'
import { isUnclear } from './link.mjs'
import { DeliveryError, say } from './live-session.mjs'

/** The server answers this at once, or not at all. */
const CLAIM_LIMIT = 10_000
/** Sending again happens within minutes. */
const REMEMBERED = 1_000

export class Inbox {
  #link
  #library
  #chats
  /** Session id -> when the last message for it is through, however that goes. */
  #turns = new Map()
  /** The last messages that were typed. */
  #typed = new Set()

  /** @param {{ link: import('./link.mjs').ServerLink, library: import('./library.mjs').Library, chats?: import('./live-session.mjs').Chats }} options */
  constructor({ link, library, chats }) {
    this.#link = link
    this.#library = library
    this.#chats = chats
  }

  /**
   * @param {{ sessionId: string, text: string, from: string, messageId?: string, mustClaim?: boolean }} message
   *   older servers give it no id, and cannot be asked whether it still should be typed
   * @param {string} callId the server's request for this
   */
  take({ sessionId, text, from, messageId, mustClaim = false }, callId) {
    return this.#inTurn(sessionId, async () => {
      if (this.#typed.has(messageId)) return { repeated: true } // its author did not hear that it arrived
      if (!this.#library.sharedIdOf(sessionId)) throw new Error('这个会话没有共享')
      const claim = async () => mustClaim && this.#claim(callId)
      await say(claudeDirs(), sessionId, { text, from }, { lastPlace: this.#library.lastPlaceOf(sessionId), claim, chats: this.#chats })
      if (messageId) this.#remember(messageId)
    })
  }

  /** From here on, the message's author is told that it may have arrived; before, that it did not. */
  async #claim(callId) {
    try {
      await this.#link.call('POST', `/api/calls/${callId}/claim`, {}, { timeout: CLAIM_LIMIT })
    } catch (error) {
      if (!isUnclear(error)) throw error
      throw new DeliveryError('not_claimed', '那台电脑和服务器的连接断了，这条没有送进去', error.message)
    }
  }

  #remember(messageId) {
    this.#typed.add(messageId)
    if (this.#typed.size > REMEMBERED) this.#typed.delete(this.#typed.values().next().value)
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
