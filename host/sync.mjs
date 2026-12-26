/** Keeps the team server's copy of one session like the session's file on this computer. */
import { asTitle } from './clean.mjs'
import { asksNobody, firstWords, gitState, modeSince, ownTitle, titlesIn, withoutForkMark } from './files.mjs'
import { firstOf } from './gist.mjs'
import { firstPiece, lastPiece, whatIsLacking } from './pieces.mjs'
import { followSession, stateNow } from './sessions.mjs'

/** The computer that counts for a session looks every second for what is new, and may have to try twice. */
export const HEAD_START = 5_000
/** So long a request may take besides what a slow line needs for what is in it. */
const UPLOAD_TIME = 30_000
/** What is new is brought for so long at a time: other sessions wait for that. */
const AT_A_TIME = 700
/** So much of why there is no answer is told, where that is not in the conversation. */
const MAX_FAILURE = 400

export class SessionSync {
  #session
  #address = ''
  #link
  #hostId
  #portable
  /** The session's files, as far as they are read. */
  #transcript
  #listedSize = 0
  /** The whole conversation, while the server needs all of it; null once it only needs changes. */
  #whole
  /** Where in `#whole` the part since the last compaction starts. */
  #currentFrom
  #changes
  /**
   * What was said before the first item that the server has, while that is still to be brought, and where the part since the last compaction starts
   * in it; null once nothing is. `before`: what that first item is called.
   * @type {{ items: object[], currentFrom: number, before: string } | null}
   */
  #earlier = null
  /** How many items were left for later when the server was given the last ones. */
  #left = 0
  /** Whether the server has to be given the conversation anew, as what it has does not fit. */
  #isAnew = false
  /** Whether the server takes what was said before in pieces: one from before needs all at once. */
  takesEarlier = false
  /** What the server has of it was read by a program from before, which passed something by, or took passwords out of it: then all of it goes at once, for the server to compare. */
  goesWhole = false
  /** What the file said last, also while it cannot be read or sent. */
  #titles = {}
  /** What its file noted last of whether the agent asks its owner first, see `modeNotedIn`. */
  #mode = null
  /** What its file noted last, where that is that the agent did not get through and tries again, see `retryIn`. */
  retrying = null
  /** Whether a chat goes on in it since that was rewound: then it goes by the title that the chat had. */
  isRewound = false
  /**
   * Whether a program from before brought it, which took passwords out. What it took out stays out until its owner stops sharing
   * it and shares it anew. The server sees to that; one from before does so for a program that does not say what its content counts for (`claim`).
   */
  wasCleaned = false
  /** What a person said first; and whether that is another one than when the session was described, as the chat was taken back to its beginning. */
  #opening = ''
  #isBegunAnew = false
  /** Its title since all of the file was read. */
  #title
  /** When the last thing in it was said. Of one whose end says why there is no answer, nobody has to be told that by another way. */
  saidAt = 0
  #reported = null

  /**
   * @param {{ session: { id: string, file: string, cwd: string, title: string, isOwnTitle: boolean }, hostId: string, link: import('./link.mjs').ServerLink,
   *   portable: ReturnType<typeof import('./clean.mjs').createPortable> }} options
   */
  constructor({ session, hostId, link, portable }) {
    this.#session = session
    this.#hostId = hostId
    this.#portable = portable
    this.#link = link
    this.#startOver()
  }

  /** What the server calls the session. */
  set sharedId(id) {
    this.#address = `/api/sessions/${id}`
  }

  /** How much of the session's files was read, as `sessionFiles` measures them, and when they last changed. */
  get size() {
    return this.#transcript.size
  }

  get changedAt() {
    return this.#transcript.changedAt
  }

  /** What a list of all sessions says of how large this one is, for one that does not say so itself: see orca-transcript.mjs. */
  wasListed(size) {
    this.#listedSize = size
    this.#transcript.wasListed?.(size)
  }

  get title() {
    return this.#title ?? this.#portable.title(this.#session.title, this.#session)
  }

