/**
 * Finds, describes and follows Codex's session files on this computer. Where they are and what they are called is as Orca
 * knows it: see the first lines of `vendor/orca-readers/readers.mjs`.
 *
 * A session can be several files. When a chat is rewound, Codex goes on in a new one, whose first line says after how much
 * of which file it begins (`history_base`); what came after that in the other one was taken back.
 */
import { open, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { accountOf, SignIns } from './account-files.mjs'
import { codexHomes } from './agent-homes.mjs'
import { agentOf, sourceIdOf, sourceOf } from './agents.mjs'
import { CodexConversationReader } from './codex-conversation.mjs'
import { atEdge, FileFollower, filesBelow, firstWords, parse, slice, titlesIn } from './files.mjs'
import { lastModel, lastSaid, saidAtEnds } from './gist.mjs'

export const CODEX = agentOf('codex')
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const IS_UUID = new RegExp(`^${UUID}$`, 'i')
/** `rollout-<when>-<thread>.jsonl`; a file in which a rewound chat goes on has an id of its own after that of the thread. */
const FILE_NAME = new RegExp(`^rollout-[\\dT-]+-(${UUID})(?:_(${UUID}))?\\.jsonl(\\.zst)?$`)
/** The first line has Codex's own instructions in it. */
const FIRST_LINE = 64 * 1024
/** How long a turn that began and did not end still counts as going on after the last word in its file: whoever ends Codex ends no turn. Less than the time for which the library goes on looking at the file. */
const SILENCE = 5 * 60_000
/** Codex compresses what was not used for a week. Node can read that from 22.15 on. */
const canUnpack = typeof zlib.zstdDecompress === 'function'
const unpacked = async (file) => {
  if (!canUnpack) throw new Error('这个 Codex 会话有一段压缩过，这台电脑上的 Node 太旧，读不了。换成 22.15 以上的 Node 再试')
  return promisify(zlib.zstdDecompress)(await readFile(file))
}

/**
 * Every session file in the folder of this name in each home. Homes can share that folder.
 * @returns {Promise<{ file: string, thread: string, part: string, isPacked: boolean }[]>} `part`: what this one file is called
 */
async function filesIn(name) {
  const folders = await Promise.all(codexHomes().map((home) => realpath(path.join(home, name)).catch(() => null)))
  const files = await Promise.all([...new Set(folders.filter(Boolean))].map(filesBelow))
  return files.flat().flatMap((file) => {
    const [isOne, thread, part = thread, packed] = FILE_NAME.exec(path.basename(file)) ?? []
    return isOne ? [{ file, thread, part, isPacked: Boolean(packed) }] : []
  })
}

/**
 * All sessions, the newest first, as `newestFiles` gives Claude's. `size` is that of all files of a session, `before` that
 * of those before the last one. `isUnreadable`: it is compressed, and this Node cannot read that.
 *
 * What a person archives in Codex is put into another folder, and is no longer among them. Of a rewound chat, that can be
 * its newest file alone: what is left of it here goes on with what was taken back.
 */
export async function newestSessions() {
  const [here, archived] = await Promise.all(['sessions', 'archived_sessions'].map(filesIn))
  const found = await Promise.all(here.map(async (one) => {
    const info = await stat(one.file).catch(() => null)
    return info && { ...one, size: info.size, mtimeMs: info.mtimeMs, ino: info.ino }
  }))
  // The same file can be there twice: in the homes of two accounts, or as it was and compressed.
  const parts = new Map()
  for (const one of found.filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs || a.isPacked - b.isPacked)) if (!parts.has(one.part)) parts.set(one.part, one)
  const archivedOf = byThread(archived)
  return [...byThread(parts.values())].flatMap(([thread, itsParts]) => {
    const newest = itsParts.reduce(laterOf)
    return archivedOf.get(thread)?.some((one) => isLater(one, newest)) ? [] : [sessionFrom(newest, itsParts)]
  }).sort((a, b) => b.mtimeMs - a.mtimeMs)
}

function byThread(files) {
  const threads = new Map()
  for (const one of files) threads.set(one.thread, [...threads.get(one.thread) ?? [], one])
  return threads
}

function sessionFrom({ thread, file, part, isPacked, mtimeMs, ino, size: last }, parts) {
  const size = parts.reduce((sum, one) => sum + one.size, 0)
  return { id: sourceIdOf(CODEX, thread), file, part, isPacked, mtimeMs, ino, size, before: size - last, isUnreadable: !canUnpack && parts.some((one) => one.isPacked) }
}

