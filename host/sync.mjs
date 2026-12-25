/** Keeps the team server's copy of one session like the session's file on this computer. */
import { createHash } from 'node:crypto'
import { asTitle } from './clean.mjs'
import { asksNobody, firstWords, foldersOf, gitState, modeSince, ownTitle, titlesIn, withoutForkMark } from './files.mjs'
import { firstOf } from './gist.mjs'
import { LeftOut } from './left-out.mjs'
import { followSession, stateNow } from './sessions.mjs'

/** The computer that counts for a session looks every second for what is new, and may have to try twice. */
export const HEAD_START = 5_000
/** While nothing is said, the `.env` files are read again this often: what was said can be written there afterwards. */
const ENV_AGAIN = 5_000
/** So much of why there is no answer is told, where that is not in the conversation. */
const MAX_FAILURE = 400

export class SessionSync {
  #session
  #address = ''
  #link
  #hostId
  #cleaner
  /** The session's files, as far as they are read; and whether anything of them was, since it was begun with them. */
  #transcript
  #hasRead = false
  #listedSize = 0
  /** The whole conversation, while the server needs all of it; null once it only needs changes. */
  #whole
  /** Where in `#whole` the part since the last compaction starts. */
  #currentFrom
  #changes
  /** What the server has of the items that passwords were left out of. */
  #leftOut
  /** What the file said last, also while it cannot be read or sent. */
  #titles = {}
  /** What its file noted last of whether the agent asks its owner first, see `modeNotedIn`. */
  #mode = null
  /** What its file noted last, where that is that the agent did not get through and tries again, see `retryIn`. */
  retrying = null
  /** Whether a chat goes on in it since that was rewound: then it goes by the title that the chat had. */
  isRewound = false
  /**
   * Items that a password was left out of before, of which nobody can tell any more what it was: by id, as they stay on
   * the server. The session's own title could have such a password in it, too, unless it was given that one since.
   */
  #doubtful = new Map()
  #isRenamed = false
  /** Whether it was looked for what was left out of what a person took back since. */
  #isTakenBackRead = false
  /** What a person said first, with nothing in it that has to be left out; and whether that is another one than when the session was described, as the chat was taken back to its beginning. */
  #opening = ''
  #isBegunAnew = false
  /** Its title since all of the file was read; until then it is not known what has to be left out of that. */
  #title
  /** What stands for the name that it has of its own, uncleaned, by now, and when the server was told of its title last; '' for none. The second is not known where an older program told it. */
  #called
  wasCalled
  /** When the last thing in it was said. Of one whose end says why there is no answer, nobody has to be told that by another way. */
  saidAt = 0
  /** When the cleaner last looked at the `.env` files. */
  #envReadAt = 0
  #reported = null
  /** How many secrets and account details were left out of each item. */
  #removed = new Map()

  /**
   * @param {{ session: { id: string, file: string, cwd: string, title: string, isOwnTitle: boolean }, hostId: string, link: import('./link.mjs').ServerLink,
   *   cleaner: Awaited<ReturnType<typeof import('./clean.mjs').createCleaner>> }} options
   */
  constructor({ session, hostId, link, cleaner }) {
    this.#session = session
    this.#hostId = hostId
    this.#cleaner = cleaner
    this.#link = link
    this.#leftOut = new LeftOut(link)
    this.#startOver()
  }

  /** What the server calls the session. */
  set sharedId(id) {
    this.#address = `/api/sessions/${id}`
    this.#leftOut.sharedId = id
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
    return this.#title ?? this.#cleaner.cleanTitle(this.#session.title, this.#session)
  }

