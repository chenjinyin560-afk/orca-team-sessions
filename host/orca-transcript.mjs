/**
 * Follows a session that Orca's code reads for the server's copy of it, as `ClaudeTranscript` does one of Claude's.
 * A file that grows is read on from where one was. Whatever is written anew, or is in a database, is read as a whole
 * when it has changed, and compared: what is new or another one now is told, and nothing else.
 */
import { createHash } from 'node:crypto'
import { SignIns } from './account-files.mjs'
import { AGENTS } from './orca-agents.mjs'
import { OrcaConversation } from './orca-conversation.mjs'
import { foldersOf, ownTitle, stateOf } from './orca-files.mjs'
import { LineReader, linesOf, placed, readWhole, stateFactoryOf } from './orca-reading.mjs'

/**
 * A session that takes long to read as a whole is read that many times less often than it takes, so that this program can do
 * something else. That holds, too, when it could not be read: a large file is just being written then, and not whole yet.
 */
const REST = 10
const AT_LEAST = 1_000

/** @param {Awaited<ReturnType<typeof import('./orca-files.mjs').describe>>} session @param {{ keepsPictures?: boolean }} [how] see `OrcaConversation` */
export const followSession = (session, how) => (stateFactoryOf(session.candidate) ? new GrowingTranscript(session, how) : new WholeTranscript(session, how))

/** What all have in common: what a session is called, which folders it is in and whose account its agent runs with, told once each. */
class OrcaTranscript {
  #signIns
  #folders
  #title

  constructor({ id, kind, folders, title, isOwnTitle }, { keepsPictures = false } = {}) {
    this.agent = { ...AGENTS[kind], keepsPictures }
    this.conversation = new OrcaConversation(id, this.agent)
    this.#signIns = new SignIns(kind)
    this.#folders = new Set(folders)
    this.#title = isOwnTitle ? title : null
  }

  /** Its items are called after the session, their place in it, and when they were said: those of one that the server does not have are nobody's business there, and no other session has any of the same name. */
  get isNamedByPlace() {
    return true
  }

  /** What the session is at, its files do not say. Orca knows it, of those that it has open: see `Library.hear`. */
  get state() {
    return undefined
  }

  /** What was taken back is in nothing that is read here, or was told before. @returns {AsyncGenerator<import('./claude-transcript.mjs').Part[]>} */
  async * takenBack() {}

  /** @param {object | null} about what Orca knows of it by now @param {object[]} words the items that Orca may have made the title of */
  async news(about, words) {
    const signIns = await this.#signIns.news()
    const folders = about ? foldersOf(about.cwd, this.conversation).filter((folder) => !this.#folders.has(folder)) : []
    for (const folder of folders) this.#folders.add(folder)
    const title = about && ownTitle(about, words)
    const isNew = title && title !== this.#title
    if (isNew) this.#title = title
    return [...signIns, ...folders.map((cwd) => ({ ids: [], cwd, change: null })), ...(isNew ? [{ ids: [], customTitle: title, change: null }] : [])]
  }
}

const partOf = (change) => ({ ids: [change.item.id], change })
/** All that was told before is no part of the chat any more, also what is told together with this and stands before it. */
const TAKEN_BACK = { ids: [], change: null, isTakenBack: true }

/** One that is a file which is written line by line. */
class GrowingTranscript extends OrcaTranscript {
  #file
  #reader
  /** What people said first and last. */
  #words = []
  /** By the name of a line, of an agent whose chats can be rewound: which item was the last before it, and which with it. */
  #before = new Map()
  #after = new Map()
  #changes = []

  constructor(session, how) {
    super(session, how)
    this.#file = linesOf(session.candidate.file.path)
    this.#reader = new LineReader(session.candidate)
  }

  /** As `keptIn` measures it. */
  get size() {
    return this.#file.position
  }

  get changedAt() {
    return this.#file.changedAt
  }

  get behind() {
    return this.#file.behind
  }

