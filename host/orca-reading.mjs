/**
 * Reads one session of an agent in orca-agents.mjs, whatever it is kept in: a file that grows line by line, files that are
 * written anew, or a database. Whoever lists sessions and whoever follows one read it here, so that what is no part of a
 * conversation is left out in the same way for both, also of its title.
 */
import { open, readFile, stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { FileFollower, slice } from './files.mjs'
import { AGENTS } from './orca-agents.mjs'
import { captureOrcaJournalSessionViaWorker, enrichSessionFromSidecar, parseAgentSessionFile, resumableStateFactoryFor, whileNoting } from './vendor/orca-readers/readers.mjs'

/** Of a session in one of Orca's chats, after the path of Orca's database. */
export const IN_CHAT = '#orca-journal:'
/** The path of a session in a database: that of the database, and what it is called in there. */
export const IN_DATABASE = /^(.+\.(?:db|sqlite))#([^\\/#:]+)$/

const isPacked = (file) => /\.zstd?$/i.test(file)
/** Whether this Node cannot read it: it has zstd from 22.15 on. */
export const isUnreadable = (file) => isPacked(file) && typeof zlib.createZstdDecompress !== 'function'

/** What reads a session line by line, for one that is a single file which grows; else null. */
export const stateFactoryOf = (candidate) => (AGENTS[candidate.agent].pieces?.(candidate.file.path, []) ? null : resumableStateFactoryFor(candidate))

/** Gives the lines of a file that grows, from where it was read to. */
export const linesOf = (file) => new SameFile(file, isPacked(file) ? new PackedFollower(file) : new FileFollower(file))

/**
 * Reads the whole of a session.
 * @returns {Promise<{ about: object | null, messages: { message: import('./orca-agents.mjs').Message, place: string | number }[], files: string[] }>}
 *   `about`: what Orca knows of it; null for what is no session of a person's. `place`: where a message stands in it. `files`: what it was read from.
 *   `about.openings`: see `openingsOf`
 */
export async function readWhole(candidate) {
  if (stateFactoryOf(candidate)) return readLines(candidate)
  const { result: { about, messages: read }, files } = await whileNoting(() => asOrcaReads(candidate))
  const result = { about: about && { ...about, openings: openingsOf(read) } }
  const { path: at } = candidate.file
  const { pieces, recordsIn, readAll } = AGENTS[candidate.agent]
  const inPieces = pieces?.(at, files)
  if (inPieces) {
    const texts = await Promise.all(inPieces.map((file) => readFile(file, 'utf8')))
    return { ...result, files, messages: messagesIn(texts.flatMap((text) => text.split('\n')), candidate) }
  }
  if (recordsIn) return { ...result, files, messages: messagesIn(recordsIn(await readFile(at, 'utf8')).map((record) => JSON.stringify(record)), { ...candidate, file: { ...candidate.file, path: `${at}l` } }) }
  const [, database, name] = IN_DATABASE.exec(at) ?? []
  const messages = readAll && name && about ? await readAll(database, name) : read
  if (!messages) throw new Error('这个会话现在读不出来') // it is tried again
  return { ...result, files, messages: messages.map((message, place) => ({ message, place })) }
}

function messagesIn(lines, candidate) {
  const [reader, said] = [new LineReader(candidate), new Said()]
  for (const line of lines) said.add(reader.read(line))
  return said.messages
}

async function readLines(candidate) {
  const file = linesOf(candidate.file.path)
  const [reader, said] = [new LineReader(candidate), new Said()]
  for (let lines = await file.read(); lines; lines = file.behind ? await file.read() : null) { // it can be replaced by a shorter one meanwhile
    for (const line of lines) said.add(reader.read(line))
  }
  return { about: await reader.about(), messages: said.messages, files: [candidate.file.path] }
}

/** What is said in a session, line by line, without what was taken back: that is no part of it, also not of its title. As `#wentBack` in orca-transcript.mjs has it for whoever goes on reading. */
class Said {
  messages = []
  /** By the name of a line, of an agent whose chats can be rewound: how many messages there were before it, and with it. */
  #before = new Map()
  #after = new Map()

  /** @param {ReturnType<LineReader['read']>} read */
  add(read) {
    const { name, takesBack, follows } = read
    const left = takesBack !== undefined ? this.#before.get(takesBack) ?? 0 : follows === null ? 0 : this.#after.get(follows)
    this.messages.length = Math.min(this.messages.length, left ?? Infinity)
    if (name !== undefined && !this.#before.has(name)) this.#before.set(name, this.messages.length)
    this.messages.push(...placed(read))
    if (name !== undefined) this.#after.set(name, this.messages.length)
  }
}

/** What was said first in a person's name, as Orca reads it: with all that an agent or an editor said there. Orca can have made the title of that. */
function openingsOf(messages) {
  const theirs = messages.filter(({ role }) => role === 'user').slice(0, OPENINGS)
  return theirs.map(({ blocks = [], text = blocks.map((block) => block.text ?? '').join(' ') }) => text)
}
const OPENINGS = 3

/** Several messages of one line are told apart. */
export const placed = ({ messages, place }) => messages.map((message, nth) => ({ message, place: nth === 0 ? place : `${place}.${nth}` }))

/** As Orca reads it for its search: without the steps that only orca-agents.mjs knows of. */
async function asOrcaReads(candidate) {
  const messages = []
  const sink = { active: true, push: (message) => messages.push(message), reset: () => { messages.length = 0 } }
  const [dbPath, orcaSessionId] = candidate.file.path.split(IN_CHAT)
  if (orcaSessionId) {
    const { session, messages: said } = await captureOrcaJournalSessionViaWorker({ dbPath, orcaSessionId, platform: process.platform })
    return { about: session, messages: said }
  }
  return { about: await completed(candidate, await parseAgentSessionFile(candidate, process.platform, sink)), messages }
}

/** With what stands in other places than the session's own file. */
async function completed(candidate, about) {
  const { session } = await enrichSessionFromSidecar(candidate, about, process.platform)
  return session && (await AGENTS[candidate.agent].complete?.(session, candidate) ?? session)
}

/** What each line of a session says, in the words of Orca's code, with the steps that orca-agents.mjs adds. */
export class LineReader {
  #agent
  #candidate
  #state
  /** What Orca's code made of the line that is being read. */
  #told = []
  #seen = new Set()
  #lines = 0
  #openings = []

  constructor(candidate) {
    this.#candidate = candidate
    this.#agent = AGENTS[candidate.agent]
    this.#state = resumableStateFactoryFor(candidate)?.({ active: true, push: (message) => this.#told.push(message) })
  }

  /**
   * @returns {{ messages: object[], place: number, name?: string, takesBack?: string, follows?: string | null }} `name`: what
   *   the line calls itself. `takesBack`, `follows`: see `Entry`. All three only of an agent whose chats can be rewound
   */
  read(line) {
    const place = ++this.#lines
    this.#told = []
    this.#state?.consumeLine(line)
    if (this.#openings.length < OPENINGS) this.#openings.push(...openingsOf(this.#told))
    const { read, takesBack, follows } = this.#agent
    const record = read || takesBack || follows ? parsed(line) : null
    if (!record) return { messages: this.#told, place }
    const messages = (read?.(line, { record, id: String(place), told: this.#told, seen: this.#seen }) ?? this.#told).filter(Boolean)
    return { messages, place, ...((takesBack || follows) && { name: record.id, takesBack: takesBack?.(record), follows: follows?.(record) }) }
  }

  /** What Orca knows of the session by now; null for one that no person had. */
  about = async () => {
    const about = await completed(this.#candidate, await this.#state.finalize(process.platform))
    return about && { ...about, openings: this.#openings }
  }
}

/**
 * Whether what was read of a file still stands there. A file that only grows is read on from where one was; an agent can
 * also write it anew, longer than before and with something else in it. Its beginning and what was read last tell.
 */
class SameFile {
  #file
  #follower
  #was = ''

  constructor(file, follower) {
    this.#file = file
    this.#follower = follower
  }

  get position() {
    return this.#follower.position
  }

  get changedAt() {
    return this.#follower.changedAt
  }

  get behind() {
    return this.#follower.behind
  }

  /** As `FileFollower.read`; null also when it is another file by now. */
  async read() {
    const { position, changedAt } = this
    if (position > 0 && (await stat(this.#file)).mtimeMs !== changedAt && await this.#mark(position) !== this.#was) return null
    const lines = await this.#follower.read()
    if (this.position !== position) this.#was = await this.#mark(this.position)
    return lines
  }

  async #mark(end) {
    const handle = await open(this.#file)
    try {
      return JSON.stringify([await slice(handle, 0, Math.min(MARK, end)), await slice(handle, Math.max(0, end - MARK), Math.min(MARK, end))])
    } finally {
      await handle.close()
    }
  }
}
const MARK = 4096

/** Reads what is added to a file in pieces that are each packed by themselves, as DeepSeek Harness writes them. */
class PackedFollower {
  #file
  #rest = ''
  position = 0
  changedAt = 0
  behind = false

  constructor(file) {
    this.#file = file
  }

  /** As `FileFollower.read`. */
  async read() {
    const { size, mtimeMs } = await stat(this.#file)
    this.changedAt = mtimeMs
    if (size < this.position) return null
    if (size === this.position) return []
    const handle = await open(this.#file)
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(size - this.position), 0, size - this.position, this.position)
      const text = await promisify(zlib.zstdDecompress)(buffer.subarray(0, bytesRead)).then(String, () => null)
      if (text === null) return [] // a piece is just being written: it is whole the next time
      this.position += bytesRead
      const lines = (this.#rest + text).split('\n')
      this.#rest = lines.pop()
      return lines
    } finally {
      await handle.close()
    }
  }
}

function parsed(line) {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}