/** The file that has the name of the thread alone is the first; the ids of the others begin with when they were made. */
const isLater = (one, other) => one.part !== one.thread && (other.part === other.thread || one.part > other.part)
const laterOf = (one, other) => (isLater(other, one) ? other : one)

export async function findSession(id) {
  const file = (await newestSessions()).find((one) => one.id === id)
  return file ? describe(file) : null
}

/**
 * What the first line of a file says never changes: whether a program or another agent had the session, and after how much
 * of which other file this one goes on.
 * @type {Map<string, { byProgram: boolean, byAgent: boolean, base: { part: string, end: number } | null }>}
 */
const beginnings = new Map()

async function beginningOf({ file, isPacked }, textOf) {
  if (beginnings.has(file)) return beginnings.get(file)
  const line = await firstLineOf(await textOf({ file, isPacked }))
  if (!line) return null // it is just being written
  const reader = new CodexConversationReader()
  reader.read(line)
  const { byProgram, byAgent } = reader.about
  const beginning = { byProgram, byAgent, base: baseFrom(parse(line)?.payload?.history_base) }
  beginnings.set(file, beginning)
  return beginning
}

/**
 * After how much of which file a rewound chat goes on. Where that is not said as Orca wants it (`historyPosition` in its
 * codex-local-history.ts), nobody can tell what was taken back, and the session is not read at all.
 */
function baseFrom(written) {
  if (written === undefined || written === null) return null
  const { thread_id: part, end_byte_offset: end } = written
  if (!IS_UUID.test(part) || !Number.isSafeInteger(end) || end < 1) throw new Error('这个会话回退过，文件里没有写清回退到哪里')
  return { part: part.toLowerCase(), end }
}

/**
 * What a session's conversation is read from, the oldest file first: all of the last one, and of each one before it only
 * the beginning, up to `end`.
 * @returns {Promise<{ file: string, part: string, isPacked: boolean, end?: number }[]>}
 */
async function partsOf(session, textOf) {
  const parts = [session]
  for (let { base } = await beginningOf(session, textOf); base;) {
    const { part, end } = base
    const all = [...await filesIn('sessions'), ...await filesIn('archived_sessions')].filter((one) => one.part === part)
    const before = all.find(({ isPacked }) => !isPacked) ?? all[0]
    if (!before || parts.some(({ file }) => file === before.file)) throw new Error('这个会话回退过，回退以前的文件没有找到')
    parts.unshift({ file: before.file, part, isPacked: before.isPacked, end })
    const beginning = await beginningOf(before, textOf)
    if (!beginning) throw new Error('这个会话回退过，回退以前的文件现在读不出来')
    base = beginning.base
  }
  return parts
}

/**
 * What was taken back of a chat that goes on in the last of these parts: the rest of each of the others, and all of the
 * files in which it went on in between. `from`: where that begins in the file.
 * @param {string} thread
 * @param {{ file: string, part: string, isPacked: boolean, end?: number }[]} parts as `partsOf` gives them
 * @returns {Promise<{ file: string, isPacked: boolean, from: number }[]>}
 */
async function takenBackOf(thread, parts) {
  if (parts.length === 1) return []
  const others = new Map()
  for (const one of [...await filesIn('sessions'), ...await filesIn('archived_sessions')].sort((a, b) => b.isPacked - a.isPacked)) {
    if (one.thread === thread && !parts.some(({ part }) => part === one.part)) others.set(one.part, one)
  }
  return [...parts.slice(0, -1).map(({ end, ...one }) => ({ ...one, from: end })), ...[...others.values()].map((one) => ({ ...one, from: 0 }))]
}

/**
 * Files stay open for as long as `work` reads in them. Each is opened when it is first asked for, and only once: a
 * compressed one is unpacked as a whole for that.
 * @template T
 * @param {(textOf: (one: { file: string, isPacked: boolean }) => ReturnType<typeof openText>) => Promise<T>} work
 * @returns {Promise<T>}
 */
async function reading(work) {
  /** @type {Map<string, ReturnType<typeof openText>>} */
  const texts = new Map()
  try {
    return await work((one) => {
      if (!texts.has(one.file)) texts.set(one.file, openText(one))
      return texts.get(one.file)
    })
  } finally {
    for (const text of texts.values()) await text.then(({ close }) => close(), () => {}) // `work` heard why one could not be opened
  }
}

async function openText({ file, isPacked }) {
  if (isPacked) {
    const text = await unpacked(file)
    return { size: text.length, read: async (from, length) => text.subarray(from, from + length).toString('utf8'), close: async () => {} }
  }
  const handle = await open(file)
  return { size: (await handle.stat()).size, read: (from, length) => slice(handle, from, length), close: () => handle.close() }
}

