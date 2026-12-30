/**
 * What is read of the files of a session, once place.mjs has said which they are. Nothing here writes, also not into what Git notes
 * for itself. A file goes in pieces, as each of them passes through the team server.
 */
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { isGitsOwn, isIn, locate, missing, nameIn, NotGiven, withSlashes } from './place.mjs'

const run = promisify(execFile)
const [KB, MB] = [1024, 1024 * 1024]
/** So much of a file at once; an Orca never asks for more. */
export const PIECE = 512 * KB
/** What is larger is not given at all. An Orca opens no larger one either. */
export const LARGEST = 50 * MB
/** Of a comparison both sides go in one answer. */
const LARGEST_COMPARED = 300 * KB
/** So many names in one folder, of all files, and of those that changed. */
const [IN_FOLDER, IN_ALL, CHANGED] = [5_000, 20_000, 500]
/** Outside Git nobody says which folders are made by programs. */
const NOT_LOOKED_INTO = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.cache', 'dist', 'build', 'target', '.next'])
/** An Orca asks for these over and over. */
const AS_BEFORE = 10_000

export const inWords = (bytes) => (bytes >= MB ? `${Math.round(bytes / MB * 10) / 10} MB` : `${Math.ceil(bytes / KB)} KB`)
const tooLarge = (size) => new NotGiven('too_large', `这个文件有 ${inWords(size)}，太大了，最多看 ${inWords(LARGEST)} 的`)

/** @typedef {Awaited<ReturnType<typeof import('./place.mjs').placeOf>> & { touched?: Set<string> }} Place */

/** @param {Place} place */
export async function about(place, asked) {
  const info = await stat(await locate(place, asked)).catch(asMissing)
  return aboutIn(info)
}
const aboutIn = (info) => ({ size: info.size, isDirectory: info.isDirectory(), mtime: info.mtimeMs, ctime: info.ctimeMs })
function asMissing(error) {
  throw error instanceof NotGiven ? error : missing()
}

/** A piece of a file, and how large all of it is. @param {Place} place */
export async function pieceOf(place, asked, { offset = 0, length = PIECE }) {
  return pieceAt(await locate(place, asked), { offset, length })
}

/** The same of one that is known to be given. */
export async function pieceAt(file, { offset, length }) {
  const info = await stat(file).catch(asMissing)
  if (!info.isFile()) throw new NotGiven('no_file', info.isDirectory() ? '这是一个文件夹，不是文件' : '这不是一个普通的文件，打不开')
  if (info.size > LARGEST) throw tooLarge(info.size)
  const from = Number.isSafeInteger(offset) && offset > 0 ? offset : 0
  const most = Number.isSafeInteger(length) && length > 0 ? Math.min(length, PIECE) : PIECE
  // Whoever puts a link there in this very moment does not get it followed.
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch((error) => {
    throw ['EACCES', 'EPERM'].includes(error.code) ? new NotGiven('no_right', '那台电脑上的程序没有权限读这个文件') : missing()
  })
  try {
    const bytes = Buffer.alloc(Math.min(most, Math.max(0, info.size - from)))
    let got = 0
    while (got < bytes.length) {
      const { bytesRead } = await handle.read(bytes, got, bytes.length - got, from + got)
      if (bytesRead === 0) break
      got += bytesRead
    }
    const { size, mtime, ctime } = aboutIn(info)
    return { data: bytes.subarray(0, got).toString('base64'), bytesRead: got, eof: from + got >= size, size, mtime, ctime }
  } finally {
    await handle.close()
  }
}

/** What is in a folder: folders first. Of a link that leads elsewhere only the name is told. @param {Place} place */
export async function listed(place, asked) {
  const folder = await locate(place, asked)
  if (place.isWhole) return besides(folder, place.touched)
  const entries = await readdir(folder, { withFileTypes: true }).catch((error) => {
    throw error.code === 'ENOTDIR' ? new NotGiven('no_file', '这不是一个文件夹') : missing()
  })
  const shown = await Promise.all(entries.filter(({ name }) => !isGitsOwn(name)).slice(0, IN_FOLDER).map(async (entry) => {
    const isSymlink = entry.isSymbolicLink()
    const isDirectory = isSymlink ? await locate(place, path.join(folder, entry.name)).then(async (file) => (await stat(file)).isDirectory()).catch(() => false) : entry.isDirectory()
    return { name: entry.name, isDirectory, isSymlink }
  }))
  return inOrder(shown)
}
const inOrder = (entries) => entries.sort((one, other) => Number(other.isDirectory) - Number(one.isDirectory) || one.name.localeCompare(other.name, undefined, { numeric: true }))

