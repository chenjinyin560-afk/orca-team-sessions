/** Brings teammates' messages into this computer's sessions, and what its owner writes on another computer: one after the other, each once, and only while it still should be. */
import { isClaude, sourceOf } from './agents.mjs'
import { claudeDirs } from './files.mjs'
import { isUnclear } from './link.mjs'
import { isLostThere, say } from './live-session.mjs'
import { onOneLine, signed } from './message.mjs'
import { DeliveryError, LOST, NO_ANSWER } from './not-delivered.mjs'
import { sayInChat } from './orca-chat.mjs'
import { isTakenSince, saidSince } from './said-since.mjs'

/** The server answers this at once, or not at all. */
const CLAIM_LIMIT = 10_000
/** A message is written down in its session a little later than it was sent, and may have been a little before what its author's computer takes for that moment. */
const ON_ITS_WAY = 10_000
/** For so long an Orca that did not say that it had done with a message may do it yet. */
const MAY_COME_YET = 60_000
/** With these the words were on their way to the agent, and it is looked for them before they go in once more. */
const TRIED = ['unsure', 'lost']
/** Sending again happens within minutes. */
const REMEMBERED = 1_000

export class Inbox {
  #link
  #library
  #chats
  #whereIs
  #itself
  /** Session id -> when the last message for it is through, however that goes. */
  #turns = new Map()
  /** The last messages that got in, and of each, what `say` told of it. */
  #typed = new Map()
  /** The last ones that were tried and not seen to get in: how they stand there, since when, and until when they may get in yet. `isTyped`: into a terminal; `byEnter`: see `saidSince`. */
  #tried = new Map()

  /**
   * @param {{ link: import('./link.mjs').ServerLink, library: import('./library.mjs').Library, chats?: import('./live-session.mjs').Chats,
   *   whereIs?: (sessionId: string) => Promise<import('./live-session.mjs').Place>, itself?: import('./orca-terminal.mjs').Itself }} options `chats`, `whereIs`: see `placeOf` in live-session.mjs
   */
  constructor({ link, library, chats, whereIs, itself }) {
    this.#link = link
    this.#library = library
    this.#chats = chats
    this.#whereIs = whereIs
    this.#itself = itself
  }

