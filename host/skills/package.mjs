/**
 * A skill as a whole: every file in its folder, and the fingerprint that says whether two are the same. The computers and
 * the team server use this file alike, so that both count the same. How much one may be, and that a line may end either
 * way without being another one, is as Orca has it (skill-package-identity.ts in its source).
 */
import { createHash } from 'node:crypto'
import { lstat, open, readdir } from 'node:fs/promises'
import path from 'node:path'

const MB = 1024 * 1024
export const SKILL_LIMITS = { files: 512, fileBytes: 4 * MB, bytes: 32 * MB, depth: 16 }
/** Is a folder's own affair, or was made by a program: nobody wrote it for the skill. It is left where it is. */
const PASSED_BY = new Set(['.git', '.ds_store', 'thumbs.db', 'ehthumbs.db', 'desktop.ini', '__pycache__'])
const isPassedBy = (name) => PASSED_BY.has(name.toLowerCase()) || name.startsWith('._')

/** What a file is called that a shell, an interpreter or the system itself runs. */
const RUNS = /\.(?:sh|bash|zsh|fish|ksh|command|ps1|psm1|bat|cmd|vbs|wsf|applescript|scpt|py|pyw|js|mjs|cjs|jsx|ts|mts|cts|tsx|rb|pl|php|lua|r|go|rs|swift|java|jar|class|wasm|exe|msi|com|scr|dll|so|dylib|bin|app|out)$/i
/** What is only read. */
const DOCUMENT = /\.(?:md|txt)$/i
/** Pictures, each with the first bytes that it has. */
const PICTURES = { png: '89504e47', jpg: 'ffd8ff', jpeg: 'ffd8ff', gif: '47494638', webp: '52494646' }
/** What the first bytes say of a program: `#!`, and those of Windows, Linux, and a Mac. */
const BEGINNINGS = ['2321', '4d5a', '7f454c46', 'cafebabe', 'cffaedfe', 'cefaedfe', 'feedface', 'feedfacf']

/** Windows does not take these as the name of a file, with an ending or without. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/**
 * `runs`: it is a program, whatever it is called. `isText`: it can be read.
 * @typedef {{ path: string, data: Buffer, runs: boolean, mayRun: boolean }} PackageFile `mayRun`: its folder allows that it is run by its name alone
 */

/** Why a folder is no skill that can be shared. `file`: where. */
export class PackageError extends Error {
  /** @param {'link' | 'files' | 'file' | 'bytes' | 'depth' | 'path' | 'names' | 'special'} kind */
  constructor(kind, message, file = '') {
    super(message)
    this.kind = kind
    this.file = file
  }
}

/** A name that a skill's folder can have on every system. */
export const isSkillName = (name) => typeof name === 'string' && NAME.test(name) && !name.endsWith('.') && !RESERVED.test(name)

/**
 * Whether a file of this name stays inside its skill, on every system: a name comes from a colleague's computer, and
 * leads nowhere else. No way up, no drive, no second meaning of `:` or `\`, nothing that cannot be seen.
 */
export function isInside(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 400) return false
  const parts = name.split('/')
  return parts.length <= SKILL_LIMITS.depth && parts.every((part) => (
    part !== '' && part !== '.' && part !== '..' && part.length <= 200 && !/[\\:*?"<>|\p{Cc}\p{Cf}]/u.test(part) && !/[. ]$/.test(part) && !RESERVED.test(part)
  ))
}

const beginsWith = (data, bytes) => data.subarray(0, bytes.length / 2).toString('hex') === bytes
/** @param {string} name @param {Buffer} data @param {boolean} mayRun */
const runsAsProgram = (name, data, mayRun) => RUNS.test(name) || BEGINNINGS.some((bytes) => beginsWith(data, bytes)) || (mayRun && !DOCUMENT.test(name))

/** Whether a file is words or a picture, by its name and what is in it. Any other is something that somebody has to look at, also where nobody knows what it would do. @param {PackageFile} file */
export function isReadOnly({ path: name, data, runs, mayRun }) {
  if (runs || mayRun || name.split('/').some((part) => part.startsWith('.'))) return false
  if (DOCUMENT.test(name)) return textOf(data) !== null
  const bytes = PICTURES[/\.([a-z]+)$/i.exec(name)?.[1].toLowerCase() ?? '']
  return bytes !== undefined && beginsWith(data, bytes)
}

/** @param {Buffer} data @returns {string | null} what is written in it, null where it is no text */
export function textOf(data) {
  if (data.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
  } catch {
    return null
  }
}