/** Of a session in a whole home folder only the ways to what it has touched. */
function besides(folder, touched) {
  const ways = [...touched].filter((file) => file !== folder && isIn(folder, file)).map((file) => path.relative(folder, file).split(path.sep))
  return inOrder([...new Map(ways.map(([name, ...rest]) => [name, { name, isDirectory: rest.length > 0, isSymlink: false }])).values()])
}

/** Which of these are there and given, and the way to each from the folder on. @param {Place} place @param {unknown[]} paths */
export const areThere = (place, paths) => Promise.all(paths.slice(0, 200).map(async (one) => {
  try {
    const file = await locate(place, one)
    return { exists: true, isDirectory: (await stat(file)).isDirectory(), path: withSlashes(path.relative(place.root, file)) }
  } catch {
    return { exists: false }
  }
}))

// ----- all files, to look for one by its name -----

const known = new Map()
const asBefore = (key, make) => keptIn(known, AS_BEFORE, key, make)
/** What was made for this a moment ago, or it is made now; what failed is tried again. @template T @param {Map<string, { at: number, made: Promise<T> }>} all @param {number} ms @param {string} key @param {() => Promise<T>} make @returns {Promise<T>} */
export function keptIn(all, ms, key, make) {
  for (const [one, { at }] of all) if (Date.now() - at > ms) all.delete(one)
  if (!all.has(key)) all.set(key, { at: Date.now(), made: make().catch((error) => { all.delete(key); throw error }) })
  return all.get(key).made
}

/** Git by its bytes, as names and files are any; null where it says no. `--no-optional-locks`: it does not even bring its own notes up to date. */
const gitSays = (folder, ...args) => run('git', ['-C', folder, '--no-optional-locks', '-c', 'core.quotePath=false', ...args], { timeout: 10_000, maxBuffer: 64 * MB, encoding: 'buffer' }).then(({ stdout }) => stdout, () => null)
const partsOf = (bytes) => bytes.toString('utf8').split('\0').filter(Boolean)

/** @param {Place} place @returns {Promise<string[]>} from its folder on, with `/` */
function allIn(place) {
  if (place.isWhole) return Promise.resolve([...place.touched].filter((file) => isIn(place.root, file)).map((file) => withSlashes(path.relative(place.root, file))))
  return asBefore(`all ${place.root}`, async () => {
    const said = place.isRepository ? await gitSays(place.root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard') : null
    return said ? [...new Set(partsOf(said))].slice(0, IN_ALL) : walked(place.root)
  })
}

async function walked(root) {
  const [found, folders] = [[], ['']]
  while (folders.length > 0 && found.length < IN_ALL) {
    const folder = folders.shift()
    for (const entry of await readdir(path.join(root, folder), { withFileTypes: true }).catch(() => [])) {
      const file = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.isDirectory() && !NOT_LOOKED_INTO.has(entry.name) && !isGitsOwn(entry.name)) folders.push(file)
      if (entry.isFile()) found.push(file)
    }
  }
  return found.slice(0, IN_ALL)
}

/** The files whose names are like `query`, the likeliest first; without it all. @param {Place} place */
export async function found(place, { query = '', most = 32 }) {
  const all = await allIn(place)
  const words = String(query).trim().toLowerCase().replaceAll('\\', '/')
  const fits = words === '' ? all : all.map((file) => [file, likeness(file.toLowerCase(), words)]).filter(([, how]) => how > 0).sort(([one, a], [other, b]) => b - a || one.length - other.length).map(([file]) => file)
  const limit = Math.min(Number(most) || 32, IN_FOLDER)
  return { files: fits.slice(0, limit), total: fits.length }
}

