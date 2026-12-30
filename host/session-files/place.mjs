/**
 * Which files of this computer belong to a session, for a colleague who may write into it: those in the folder that it is in, or of
 * the worktree of Git that this is a part of. Where that is somebody's whole home folder or a whole disk, only those that the
 * session itself has read or changed. A path is followed to where it really is before anything is said of it, so that neither `..`
 * nor a link leads out of there; and what is about nothing but passwords is given to nobody.
 */
import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { SECRET_FILES } from '../feishu/secret-files.mjs'
import { git } from '../files.mjs'
import { wholePath } from '../orca-side/attachments.mjs'
import { portableToLocal } from '../vendor/claude-handoff/paths.js'

/** What is not given, in a sentence for whoever asked; `code` is for their program. */
export class NotGiven extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
export const missing = () => new NotGiven('no_file', '没有找到这个文件，可能已经删掉或者改名了')
const outside = () => new NotGiven('outside', '这个文件不在会话的文件夹里，不给看')
const secret = () => new NotGiven('secret', '这类文件是放密钥或者登录信息的，不给看')

/** Whole disks, and whole home folders of somebody, also those of Windows as WSL has them. */
const WHOLE = [/^\/(?:(?:private\/)?(?:tmp|var|etc)|bin|data|home|media|mnt|opt|root|srv|usr|Applications|Library|System|Users|Volumes)?$/, /^\/(?:home|Users|Volumes|media\/[^/]+)\/[^/]+$/, /^\/mnt\/[^/]+(?:\/Users(?:\/[^/]+)?)?$/i, /^[a-z]:[\\/]?(?:Users(?:[\\/][^\\/]+)?)?$/i, /^\\\\[^\\]+\\[^\\]+\\?$/]
const SECRET = SECRET_FILES.map((name) => new RegExp(`^${name.replace(/^\*\*\//, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`, 'i'))
const isSecretName = (name) => SECRET.some((one) => one.test(name))
/** What Git notes for itself has the login to a server in it at times. */
export const isGitsOwn = (name) => /^\.git$/i.test(name)

/** @param {string} root @param {string} file */
export function isIn(root, file) {
  const way = path.relative(root, file)
  return way === '' || !(way === '..' || way.startsWith(`..${path.sep}`) || path.isAbsolute(way))
}
/** Whether a file is about passwords, by its name and by the folders that it is in below `root`. */
function isSecret(root, file) {
  const names = path.relative(root, file).split(path.sep)
  return isSecretName(names.at(-1)) || names.some(isGitsOwn) || names.slice(0, -1).some((name) => name.startsWith('.') && isSecretName(name))
}

/** With `/`, wherever this runs. */
export const withSlashes = (file) => file.split(path.sep).join('/')

/**
 * @param {{ cwd: string }} session
 * @returns {Promise<{ root: string, cwd: string, at: string, isWhole: boolean, isRepository: boolean }>} `at`: the way from `root` to where the session is, '' for the same
 */
export async function placeOf({ cwd: said }) {
  const cwd = await realpath(said).catch(() => null)
  if (!cwd) throw new NotGiven('no_folder', '这个会话的文件夹已经不在那台电脑上了')
  const home = await realpath(homedir()).catch(homedir)
  const isWholeOf = (folder) => isIn(folder, home) || WHOLE.some((one) => one.test(folder))
  const worktree = await git(cwd, 'rev-parse', '--show-toplevel')
  const top = worktree ? await realpath(worktree).catch(() => null) : null
  // Somebody can have their whole home folder in Git, and that is no reason to give all of it.
  const isRepository = top !== null && isIn(top, cwd) && !isWholeOf(top)
  const root = isRepository ? top : cwd
  return { root, cwd, at: withSlashes(path.relative(root, cwd)), isWhole: isWholeOf(root), isRepository }
}

/** The same for all sessions that have the same files on this computer, and says nothing of where that is. @param {string} hostId @param {string} sessionId */
export const nameOfPlace = ({ root, isWhole }, hostId, sessionId) => createHash('sha256').update([hostId, root, isWhole ? sessionId : ''].join('\0')).digest('hex').slice(0, 16)

/**
 * Where a path really leads, if that is given to others.
 * @param {{ root: string, isWhole: boolean, touched?: Set<string> }} place `touched`: see `touchedIn`, for one that is whole
 * @param {unknown} asked from `root` on, or from the home folder, as `~/…`
 * @returns {Promise<string>} fails with `NotGiven`
 */
