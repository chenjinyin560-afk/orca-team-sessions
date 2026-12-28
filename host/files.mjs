/** Finds, follows and writes Claude Code's session files on this computer. */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { link, mkdir, open, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { asTitle, tellsAccount } from './clean.mjs'
import { ConversationReader } from './conversation.mjs'
import { lastModel, lastSaid, saidAtEnds } from './gist.mjs'
import { onceFree } from './in-use.mjs'
import { calledAfter, isOpening, recordsIn } from './record-file.mjs'
import { retryAtEnd } from './retrying.mjs'

const run = promisify(execFile)
const EDGE = 256 * 1024
/** One line alone can be longer than that, with a screenshot in it. */
const FAR_EDGE = 64 * EDGE
const PIECE = 8 * 1024 * 1024
const MAX_FOLDER_NAME = 200
const SESSION_FILE = /^[0-9a-f]{8}-[0-9a-f-]{27}\.jsonl$/

/** Every Claude Code data folder here, the one new sessions should use first. */
export function claudeDirs(env = process.env, home = homedir()) {
  const accounts = childFolders(path.join(home, '.claude-accounts'))
  const orcaProfiles = childFolders(path.join(home, '.orca', 'claude-profiles')).flatMap(childFolders)
  const all = [env.CLAUDE_CONFIG_DIR, path.join(home, '.claude'), ...accounts, ...orcaProfiles]
  return [...new Set(all.filter((dir) => dir && existsSync(path.join(dir, 'projects'))))]
}

/** None where there is no such folder, or it may not be read: that does not hide what is in the others. */
export function childFolders(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(dir, entry.name))
  } catch {
    return []
  }
}

/**
 * Every file in a folder and below it, however deep. A folder in it that may not be read does not hide what is in the others.
 * @param {string} dir
 * @returns {Promise<string[]>}
 */
export async function filesBelow(dir) {
  const inside = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const found = await Promise.all(inside.map((entry) => (entry.isDirectory() ? filesBelow(path.join(dir, entry.name)) : [path.join(dir, entry.name)])))
  return found.flat()
}

/** The files of all sessions, newest first; one per id, as accounts can hold copies of a session. */
export async function newestFiles(dirs) {
  const newest = new Map()
  for (const file of (await sessionFiles(dirs)).sort((a, b) => b.mtimeMs - a.mtimeMs)) {
    if (!newest.has(file.id)) newest.set(file.id, file)
  }
  return [...newest.values()]
}

export async function findSession(dirs, id) {
  const file = (await newestFiles(dirs)).find((one) => one.id === id)
  return file ? describe(file) : null
}

async function sessionFiles(dirs) {
  const folders = dirs.flatMap((dir) => childFolders(path.join(dir, 'projects')))
  const perFolder = await Promise.all(folders.map(async (folder) => {
    const names = (await readdir(folder).catch(() => [])).filter((name) => SESSION_FILE.test(name))
    return Promise.all(names.map(async (name) => {
      const file = path.join(folder, name)
      const info = await stat(file).catch(() => null)
      return info && { id: name.slice(0, -'.jsonl'.length), file, size: info.size, mtimeMs: info.mtimeMs, bornMs: info.birthtimeMs, ino: info.ino }
    }))
  }))
  return perFolder.flat().filter(Boolean)
}

/** What is known about a session, from both ends of the file; null for an empty session. `folder`: where Claude Code goes on with it. `first`, `last`: see `saidAtEnds`. */
export async function describe({ id, file, size, mtimeMs, ino }) {
  const { head, tail } = await bothEnds({ file, size }, (records) => foldersOf(records).length > 0 && firstWords(itemsFrom(records)), (records) => {
    const items = itemsFrom(records)
    return lastSaid(items) && lastModel(items)
  })
  const all = [...head, ...tail]
  const last = (pick) => lastOf(all, pick)
  const folders = foldersOf(all)
  const cwd = folders[0]
  const origins = originsOf(head)
  const [custom, ai] = [last((record) => titlesIn(record).custom), last((record) => titlesIn(record).ai)]
  const own = await ownTitle({ file, origins }, { custom, ai })
  const title = own ?? firstWords(itemsFrom(head))
  if (!cwd || !title) return null
  const newest = itemsFrom(tail)
  const records = recordsIn([...itemsFrom(head), ...newest])
  const updatedAt = Date.parse(last((record) => record.timestamp)) || mtimeMs
  return {
    id, file, ino, cwd, folder: cwd, folders, title, updatedAt,
    isOwnTitle: Boolean(own), // or it is what was said first, and `cleanTitle` makes a title of that
    isGivenTitle: isGiven(custom),
    copiedFrom: origins[0] ?? records[0] ?? null, // a session or a record
    origins,
    branch: last((record) => record.gitBranch !== 'HEAD' && record.gitBranch) ?? '',
    version: last((record) => record.version) ?? '',
    said: retryAtEnd(tail) ?? lastSaid(newest),
    ...saidAtEnds(itemsFrom(head), newest),
    times: newest.length > 0 ? newest.map(({ at }) => at) : [new Date(updatedAt).toISOString()], // when the newest things were said
    model: lastModel(newest),
    accountRecords: all.filter(tellsAccount),
    byProgram: last((record) => record.entrypoint)?.startsWith('sdk-') ?? false // `claude -p` and the Agent SDKs
  }
}