  /**
   * Whether it has got another name since the server was told of one. A password in a title that no `.env` tells any more
   * looks like that to the server, which then keeps the one that it has: this computer knows that nobody gave it a new one.
   */
  get isRenamed() {
    return this.wasCalled !== undefined && Boolean(this.#called) && this.#called !== this.wasCalled
  }

  /** Whether the server has its title as it is cleaned here. */
  isTitleTold = false

  /** The server took its title. */
  titleIsTold() {
    this.isTitleTold = true
    this.wasCalled = this.#called
  }

  /** How many were left out in all. An item that was brought twice, as it changed, counts once. */
  get removed() {
    return [...this.#removed.values()].reduce((sum, one) => sum + one, 0)
  }

  /** Whether the server still needs all of it. */
  get isWhole() {
    return this.#whole !== null
  }

  /** Whether it has been in projects whose passwords this computer could not read any more. */
  get isEnvMissing() {
    return this.#cleaner.isEnvMissing || this.isAccountUnread
  }

  /** As `isAccountUnread` of the cleaner: likewise something that may be left in it. */
  get isAccountUnread() {
    return this.#cleaner.isAccountUnread
  }

  /** Whether the server can tell what was left out of what it has. If not, that comes back once a `.env` has changed or is gone. */
  canTellLeftOut() {
    return this.#leftOut.canTell()
  }

  /** Words that wait to get into the conversation, with everything left out of them that is left out of it. */
  cleanWords(text) {
    return this.#cleaner.cleanText(text)
  }

  /**
   * All of the conversation, for the server to take in at once.
   * @param {string} [running] here and below: what the session is at, if this computer sees it run
   */
  async read(running) {
    await this.#readFile()
    return { title: this.title, removed: this.removed, envMissing: this.isEnvMissing, ...this.#all(running) }
  }

  /** The server took in what `read` returned: from now on it only needs changes. */
  isTakenIn() {
    this.#whole = null
    this.#leftOut.forget()
  }

  /** The server took in nothing of what it was brought: another computer counted for the session until now, and what was left out there would have come back. From here on it tells this one. */
  askAgain() {
    this.#leftOut.forget() // that it was not told of something is no answer any more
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
    this.#hasRead = false
    this.#whole = []
    this.#currentFrom = 0
    this.#changes = []
    this.#reported = null
    this.retrying = null
    this.#doubtful.clear()
    this.#isRenamed = false
    this.#isTakenBackRead = false
    this.#opening = ''
    this.#isBegunAnew = false
    this.#removed.clear()
  }

  /** Until all of it was read that is there now: whoever began anew has read nothing of it yet, whatever the transcript says. */
  async #readFile() {
    let isAnew
    const startOver = () => {
      this.#startOver()
      isAnew = true
    }
    do {
      isAnew = false
      if (!this.#isTakenBackRead) await this.#recallTakenBack()
      const isBeginning = !this.#hasRead
      const parts = await this.#transcript.read()
      if (parts === null) {
        startOver() // replaced by a shorter file
        this.#titles = {}
        continue
      }
      this.#hasRead ||= parts.length > 0
      if (parts.length === 0 && Date.now() - this.#envReadAt < ENV_AGAIN) continue
      // Of one that the server does not have, it can know items all the same that were in another one before, where they have names of their own.
      if (this.#whole && (this.#leftOut.sharedId || !this.#transcript.isNamedByPlace)) await this.#leftOut.ask(parts.flatMap(({ ids }) => ids))
      // The cleaner has to know first where all of this was said. What is a secret now may have been said before.
      this.#envReadAt = Date.now()
      if (await this.#cleaner.refresh(foldersOf(parts)) && !isBeginning) startOver()
      else if (parts.map((part) => this.#take(part)).includes(true)) startOver()
    } while (isAnew || this.#transcript.behind)
    const named = await this.#named()
    this.#title = this.#cleaner.cleanTitle(named.title, named)
    this.#called = named.isOwnTitle ? createHash('sha256').update(named.title).digest('hex').slice(0, 32) : ''
  }

  /**
   * What was taken back is gone from the server with the next content that it gets, and what was left out of it can be said
   * again, or be in the session's own title. So this comes before anything is cleaned; a session that the server does not
   * have was never cleaned.
   */
  async #recallTakenBack() {
    this.#isTakenBackRead = true
    if (!this.#leftOut.sharedId) return
    for await (const parts of this.#transcript.takenBack()) {
      await this.#leftOut.ask(parts.flatMap(({ ids }) => ids))
      for (const { ids, change } of parts) if (change && this.#leftOut.find(ids, change.item)) this.#clean(ids, change.item)
    }
  }

  /** What the session goes by now that all of the file was read, and whether that is a title of its own. */
  async #named() {
    if (this.#doubtful.size > 0 && !this.#isRenamed) return { title: this.#opening, isOwnTitle: false }
    const title = await ownTitle(this.#session, this.#titles)
    if (title) return { title: this.isRewound ? withoutForkMark(title) : title, isOwnTitle: true }
    return (this.#isBegunAnew || this.#titles.custom) && this.#opening ? { title: this.#opening, isOwnTitle: false } : this.#session
  }

  /**
   * @param {import('./claude-transcript.mjs').Part} part
   * @returns {boolean} whether something that was cleaned before can have a secret in it that was not known then
   */
  #take({ ids, record, mode, change, retrying, isTakenBack, ...titles }) {
    this.#hearTitle(titles)
    if (isTakenBack) this.#forgetAll()
    this.#mode = mode ?? this.#mode
    this.retrying = retrying ?? (change ? null : this.retrying)
    // What tells the account need not be the first thing in the file, and another account can go on with a session.
    const isLate = Boolean(record) && this.#cleaner.learn(record) && this.#whole?.length !== 0
    if (!change) return isLate
    const { item, removed, isNews } = this.#clean(ids, change.item)
    this.#removed.set(item.id, removed)
    this.saidAt = item.failed ? Infinity : Date.parse(item.at) || 0
    // What comes after nothing, once something was said: the chat was taken back to its very beginning.
    if (change.after === null && !change.reset && this.#opening) [this.#opening, this.#isBegunAnew] = ['', true]
    if (item.kind === 'user' && !item.auto) this.#opening ||= asTitle(firstWords([item]) ?? '')
    if (this.#whole) this.#addToWhole(item, change)
    else this.#changes.push({ item, after: change.after, reset: change.reset })
    return isNews || isLate
  }

  /** The chat was taken back to its very beginning. What was read of it and not brought yet is nobody's to see. */
  #forgetAll() {
    if (this.#whole) this.#whole = []
    this.#currentFrom = 0
    this.#changes = []
    this.#opening = ''
    this.#isBegunAnew = true
    this.#removed.clear()
  }

  /** What others get to see of an item. `isNews`: something is a secret now that was not, as it was left out of this one before. */
  #clean(ids, item) {
    const before = this.#whole ? this.#leftOut.find(ids, item) : this.#doubtful.get(item.id)
    if (!before) return { ...this.#cleaner.clean(item), isNews: false }
    const isNews = this.#cleaner.recall(item, before)
    const { isRecalled, ...kept } = this.#cleaner.keep(item, before)
    if (isRecalled) {
      this.#doubtful.delete(item.id)
      this.#leftOut.learned(before)
    } else this.#doubtful.set(item.id, kept.item)
    return { ...kept, isNews }
  }

  #hearTitle(record) {
    const { custom, ai } = this.#titles
    const heard = titlesIn(record)
    if (heard.custom) this.#titles.custom = heard.custom
    if (heard.ai) this.#titles.ai = heard.ai
    const isNew = this.#titles.custom !== custom || ((!custom || withoutForkMark(custom) !== custom) && this.#titles.ai !== ai)
    if (isNew && !this.#whole) this.#isRenamed = true // it is not the one from then
  }

  #addToWhole(item, { after, reset }) {
    if (reset) this.#currentFrom = this.#whole.length
    else this.#whole.length = Math.max(this.#currentFrom, this.#whole.findLastIndex(({ id }) => id === after) + 1)
    this.#whole.push(item)
  }

  async #sendItems(running) {
    if (this.#whole) return this.#sendAll(running)
    if (this.#changes.length === 0) return
    try {
      await this.#upload('POST', { hostId: this.#hostId, changes: this.#changes })
      this.#changes = []
    } catch (error) {
      if (error.code !== 'out_of_sync') throw error
      this.#startOver() // what is there is not what this goes on from
      await this.#readFile()
      await this.#sendAll(running)
    }
  }

  /** Nothing at all is no news: what is there of a chat that was taken back to its beginning stays until something is said in it. */
  async #sendAll(running) {
    if (this.#whole.length === 0) return
    const answer = await this.#upload('PUT', { hostId: this.#hostId, ...this.#all(running) })
    if (answer?.askAgain) this.askAgain()
    else this.isTakenIn()
  }

  #all(running) {
    return { items: this.#whole, currentFrom: this.#currentFrom, claim: claimOf(this.#whole.map(({ at }) => at), this.#stateNow(running)) }
  }

  #stateNow(running) {
    return stateNow(this.#session.id, running && { state: running }, this.#transcript.state)
  }

  /** Others wait for this, so it may take no longer than a slow line needs for that much. `sentAt`: by the clock here, for the server to compare with its own. */
  #upload(method, body) {
    const length = JSON.stringify(body).length
    return this.#link.call(method, `${this.#address}/items`, { ...body, sentAt: Date.now() }, { timeout: 30_000 + Math.round(length / 100) })
  }

  /**
   * Says whether the session is open here. That does not depend on its file, nor on what became of its content.
   * @param {{ startedAt?: number, isInChat?: boolean, noKey?: '' | 'old' | 'changed', failed?: object | null }} [how] since when it is; and whether in one of Orca's chats: into the
   *   sessions of other agents than Claude words get only there, and into Claude's its owner's do while it waits for them.
   *   `noKey`: why nothing but Enter would send words there, see `whyOnlyEnter` in send-key.mjs: of one that asks its owner nothing, that is not told.
   *   `failed`: why there is no answer, where nothing in the conversation says it; with `retry` as long as the agent tries again by itself
   */
  async report(running, { startedAt, isInChat = false, noKey: why = '', failed = null } = {}) {
    const { isEnvMissing: envMissing } = this
    const state = this.#stateNow(running)
    const title = this.#title // without one, the server keeps the one it has
    const mode = modeSince(startedAt, this.#mode)
    const noKey = isInChat || asksNobody(mode) ? '' : why
    const report = `${state} ${mode} ${isInChat} ${noKey} ${envMissing} ${failed?.at ?? ''} ${title}`
    if (report === this.#reported) return
    const { branch, commit } = await gitState(this.#session.cwd)
    await this.#link.call('PUT', `${this.#address}/state`, { hostId: this.#hostId, state, mode, inChat: isInChat, ...(noKey && { noKey }), title, branch, commit, envMissing, ...(this.isRenamed && { isRenamed: true }), ...(failed && { failed: { text: firstOf(this.#cleaner.cleanText(failed.text), MAX_FAILURE), ...(failed.resetsAt && { resetsAt: failed.resetsAt }), ...(failed.retry && { retry: failed.retry }) } }) })
    this.#reported = report
    if (title !== undefined) this.titleIsTold()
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
