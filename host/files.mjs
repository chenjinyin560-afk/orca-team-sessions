/** Finds, follows and writes Claude Code's session files on this computer. */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { link, mkdir, open, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { tellsAccount } from './clean.mjs'
import { ConversationReader } from './conversation.mjs'
import { lastModel, lastSaid } from './gist.mjs'
import { recordIn } from './record-file.mjs'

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
function childFolders(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(dir, entry.name))
  } catch {
    return []
  }
}

/** The files of all sessions, newest first; one per id, as accounts can hold copies of a session. */
export async function newestFiles(dirs) {
  const newest = new Map()
  for (const file of (await sessionFiles(dirs)).sort((a, b) => b.mtimeMs - a.mtimeMs)) {
    if (!newest.has(file.id)) newest.set(file.id, file)
  }
  return [...newest.values()]
}

/** The newest sessions that people had, leaving out what programs ran on their own. */
export async function listSessions(dirs, limit) {
  const found = []
  for (const file of await newestFiles(dirs)) {
    if (found.length === limit) break
    const session = await describe(file).catch(() => null) // one that cannot be read does not hide the others
    if (session && !session.byProgram) found.push(session)
  }
  return found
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
      return info && { id: name.slice(0, -'.jsonl'.length), file, size: info.size, mtimeMs: info.mtimeMs, ino: info.ino }
    }))
  }))
  return perFolder.flat().filter(Boolean)
}

/** What is known about a session, from both ends of the file so that size does not matter; null for an empty session. */
export async function describe({ id, file, size, mtimeMs, ino }) {
  const handle = await open(file)
  try {
    const tail = await recordsAtEdge(size, (length) => slice(handle, size - length, length), (records) => {
      const items = itemsFrom(records)
      return lastSaid(items) && lastModel(items)
    })
    const head = size <= EDGE ? tail : await recordsAtEdge(size, (length) => slice(handle, 0, length), (records) => (
      foldersOf(records).length > 0 && (ownTitle([...records, ...tail]) ?? firstWords(records))
    ))
    const all = [...head, ...tail]
    const last = (pick) => lastOf(all, pick)
    const folders = foldersOf(all)
    const cwd = folders[0]
    const title = ownTitle(all) ?? firstWords(head)
    if (!cwd || !title) return null
    const newest = itemsFrom(tail)
    const updatedAt = Date.parse(last((record) => record.timestamp)) || mtimeMs
    return {
      id, file, ino, cwd, folders, title, updatedAt,
      copiedFrom: originOf(head) ?? recordIn([...itemsFrom(head), ...newest]), // a session or a record
      branch: last((record) => record.gitBranch !== 'HEAD' && record.gitBranch) ?? '',
      version: last((record) => record.version) ?? '',
      said: lastSaid(newest),
      times: newest.length > 0 ? newest.map(({ at }) => at) : [new Date(updatedAt).toISOString()], // when the newest things were said
      model: lastModel(newest),
      accountRecords: all.filter(tellsAccount),
      byProgram: last((record) => record.entrypoint)?.startsWith('sdk-') ?? false // `claude -p` and the Agent SDKs
    }
  } finally {
    await handle.close()
  }
}

/** The records at one end of a file, and more of them for as long as what is needed is not there. */
async function recordsAtEdge(size, read, isEnough) {
  for (let length = EDGE; ; length *= 4) {
    const records = parseLines(await read(Math.min(length, size)))
    if (length >= Math.min(size, FAR_EDGE) || isEnough(records)) return records
  }
}

/**
 * The session that this one was split off from. Claude Code says so in each record that it copied when a chat is
 * rewound, and with `--fork-session` in one record near the start, which names the origins of the origin before it.
 */
function originOf(head) {
  return head.map(({ type, sessions, forkedFrom }) => (
    type === 'derived-from' ? lastOf(sessions ?? [], (origin) => origin.type === 'claude_code_session' && origin.id) : forkedFrom?.sessionId
  )).find(Boolean)
}

const lastOf = (records, pick) => records.map(pick).filter(Boolean).at(-1)

const ownTitle = (records) => lastOf(records, (record) => record.customTitle) ?? lastOf(records, (record) => record.aiTitle)

/** Where the session was when these were written, the first one first. */
export function foldersOf(records) {
  return [...new Set(records.map(({ cwd }) => cwd).filter(Boolean))]
}

/** The part of the conversation that these records hold. */
function itemsFrom(records) {
  const reader = new ConversationReader()
  return records.flatMap((record) => reader.read(record)?.item ?? [])
}

async function slice(handle, start, length) {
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
 * For a session without a title of its own: all of what a person said first, so that it can be cleaned before it is cut.
 * Without a word from them, as when they only gave a picture, what else was said first.
 */
function firstWords(records) {
  const said = itemsFrom(records).flatMap(({ kind, blocks }) => {
    const text = asTitle(blocks.filter(({ t }) => t === 'text').map((block) => block.text).join(' '))
    return text ? [{ kind, text }] : []
  })
  return (said.find(({ kind }) => kind === 'user') ?? said[0])?.text
}

export const asTitle = (text) => text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

/** Reads a growing file in whole lines, a bounded piece at a time. */
export class FileFollower {
  #file
  #rest = Buffer.alloc(0)
  position = 0
  changedAt = 0
  /** True while the last piece did not reach the end of the file. */
  behind = true

  constructor(file) {
    this.#file = file
  }

  /** @returns {Promise<string[] | null>} null when the file was replaced by a shorter one */
  async read() {
    const { size, mtimeMs } = await stat(this.#file)
    this.changedAt = mtimeMs
    if (size < this.position) return null
    const length = Math.min(size - this.position, PIECE)
    this.behind = this.position + length < size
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
    if (nameOf(session).startsWith(name.slice(0, MAX_FOLDER_NAME)) && await firstFolder(session) === cwd) return inEach(nameOf(session))
  }
  throw new Error('这个文件夹的路径太长，先在里面用 Claude 开一个会话，再来复制')
}

/** Where a session began. */
async function firstFolder({ file, size }) {
  const handle = await open(file)
  try {
    return foldersOf(await recordsAtEdge(size, (length) => slice(handle, 0, length), (records) => foldersOf(records).length > 0))[0]
  } finally {
    await handle.close()
  }
}

/**
 * Writes the session once and links it into every Claude Code data folder: which one is used depends
 * on the account chosen when it is opened. Folders of several accounts can be one and the same, or on
 * different disks. Either every account has the session afterwards, or none.
 */
export async function writeSession(dirs, cwd, sessionId, records) {
  const folders = await projectFolders(dirs, cwd)
  const text = records.map((record) => `${JSON.stringify(record)}\n`).join('')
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
    await rename(partial, file)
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