/** Empty while it is not written to its end. */
async function firstLineOf({ size, read }) {
  const [line, ...rest] = await atEdge(size, async (length) => (await read(0, length)).split('\n'), (lines) => lines.length > 1, FIRST_LINE)
  return rest.length > 0 ? line : ''
}

/** What is said at one end of a part, as far as `isEnough` wants to know. How a file is to be read is in its first line. */
async function endOf(part, isFirst, isEnough, textOf) {
  const text = await textOf(part)
  const size = Math.min(text.size, part.end ?? Infinity)
  const beginning = await firstLineOf(text)
  return atEdge(size, async (length) => {
    const reader = new CodexConversationReader()
    const lines = (await text.read(isFirst ? 0 : size - length, length)).split('\n')
    const items = [beginning, ...lines].flatMap((line) => reader.read(line)).flatMap(({ change }) => change?.item ?? [])
    return { items, reader, account: parse(beginning), isWhole: length === size }
  }, isEnough)
}

/**
 * What is known about a session, as `describe` in files.mjs gives it; null for one that is empty, or that no person had.
 * With `byPrograms`, one that a program ran on its own is described like any other; one that another agent had is not.
 * @param {{ byPrograms?: boolean }} [how]
 */
export const describe = (session, how) => reading((textOf) => describeFrom(session, textOf, how))

async function describeFrom(session, textOf, { byPrograms = false } = {}) {
  const { id, file, ino, before, mtimeMs } = session
  const beginning = !session.isUnreadable && await beginningOf(session, textOf)
  // Of what another agent had, the reader takes nothing: to find that out would mean to read all of it.
  if (!beginning || beginning.byAgent || (beginning.byProgram && !byPrograms)) return null
  const parts = await partsOf(session, textOf)
  const { custom: name } = titlesIn({ customTitle: await nameOf(sourceOf(id).id) })
  // A chat can have been taken back to before its first question: what was said first is in a later file then.
  const isBegun = ({ items }) => firstWords(items)
  const heads = []
  for (const part of parts) {
    heads.push(await endOf(part, true, isBegun, textOf))
    if (isBegun(heads.at(-1))) break
  }
  const [first, { items: opening }] = [heads[0], heads.at(-1)]
  const isEnded = ({ items }) => lastSaid(items)
  const last = await endOf(parts.at(-1), false, isEnded, textOf)
  // Where a chat was just rewound, nothing is said in the last file yet: what was said last is in one before it.
  let newest = last.items
  for (let at = parts.length - 2; newest.length === 0 && at >= 0; at--) newest = (await endOf(parts[at], false, isEnded, textOf)).items
  const folders = [...new Set([...heads, last].flatMap(({ reader }) => [...reader.folders]))]
  const own = name || first.reader.about.title
  const title = own || firstWords(opening)
  if (folders.length === 0 || !title || newest.length === 0) return null
  const { cwd, branch, updatedAt, version } = last.reader.about
  // A turn that began before what was read of it here still goes on.
  const isAtWork = last.reader.isAtWork ?? !last.isWhole
  return {
    id, file, ino, before, parts, cwd: folders[0], folder: cwd || folders[0], folders, title, version, branch, updatedAt: Date.parse(updatedAt) || mtimeMs, copiedFrom: null,
    isOwnTitle: Boolean(own),
    said: lastSaid(newest),
    ...saidAtEnds(opening, newest),
    times: newest.map(({ at }) => at), // when the newest things were said
    model: lastModel(newest) || lastModel(opening),
    accountRecords: [first.account, last.account, await accountOf(CODEX.kind)],
    state: stateFrom(isAtWork, mtimeMs),
    byProgram: beginning.byProgram
  }
}

/** Whether a chat goes on from a place in another file before which nothing was said, and nothing was said since. Whatever cannot be read, is no such one. */
export const isTakenBackWhole = (session) => reading(async (textOf) => {
  const beginning = session.isUnreadable ? null : await beginningOf(session, textOf)
  if (!beginning?.base) return false
  const said = ({ items }) => items.length > 0
  const all = []
  for (const part of await partsOf(session, textOf)) all.push(await endOf(part, true, said, textOf))
  return all.every((one) => one.isWhole && !said(one))
})

