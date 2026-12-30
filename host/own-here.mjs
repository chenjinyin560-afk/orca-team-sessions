/**
 * One's own sessions as this computer has them, for their owner alone: to be read, and to be gone on with, though they
 * are on no server. For the panel in the Orca here, nothing of them goes there by that, and the server does not hear of
 * it; for the one on another computer of theirs it passes on what is asked for, and keeps none of it. What is shown and
 * copied is what others would see if it were shared.
 */
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isClaude, sourceOf } from './agents.mjs'
import { createPortable, storeOf } from './clean.mjs'
import { cleanerOf } from './cleaners.mjs'
import { doingIn } from './doing.mjs'
import { claudeDirs, gitState, newestFiles } from './files.mjs'
import { lastModel } from './gist.mjs'
import { leftBehind } from './left-behind.mjs'
import { aboutSession } from './library.mjs'
import { picturesIn } from './pictures.mjs'
import { describeSession, followSession, readSession } from './sessions.mjs'
import { SessionSync } from './sync.mjs'

/** In the place of the connection to a server. */
const NOWHERE = { call: async () => null }
/** So many stay as they were read, so that only what is new has to be read the next time: of those that wait for their owner, and the one that is open. */
const KEPT = 8
/** To find the file of one of Claude's, all of them are looked through, and there can be thousands: once in so long, as long as it is where it was. */
const LOOKED = 30_000

const nothingRead = () => new Error('没有读到这个会话的内容：这台电脑上没有它的记录，或者里面还没有人说过话')

export class OwnHere {
  /** By what a session is called, the one that was asked for last at the end. */
  #reading = new Map()
  /** The files of all of Claude's sessions, by session, and when they were looked for. */
  #files = { at: -Infinity, all: new Map() }
  /** One thing at a time: a session must not be read by two at once. */
  #queue = Promise.resolve()

  /**
   * As the server gives those that it has: up to `limit` of the newest before the place `before`, the oldest first, each
   * with its place. After the session was rewound, a place can have something else in it.
   * @param {string} sessionId what it is called on a server, see agents.mjs
   * @param {{ before?: number | null, after?: number, limit: number, goesOut?: boolean }} how `goesOut`: to Feishu, and so without the secrets that this computer knows
   * @returns {Promise<any[]>}
   */
  async items(sessionId, { before, after = 0, limit, goesOut = false }) {
    const { session, content: { items } } = await this.#read(sessionId)
    const end = Math.min(items.length, (before ?? Infinity) - 1)
    const first = Math.max(0, after, end - limit)
    const wanted = items.slice(first, end)
    const cleaner = goesOut && wanted.length > 0 ? await cleanerOf(session) : null
    return wanted.map((item, at) => ({ seq: first + at + 1, ...(cleaner ? cleaner.clean(item).item : item) }))
  }

  /** What there is to know of it for whoever goes on with it. `leftBehind`: as the server says it of those that it has. @param {import('./folders.mjs').Folders} folders */
  async about(sessionId, folders) {
    const read = await this.#read(sessionId)
    return { ...await this.#aboutRead(read, folders), leftBehind: leftBehind(read.content.items) }
  }

  async #aboutRead({ session, content }, folders) {
    return { ...aboutSession(session, await gitState(session.cwd), await folders.repositoryOf(session.cwd)), title: content.title }
  }

  /** For a list that has it because it waits for its owner: what it is called, and what it is at. */
  async waiting(sessionId, folders) {
    const read = await this.#read(sessionId)
    const [{ title, project, branch, usedAt }, { items, currentFrom }] = [await this.#aboutRead(read, folders), read.content]
    return { title, project, branch, ...(read.session.byProgram && { byProgram: true }), updatedAt: Math.floor(usedAt), model: lastModel(items), messages: items.length, doing: doingIn(items.slice(currentFrom)) }
  }

  /** The same as the server hands out of one that it has: what its agent still has in mind, which is all since the last compaction. `everything`: also what was before. */
  async handOut(sessionId, owner, folders, { everything = false } = {}) {
    const read = await this.#read(sessionId)
    const [{ title, remote, branch, commit, version }, { items, currentFrom }] = [await this.#aboutRead(read, folders), read.content]
    if (items.length === currentFrom) throw nothingRead()
    return { session: { owner, title, remote, branch, commit, version }, items: items.slice(currentFrom), ...(everything && { earlier: items.slice(0, currentFrom) }) }
  }

  /** The pictures in one that is on this computer, by the item that each was given with, under every name that a server may have for that. @returns {Promise<Map<string, object[]>>} see pictures.mjs */
  async pictures(sessionId) {
    const found = new Map()
    const session = await this.#sessionOf(sessionId)
    if (!session) return found
    const transcript = followSession(session, { keepsPictures: true })
    do {
      for (const { ids, change } of await transcript.read() ?? []) {
        const its = change ? picturesIn(change.item) : []
        if (its.length > 0) for (const id of [change.item.id, ...ids]) found.set(id, its)
      }
    } while (transcript.behind)
    return found
  }

  #read(sessionId) {
    const turn = this.#queue.then(() => this.#readNow(sessionId))
    this.#queue = turn.catch(() => {})
    return turn
  }

  async #readNow(sessionId) {
    const session = await this.#sessionOf(sessionId)
    if (!session) throw nothingRead()
    const known = this.#reading.get(sessionId)
    this.#reading.delete(sessionId)
    // Another account's folder can have a copy of its own that goes on: that is another file.
    const sync = known?.file === session.file ? known.sync : syncOf(session)
    const content = await sync.read()
    this.#reading.set(sessionId, { file: session.file, sync })
    if (this.#reading.size > KEPT) this.#reading.delete(this.#reading.keys().next().value)
    return { session, content }
  }

  async #sessionOf(sessionId) {
    if (!isClaude(sourceOf(sessionId).agent)) return readSession(sessionId)
    const file = await this.#stillThere(sessionId) ?? await this.#lookedFor(sessionId)
    return file ? describeSession(file, { byPrograms: true }) : null
  }

  /** Where it was found lately, as it is now; null when it is to be looked for: it is gone, or another file, or somebody can have a newer copy by now. */
  async #stillThere(sessionId) {
    const known = performance.now() - this.#files.at < LOOKED ? this.#files.all.get(sessionId) : undefined
    const now = known && await stat(known.file).catch(() => null)
    return now?.ino === known?.ino && now ? { ...known, size: now.size, mtimeMs: now.mtimeMs } : null
  }

  async #lookedFor(sessionId) {
    this.#files = { all: new Map((await newestFiles(claudeDirs())).map((file) => [file.id, file])), at: performance.now() }
    return this.#files.all.get(sessionId)
  }
}

function syncOf(session) {
  const portable = createPortable({ projectRoot: session.cwd, home: homedir(), storeDir: storeOf(session) })
  return new SessionSync({ session, hostId: '', link: NOWHERE, portable })
}