/** Refuses what no folder of a skill can be: too much of it, or names that lead elsewhere or are one and the same on some systems. @param {{ path: string, data: Buffer }[]} files */
export function requirePackage(files) {
  if (files.length > SKILL_LIMITS.files) throw new PackageError('files', `里面超过 ${SKILL_LIMITS.files} 个文件`)
  const names = new Map()
  let bytes = 0
  for (const { path: name, data } of files) {
    if (!isInside(name)) throw new PackageError('path', '有个文件的名字别的系统放不下', String(name).slice(0, 200))
    const [same, folded] = [names.get(name.toLowerCase()), name.toLowerCase()]
    if (same) throw new PackageError('names', '有两个文件只差大小写，在 Windows 和 Mac 上是同一个', name)
    names.set(folded, name)
    if (data.length > SKILL_LIMITS.fileBytes) throw new PackageError('file', '有个文件超过 4 MB', name)
    bytes += data.length
  }
  if (bytes > SKILL_LIMITS.bytes) throw new PackageError('bytes', '加起来超过 32 MB')
}

/**
 * Every file of the skill in a folder, by name. A link in it is refused, as what it leads to is not part of the skill,
 * and may be anything on this computer.
 * @returns {Promise<PackageFile[]>}
 */
export async function readPackage(folder) {
  /** @type {PackageFile[]} */
  const files = []
  let bytes = 0
  const visit = async (inside, depth) => {
    if (depth > SKILL_LIMITS.depth) throw new PackageError('depth', '里面的文件夹套得太深', inside)
    const entries = await readdir(path.join(folder, inside), { withFileTypes: true })
    for (const { name } of entries.sort((one, other) => (one.name < other.name ? -1 : 1))) {
      if (isPassedBy(name)) continue
      const at = inside ? `${inside}/${name}` : name
      const info = await lstat(path.join(folder, at))
      if (info.isSymbolicLink()) throw new PackageError('link', '里面有一个链接，指向别的地方', at)
      if (info.isDirectory()) await visit(at, depth + 1)
      else if (!info.isFile()) throw new PackageError('special', '里面有一个不是文件的东西', at)
      else {
        if (files.length >= SKILL_LIMITS.files) throw new PackageError('files', `里面超过 ${SKILL_LIMITS.files} 个文件`)
        if (info.size > SKILL_LIMITS.fileBytes) throw new PackageError('file', '有个文件超过 4 MB', at)
        bytes += info.size
        if (bytes > SKILL_LIMITS.bytes) throw new PackageError('bytes', '加起来超过 32 MB')
        const data = await contentOf(path.join(folder, at), info.size)
        const mayRun = (info.mode & 0o111) !== 0
        files.push({ path: at, data, runs: runsAsProgram(at, data, mayRun), mayRun })
      }
    }
  }
  await visit('', 1)
  requirePackage(files)
  return files
}

/** No more than it had when it was looked at: a file can grow while it is read. */
async function contentOf(file, size) {
  const handle = await open(file)
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(size), 0, size, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

const hashOf = (data) => createHash('sha256').update(data).digest('hex')

/** The same words have the same mark, whichever way their lines end: Git changes that on Windows. @param {Buffer} data */
export function markOf(data) {
  const text = textOf(data)
  return hashOf(text === null || !text.includes('\r') ? data : text.replace(/\r\n?/g, '\n'))
}

/**
 * Says of two skills whether they are the same: the same files with the same in them. Not whether one may be run by its
 * name, which Windows does not know.
 * @param {{ path: string, data: Buffer }[]} files
 */
export function fingerprintOf(files) {
  const marks = files.map((file) => [file.path, markOf(file.data)]).sort(([one], [other]) => (one < other ? -1 : 1))
  return hashOf(JSON.stringify(marks))
}

/** For the way through JSON. @param {PackageFile[]} files */
export const packed = (files) => files.map(({ path: name, data, mayRun }) => ({ path: name, data: data.toString('base64'), ...(mayRun && { mayRun }) }))

/** The same back again, whoever sent it. What is no package is refused. @param {unknown} sent @returns {PackageFile[]} */
export function unpacked(sent) {
  if (!Array.isArray(sent) || sent.length === 0) throw new PackageError('files', '里面没有文件')
  if (sent.length > SKILL_LIMITS.files) throw new PackageError('files', `里面超过 ${SKILL_LIMITS.files} 个文件`)
  const files = sent.map((one) => {
    const data = Buffer.from(typeof one?.data === 'string' ? one.data : '', 'base64')
    const [name, mayRun] = [String(one?.path ?? ''), Boolean(one?.mayRun)]
    return { path: name, data, runs: runsAsProgram(name, data, mayRun), mayRun }
  })
  requirePackage(files)
  return files
}