  async read() {
    const lines = await this.#file.read()
    if (lines === null) return null
    if (lines.length === 0) return []
    const read = lines.map((line) => this.#reader.read(line))
    const about = await this.#reader.about()
    const parts = read.flatMap((one) => [...this.#wentBack(one), ...this.#add(one, about?.model ?? '').map(partOf)])
    const changes = parts.slice(parts.lastIndexOf(TAKEN_BACK) + 1).flatMap(({ change }) => change ?? [])
    const words = [...parts.includes(TAKEN_BACK) ? [] : this.#words, ...changes.map(({ item }) => item).filter(({ kind }) => kind === 'user')]
    this.#words = words.filter((_, at) => at < 3 || at >= words.length - 3)
    return [...await this.news(about, this.#words), ...parts]
  }

  #add(read, model) {
    const { name } = read
    if (name !== undefined && !this.#before.has(name)) this.#before.set(name, this.conversation.lastId)
    const changes = placed(read).flatMap(({ message, place }) => this.conversation.add(message, place, model))
    if (name === undefined) return changes
    this.#after.set(name, this.conversation.lastId)
    this.#changes.push(...changes)
    return changes
  }

  /** The chat goes on from another place than its end. */
  #wentBack({ takesBack, follows }) {
    const to = takesBack !== undefined ? this.#before.get(takesBack) ?? null : follows === null ? null : this.#after.get(follows)
    return to === undefined || to === this.conversation.lastId ? [] : this.#rewindTo(to)
  }

  /** The last item that is left is told once more: whatever came after it is gone then, also before anything else is said. Where none is left, that is told. */
  #rewindTo(id) {
    this.conversation.rewindTo(id)
    this.#changes.length = this.#changes.findLastIndex(({ item }) => item.id === id) + 1
    return id === null ? [TAKEN_BACK] : this.#changes.slice(-1).map(partOf)
  }
}

/** One that is read as a whole each time. */
class WholeTranscript extends OrcaTranscript {
  #session
  /** What it was read from, and how that was then. */
  #files
  #stamp = null
  #notBefore = 0
  /** What was told: what each item is called, and what tells it from another one. */
  #told = []
  /** How large a list of all sessions found it last: it may have grown since, and no more than that is known to be read. */
  #listed = 0
  /** As such a list measures it. One in a database has no size of its own, and to look for it means to go through all others: so it is what the last list said before this was read. */
  size = 0
  changedAt = 0
  behind = false

  constructor(session, how) {
    super(session, how)
    this.#session = session
    this.#files = session.files
  }

  /** @param {number} size what a list says of it that was made just now */
  wasListed(size) {
    this.#listed = size
  }

  async read() {
    if (performance.now() < this.#notBefore) return []
    const listed = this.#listed
    const { stamp, changedAt } = await stateOf(this.#files)
    if (stamp === this.#stamp) {
      this.size = listed
      return []
    }
    const begun = performance.now()
    const { id } = this.#session
    const { about, messages, files } = await readWhole(this.#session.candidate).finally(() => {
      this.#notBefore = performance.now() + Math.max(AT_LEAST, REST * (performance.now() - begun))
    })
    if (!about) throw new Error('这个会话现在读不出来') // it is tried again
    this.conversation = new OrcaConversation(id, this.agent)
    const changes = messages.flatMap(({ message, place }) => this.conversation.add(message, place, about.model ?? ''))
    Object.assign(this, { size: listed, changedAt })
    this.#files = files.length > 0 ? files : this.#files
    this.#stamp = stamp
    return [...await this.news(about, changes.map(({ item }) => item)), ...this.#newsAmong(changes).map(partOf)]
  }

  /** From the first one on that is another one now: whatever came after that, before, is gone with it. */
  #newsAmong(changes) {
    const now = changes.map(({ item }) => `${item.id} ${createHash('sha256').update(JSON.stringify(item)).digest('base64')}`)
    const same = now.findIndex((one, at) => one !== this.#told[at])
    const from = same === -1 ? now.length : same
    const isShorter = from === now.length && this.#told.length > now.length
    this.#told = now
    return changes.slice(isShorter ? Math.max(from - 1, 0) : from)
  }
}