/** All that is written of a session as one file would have it: without what was taken back of it. The first line says what the last file says of itself, without where that one goes on from. @returns {Promise<string[]>} */
export const linesOf = (session) => reading(async (textOf) => {
  const parts = await partsOf(session, textOf)
  const texts = await Promise.all(parts.map(async (part) => {
    const { size, read } = await textOf(part)
    return (await read(0, Math.min(size, part.end ?? Infinity))).split('\n').filter(Boolean)
  }))
  const { payload: { history_base: _, ...payload } } = parse(texts.at(-1)[0])
  return [JSON.stringify({ ...parse(texts[0][0]), payload }), ...texts.flatMap(([, ...rest]) => rest)]
})

/** Whether Codex runs, its files do not say, nor whether it waits for its owner; only that a turn goes on. */
export const stateFrom = (isAtWork, changedAt) => (isAtWork && Date.now() - changedAt < SILENCE ? 'working' : 'closed')

/** What sessions are called in Codex, by the file in which it notes that, as it was last. */
const names = new Map()

/** What Codex calls a session, which a person or Codex itself chose; empty for one that has no name. */
export async function nameOf(thread) {
  for (const home of codexHomes()) {
    const file = path.join(home, 'session_index.jsonl')
    const { mtimeMs } = await stat(file).catch(() => ({ mtimeMs: 0 }))
    if (names.get(file)?.mtimeMs !== mtimeMs) {
      const lines = mtimeMs ? (await readFile(file, 'utf8').catch(() => '')).split('\n').map(parse).filter((one) => one?.thread_name) : []
      names.set(file, { mtimeMs, byThread: new Map(lines.map((one) => [one.id, one.thread_name])) }) // the last one counts
    }
    const name = names.get(file).byThread.get(thread)
    if (name) return name
  }
  return ''
}

/** Reads one part after the other; a compressed one at once, as it does not grow. */
class PackedFile {
  #part
  position = 0
  changedAt = 0
  behind = true

  constructor(part) {
    this.#part = part
  }

  async read() {
    if (!this.behind) return []
    const { file, from = 0, end } = this.#part
    const { size, mtimeMs } = await stat(file)
    const lines = (await unpacked(file)).subarray(from, end).toString('utf8').split('\n')
    Object.assign(this, { position: size, changedAt: mtimeMs, behind: false })
    return lines
  }
}

const openPart = (part) => (part.isPacked ? new PackedFile(part) : new FileFollower(part.file, part))

/** Follows a session for the server's copy of it, as `ClaudeTranscript` does one of Claude's. */
export class CodexTranscript {
  #reader = new CodexConversationReader()
  #thread
  #parts
  /** Of the parts that are not read to their end yet; the last one can grow. */
  #files
  #before
  #name = ''
  #signIns = new SignIns(CODEX.kind)

  /** @param {{ id: string, parts: { file: string, part: string, isPacked: boolean, end?: number }[], before: number }} session as `describe` gives it */
  constructor({ id, parts, before }) {
    this.#thread = sourceOf(id).id
    this.#parts = parts
    this.#files = parts.map(openPart)
    this.#before = before
  }

  get size() {
    return this.#before + this.#files.at(-1).position
  }

  get changedAt() {
    return this.#files.at(-1).changedAt
  }

  get behind() {
    return this.#files.length > 1 || this.#files[0].behind
  }

  get state() {
    return stateFrom(this.#reader.isAtWork, this.changedAt)
  }

  /** @returns {Promise<import('./claude-transcript.mjs').Part[] | null>} */
  async read() {
    const [file] = this.#files
    const lines = await file.read()
    if (lines === null) return null
    const said = lines.flatMap((line) => this.#reader.read(line))
    if (!file.behind && this.#files.length > 1) {
      this.#files.shift()
      this.#reader.beginPart()
    }
    return [...await this.#signIns.news(), ...await this.#heardName(), ...said]
  }

  /**
   * What was taken back, a bounded piece at a time. How a file is to be read is in its first line, wherever that begins in
   * it. One that cannot be read, or is shorter by now, tells nothing.
   * @returns {AsyncGenerator<import('./claude-transcript.mjs').Part[]>}
   */
  async * takenBack() {
    for (const part of await takenBackOf(this.#thread, this.#parts)) {
      const [file, reader] = [openPart(part), new CodexConversationReader()]
      try {
        if (part.from > 0) reader.read(await reading(async (textOf) => firstLineOf(await textOf(part))))
        for (let lines = await file.read(); lines; lines = file.behind ? await file.read() : null) yield lines.flatMap((line) => reader.read(line))
      } catch {}
    }
  }

  async #heardName() {
    const name = await nameOf(this.#thread)
    if (name === this.#name) return []
    this.#name = name
    return [{ ids: [], customTitle: name, change: null }]
  }
}