/**
 * The records at both ends of a file, so that its size does not matter. More of an end is read while there is not enough in it.
 * @param {{ file: string, size: number }} one
 * @param {(records: any[]) => unknown} isBeginning whether what stands at the beginning is enough
 * @param {(records: any[]) => unknown} isEnd likewise at the end
 * @returns {Promise<{ head: any[], tail: any[] }>} the same for a file that is no longer than one end
 */
export async function bothEnds({ file, size }, isBeginning, isEnd) {
  const handle = await open(file)
  try {
    const tail = await atEdge(size, async (length) => parseLines(await slice(handle, size - length, length)), isEnd)
    const head = size <= EDGE ? tail : await atEdge(size, async (length) => parseLines(await slice(handle, 0, length)), isBeginning)
    return { head, tail }
  } finally {
    await handle.close()
  }
}

/**
 * In which of its permission modes Claude Code was when somebody said this, and when that was; null of every other record.
 * It does not note it when they change it between two messages.
 */
export const modeNotedIn = ({ isSidechain, permissionMode, timestamp }) => (
  !isSidechain && permissionMode && Date.parse(timestamp) ? { mode: String(permissionMode), at: Date.parse(timestamp) } : null
)

/** In these, Claude asks its owner nothing before it runs a command; what it asks them otherwise, as which of two ways they want, it does ask. */
export const asksNobody = (mode) => ['bypassPermissions', 'dontAsk'].includes(mode)
/**
 * The mode of a session that has been open since `startedAt`; '' while nothing was noted since. Opened anew, a session goes
 * by what it is started with then, so what was noted before that says nothing about it.
 */
export const modeSince = (startedAt, noted) => (noted?.at >= startedAt ? noted.mode : '')

/** The same, for a session that is not being followed. */
export async function permissionModeOf({ file }, startedAt) {
  const { size } = await stat(file)
  const handle = await open(file)
  try {
    const noted = (records) => lastOf(records, modeNotedIn)
    return modeSince(startedAt, noted(await atEdge(size, async (length) => parseLines(await slice(handle, size - length, length)), noted)))
  } finally {
    await handle.close()
  }
}

/**
 * What stands at one end of a file, and more of it for as long as what is needed is not there.
 * @template T
 * @param {(length: number) => Promise<T>} read what that many bytes at this end say
 * @param {(found: T) => unknown} isEnough
 * @param {number} [least] how much is read at first
 */
export async function atEdge(size, read, isEnough, least = EDGE) {
  for (let length = least; ; length *= 4) {
    const found = await read(Math.min(length, size))
    if (length >= Math.min(size, FAR_EDGE) || isEnough(found)) return found
  }
}

/**
 * The sessions that this one goes back to, the one that it was split off from first. Claude Code says so in each record that
 * it copied when a chat is rewound, and with `--fork-session` in one record near the start, which names the origins of the
 * origin before it. Orca's own 分叉 of a chat is the former.
 * @returns {string[]}
 */
function originsOf(head) {
  return [...new Set(head.flatMap(({ type, sessions, forkedFrom }) => (
    type === 'derived-from' ? (sessions ?? []).filter((origin) => origin.type === 'claude_code_session').map(({ id }) => id).reverse() : [forkedFrom?.sessionId]
  )).filter(Boolean))]
}

/** The session that this one was split off from, by the first things in its file alone; null for none, and undefined while nothing is in it. */
export async function originOf({ file, size }) {
  const handle = await open(file)
  try {
    const isTold = ({ type, uuid }) => uuid || type === 'derived-from'
    const head = await atEdge(size, async (length) => parseLines(await slice(handle, 0, length)), (records) => records.some(isTold), EDGE / 4)
    return head.some(isTold) ? originsOf(head)[0] ?? null : undefined
  } finally {
    await handle.close()
  }
}

const lastOf = (records, pick) => records.map(pick).filter(Boolean).at(-1)

/**
 * The title that a session has of its own; undefined for none. In a file that was split off from another there stands what the AI had made of all that was said in
 * that one, in the line in which a person's name for it would stand, and with the mark. It stays unless it was made of what is not in this file any more, or until the AI makes another one.
 * @param {{ file: string, origins?: string[] }} session @param {{ custom?: string, ai?: string }} titles the last ones of each kind in its file
 */
