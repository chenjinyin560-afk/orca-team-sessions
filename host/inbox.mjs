/** Brings teammates' messages into this computer's sessions, and what its owner writes on another computer: one after the other, each once, and only while it still should be. */
import { isClaude, sourceOf } from './agents.mjs'
import { claudeDirs } from './files.mjs'
import { isUnclear } from './link.mjs'
import { say } from './live-session.mjs'
import { onOneLine, signed } from './message.mjs'
import { DeliveryError, NO_ANSWER, STILL_NOT_KNOWN } from './not-delivered.mjs'
import { sayInChat } from './orca-chat.mjs'
import { isTakenSince, saidSince } from './said-since.mjs'

/** The server answers this at once, or not at all. */
const CLAIM_LIMIT = 10_000
/** A message is written down in its session a little later than it was sent, and may have been a little before what its author's computer takes for that moment. */
const ON_ITS_WAY = 10_000
/** Sending again happens within minutes. */
const REMEMBERED = 1_000

export class Inbox {
  #link
  #library
  #chats
  #whereIs
  /** Session id -> when the last message for it is through, however that goes. */
  #turns = new Map()
  /** The last messages that got in, and of each, what `say` told of it. */
  #typed = new Map()
  /** The last ones of which nobody knows whether they are in: since when, and whether they can be in, or get in yet, though they are not to be seen: Orca did not say that it had done with them, or a key was pressed that sends them. */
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
   * @param {{ sessionId: string, text: string, from: string, own?: boolean, isUnshared?: boolean, isLetIn?: boolean, messageId?: string, mustClaim?: boolean, ago?: number }} message
   *   `ago`: it was sent before, so many ms ago, and nobody knows what became of that: it is looked for in the session first.
   *   `own`: the session's owner wrote it. Older servers do not say that, give it no id, and cannot be asked whether it still should be typed.
   *   `isUnshared`: it is for one that its owner alone knows of; no other may be written into that is not shared.
   *   `isLetIn`: with that, its owner lets whoever wrote this have it do something, by a bot in Feishu
   * @param {string} callId the server's request for this
   * @returns {Promise<{ repeated?: true, queued?: string | null, joined?: true, kept?: true } | undefined>} `queued`, `joined`, `kept`: see `say`. Of one that is sent
   *   again, only that it waited there when it got in: whether it does still, whoever keeps the queue knows
   */
  take({ sessionId, text, from, own = false, isUnshared = false, isLetIn = false, messageId, mustClaim = false, ago }, callId) {
    return this.#inTurn(sessionId, async () => {
      if (this.#typed.has(messageId)) { // its author did not hear that it arrived
        const { queued, isJoined } = this.#typed.get(messageId)
        return { repeated: true, ...(queued && { queued }), ...(isJoined && { joined: true }) }
      }
      if (!this.#library.sharedIdOf(sessionId) && !(isUnshared && (own || isLetIn))) throw new Error('这个会话没有共享')
      const first = this.#unanswered.get(messageId) ?? (ago === undefined ? undefined : { since: Date.now() - ago - ON_ITS_WAY, isGoingOn: false })
      const before = first && await this.#whetherThere(messageId, sessionId, signed(from, text), first)
      if (before) return before
      const began = Date.now()
      const claim = async (said) => mustClaim && this.#claim(callId, said)
      const how = await this.#say(sessionId, { text, from, own }, claim).catch((error) => {
        if (messageId && error instanceof DeliveryError && error.code === 'unsure') this.#remember(this.#unanswered, messageId, { since: began, isGoingOn: error.message === NO_ANSWER || error.mayGoIn === true })
        if (own && error instanceof DeliveryError) error.message = error.toOwner
        throw error
      })
      if (messageId) this.#remember(this.#typed, messageId, how)
      const { queued, isJoined, isKept } = how
      if (queued !== undefined || isJoined || isKept) return { ...(queued !== undefined && { queued }), ...(isJoined && { joined: true }), ...(isKept && { kept: true }) }
    })
  }

  /**
   * Whether a message is in its session, for an author who did not hear so, and hears nothing more of it once this says yes. Nothing is typed for that. It is known by
   * its name to have got in; or it was to be typed under this name, nobody knew how that went, and by now it stands there as a message of its own. One that got into the queue of a chat can have been taken out of that.
   * @param {{ sessionId: string, text: string, from: string, messageId: string }} message
   */
  async hasArrived({ sessionId, text, from, messageId }) {
    if (this.#typed.has(messageId)) return !this.#typed.get(messageId).queued
    const [first, words] = [this.#unanswered.get(messageId), signed(from, text)]
    if (!first || !isClaude(sourceOf(sessionId).agent)) return false
    const isThere = (await Promise.all([words, onOneLine(words)].map((one) => isTakenSince(claudeDirs(), sessionId, one, first.since)))).some(Boolean)
    if (isThere) this.#remember(this.#typed, messageId, { isJoined: false })
    return isThere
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
   * It is sent again, and can be in the session since the first time: so it is looked for there. In a terminal its lines went in as one.
   * @returns null when it is not, and nothing puts it there any more: it goes in now, if its owner has nothing in their box
   */
  async #whetherThere(messageId, sessionId, words, { since, isGoingOn }) {
    const how = isClaude(sourceOf(sessionId).agent) && (await Promise.all([words, onOneLine(words)].map((one) => saidSince(claudeDirs(), sessionId, one, since)))).find(Boolean)
    if (!how && isGoingOn) throw new DeliveryError('unsure', STILL_NOT_KNOWN)
    if (!how) return null
    const isJoined = how === 'joined'
    this.#remember(this.#typed, messageId, { isJoined })
    return { repeated: true, ...(isJoined && { joined: true }) }
  }

  /** @returns see `say` */
  async #say(sessionId, message, claim) {
    const chats = this.#chats
    if (!isClaude(sourceOf(sessionId).agent)) return { queued: await sayInChat(sessionId, message, { running: (await this.#library.running()).get(sessionId), chats, claim }) }
    return say(claudeDirs(), sessionId, message, { lastPlace: this.#library.lastPlaceOf(sessionId), claim, chats, whereIs: this.#whereIs })
  }

  /** From here on, the message's author is told that it may have arrived; before, that it did not. @param {{ into: 'chat' | 'terminal', again?: true }} said see `say` */
  async #claim(callId, said) {
    try {
      await this.#link.call('POST', `/api/calls/${callId}/claim`, said, { timeout: CLAIM_LIMIT })
    } catch (error) {
      if (!isUnclear(error)) throw error
      throw new DeliveryError('not_claimed', '那台电脑和服务器的连接断了，这条没有送进去', error.inFull)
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