  /**
   * @param {{ sessionId: string, text: string, from: string, own?: boolean, isUnshared?: boolean, isLetIn?: boolean, messageId?: string, mustClaim?: boolean, ago?: number }} message
   *   `ago`: it was sent before, so many ms ago, and nobody knows what became of that: it is looked for in the session first, as every one is that was tried here under its name.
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
      return this.#bring(sessionId, { text, from, own, messageId, ago }, async (said) => mustClaim && this.#claim(callId, said))
    })
  }

  /** A message that did not get in under its name so far, as far as is known here; of one that was tried, that is looked up first. */
  async #bring(sessionId, { text, from, own, messageId, ago }, claim) {
    const words = signed(from, text)
    const first = this.#tried.get(messageId) ?? (ago === undefined ? undefined : { words, since: Date.now() - ago - ON_ITS_WAY })
    const before = first && await this.#ifThere(messageId, sessionId, first)
    if (before) return before
    const began = Date.now()
    let into
    const how = await this.#say(sessionId, { text, from, own }, (said) => {
      into = said.into
      return claim(said)
    }).catch((error) => {
      if (messageId && error instanceof DeliveryError && TRIED.includes(error.code)) this.#remember(this.#tried, messageId, { words, since: first?.since ?? began, until: Date.now() + (error.message === NO_ANSWER ? MAY_COME_YET : 0), isTyped: into === 'terminal', byEnter: error.byEnter === true })
      if (own && error instanceof DeliveryError) error.message = error.toOwner
      throw error
    })
    if (messageId) this.#remember(this.#typed, messageId, how)
    const { queued, isJoined, isKept } = how
    if (queued !== undefined || isJoined || isKept) return { ...(queued !== undefined && { queued }), ...(isJoined && { joined: true }), ...(isKept && { kept: true }) }
  }

  /**
   * Whether a message is in its session, for an author who did not hear so, and hears nothing more of it once this says yes. Nothing is typed for that. It is known by
   * its name to have got in; or it was to be typed under this name, nobody knew how that went, and by now it stands there as a message of its own. One that got into the queue of a chat can have been taken out of that.
   * @param {{ sessionId: string, messageId: string }} message
   * @returns {Promise<boolean | { lost: { toColleague: string, toOwner: string } }>} `lost`: it surely is not, and nothing brings it there any more, with why. false says nothing; whoever asks from before takes the other for that
   */
  async hasArrived({ sessionId, messageId }) {
    if (this.#typed.has(messageId)) return !this.#typed.get(messageId).queued
    const first = this.#tried.get(messageId)
    if (!first || !isClaude(sourceOf(sessionId).agent)) return false
    const isThere = (await Promise.all([first.words, onOneLine(first.words)].map((one) => isTakenSince(claudeDirs(), sessionId, one, first.since)))).some(Boolean)
    if (isThere) this.#remember(this.#typed, messageId, { isJoined: false })
    if (isThere || !first.isTyped || Date.now() < first.until) return isThere
    const isLost = await isLostThere(claudeDirs(), sessionId, onOneLine(first.words), this.#whereIs) && !await this.#howThere(sessionId, first)
    // It can have been sent once more meanwhile.
    return isLost && this.#tried.get(messageId) === first && !this.#typed.has(messageId) ? { lost: LOST } : false
  }

  /**
   * What the owner of a session hands to it at this very computer, shared or not. It goes the same way as a colleague's
   * message, in turn with those: what is in front in a terminal is looked at right before each key.
   * @param {string} sessionId @param {string} text @param {() => Promise<unknown>} [claim] see `say` @param {string} [messageId] under this name it gets there once, however often it is tried
   */
  takeOwn(sessionId, text, claim = async () => {}, messageId = undefined) {
    return this.#inTurn(sessionId, async () => (this.#typed.has(messageId) ? { repeated: true } : this.#bring(sessionId, { text, from: '', own: true, messageId }, claim)))
  }

  /** Whether this person's own words are in a session since then, for whoever put them there by another way and did not hear how that went. @param {string} sessionId @param {string} words @param {number} since */
  async isThere(sessionId, words, since) {
    return Boolean(await this.#howThere(sessionId, { words, since: since - ON_ITS_WAY }))
  }

  /** It is sent again, and can be in the session since the first time. @returns null when it is not, as far as that can be seen: it goes in now, as whoever wrote it wants that all the same */
  async #ifThere(messageId, sessionId, first) {
    const how = await this.#howThere(sessionId, first)
    if (!how) return null
    const isJoined = how === 'joined'
    this.#remember(this.#typed, messageId, { isJoined })
    return { repeated: true, ...(isJoined && { joined: true }) }
  }

  /** Only what Claude writes down can be looked into. In a terminal the lines of a message went in as one. */
  async #howThere(sessionId, { words, since, byEnter }) {
    if (!isClaude(sourceOf(sessionId).agent)) return undefined
    return (await Promise.all([words, onOneLine(words)].map((one) => saidSince(claudeDirs(), sessionId, one, since, byEnter)))).find(Boolean)
  }

  /** @returns see `say` */
  async #say(sessionId, message, claim) {
    const chats = this.#chats
    if (!isClaude(sourceOf(sessionId).agent)) return { queued: await sayInChat(sessionId, message, { running: (await this.#library.running()).get(sessionId), chats, claim }) }
    return say(claudeDirs(), sessionId, message, { lastPlace: this.#library.lastPlaceOf(sessionId), claim, chats, whereIs: this.#whereIs, itself: this.#itself })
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
