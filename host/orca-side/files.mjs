/**
 * The files of colleagues' sessions, for the Orca that has these on its left: what it asks a remote machine for when somebody
 * clicks on a file in a chat, opens the files or the changes on the right, writes `@`, or puts a picture into the box. The team server has the computer
 * of the session answer; nothing is kept here. Who may, the server and that computer decide; what is refused is refused with a sentence.
 *
 * What an Orca asks is written after its source (MIT, at 302b45e6): src/shared/rpc-contract/filesystem/, src/renderer/src/runtime/files/
 * and src/main/runtime/rpc/methods/files/. It names a file by the project and the way from there, and says nothing of the session.
 * So where the sessions of a project are not all in the same folder, each of these folders stands in the project by its name.
 */
import { createHash } from 'node:crypto'
import path from 'node:path'
import { wholePath } from '../clean.mjs'
import { messageOf, pageAt, pathOfPage, pathOfSaidAt, whatIsAt } from './attachments.mjs'
import { Refused, REFUSED } from './quiet.mjs'

/** What an Orca has to be told of this, or it does not ask. `resolve-terminal-path.cross-workspace` is left out on purpose: with that it would open a file of one's own that has the same path. */
export const FILES_CAPABILITIES = ['files.pathsExist', 'files.hostPathsExist', 'agent-session.attachments.v1', 'native-chat.text-attachment-read.v1']
const KB = 1024
/** As Orca's own: so much in one answer; what is larger it asks for in pieces, once it hears these very words. */
const [PIECE, AT_ONCE, TOO_LARGE, NO_TEXT] = [512 * KB, 2048 * KB, 'file_too_large', 'binary_file']
/** In so many of the first bytes a zero says that it is no text. */
const LOOKED_AT = 8 * KB
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif', svg: 'image/svg+xml', pdf: 'application/pdf' }
/** What a page can have in it besides. */
const IN_PAGES = { woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg' }
const typeOf = (file) => TYPES[/\.(\w+)$/.exec(file)?.[1].toLowerCase()]
const typeInPage = (file) => typeOf(file) ?? IN_PAGES[/\.(\w+)$/.exec(file)?.[1].toLowerCase()]
/** Where a session is hardly changes; why that could not be said may be over in a moment. */
const [KNOWN_FOR, FAILED_FOR] = [10 * 60_000, 8_000]
/** Orca asks for the changes every few seconds, for as long as a project is on the screen. */
const CHANGES_FOR = 15_000
/** While somebody reads on in a large file, so many pieces more are asked for already, and are good for so long: each of them goes a long way, and Orca asks for the next one only once it has this. */
const [AHEAD, AHEAD_FOR] = [3, 10_000]
/** Of a project with very many sessions the ones that were used last say which folders there are. */
const ASKED = 12
const REMEMBERED = 200
/** A session by itself, as a folder: until it is known where it is, or where that is not told, what is clicked in its chat still says which one it is. */
const nameAlone = ({ id }) => `会话 ${id}`
const ALONE = /^会话 ([\w-]+)$/

const refused = (message) => new Refused(REFUSED, message)
const onlyRead = ({ owner }) => refused(`你只能看这个会话。要看它的文件、发文件过去，请 ${owner} 在共享设置里选“还能往里发话”。`)
/** Orca takes this for a file that is gone. */
const notThere = () => new Refused('runtime_error', 'ENOENT: no such file or directory')

/** @param {{ code?: string, message: string }} error of the server, or of the computer that it asked */
function asRefused(error, { owner }) {
  if (error instanceof Refused) return error
  if (error.code === 'no_file') return notThere()
  if (['no_route', 'no_server'].includes(error.code)) return refused('团队服务器更新以后才能看文件、发文件，也可能是管理员关掉了这一样。请告诉管理员。')
  if (error.code === 'not_found') return refused(`${owner} 不再共享这个会话了。`)
  return refused(/\p{Script=Han}/u.test(error.message) ? error.message.replace(/[^。？！]$/, '$&。') : `没有读到 ${owner} 那边的文件，再试一次。`)
}

/**
 * @typedef {import('./machine.mjs').Session} Session
 * @typedef {{ key: string, path: string, sessions: Session[] }} Project as machine.mjs has it
 * @typedef {{ id: string, name: string, at: string }} Place the same `id` for all sessions with the same files; `at`: where in them a session is
 *
 * @param {object} about
 * @param {{ call: (method: string, path: string, body?: object) => Promise<any> }} about.link
 * @param {(session: Session) => void} about.redraw as pictures can be seen from now on
 * @param {(what: { sessionId?: string, files?: boolean }) => void} about.changed
 */
export function createFiles({ link, redraw, changed }) {
  /** Session -> { at, place, asked }: where it is, as its computer said last. */
  const places = new Map()
  /** Colleague and project -> place -> what it is called there, once there is more than one. It keeps that. */
  const shelves = new Map()
  /** What was given to a session from here: { sessionId, path, shown, atOnce, going, failure }. `going`: the pieces that are on their way, `atOnce` at most; `failure`: why one of them did not get there. */
  const given = new Map()
  /** Pieces that Orca will ask for next: by the file and where they begin. `last`: up to where each file was read. */
  const [ahead, last] = [new Map(), new Map()]
  const changes = new Map()
  /** Session -> what it was at. */
  const states = new Map()

  const mayAsk = ({ mayWrite, isGone }) => mayWrite !== false && !isGone
  async function ask(session, what, about = {}) {
    if (session.isGone) throw refused(`${session.owner} 不再共享这个会话了。`)
    if (!mayAsk(session)) throw onlyRead(session)
    if (session.isLost) throw refused(session.lost.replace('现在送不到', '现在看不了文件，也发不过去'))
    try {
      const { value } = await link.call('POST', `/api/sessions/${encodeURIComponent(session.sharedId)}/files`, { what, about })
      if (value === undefined || value === null) throw new Error('no answer')
      return value
    } catch (error) {
      throw asRefused(error, session)
    }
  }

  // ----- where the sessions of a project are -----

  const shelfOf = ({ ownerId, project }) => shelves.get(`${ownerId} ${project}`) ?? shelves.set(`${ownerId} ${project}`, new Map()).get(`${ownerId} ${project}`)
  const placeOf = ({ id }) => places.get(id)?.place ?? null

  /** @param {Session} session @returns {Promise<Place>} */
  function learn(session) {
    const known = places.get(session.id)
    if (known?.place && !session.hasFiles) stands(session, false) // it was off the list for a while, and is there anew
    if (known && (known.at === 0 || Date.now() - known.at < (known.place ? KNOWN_FOR : FAILED_FOR))) return known.asked
    const one = { at: 0, place: known?.place ?? null, asked: null }
    one.asked = ask(session, 'place').then((place) => {
      const isNews = one.place?.id !== place.id || one.place.at !== place.at
      one.place = place
      const isNew = shelve(session, place)
      if (isNews || isNew) stands(session, isNew)
      return place
    }, (error) => {
      one.place = null
      throw error
    }).finally(() => { one.at = Date.now() })
    one.asked.catch(() => {}) // whoever asked for it hears it
    places.set(session.id, one)
    return one.asked
  }

  /** @returns {boolean} whether it is a folder that no session of this project was in so far */
  function shelve(session, { id, name }) {
    const shelf = shelfOf(session)
    if (shelf.has(id)) return false
    const taken = new Set(shelf.values())
    const plain = name.replace(/[\\/\p{Cc}]/gu, '_') || '文件夹'
    let called = plain
    for (let n = 2; taken.has(called); n++) called = `${plain} ${n}`
    shelf.set(id, called)
    return true
  }

  function stands(session, isNew) {
    session.hasFiles = true
    redraw(session)
    changed({ sessionId: session.id, files: isNew })
  }

  /** From the project on, where the relative paths in a chat begin; '' where that is the project itself. */
  function folderOf(session) {
    const place = mayAsk(session) ? placeOf(session) : null
    if (!place) return nameAlone(session)
    const shelf = shelfOf(session)
    return [shelf.size > 1 ? shelf.get(place.id) : '', place.at].filter(Boolean).join('/')
  }

  /** Every folder that the sessions of a project are in, with a session to ask by. */
  async function rootsOf({ sessions }) {
    const open = sessions.filter(mayAsk).slice(0, ASKED)
    if (open.length === 0) throw sessions[0] ? onlyRead(sessions[0]) : notThere()
    const went = await Promise.allSettled(open.map(learn))
    const by = new Map()
    open.forEach((session, nth) => {
      const place = went[nth].value
      if (!place) return
      shelve(session, place) // its project can have another name by now
      if (!by.has(place.id) || by.get(place.id).isLost) by.set(place.id, session)
    })
    if (by.size === 0) throw went.find(({ status }) => status === 'rejected').reason
    const shelf = shelfOf(open[0])
    return [...shelf].map(([id, name]) => ({ id, before: shelf.size > 1 ? `${name}/` : '', name, session: by.get(id) ?? null }))
  }

  /** What was given to a session of this project, or put into its chat by its agent, lies in none of its folders: it is in the project by the path that an Orca knows it by. */
  function givenAt(project, way) {
    const { sessionId, uploadId, page, scratch } = pageAt(`/${way}`) ?? whatIsAt(`/${way}`) ?? {}
    const session = (uploadId || page || scratch) && project.sessions.find(({ id }) => id === sessionId)
    return session ? { session, path: way, ...(page ? { page } : scratch ? { scratch } : { uploadId }) } : null
  }

  /** @returns {Promise<{ session: Session, path: string, uploadId?: string, page?: string } | null>} null: the project itself, where that is no folder of anybody's but has several in it. `uploadId`: it is something that was given to the session; `page`: its agent has put it into the chat */
  async function find(project, asked) {
    const way = path.posix.normalize(String(asked ?? '').replace(/^\/+/, '') || '.')
    const given = givenAt(project, way)
    if (given) return given
    const [first, ...rest] = way.split('/')
    const alone = project.sessions.find(({ id }) => id === ALONE.exec(first)?.[1])
    if (alone) return { session: alone, path: path.posix.join((await learn(alone)).at, ...rest) }
    const roots = await rootsOf(project)
    if (roots.length > 1 && way === '.') return null
    const named = roots.length > 1 ? roots.find(({ name }) => name === first) : undefined
    // What has no such name before it is from when there was one folder alone, which is the first one.
    const { session, name } = named ?? roots[0]
    if (!session) throw refused(`“${name}”里的会话现在都打不开，看不了那里的文件。`)
    return { session, path: named ? rest.join('/') || '.' : way }
  }

  // ----- to be looked at -----

  async function pieceOfPage({ session, page }, offset, length) {
    const { ok, html = '' } = await ask(session, 'visual', { file: page })
    if (!ok) throw notThere()
    const all = Buffer.from(html)
    const part = all.subarray(offset, offset + length)
    return { data: part.toString('base64'), bytesRead: part.length, size: all.length, eof: offset + part.length >= all.length }
  }
  /** What an agent named by its whole path: a computer from before knows only what is in the project. */
  const pieceOfSaid = (session, said, offset, length) => ask(session, 'scratch', { path: said, offset, length }).catch((error) => ask(session, 'read', { path: said, offset, length }).catch(() => { throw error }))
  const isBeside = ({ uploadId, page, scratch }) => Boolean(uploadId || page || scratch)
  const piece = (at, offset, length) => (at.page ? pieceOfPage(at, offset, length) : at.scratch ? pieceOfSaid(at.session, at.scratch, offset, length) : at.uploadId ? ask(at.session, 'received', { uploadId: at.uploadId, offset, length }) : ask(at.session, 'read', { path: at.path, offset, length }))
  const aboutGiven = async (at) => ({ size: (await piece(at, 0, 1)).size, isDirectory: false, mtime: 0, ctime: 0 })
  const statOf = (at) => (isBeside(at) ? aboutGiven(at) : ask(at.session, 'stat', { path: at.path }))
  /** The same for whoever reads a file from one end to the other. */
  async function pieceInTurn(at, offset, length) {
    const file = [at.session.id, at.path, length].join('\0')
    for (const [key, { since }] of ahead) if (Date.now() - since > AHEAD_FOR) ahead.delete(key)
    const before = ahead.get(`${file}\0${offset}`)
    ahead.delete(`${file}\0${offset}`)
    const isGoingOn = offset > 0 && last.get(file) === offset
    last.delete(file)
    const one = await (before?.asked ?? piece(at, offset, length))
    last.set(file, offset + one.bytesRead)
    if (last.size > REMEMBERED) last.delete(last.keys().next().value)
    if (!isGoingOn || one.bytesRead !== length) return one
    for (let next = offset + length; next < Math.min(one.size, offset + length * (AHEAD + 1)); next += length) {
      if (ahead.has(`${file}\0${next}`)) continue
      const asked = piece(at, next, length)
      asked.catch(() => {}) // whoever asks for it hears it
      ahead.set(`${file}\0${next}`, { since: Date.now(), asked })
    }
    return one
  }
  const isText = (bytes) => !bytes.subarray(0, LOOKED_AT).includes(0)

  /** @param {(offset: number) => Promise<{ data: string, size: number, eof: boolean, bytesRead: number }>} read @returns {Promise<Buffer>} */
  async function wholeOf(read) {
    const first = await read(0)
    if (first.size > AT_ONCE) throw new Refused('runtime_error', TOO_LARGE)
    const rest = []
    // How large it is, is known from the first piece: the others are asked for together.
    if (!first.eof && first.bytesRead > 0) for (let offset = first.bytesRead; offset < first.size; offset += first.bytesRead) rest.push(read(offset))
    return Buffer.concat([first, ...await Promise.all(rest)].map(({ data }) => Buffer.from(data, 'base64')))
  }
  function shownAs(bytes, type) {
    if (type) return { content: bytes.toString('base64'), isBinary: true, isImage: true, mimeType: type }
    return isText(bytes) ? { content: bytes.toString('utf8'), isBinary: false } : { content: '', isBinary: true }
  }
  const FOLDER = { size: 0, isDirectory: true, mtime: 0, ctime: 0 }
  const needFile = (at) => { if (!at) throw notThere(); return at }

  /** Which are there; what cannot be asked now is no proof that a file is gone. */
  async function exist(project, paths) {
    const at = await Promise.all(paths.map((one) => find(project, one).then((found) => found ?? { isRoot: true }, (error) => ({ error }))))
    const bySession = Map.groupBy(at.filter((one) => one.session && !isBeside(one)), ({ session }) => session)
    const rows = new Map()
    await Promise.all(at.filter(isBeside).map((one) => aboutGiven(one).then(() => rows.set(one, { exists: true }), () => rows.set(one, { exists: false }))))
    await Promise.all([...bySession].map(async ([session, its]) => {
      const answered = await ask(session, 'exist', { paths: its.map(({ path: one }) => one) }).catch((error) => its.map(() => ({ error: error.message })))
      its.forEach((one, nth) => rows.set(one, answered[nth]?.error ? { error: answered[nth].error } : { exists: Boolean(answered[nth]?.exists) }))
    }))
    return at.map((one) => (one.isRoot ? { exists: true } : one.error ? { exists: false } : rows.get(one) ?? { exists: false }))
  }

  /** Those that are said by the whole way, as `~/web/a.ts` or `D:/web/a.ts`: in whichever folder of the project each is, if in any. */
  async function ofWhole(project, paths) {
    const found = paths.map(() => null)
    for (const { session, before } of await rootsOf(project)) {
      if (!session) continue
      const answered = await ask(session, 'exist', { paths }).catch(() => [])
      answered.forEach((one, nth) => { if (one.exists) found[nth] ??= { path: `${before}${one.path}`, isDirectory: one.isDirectory } })
    }
    return found
  }

  /** The folder of the session that is in front: its agent can do nothing with a file of another. */
  async function likely(project, front, query, most) {
    const roots = await rootsOf(project)
    const place = front && placeOf(front)
    const { session, before } = roots.find(({ id }) => id === place?.id) ?? roots.find((one) => one.session) ?? {}
    if (!session) return { files: [], total: 0 }
    const { files, total } = await ask(session, 'find', { query, most })
    return { files: files.map((file) => `${before}${file}`), total }
  }

  async function changesIn({ id, session, before }) {
    const known = changes.get(id)
    if (!known || Date.now() - known.at > CHANGES_FOR) changes.set(id, { at: Date.now(), asked: ask(session, 'changed') })
    const { entries, ...rest } = await changes.get(id).asked
    return { ...rest, entries: entries.map((one) => ({ ...one, path: `${before}${one.path}`, ...(one.oldPath && { oldPath: `${before}${one.oldPath}` }) })) }
  }

  /**
   * What an Orca asks for of files. @param {{ needProject: (selector: string) => Project, need: (sessionId: string) => Session, frontOf: (project: Project) => Session | undefined, projectWith: (session: Session) => Project | undefined }} machine
   * @returns {Record<string, (params: any) => unknown>}
   */
  const answersFor = ({ needProject, need, frontOf, projectWith }) => ({
    /** A page that its agent has put into the chat, and the pictures in it. Orca opens it by `path` like any file there. */
    'agentSession.readVisual': async ({ sessionId, file, knownRevision }) => {
      const session = need(sessionId)
      const said = await ask(session, 'visual', { file, knownRevision })
      return said.ok ? { ...said, path: `${projectWith(session)?.path ?? ''}${pathOfPage(session.id, file)}` } : said
    },
    'agentSession.readVisualImage': ({ sessionId, src, knownRevision, offset, maxBytes }) => ask(need(sessionId), 'visualImage', { src, knownRevision, offset, maxBytes }),
    'files.stat': async ({ worktree, relativePath }) => {
      const at = await find(needProject(worktree), relativePath)
      return at ? statOf(at) : FOLDER
    },
    'files.read': async ({ worktree, relativePath }) => {
      const at = needFile(await find(needProject(worktree), relativePath))
      const { data, size } = await piece(at, 0, PIECE)
      const bytes = Buffer.from(data, 'base64')
      if (!isText(bytes)) throw new Refused('runtime_error', NO_TEXT)
      return { worktree, relativePath, content: bytes.toString('utf8'), truncated: bytes.length < size, byteLength: size }
    },
    'files.readPreview': async ({ worktree, relativePath }) => {
      const at = needFile(await find(needProject(worktree), relativePath))
      return shownAs(await wholeOf((offset) => piece(at, offset, PIECE)), typeOf(at.path))
    },
    /** A page as Orca's browser shows it, and what is in that: each by itself, whole or in pieces. */
    'files.readDocPreview': async ({ worktree, relativePath }) => {
      const at = needFile(await find(needProject(worktree), relativePath))
      const { isImage: _, ...shown } = shownAs(await wholeOf((offset) => piece(at, offset, PIECE)), typeInPage(at.path))
      return shown
    },
    'files.readDocPreviewChunk': async ({ worktree, relativePath, offset, length }) => {
      const at = needFile(await find(needProject(worktree), relativePath))
      const { data, bytesRead, eof, size, mtime = 0, ctime = 0 } = await pieceInTurn(at, offset, Math.min(length, PIECE))
      return { contentBase64: data, bytesRead, eof, size, mtimeMs: mtime, ctimeMs: ctime, ...(typeInPage(at.path) && { mimeType: typeInPage(at.path) }) }
    },
    'files.readChunk': async ({ worktree, relativePath, offset, length }) => {
      const { data, ...rest } = await pieceInTurn(needFile(await find(needProject(worktree), relativePath)), offset, length)
      return { contentBase64: data, ...rest }
    },
    'files.readDir': async ({ worktree, relativePath }) => {
      const project = needProject(worktree)
      const at = await find(project, relativePath)
      if (at) return ask(at.session, 'list', { path: at.path })
      return (await rootsOf(project)).map(({ name }) => ({ name, isDirectory: true, isSymlink: false }))
    },
    'files.pathsExist': ({ worktree, relativePaths }) => exist(needProject(worktree), relativePaths),
    'files.hostPathsExist': async ({ worktree, paths, filesOnly = false }) => {
      const wanted = [...new Set(paths.map(wholePath).filter(Boolean))]
      const found = wanted.length > 0 ? await ofWhole(needProject(worktree), wanted) : []
      return paths.map((one) => { const at = found[wanted.indexOf(wholePath(one))]; return { exists: Boolean(at && !(filesOnly && at.isDirectory)) } })
    },
    /** A path as it stands in a chat, where Orca cannot tell by itself which file of the project that is. */
    'files.resolveTerminalPath': async ({ worktree, pathText, nativeChatContext }) => {
      const project = needProject(worktree)
      const said = String(pathText)
      const inProject = (way) => (way.startsWith(`${project.path}/`) ? way.slice(project.path.length + 1) : givenAt(project, way.slice(1)) ? way.slice(1) : null)
      const ours = inProject(said)
      // By the whole way: what is in the project is opened as a file of that, and else what its agent made for this very chat.
      const beside = ours && givenAt(project, ours)?.scratch
      const whole = beside ?? (ours ? null : wholePath(said))
      const [found] = whole ? await ofWhole(project, [whole]) : [null]
      const madeFor = !beside && !found && whole && nativeChatContext ? inProject(pathOfSaidAt(need(nativeChatContext.sessionId).id, whole)) : null
      const way = ours ?? madeFor ?? (whole ? null : path.posix.join(nativeChatContext ? folderOf(need(nativeChatContext.sessionId)) : '', said))
      const at = found || way === null ? null : await find(project, way)
      const isDirectory = found ? found.isDirectory : at ? (await statOf(at)).isDirectory : false
      const relativePath = found?.path ?? (at ? way : null)
      return { worktree: project.key, relativePath, absolutePath: relativePath === null ? null : `${project.path}/${relativePath}`, exists: relativePath !== null, isDirectory }
    },
    /** For `@` in the box, and for Orca's own search for a file by its name. */
    'files.searchPaths': async ({ worktree, query, limit }) => {
      const project = needProject(worktree)
      const { files, total } = await likely(project, frontOf(project), query, limit)
      return { worktree, rootPath: project.path, files: files.map((relativePath) => ({ relativePath, basename: path.posix.basename(relativePath), kind: typeOf(relativePath) ? 'binary' : 'text' })), totalCount: total, truncated: files.length < total, quickOpenSearchVersion: 3 }
    },
    'files.listAll': async ({ worktree, candidatePaths, maxResults }) => {
      const project = needProject(worktree)
      if (!candidatePaths) return (await likely(project, frontOf(project), '', maxResults ?? 5_000)).files
      const there = await exist(project, candidatePaths)
      return candidatePaths.filter((_, nth) => there[nth].exists)
    },
    'files.listMarkdownDocuments': () => [],
    'git.status': async ({ worktree }) => {
      const roots = (await rootsOf(needProject(worktree))).filter(({ session }) => session)
      const all = await Promise.all(roots.map(changesIn))
      return { entries: all.flatMap(({ entries }) => entries), conflictOperation: 'unknown', ...(all.some(({ didHitLimit }) => didHitLimit) && { didHitLimit: true, statusLength: all.reduce((sum, { statusLength, entries }) => sum + (statusLength ?? entries.length), 0) }) }
    },
    'git.diff': async ({ worktree, filePath, staged = false, compareAgainstHead = false, oldPath }) => {
      const project = needProject(worktree)
      const at = needFile(await find(project, filePath))
      return ask(at.session, 'compared', { path: at.path, staged, againstHead: compareAgainstHead, ...(oldPath && { oldPath: (await find(project, oldPath))?.path }) })
    },
    'git.checkIgnored': () => [],

    // ----- to be given to a session, and to be seen in it -----

    'agentSessionAttachment.uploadStart': async ({ sessionId, name, byteLength }) => {
      const session = need(sessionId)
      const { uploadId, path: file, shown, atOnce = 1 } = await ask(session, 'begin', { name, size: byteLength })
      given.set(uploadId, { sessionId, path: file, shown, atOnce, going: new Set(), failure: null })
      if (given.size > REMEMBERED) given.delete(given.keys().next().value)
      return { uploadId }
    },
    /** Orca sends the next piece once it has the answer to this one. It has that as soon as there is room for another one on the way; what became of this one it hears with a later one. */
    'agentSessionAttachment.uploadAppend': async ({ uploadId, offset, contentBase64 }) => {
      const [session, one] = [givenTo(uploadId), given.get(uploadId)]
      const going = ask(session, 'add', { uploadId, offset, data: contentBase64 }).catch((error) => { one.failure ??= error }).finally(() => one.going.delete(going))
      one.going.add(going)
      if (one.going.size >= one.atOnce) await Promise.race(one.going)
      if (one.failure) throw one.failure
      return { receivedBytes: offset + Buffer.byteLength(contentBase64, 'base64') }
    },
    'agentSessionAttachment.uploadCommit': async ({ uploadId }) => {
      const [session, one] = [givenTo(uploadId), given.get(uploadId)]
      await Promise.all(one.going)
      if (one.failure) throw one.failure
      const { path: file, name, size } = await ask(session, 'finish', { uploadId })
      return { path: file, name, byteLength: size }
    },
    'agentSessionAttachment.uploadAbort': async ({ uploadId }) => {
      await ask(givenTo(uploadId), 'giveUp', { uploadId })
      given.delete(uploadId)
      return { aborted: true }
    },
    'agentSessionAttachment.read': async ({ path: file }) => {
      let type = typeOf(file)
      const bytes = await wholeOf(async (offset) => {
        const one = await pieceAt(file, offset, PIECE)
        type = one.type ?? type
        return one
      })
      return shownAs(bytes, type)
    },
    'agentSessionAttachment.readTextChunk': async ({ path: file, offset, length }) => {
      const { data, bytesRead, eof, size } = await pieceAt(file, offset, length)
      return { snapshot: createHash('sha256').update(`${file} ${size}`).digest('hex'), size, contentBase64: data, bytesRead, eof }
    }
  })

  // `need` of machine.mjs is only there for `answersFor`: what is kept here is by the name of a session.
  let sessionBy = (_id) => null
  function givenTo(uploadId) {
    const session = sessionBy(given.get(uploadId)?.sessionId)
    if (!session) throw refused('这个文件没有传完，重新发一次。')
    return session
  }
  function pieceAt(file, offset, length) {
    const what = whatIsAt(String(file))
    const session = what && sessionBy(what.sessionId ?? given.get(what.uploadId)?.sessionId)
    if (!session) throw notThere()
    if (what.scratch) return pieceOfSaid(session, what.scratch, offset, length)
    return what.picture ? ask(session, 'picture', { ...what.picture, offset, length }) : ask(session, 'received', { uploadId: what.uploadId, offset, length })
  }

  return {
    folderOf,
    answersFor(machine) {
      sessionBy = (id) => { try { return id ? machine.need(id) : null } catch { return null } }
      return answersFor(machine)
    },
    /** Somebody opens its chat: what is clicked there is to say where it is. */
    opened: (session) => { if (mayAsk(session) && !session.isLost) learn(session).catch(() => {}) },
    /**
     * Something is new about one that somebody looks at. Where it is, was asked as it was opened: its computer may not have found it just then, as when
     * Orca there moves its file, or whoever looks was not allowed to write yet. Until that is known no picture is shown in it.
     */
    isStillThere(session) { if (!session.hasFiles && mayAsk(session) && !session.isLost) learn(session).catch(() => {}) },
    /** Whether its agent has just come to rest: files may be others by now. @param {Session} session */
    hasRested(session) {
      const before = states.get(session.id)
      states.set(session.id, session.state)
      const isSo = before === 'working' && session.state !== 'working'
      if (isSo) changes.clear()
      return isSo
    },
    /**
     * What somebody sends: `text` for the agent, with the paths on its computer; `words` as it stands in the conversation then, where nobody's home folder is named.
     * @param {object[]} blocks @returns {{ text: string, words: string } | null} null: with something that did not come here first
     */
    wordsOf(blocks) {
      const text = messageOf(blocks)
      if (text === null) return null
      return { text, words: [...given.values()].reduce((words, { path: file, shown }) => words.replaceAll(file, () => shown), text) }
    }
  }
}
