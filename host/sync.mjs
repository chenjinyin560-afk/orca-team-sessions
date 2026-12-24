/** Keeps the team server's copy of one session like the session's file on this computer. */
import { ConversationReader, OLD_RESULT } from './conversation.mjs'
import { asTitle, FileFollower, foldersOf, gitState, parse } from './files.mjs'
import { LeftOut } from './left-out.mjs'

/** The computer that counts for a session looks every second for what is new, and may have to try twice. */
export const HEAD_START = 5_000
/** While nothing is said, the `.env` files are read again this often: what was said can be written there afterwards. */
const ENV_AGAIN = 5_000
const NO_TITLE = '没有标题'

export class SessionSync {
  #session
  #address = ''
  #link
  #hostId
  #cleaner
  #follower
  #reader
  /** The whole conversation, while the server needs all of it; null once it only needs changes. */
  #whole
  /** Where in `#whole` the part since the last compaction starts. */
  #currentFrom
  #changes
  /** What the server has of the items that passwords were left out of. */
  #leftOut
  /** What the file said last, also while it cannot be read or sent. */
  #titles = {}
  /** The session's own title could have a password in it: one was left out before, and nobody can tell any more what it was. */
  #isDoubtful = false
  /** What a person said first, with nothing in it that has to be left out. */
  #opening = ''
  /** Its title since all of the file was read; until then it is not known what has to be left out of that. */
  #title
  /** When the cleaner last looked at the `.env` files. */
  #envReadAt = 0
  #reported = null
  /** How many secrets and account details were left out. */
  removed = 0

  /**
   * @param {{ session: { file: string, cwd: string, title: string }, hostId: string, link: import('./link.mjs').ServerLink,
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

  /** How much of the file was read, and when it last changed. */
  get position() {
    return this.#follower.position
  }

  get changedAt() {
    return this.#follower.changedAt
  }

  get title() {
    return this.#title ?? this.#cleaner.cleanTitle(this.#session.title)
  }

  /** Whether the server still needs all of it. */
  get isWhole() {
    return this.#whole !== null
  }

  /** Whether it has been in projects whose passwords this computer could not read any more. */
  get isEnvMissing() {
    return this.#cleaner.isEnvMissing
  }

  /** Whether the server can tell what was left out of what it has. If not, that comes back once a `.env` has changed or is gone. */
  canTellLeftOut() {
    return this.#leftOut.canTell()
  }