export async function locate({ root, isWhole, touched = new Set() }, asked) {
  const given = pathFrom(root, asked)
  const real = await realpath(given).catch(() => null)
  if (real === null) throw isIn(root, given) ? missing() : outside()
  if (!isIn(root, real)) throw outside()
  if (isSecret(root, real) || (isIn(root, given) && isSecret(root, given))) throw secret()
  // Of a folder only that it is there: what is in it is asked for by itself.
  if (isWhole && ![...touched].some((one) => isIn(real, one))) throw new NotGiven('outside', '这个会话开在整个主文件夹或者整个盘里，只能看它自己读过、改过的文件')
  return real
}

/** What somebody opens. In the folder that an agent has for a session it keeps other things as well, like all that it thought. */
const SHOWN = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif|pdf|html?|md|csv|xlsx|docx|pptx|zip)$/i
/**
 * What the agent of a session made for that alone, beside all projects. Orca gives each chat a folder, which is called after the chat
 * (`native-chat-scratch-folder.ts` in its source): all of that. Some agents have one that is called after the session, like Antigravity (`brain/`)
 * and Codex (`generated_images/`): of that what is `SHOWN`, and not what lies in a hidden folder.
 * @param {{ chatId?: string, sessionId: string, cwd: string }} about `sessionId`: as its agent calls it
 * @param {string} asked the whole path, as the agent said it, with the letters that an address has for some signs or without
 */
export async function madeFor({ chatId, sessionId, cwd }, asked) {
  const own = chatId && createHash('sha256').update(chatId).digest('hex').slice(0, 32)
  for (const one of bothWays(asked)) {
    const given = pathFrom(cwd, one).split(path.sep)
    const [inChat, inSession] = [own ? given.lastIndexOf(own) : -1, sessionId.length >= 16 ? given.lastIndexOf(sessionId) : -1]
    const isOrcas = inChat > 0 && given[inChat - 1] === 'chat-scratch'
    const at = isOrcas ? inChat : inSession
    if (at < 1) throw outside()
    const root = await realpath(given.slice(0, at + 1).join(path.sep)).catch(() => null)
    const real = root && await realpath(given.join(path.sep)).catch(() => null)
    if (!real) continue
    if (path.basename(root) !== given[at] || !isIn(root, real)) throw outside()
    if (isSecret(root, real)) throw secret()
    if (!isOrcas && (!SHOWN.test(real) || path.relative(root, real).split(path.sep).some((name) => name.startsWith('.')))) throw outside()
    return real
  }
  throw missing()
}