  /** Whether the server still needs all of it. */
  get isWhole() {
    return this.#whole !== null
  }

  /** Whether something that was said before what the server has is still to be brought. */
  get hasEarlier() {
    return this.#earlier !== null
  }

  /** Whether the server lacks anything of what was read, first or last. */
  get isUnfinished() {
    return this.isWhole || this.hasEarlier || this.#changes.length > 0
  }

  /** Words that wait to get into the conversation, as others read those in it. */
  wordsForOthers(text) {
    return this.#portable.words(text)
  }

  /**
   * All of the conversation.
   * @param {string} [running] here and below: what the session is at, if this computer sees it run
   */
  async read(running) {
    await this.#readFile()
    return { title: this.title, items: this.#whole, currentFrom: this.#currentFrom, claim: this.#claim(running) }
  }

  /** What the server is to take in at once: all of a session, or of a long one what was said last, and how many items come later (`earlier`). */
  async begin(running) {
    await this.#readFile()
    return { title: this.title, ...this.#asMuchAsGoes(running) }
  }

  /** The server took that in: from now on it only needs changes, and what was said before. */
  isTakenIn() {
    const [left, whole] = [this.#left, this.#whole]
    this.#earlier = left > 0 ? { items: whole.slice(0, left), currentFrom: Math.min(this.#currentFrom, left), before: whole[left].id } : null
    this.#whole = null
    this.#isAnew = false
    this.goesWhole = this.wasCleaned
  }

  /** What the server has does not fit to this: it is given the conversation anew. Not while it is read: see `#inTurn` in library.mjs. */
  beginAnew() {
    this.#startOver()
    this.#isAnew = true
  }

  /**
   * Brings a piece of what was said before what the server has, the newest first. What is read meanwhile goes on beside it. After an
   * error the same piece is brought again: the server says what it has, so nothing is there twice.
   */
  async bringEarlier() {
    const earlier = this.#earlier
    if (!earlier) return
    const { items, currentFrom, before } = earlier
    const from = lastPiece(items)
    const piece = items.slice(from)
    const { first, isFull } = await this.#link.call('POST', `${this.#address}/earlier`, { hostId: this.#hostId, before, items: piece, currentFrom: Math.max(currentFrom - from, 0), left: from }, { timeout: UPLOAD_TIME })
    if (this.#earlier !== earlier) return // it was begun anew since
    const taken = first === (piece[0]?.id ?? before)
    // Another item is the first one there: one of these, where the answer to the piece before was lost, or one that was said since the chat was taken back.
    const at = taken ? from : items.findIndex(({ id }) => id === first)
    if (at !== -1) items.length = Math.min(items.length, at)
    earlier.currentFrom = Math.min(earlier.currentFrom, items.length)
    earlier.before = first
    if (isFull || (taken && from === 0)) this.#earlier = null
  }

  /** The server took in nothing of what it was brought, and asks for it once more: one from before does that where another computer counted for the session until now. */
  askAgain() {
    this.#startOver()
  }

  /** Brings what was said up to date on the server. After an error, the next call sends everything again. */
  async update(running) {
    try {
      await this.#readFile()
      await this.#sendItems(running)
    } catch (error) {
      this.#startOver()
      throw error
    }
  }

  /** The server forgets the state of sessions on a computer that disconnects. */
  reportAgain() {
    this.#reported = null
  }

  #startOver() {
    this.#transcript = followSession(this.#session)
    this.#transcript.wasListed?.(this.#listedSize)
    this.#whole = []
    this.#currentFrom = 0
    this.#changes = []
    this.#earlier = null
    this.#reported = null
    this.retrying = null
    this.#opening = ''
    this.#isBegunAnew = false
  }

  /** Until all of it was read that is there now: whoever began anew has read nothing of it yet, whatever the transcript says. */
  async #readFile() {
    let isAnew
    do {
      const parts = await this.#transcript.read()
      isAnew = parts === null // replaced by a shorter file
      if (isAnew) {
        this.#startOver()
        this.#titles = {}
      } else for (const part of parts) this.#take(part)
    } while (isAnew || this.#transcript.behind)
    const named = await this.#named()
    this.#title = this.#portable.title(named.title, named)
  }

  /** What the session goes by now that all of the file was read, and whether that is a title of its own. */
  async #named() {
    const title = await ownTitle(this.#session, this.#titles)
    if (title) return { title: this.isRewound ? withoutForkMark(title) : title, isOwnTitle: true }
    return (this.#isBegunAnew || this.#titles.custom) && this.#opening ? { title: this.#opening, isOwnTitle: false } : this.#session
  }

  /** @param {import('./claude-transcript.mjs').Part} part */
  #take({ mode, change, retrying, isTakenBack, ...titles }) {
    this.#hearTitle(titles)
    if (isTakenBack) this.#forgetAll()
    this.#mode = mode ?? this.#mode
    this.retrying = retrying ?? (change ? null : this.retrying)
    if (!change) return
    const item = this.#portable.item(change.item)
    this.saidAt = item.failed ? Infinity : Date.parse(item.at) || 0
    // What comes after nothing, once something was said: the chat was taken back to its very beginning.
    if (change.after === null && !change.reset && this.#opening) [this.#opening, this.#isBegunAnew] = ['', true]
    if (item.kind === 'user' && !item.auto) this.#opening ||= asTitle(firstWords([item]) ?? '')
    if (this.#whole) return this.#addToWhole(item, change)
    this.#changes.push({ item, after: change.after, reset: change.reset })
    if (!this.#earlier) return
    // Of what was said before, a compaction leaves nothing that the agent has in mind; taken back to its beginning, the chat has none of that any more.
    if (change.reset) this.#earlier.currentFrom = this.#earlier.items.length
    else if (change.after === null) this.#earlier.items.length = this.#earlier.currentFrom
  }

  /** The chat was taken back to its very beginning. What was read of it and not brought yet is nobody's to see. */
  #forgetAll() {
    if (this.#whole) this.#whole = []
    if (this.#earlier) Object.assign(this.#earlier, { items: [], currentFrom: 0 })
    this.#currentFrom = 0
    this.#changes = []
    this.#opening = ''
    this.#isBegunAnew = true
  }

  #hearTitle(record) {
    const heard = titlesIn(record)
    if (heard.custom) this.#titles.custom = heard.custom
    if (heard.ai) this.#titles.ai = heard.ai
  }

  #addToWhole(item, { after, reset }) {
    if (reset) this.#currentFrom = this.#whole.length
    else this.#whole.length = Math.max(this.#currentFrom, this.#whole.findLastIndex(({ id }) => id === after) + 1)
    this.#whole.push(item)
  }

  async #sendItems(running) {
    if (this.#whole && !(await this.#goesOnThere())) return this.#sendAll(running)
    try {
      await this.#sendChanges()
    } catch (error) {
      if (error.code !== 'out_of_sync') throw error
      this.beginAnew() // what is there is not what this goes on from
      await this.#readFile()
      await this.#sendAll(running)
    }
  }

  async #sendChanges() {
    for (const end = Date.now() + AT_A_TIME; this.#changes.length > 0 && Date.now() < end;) {
      const count = this.takesEarlier ? firstPiece(this.#changes) : this.#changes.length
      await this.#upload('POST', { hostId: this.#hostId, changes: this.#changes.slice(0, count) })
      this.#changes.splice(0, count)
    }
  }

  /** After the connection broke, or this program began anew: whether the server only needs what it lacks, which is known then. */
  async #goesOnThere() {
    if (!this.takesEarlier || this.goesWhole || this.#isAnew || this.#whole.length === 0) return false
    const { counts, isComing, ...held } = await this.#link.call('GET', `${this.#address}/held?hostId=${encodeURIComponent(this.#hostId)}`)
    const lacking = counts && whatIsLacking(this.#whole, this.#currentFrom, held)
    if (!lacking) return false
    const { first, changes } = lacking
    // Also where nothing is left: that is to be said there.
    this.#earlier = first > 0 || isComing ? { items: this.#whole.slice(0, first), currentFrom: Math.min(this.#currentFrom, first), before: held.ids[0] } : null
    this.#changes = changes
    this.#whole = null
    return true
  }

  /** Nothing at all is no news: what is there of a chat that was taken back to its beginning stays until something is said in it. */
  async #sendAll(running) {
    if (this.#whole.length === 0) return
    const { claim, ...content } = this.#asMuchAsGoes(running)
    const answer = await this.#upload('PUT', { hostId: this.#hostId, ...content, ...(!this.wasCleaned && { claim }) })
    if (answer?.askAgain) this.askAgain()
    else this.isTakenIn()
  }

  #asMuchAsGoes(running) {
    this.#left = this.takesEarlier && !this.goesWhole && this.#whole.length > 0 ? lastPiece(this.#whole) : 0
    return { items: this.#whole.slice(this.#left), currentFrom: Math.max(this.#currentFrom - this.#left, 0), claim: this.#claim(running), ...(this.#left > 0 && { earlier: this.#left }) }
  }

  #claim(running) {
    return claimOf(this.#whole.map(({ at }) => at), this.#stateNow(running))
  }

  #stateNow(running) {
    return stateNow(this.#session.id, running && { state: running }, this.#transcript.state, this.#transcript.hasEnded)
  }

  /** Others wait for this, so it may take no longer than a slow line needs for that much. `sentAt`: by the clock here, for the server to compare with its own. */
  #upload(method, body) {
    const length = JSON.stringify(body).length
    return this.#link.call(method, `${this.#address}/items`, { ...body, sentAt: Date.now() }, { timeout: UPLOAD_TIME + Math.round(length / 100) })
  }

  /**
   * Says whether the session is open here. That does not depend on its file, nor on what became of its content.
   * @param {{ startedAt?: number, isInChat?: boolean, noKey?: '' | 'old' | 'changed', failed?: object | null }} [how] since when it is; and whether in one of Orca's chats: into the
   *   sessions of other agents than Claude words get only there, and into Claude's its owner's do while it waits for them.
   *   `noKey`: why nothing but Enter would send words there, see `whyOnlyEnter` in send-key.mjs: of one that asks its owner nothing, that is not told.
   *   `failed`: why there is no answer, where nothing in the conversation says it; with `retry` as long as the agent tries again by itself
   */
  async report(running, { startedAt, isInChat = false, noKey: why = '', failed = null } = {}) {
    const state = this.#stateNow(running)
    const title = this.#title // without one, the server keeps the one it has
    const mode = modeSince(startedAt, this.#mode)
    const noKey = isInChat || asksNobody(mode) ? '' : why
    const report = `${state} ${mode} ${isInChat} ${noKey} ${failed?.at ?? ''} ${title}`
    if (report === this.#reported) return
    const { branch, commit } = await gitState(this.#session.cwd)
    await this.#link.call('PUT', `${this.#address}/state`, { hostId: this.#hostId, state, mode, inChat: isInChat, ...(noKey && { noKey }), title, branch, commit, ...(failed && { failed: { text: firstOf(this.#portable.words(failed.text), MAX_FAILURE), ...(failed.resetsAt && { resetsAt: failed.resetsAt }), ...(failed.retry && { retry: failed.retry }) } }) })
    this.#reported = report
  }
}

/**
 * What the server goes by when the session is on other computers, too: only one of them counts.
 * @param {string[]} times when the newest things were said, the last one last
 * @param {string} state whether the session is open here
 */
export function claimOf(times, state) {
  const said = times.map((time) => Date.parse(time) || 0)
  const settled = Date.now() - HEAD_START
  return { state, lastAt: said.at(-1) ?? 0, settledAt: said.findLast((time) => time <= settled) ?? 0 }
}