  /** All of the conversation, for the server to take in at once. */
  async read(state) {
    await this.#readFile()
    return { title: this.title, removed: this.removed, envMissing: this.isEnvMissing, ...this.#all(state) }
  }

  /** The server took in what `read` returned: from now on it only needs changes. */
  isTakenIn() {
    this.#whole = null
    this.#leftOut.forget()
  }

  /** Brings what was said up to date on the server. After an error, the next call sends everything again. */
  async update(state) {
    try {
      await this.#readFile()
      await this.#sendItems(state)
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
    this.#follower = new FileFollower(this.#session.file)
    this.#reader = new ConversationReader()
    this.#whole = []
    this.#currentFrom = 0
    this.#changes = []
    this.#reported = null
    this.#isDoubtful = false
    this.#opening = ''
    this.removed = 0
  }

  async #readFile() {
    do {
      const { position } = this
      const lines = await this.#follower.read()
      if (lines === null) {
        this.#startOver() // replaced by a shorter file
        this.#titles = {}
        continue
      }
      const records = lines.map(parse).filter(Boolean)
      if (records.length === 0 && Date.now() - this.#envReadAt < ENV_AGAIN) continue
      if (this.#whole) await this.#leftOut.ask(records.flatMap(namesOf))
      // The cleaner has to know first where all of this was said. What is a secret now may have been said before.
      this.#envReadAt = Date.now()
      if (await this.#cleaner.refresh(foldersOf(records)) && position > 0) this.#startOver()
      else if (records.map((record) => this.#take(record)).includes(true)) this.#startOver()
    } while (this.#follower.behind)
    const title = this.#isDoubtful ? this.#opening || NO_TITLE : this.#titles.custom ?? this.#titles.ai ?? this.#session.title
    this.#title = this.#cleaner.cleanTitle(title)
  }

  /** @returns {boolean} whether something that was cleaned before can have a secret in it that was not known then */
  #take(record) {
    this.#hearTitle(record)
    // What tells the account need not be the first thing in the file, and another account can go on with a session.
    const isLate = this.#cleaner.learn(record) && this.#whole?.length !== 0
    const change = this.#reader.read(record)
    if (!change) return isLate
    const before = this.#whole && this.#leftOut.find(namesOf(record))
    const isNews = Boolean(before) && this.#cleaner.recall(change.item, before)
    const { item, removed, isRecalled = true } = before ? this.#cleaner.keep(change.item, before) : this.#cleaner.clean(change.item)
    this.removed += removed
    if (!isRecalled) this.#isDoubtful = true
    if (this.#whole) this.#addToWhole(item, change)
    else this.#changes.push({ item, after: change.after, reset: change.reset })
    return isNews || isLate
  }

  #hearTitle({ customTitle, aiTitle }) {
    const { custom, ai } = this.#titles
    if (customTitle) this.#titles.custom = customTitle
    if (aiTitle) this.#titles.ai = aiTitle
    const isNew = this.#titles.custom !== custom || (!custom && this.#titles.ai !== ai)
    if (isNew && !this.#whole) this.#isDoubtful = false // it is not the one from then
  }

  #addToWhole(item, { after, reset }) {
    if (reset) {
      this.#whole = this.#whole.map(shortened)
      this.#currentFrom = this.#whole.length
    } else {
      this.#whole.length = Math.max(this.#currentFrom, this.#whole.findLastIndex(({ id }) => id === after) + 1)
    }
    this.#whole.push(item)
    if (item.kind === 'user' && !item.auto) this.#opening ||= asTitle(item.blocks.find(({ t }) => t === 'text')?.text ?? '')
  }

  async #sendItems(state) {
    if (this.#whole) return this.#sendAll(state)
    if (this.#changes.length === 0) return
    try {
      await this.#upload('POST', { hostId: this.#hostId, changes: this.#changes })
      this.#changes = []
    } catch (error) {
      if (error.code !== 'out_of_sync') throw error
      this.#startOver() // what is there is not what this goes on from
      await this.#readFile()
      await this.#sendAll(state)
    }
  }

  async #sendAll(state) {
    await this.#upload('PUT', { hostId: this.#hostId, ...this.#all(state) })
    this.isTakenIn()
  }

  #all(state) {
    return { items: this.#whole, currentFrom: this.#currentFrom, claim: claimOf(this.#whole.map(({ at }) => at), state) }
  }

  /** Others wait for this, so it may take no longer than a slow line needs for that much. */
  #upload(method, body) {
    const length = JSON.stringify(body).length
    return this.#link.call(method, `${this.#address}/items`, body, { timeout: 30_000 + Math.round(length / 100) })
  }

  /** Says whether the session is open here. That does not depend on its file, nor on what became of its content. */
  async report(state) {
    const { isEnvMissing: envMissing } = this
    const title = this.#title // without one, the server keeps the one it has
    const report = `${state} ${envMissing} ${title}`
    if (report === this.#reported) return
    const { branch, commit } = await gitState(this.#session.cwd)
    await this.#link.call('PUT', `${this.#address}/state`, { hostId: this.#hostId, state, title, branch, commit, envMissing })
    this.#reported = report
  }
}

/** What the server may call the item of this record: what was said before a chat was rewound has another id since. */
const namesOf = ({ uuid, forkedFrom }) => [uuid, forkedFrom?.messageUuid].filter(Boolean)

/** A long result keeps its beginning, and says how much more there was. */
function shortened(item) {
  const cut = (block) => ({ ...block, text: block.text.slice(0, OLD_RESULT), more: (block.more ?? 0) + block.text.length - OLD_RESULT })
  return { ...item, blocks: item.blocks.map((block) => (block.t === 'result' && block.text.length > OLD_RESULT ? cut(block) : block)) }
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