const LINK = /\]\(<?([^()<>\n]+?)>?(?:\s+"[^"]*")?\)/g
/** Windows takes large and small letters of a name for the same. */
const keyOf = (file) => (path.sep === '\\' ? file.toLowerCase() : file)
/** A page is read for what it names, and no larger one than this. */
const LARGEST_PAGE = 8 * 1024 * 1024

/**
 * The files outside of its project to which the agent of a session gave a link in what it said, and since when there is something said in it.
 * @param {object[]} items as `OwnHere.items` gives them @param {string} cwd
 * @returns {{ since: number, files: Map<string, string> }} `files`: by `keyOf`
 */
export function linksIn(items, cwd) {
  const said = items.flatMap(({ kind, blocks }) => (kind === 'assistant' ? blocks.flatMap(({ t, text }) => (t === 'text' ? [...text.matchAll(LINK)].map(([, to]) => to) : [])) : []))
  const files = new Map()
  for (const to of said) {
    const whole = wholePath(portableToLocal(to, cwd, homedir()).replace(/^file:\/\/(?:localhost)?/i, '').replace(/[#?].*$/, '').replace(/:\d+(?::\d+)?$/, ''))
    for (const one of whole ? bothWays(whole) : []) files.set(keyOf(pathFrom(cwd, one)), pathFrom(cwd, one))
  }
  return { since: items.map(({ at }) => Date.parse(at)).find(Number.isFinite) ?? Infinity, files }
}

/**
 * One of those that its agent made: it is there since the session began, or was changed since. What a page of these names beside itself comes with it. Anything else that
 * lies there is its owner's own: that it is there is not even said.
 */
export async function madeBeside({ since, files }, cwd, asked) {
  let isGone = false
  for (const one of bothWays(asked)) {
    const given = pathFrom(cwd, one)
    const page = files.has(keyOf(given)) ? null : await pageWith({ since, files }, given)
    if (page === null && !files.has(keyOf(given))) continue
    const made = await madeSince(since, given)
    if (made === null) isGone = true
    // What a page names lies below it, also where a link in between leads on.
    else if (page !== null && !isIn(path.dirname(page), made)) throw outside()
    else return made
  }
  throw isGone ? missing() : outside()
}
/** @returns {Promise<string | null>} where the file really is; null: there is none */
async function madeSince(since, given) {
  const real = await realpath(given).catch(() => null)
  const info = real && await stat(real).catch(() => null)
  if (!info) return null
  if ([given, real].some((one) => isSecret(path.parse(one).root, one))) throw secret()
  if (!info.isFile()) throw outside()
  if (Math.max(info.mtimeMs, info.birthtimeMs) < since) throw new NotGiven('outside', '这个文件不在项目里，也不是在这个会话里做的，不给看')
  return real
}

const NAMED = /\b(?:src|href|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))|\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^\s"')]+))\s*\)/gi
/** @returns {Promise<string | null>} the page, where it really is, among those that are given themselves, that has this file in it */
async function pageWith({ since, files }, given) {
  for (const one of files.values()) {
    if (!/\.html?$/i.test(one) || one === given || !isIn(path.dirname(one), given)) continue
    const page = await madeSince(since, one).catch(() => null)
    const text = page && (await stat(page)).size <= LARGEST_PAGE ? await readFile(page, 'utf8').catch(() => '') : ''
    const names = [...text.matchAll(NAMED)].flatMap(([, ...all]) => bothWays((all.find((name) => name !== undefined) ?? '').replace(/[?#].*$/, '')))
    if (names.some((name) => name !== '' && !/^[a-z][\w+.-]*:/i.test(name) && keyOf(path.resolve(path.dirname(one), name)) === keyOf(given))) return page
  }
  return null
}

/** Where a path would lead by its letters alone, for one that Git still has and the folder does not. @returns {string} from `root` on, with `/` */
export function nameIn(root, asked) {
  const given = pathFrom(root, asked)
  if (!isIn(root, given) || given === root) throw outside()
  if (isSecret(root, given)) throw secret()
  return withSlashes(path.relative(root, given))
}

/** As it is said, and as it is where that was an address, which has `%20` for a blank. */
function bothWays(asked) {
  try {
    return [...new Set([asked, decodeURIComponent(asked)])]
  } catch {
    return [asked]
  }
}

function pathFrom(root, asked) {
  if (typeof asked !== 'string' || asked.length > 4096 || asked.includes('\0')) throw missing()
  return /^~[\\/]/.test(asked) ? path.join(homedir(), asked.slice(2)) : path.resolve(root, asked)
}

/** The steps that read a file or change it, of every agent, and what each calls the file. One that looks for something is none: all that it was given is a folder. */
const [READS_OR_WRITES, PATHS] = [/read|edit|write|patch|view|create|replace|notebook/i, ['file_path', 'notebook_path', 'filePath', 'absolute_path', 'TargetFile', 'AbsolutePath', 'path']]

/**
 * The files that a session has read or changed itself, where they really are. A step that failed is none of them: its owner can have refused it.
 * @param {object[]} items as `OwnHere.items` gives them @param {{ cwd: string }} place
 * @returns {Promise<Set<string>>}
 */
export async function touchedIn(items, { cwd }) {
  const went = new Set(items.flatMap(({ blocks }) => blocks.filter(({ t, error }) => t === 'result' && !error).map(({ id }) => id)))
  const steps = items.flatMap(({ blocks }) => blocks.filter(({ t, id, name }) => t === 'use' && went.has(id) && READS_OR_WRITES.test(name)))
  const said = new Set(steps.flatMap(({ input }) => PATHS.map((name) => input?.[name]).filter((one) => typeof one === 'string' && one !== '')))
  const real = await Promise.all([...said].map((one) => realpath(path.resolve(cwd, portableToLocal(one, cwd, homedir()))).catch(() => null)))
  const areFiles = await Promise.all(real.map((one) => one !== null && stat(one).then((info) => info.isFile(), () => false)))
  return new Set(real.filter((_, nth) => areFiles[nth]))
}