export async function ownTitle({ file, origins = [] }, { custom, ai }) {
  if (!custom || isGiven(custom) || origins.length === 0) return custom || ai
  return ai || (await wasThereBefore(file, withoutForkMark(custom)) ? custom : undefined)
}

/** By file and title: neither what stood in the other file before that moment nor what was taken along ever changes. @type {Map<string, Promise<boolean>>} */
const thereBefore = new Map()
function wasThereBefore(file, title) {
  const key = `${file}\n${title}`
  if (!thereBefore.has(key)) thereBefore.set(key, standsBefore(file, title).catch(() => false))
  return thereBefore.get(key)
}

/**
 * Whether a title was made before the first thing was said that was not taken along, by the file that this one was split off from, or by the one that that has it from; or a
 * person gave it. False where nobody can tell, as where that file is gone. @param {string} [last] the last thing that was taken along; all of it without that
 */
async function standsBefore(file, title, last) {
  let [isPast, from] = [false, null]
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      const record = parse(line)
      if (!record) continue
      const { custom, ai } = titlesIn(record)
      if (custom === title || ai === title) return true
      if (!record.uuid || record.isSidechain || !['user', 'assistant'].includes(record.type)) continue
      if (isPast) break
      from = record.forkedFrom ?? from
      isPast = record.uuid === last
    }
  } finally {
    lines.close()
  }
  return Boolean(from?.sessionId) && standsBefore(path.join(path.dirname(file), `${path.basename(from.sessionId)}.jsonl`), title, from.messageUuid)
}

/** Whether a person called it that. In a file that is split off from another the same line stands with the title that the AI had made there, and the mark; Orca writes a name that a person gave once more, without the mark. */
const isGiven = (custom) => Boolean(custom) && withoutForkMark(custom) === custom

/** The title that its owner, or the AI, gives the session with this record, as it is written. One of nothing but blanks is none. */
export const titlesIn = ({ customTitle, aiTitle }) => ({ custom: asName(customTitle), ai: asName(aiTitle) })
const asName = (title) => (title?.trim() && !isOpening(title) ? title : undefined)

/**
 * What Claude Code's kit for others puts behind the title of a file that it splits off from another. Of a chat that was rewound Orca's own history does
 * not show it: that is the chat that it was.
 * @param {string} title
 */
export const withoutForkMark = (title) => title.replace(/(?: \(fork\))+$/, '') || title

/** Where the session was when these were written, the first one first. */
export function foldersOf(records) {
  return [...new Set(records.map(({ cwd }) => cwd).filter(Boolean))]
}

/** The part of the conversation that these records hold. */
function itemsFrom(records) {
  const reader = new ConversationReader()
  return records.flatMap((record) => reader.read(record)?.item ?? [])
}

/** Without Windows' own way of writing a long path, `\\?\C:\web`, which Codex uses at times and PowerShell does not go to. @param {string} folder */
export const plainFolder = (folder) => folder.replace(/^\\\\\?\\(?=[a-z]:\\)/i, '')

export async function slice(handle, start, length) {
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, start)
  return buffer.subarray(0, bytesRead).toString('utf8')
}

/** Lines cut off at either end do not parse and are left out. */
function parseLines(text) {
  return text.split('\n').flatMap((line) => {
    const record = parse(line)
    return record ? [record] : []
  })
}