function likeness(file, words) {
  const name = file.slice(file.lastIndexOf('/') + 1)
  if (name === words) return 5
  if (name.startsWith(words)) return 4
  if (name.includes(words)) return 3
  if (file.includes(words)) return 2
  let at = -1
  for (const letter of words) if ((at = file.indexOf(letter, at + 1)) < 0) return 0
  return 1
}

// ----- what is not committed -----

const KINDS = { M: 'modified', T: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied' }

/** As `GitStatusResult` in Orca's src/shared/git/status/git-status-types.ts, without where the branch stands: that is its owner's. @param {Place} place */
export async function changedIn(place) {
  if (!place.isRepository) return { entries: [], conflictOperation: 'unknown', isRepository: false }
  return asBefore(`changed ${place.root}`, async () => {
    const said = await gitSays(place.root, 'status', '--porcelain=v2', '-z', '--untracked-files=all')
    if (!said) throw new NotGiven('no_git', '那台电脑上的 Git 没有说改了哪些文件')
    const [entries, parts] = [[], partsOf(said)]
    let seen = 0
    for (let n = 0; n < parts.length; n++) {
      const [kind, ...fields] = parts[n].split(' ')
      const oldPath = kind === '2' ? parts[++n] : undefined
      seen++
      if (entries.length >= CHANGED) continue
      if (kind === '?') entries.push({ path: parts[n].slice(2), status: 'untracked', area: 'untracked' })
      if (kind === 'u') entries.push({ path: fields.slice(9).join(' '), status: 'modified', area: 'unstaged', conflictKind: 'both_modified', conflictStatus: 'unresolved' })
      if (kind !== '1' && kind !== '2') continue
      const [[staged, unstaged], file] = [fields[0], fields.slice(kind === '2' ? 8 : 7).join(' ')]
      if (staged !== '.') entries.push({ path: file, status: KINDS[staged] ?? 'modified', area: 'staged', ...(oldPath && { oldPath }) })
      if (unstaged !== '.') entries.push({ path: file, status: KINDS[unstaged] ?? 'modified', area: 'unstaged' })
    }
    return { entries, conflictOperation: 'unknown', ...(seen > CHANGED && { didHitLimit: true, statusLength: seen }) }
  })
}

const [IS_PICTURE, NO_TEXT] = [/\.(png|jpe?g|gif|webp|bmp|ico|pdf)$/i, { kind: 'binary', originalContent: '', modifiedContent: '', originalIsBinary: true, modifiedIsBinary: true }]

/** Before and after, as `GitDiffResult` in Orca's src/shared/git/diff/git-diff-compare-types.ts. @param {Place} place */
export async function comparedIn(place, { path: asked, staged = false, againstHead = false, oldPath }) {
  if (!place.isRepository) throw new NotGiven('no_git', '这个文件夹不在 Git 仓库里，没有改动以前的样子')
  const file = nameIn(place.root, asked)
  const before = oldPath ? nameIn(place.root, oldPath) : file
  const noted = (name) => gitSays(place.root, 'cat-file', 'blob', name).then((bytes) => bytes ?? Buffer.alloc(0))
  const [old, now] = await Promise.all([noted(staged || againstHead ? `HEAD:${before}` : `:${before}`), staged ? noted(`:${file}`) : asItIs(place, file)])
  if (now === null || Math.max(old.length, now.length) > LARGEST_COMPARED) return { ...NO_TEXT, tooLarge: true }
  if (IS_PICTURE.test(file)) return { ...NO_TEXT, isImage: true, originalContent: old.toString('base64'), modifiedContent: now.toString('base64'), ...(now.length === 0 && { modifiedDeleted: true }) }
  if (old.includes(0) || now.includes(0)) return NO_TEXT
  return { kind: 'text', originalContent: old.toString('utf8'), modifiedContent: now.toString('utf8'), originalIsBinary: false, modifiedIsBinary: false }
}

/** @returns {Promise<Buffer | null>} nothing in it where the file is gone; null: too much for a comparison */
async function asItIs(place, file) {
  try {
    const real = await locate(place, file)
    if ((await stat(real)).size > LARGEST_COMPARED) return null
    return Buffer.from((await pieceAt(real, { offset: 0, length: LARGEST_COMPARED })).data, 'base64')
  } catch (error) {
    if (error.code === 'no_file') return Buffer.alloc(0)
    throw error
  }
}