export function parse(line) {
  if (!line.startsWith('{')) return null
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

/**
 * For a session without a title of its own: all of what a person said first, as they said it. It is cleaned before it
 * is made a title and cut (`cleanTitle`): a password is only known by its exact spelling, blanks included.
 * Without a word from them, as when they only gave a picture, what else was said first. What an agent is told that goes on with
 * another session is no title: it goes by that one's.
 */
export function firstWords(items) {
  const said = items.flatMap(({ kind, blocks }) => {
    const text = blocks.filter(({ t }) => t === 'text').map((block) => block.text).join(' ')
    return asTitle(text) ? [{ kind, text }] : []
  })
  const first = (said.find(({ kind }) => kind === 'user') ?? said[0])?.text
  return first && (calledAfter(first) ?? first)
}

/** Reads a growing file in whole lines, a bounded piece at a time. */
export class FileFollower {
  #file
  #end
  #rest = Buffer.alloc(0)
  position = 0
  changedAt = 0
  /** True while the last piece did not reach the end of the file. */
  behind = true

  /** @param {{ from?: number, end?: number }} [part] which bytes of the file count; without `end`, all that follow, however long it gets */
  constructor(file, { from = 0, end = Infinity } = {}) {
    this.#file = file
    this.position = from
    this.#end = end
  }

  /** @returns {Promise<string[] | null>} null when the file was replaced by a shorter one */
  async read() {
    const { size, mtimeMs } = await stat(this.#file)
    this.changedAt = mtimeMs
    if (size < this.position) return null
    const length = Math.min(Math.min(size, this.#end) - this.position, PIECE)
    this.behind = this.position + length < Math.min(size, this.#end)
    if (length === 0) return []
    const handle = await open(this.#file)
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, this.position)
      this.position += bytesRead
      const data = Buffer.concat([this.#rest, buffer.subarray(0, bytesRead)])
      const end = data.lastIndexOf(10)
      this.#rest = Buffer.from(data.subarray(end + 1))
      return end === -1 ? [] : data.subarray(0, end).toString('utf8').split('\n')
    } finally {
      await handle.close()
    }
  }
}

/**
 * Where Claude Code looks for the sessions of a folder, in each of its data folders: under the same name in all of them.
 * A long name it cuts off, and adds something that only it can work out. Then a session that began in this very
 * folder tells the name, whichever account it is in; other folders can have names that begin the same.
 */
export async function projectFolders(claudeDirs, cwd) {
  const inEach = (name) => claudeDirs.map((dir) => path.join(dir, 'projects', name))
  const name = cwd.replace(/[^a-zA-Z0-9]/g, '-')
  if (name.length <= MAX_FOLDER_NAME) return inEach(name)
  const nameOf = ({ file }) => path.basename(path.dirname(file))
  for (const session of await sessionFiles(claudeDirs)) {
    if (!nameOf(session).startsWith(name.slice(0, MAX_FOLDER_NAME))) continue
    const began = await firstFolder(session).catch(() => null) // one that cannot be read tells nothing: another may
    if (began === cwd) return inEach(nameOf(session))
  }
  throw new Error('这个文件夹的路径太长，先在里面用 Claude 开一个会话，再来接管')
}

/** Where a session began. */
async function firstFolder({ file, size }) {
  const handle = await open(file)
  try {
    return foldersOf(await atEdge(size, async (length) => parseLines(await slice(handle, 0, length)), (records) => foldersOf(records).length > 0))[0]
  } finally {
    await handle.close()
  }
}

export const writeSession = (dirs, cwd, sessionId, records) => writeSessionText(dirs, cwd, sessionId, records.map((record) => `${JSON.stringify(record)}\n`).join(''))

/**
 * Writes the session once and links it into every Claude Code data folder: which one is used depends
 * on the account chosen when it is opened. Folders of several accounts can be one and the same, or on
 * different disks. Either every account has the session afterwards, or none.
 */
export async function writeSessionText(dirs, cwd, sessionId, text) {
  const folders = await projectFolders(dirs, cwd)
  const written = []
  try {
    const places = await Promise.all(folders.map(async (folder) => {
      await mkdir(folder, { recursive: true, mode: 0o700 })
      return realpath(folder)
    }))
    for (const place of new Set(places)) {
      const file = path.join(place, `${sessionId}.jsonl`)
      if (written.length === 0) await writeWhole(file, text)
      else await link(written[0], file).catch((error) => {
        if (error.code !== 'EXDEV') throw error
        return writeWhole(file, text)
      })
      written.push(file)
    }
  } catch (error) {
    await Promise.all(written.map((file) => rm(file, { force: true })))
    throw new Error(`没能把会话写到这台电脑上，请检查磁盘空间和文件夹权限（${error.code ?? error.message}）`, { cause: error })
  }
}

/** Puts a file in its place only once all of it is on the disk, whoever else writes it meanwhile. */
export async function writeWhole(file, text) {
  const partial = `${file}.${randomUUID()}.partial`
  try {
    await writeFile(partial, text, { mode: 0o600, flush: true })
    await onceFree(() => rename(partial, file))
  } catch (error) {
    await rm(partial, { force: true }).catch(() => {})
    throw error
  }
}

/** Runs git in a folder; an empty string when that fails, as it does outside Git. */
export const git = (cwd, ...args) => run('git', ['-C', cwd, ...args], { timeout: 10_000 }).then(({ stdout }) => stdout.trim(), () => '')

/** Branch and commit of a folder, empty outside Git. What is not committed there: see `code.mjs`. */
export async function gitState(cwd) {
  const [branch, commit] = await Promise.all([git(cwd, 'branch', '--show-current'), git(cwd, 'rev-parse', 'HEAD')])
  return { branch, commit }
}

export async function hasCommit(cwd, commit) {
  if (!/^[0-9a-f]{7,64}$/.test(commit)) return true // not known
  return run('git', ['-C', cwd, 'cat-file', '-e', `${commit}^{commit}`], { timeout: 10_000 }).then(() => true, () => false)
}
