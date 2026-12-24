/**
 * Decides which of this computer's sessions are on the team server, and keeps those up to date:
 * the ones their owner shared, and all in the repositories the team collects.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { CLEANING, createCleaner } from './clean.mjs'
import { codeCounter } from './code.mjs'
import { claudeDirs, describe, findSession, gitState, newestFiles } from './files.mjs'
import { placeOf, runningSessions } from './live-session.mjs'
import { isUnder, projectName } from './repository.mjs'
import { settleShare } from './settle-share.mjs'
import { claimOf, HEAD_START, SessionSync } from './sync.mjs'

const ROUND = 1_000
/** Every how many rounds to look for sessions that changed but are not followed. */
const LOOK_AROUND = 5
/** How long a round may spend on those, so that the followed ones stay live. */
const BACKLOG_TIME = 700
const FOLLOW_AFTER_CHANGE = 10 * 60_000
/** Most trouble is over in a moment. */
const [FIRST_RETRY, LAST_RETRY] = [3_000, 60 * 60_000]
/** Sessions last used before this are collected once they are used again. */
const COLLECT_DAYS = 30
const DAY = 86_400_000
/** Until Claude Code has noted which session it has open. */
const OPENING = 10_000
const SHARE_LIMIT = 105_000

export class Library {
  #link
  #hostId
  #save
  #log
  #folders
  #chats
  #codeOf = codeCounter()
  #since
  #online = false
  #repositories = []
  /**
   * What the server has, by session id, by which rules it was cleaned, and where Orca last had the session.
   * `onlyListed`: this computer has the file, but it only knows from the server that the session is there, which
   * may have it from another computer of its owner.
   * @type {Map<string, { sharedId: string, size: number, cleaned?: number, place?: object, onlyListed?: boolean }>}
   */
  #known
  /** Whether the server decides which computer counts for a session; null until it was asked, and after every time away. */
  #serverDecides = null
  /** @type {Map<string, { sharedId: string, ino: number, sync: SessionSync, pid?: number }>} followed second by second */
  #followed = new Map()
  /** Sessions that need nothing until their file changes again: session id -> time of last change. */
  #settled = new Map()
  /**
   * Sessions that another computer counts for: when this one asked last, and whether the session was open here.
   * @type {Map<string, { askedAt: number, wasRunning: boolean }>}
   */
  #elsewhere = new Map()
  /** @type {Map<string, { at: number, delay: number }>} by session id for its content, by `stateOf` that for its state */
  #retries = new Map()
  #backlog = []
  #rounds = 0
  #queue = Promise.resolve()

  /**
   * @param {{ link: import('./link.mjs').ServerLink, hostId: string, known: object, since?: number,
   *   save: (known: object) => Promise<void>, log: (line: string) => void, folders: import('./folders.mjs').Folders, chats?: import('./live-session.mjs').Chats }} options
   *   `since`: when this system account came to be this person's, if somebody else had it before
   */
  constructor({ link, hostId, known, since = 0, save, log, folders, chats }) {
    this.#link = link
    this.#hostId = hostId
    this.#known = new Map(Object.entries(known))
    this.#save = save
    this.#log = log
    this.#folders = folders
    this.#chats = chats
    this.#since = since
  }

  /** @param {string[]} repositories whose sessions the team collects */
  collect(repositories) {
    return this.#inTurn(async () => {
      if (String(repositories) !== String(this.#repositories)) this.#followed.clear() // the server decides about each again
      this.#repositories = repositories
      this.#settled.clear()
      this.#rounds = 0
    })
  }

  /**
   * What the server has of this person. This computer may have missed that some went away, and may
   * have the files of others that another program of theirs followed until now. The server says it
   * again when another of their computers is gone.
   * @param {{ sharedId: string, sourceId: string }[]} sessions
   */
  match(sessions) {
    const telling = this.#tellWhichAreOpen(sessions).catch((error) => {
      this.#log(`没能先说明哪些会话开着：${error.message}`)
      return []
    })
    return this.#inTurn(async () => {
      const told = await telling
      const there = new Map(sessions.map(({ sourceId, sharedId }) => [sourceId, sharedId]))
      const isGone = ([sessionId, { sharedId }]) => there.get(sessionId) !== sharedId
      for (const [sessionId] of [...this.#known].filter(isGone)) this.#known.delete(sessionId)
      for (const [sessionId] of [...this.#followed].filter(isGone)) this.#followed.delete(sessionId)
      for (const { id } of await newestFiles(claudeDirs())) {
        if (there.has(id) && !this.#known.has(id)) this.#known.set(id, { sharedId: there.get(id), size: -1, onlyListed: true })
      }
      for (const id of told) if (this.#known.has(id)) this.#known.get(id).size = -1 // looked at again, also if it was closed since
      this.#settled.clear()
      this.#elsewhere.clear()
      this.#rounds = 0
      for (const { sync } of this.#followed.values()) sync.reportAgain()
      await this.#remember()
    })
  }

  /**
   * The server only waits for a moment to hear which sessions are open on a computer that is back, and what was said
   * in them can take longer to bring. Trouble with this is no matter: each is told again once its content is there.
   * @returns {Promise<string[]>} those that the server heard of
   */
  async #tellWhichAreOpen(sessions) {
    const dirs = claudeDirs()
    const [files, running] = await Promise.all([newestFiles(dirs), runningSessions(dirs)])
    const there = new Set(files.map(({ id }) => id))
    const open = sessions.filter(({ sourceId }) => there.has(sourceId) && running.has(sourceId))
    const told = await Promise.all(open.map(({ sharedId, sourceId }) => (
      this.#link.call('PUT', `/api/sessions/${sharedId}/state`, { hostId: this.#hostId, state: running.get(sourceId).state }).then(() => [sourceId], () => [])
    )))
    return told.flat()
  }

  setOnline(online) {
    this.#online = online
    if (!online) return
    this.#retries.clear()
    this.#serverDecides = null // by now it can be another program: updated, or taken back
  }

  /** Sessions last used before this are collected once they are used again, as they may be somebody else's. */
  set since(time) {
    this.#since = time
  }

  sharedIdOf(sessionId) {
    return this.#known.get(sessionId)?.sharedId ?? null
  }

  lastPlaceOf(sessionId) {
    return this.#known.get(sessionId)?.place
  }

  async run(signal) {
    while (!signal.aborted) {
      if (this.#online) await this.#inTurn(() => this.#round()).catch((error) => this.#log(`同步会话时出错：${error.message}`))
      await sleep(ROUND, undefined, { signal }).catch(() => {})
    }
  }

  /**
   * Puts a session on the server and opens it to others, both at once: until the server has all of it,
   * nothing changes here or there.
   * @param {{ access: object, atOnce?: boolean, askFirst?: boolean }} how `atOnce`: whether the server can take it in
   *   like that. `askFirst`: if passwords may be left in it because a project's `.env` cannot be read, nothing is shared yet
   * @param {string} callId the server's request for this; it takes nothing in once its owner no longer waits
   * @returns {Promise<{ sharedId: string | null, removed: number } & import('./code.mjs').CodeState>} no id: its owner has to decide first,
   *   and nothing was counted
   */
  share(sessionId, { access, atOnce = false, askFirst = false }, callId) {
    const end = Date.now() + SHARE_LIMIT
    return this.#inTurn(async () => {
      const session = await findSession(claudeDirs(), sessionId)
      if (!session) throw new Error('没有找到这个会话的文件')
      const sync = await this.#syncOf(session)
      const running = (await runningSessions(claudeDirs())).get(sessionId)
      const state = running?.state ?? 'closed'
      const { removed, ...content } = await sync.read(state)
      if (askFirst && sync.isEnvMissing) return { sharedId: null, removed, changed: 0 }
      if (!atOnce) return this.#shareInSteps(session, access, end)
      const [git, code] = [await gitState(session.cwd), await this.#codeOf(session.cwd)]
      const all = { ...aboutSession(session, git, await this.#folders.repositoryOf(session.cwd)), ...content, removed, ...code, state }
      const askedAt = Date.now()
      const { sharedId, isElsewhere } = await this.#link.call('POST', `/api/calls/${callId}/share`, all, { timeout: Math.max(end - askedAt, 1) }).then((answer) => {
        sync.isTakenIn()
        return answer
      }, async (error) => ({ sharedId: await settleShare(this.#link, this.#hostId, { sessionId, access }, error), isElsewhere: false }))
      this.#retries.delete(sessionId)
      if (isElsewhere) await this.#leave(sessionId, sharedId, askedAt, running)
      else {
        this.#goOn(session, sharedId, sync)
        await this.#note(sessionId, running)
      }
      return { sharedId, removed, ...code }
    })
  }

  /** For a server from before it could take in everything at once: when this fails, what it has so far stays there. */
  async #shareInSteps(session, access, end) {
    const { sharedId, sync } = this.#followed.get(session.id) ?? await this.#start(session)
    this.#retries.delete(session.id)
    const running = (await runningSessions(claudeDirs())).get(session.id)
    await this.#bringContent(session.id, running)
    await this.#bringState(session.id, running)
    // By now its owner has been told that it did not work.
    if (Date.now() > end) throw new Error('会话很长，上传花了太久，还没有共享。再点一次“共享”就会很快')
    await this.#register({ ...session, title: sync.title }, { shared: true, access })
    return { sharedId, removed: sync.removed, ...await this.#codeOf(session.cwd) }
  }

  /** The session was removed from the server. */
  forget(sharedId) {
    return this.#inTurn(() => this.#drop(sharedId))
  }

  /** One thing at a time: a session must not be read by two at once. */
  #inTurn(work) {
    const turn = this.#queue.then(work)
    this.#queue = turn.catch(() => {})
    return turn
  }

  async #round() {
    const dirs = claudeDirs()
    const running = await runningSessions(dirs)
    for (const [sessionId, { sync }] of [...this.#followed]) {
      await this.#keepUp(sessionId, running.get(sessionId))
      const isTried = this.#retries.has(sessionId) || this.#retries.has(stateOf(sessionId))
      const isDone = !running.has(sessionId) && !isTried && Date.now() - sync.changedAt > FOLLOW_AFTER_CHANGE
      if (isDone) this.#followed.delete(sessionId)
    }
    if (this.#rounds++ % LOOK_AROUND === 0) {
      const files = await newestFiles(dirs)
      for (const [sessionId, asked] of this.#elsewhere) if (!running.has(sessionId)) asked.wasRunning = false
      // Another account's folder can have a copy of its own that goes on.
      for (const { id, ino } of files) if (this.#followed.get(id)?.ino !== ino) this.#followed.delete(id)
      const there = new Set(files.map(({ id }) => id))
      for (const sessionId of [...this.#followed.keys()]) if (!there.has(sessionId)) await this.#attempt(stateOf(sessionId), () => this.#endWithoutFile(sessionId))
      this.#backlog = files.filter((file) => this.#isDue(file, running.has(file.id)))
    }
    for (const end = Date.now() + BACKLOG_TIME; this.#backlog.length > 0 && Date.now() < end;) {
      const file = this.#backlog.shift()
      await this.#attempt(file.id, () => this.#offer(file, running.get(file.id)))
      if (this.#followed.has(file.id)) await this.#keepUp(file.id, running.get(file.id))
    }
  }

  #isDue({ id, size, mtimeMs }, isRunning) {
    if (this.#followed.has(id) || this.#settled.get(id) === mtimeMs) return false
    const asked = this.#elsewhere.get(id)
    const known = this.#known.get(id)
    if (!asked) return isRunning || known?.size !== size || known.cleaned !== CLEANING
    // Something was said since, and the computer that counts had the time to bring it, if it has it, too.
    const isNews = mtimeMs + HEAD_START > asked.askedAt && Date.now() > asked.askedAt + HEAD_START
    return isNews || (isRunning && !asked.wasRunning)
  }

  /** Tells the server about a session that changed, and follows it if the server wants it from here. */
  async #offer(file, running) {
    const askedAt = Date.now()
    const session = await this.#belonging(file, running)
    if (session === undefined) return
    const sync = session && await this.#syncOf(session)
    // Not every older server can say what was left out: by now that could be more than what is left out today.
    const isOnlyCleaned = session && !running && this.#known.get(file.id)?.size === file.size
    if (isOnlyCleaned && !(await sync.canTellLeftOut())) return void this.#settled.set(file.id, file.mtimeMs)
    if (session && await this.#mustWait(file, running)) return void this.#settled.set(file.id, file.mtimeMs)
    const claim = session && claimOf(session.times, running?.state ?? 'closed')
    const { id, isElsewhere } = session ? await this.#register({ ...session, title: sync.title }, { claim }) : {}
    if (!id) {
      this.#settled.set(file.id, file.mtimeMs)
      if (this.#known.delete(file.id)) await this.#remember()
      return
    }
    if (session.continues) for (const sessions of [this.#known, this.#followed]) sessions.delete(session.copiedFrom)
    if (isElsewhere) return this.#leave(file.id, id, askedAt, running)
    this.#goOn(session, id, sync)
  }

  /**
   * Whether a session that this computer only knows from the server's list has to wait. A server from before it
   * decided which computer counts gives the session to whoever says that they have it, and puts what that one brings
   * in the place of what is there: an older copy, too. So this computer brings its copy there only once the session
   * is open here, or once something is said in it: its file changed since it was set aside, or it would not be due.
   */
  async #mustWait(file, running) {
    if (!this.#known.get(file.id)?.onlyListed || running || this.#settled.has(file.id)) return false
    // Only a server that has blocks says which ones: the one that was released before them is the one that does not decide.
    this.#serverDecides ??= await this.#link.call('GET', '/api/features').then(() => true, (error) => {
      if (error.code !== 'no_route') throw error
      return false
    })
    return !this.#serverDecides
  }

  /**
   * The session behind a changed file, if it may belong on the server; the server has the last word. Undefined while it
   * is too early to tell: it is looked at again.
   */
  async #belonging(file, running) {
    if (this.#known.has(file.id)) return describe(file)
    if (file.mtimeMs < Math.max(Date.now() - COLLECT_DAYS * DAY, this.#since)) return null // too old, or somebody else's
    const session = await describe(file)
    if (!session || session.byProgram) return null
    if (!running && this.#known.get(session.copiedFrom)?.place && Date.now() - file.mtimeMs < OPENING) return undefined // a chat that is just being rewound?
    session.continues = await this.#continuedBy(session, running)
    return session.continues || isUnder(await this.#folders.repositoryOf(session.cwd), this.#repositories) ? session : null
  }

  /** A chat that was rewound goes on in a new file: it still is the session that others follow. */
  async #continuedBy({ id, copiedFrom }, running) {
    const before = this.#known.get(copiedFrom)
    if (!before?.place || !running) return null
    return (await this.#placeOf(id, running)).chat === before.place.chat ? before.sharedId : null
  }

  #placeOf = (sessionId, running) => placeOf(sessionId, { running, chats: this.#chats })

  /** Tells the server about a session that its owner shares, and starts following it. */
  async #start(session) {
    const sync = await this.#syncOf(session)
    const { id } = await this.#register({ ...session, title: sync.title }, { shared: true })
    return this.#goOn(session, id, sync)
  }

  async #syncOf(session) {
    const cleaner = await createCleaner({ projectRoot: session.cwd, folders: session.folders, home: homedir(), storeDir: path.dirname(session.file) })
    const sync = new SessionSync({ session, hostId: this.#hostId, link: this.#link, cleaner })
    const known = this.#known.get(session.id)
    if (known) sync.sharedId = known.sharedId
    return sync
  }

  #goOn(session, sharedId, sync) {
    sync.sharedId = sharedId
    const entry = { sharedId, ino: session.ino, sync }
    this.#followed.set(session.id, entry)
    this.#elsewhere.delete(session.id)
    return entry
  }

  /**
   * Another computer counts for the session: nothing more of it is sent from here until what it said is out of date.
   * That can be another program on this very computer, and whichever sees first that the chat was rewound has to know
   * where Orca has it.
   */
  async #leave(sessionId, sharedId, askedAt, running) {
    this.#followed.delete(sessionId)
    this.#elsewhere.set(sessionId, { askedAt, wasRunning: Boolean(running) })
    const known = this.#known.get(sessionId)
    const place = running ? await this.#placeOf(sessionId, running) : known?.place
    if (known?.sharedId === sharedId && known.size === -1 && known.place?.chat === place?.chat) return
    this.#known.set(sessionId, { sharedId, size: -1, ...(place?.chat && { place }) })
    await this.#remember()
  }

  /**
   * @param {{ shared?: boolean, access?: object, claim?: object }} how `shared`: its owner shares it now, and with `access` with whom
   * @returns {Promise<{ id: string | null, isElsewhere?: boolean }>} no id: the server does not want it
   */
  async #register(session, { shared = false, access = null, claim }) {
    const about = aboutSession(session, await gitState(session.cwd), await this.#folders.repositoryOf(session.cwd))
    return this.#link.call('POST', '/api/sessions', { hostId: this.#hostId, ...about, continues: session.continues ?? null, shared, access, claim })
  }

  /** What was said, and whether the session is open: trouble with one does not hold up the other. */
  async #keepUp(sessionId, running) {
    await this.#attempt(sessionId, () => this.#bringContent(sessionId, running))
    await this.#attempt(stateOf(sessionId), () => this.#bringState(sessionId, running))
  }

  async #bringContent(sessionId, running) {
    if (!(await this.#tell(sessionId, running, (sync, state) => sync.update(state)))) return
    this.#retries.delete(stateOf(sessionId)) // it may have been refused for want of the content
    await this.#note(sessionId, running)
  }

  #bringState(sessionId, running) {
    return this.#tell(sessionId, running, (sync, state) => sync.report(state).catch((error) => {
      // This computer may come to count for the session once all of it is there.
      if (error.code === 'held_elsewhere' && sync.isWhole) throw new Error(error.message)
      throw error
    }))
  }

  /** What the server has of a session stays when its file is gone here. A file that comes back is one that changed. */
  async #endWithoutFile(sessionId) {
    await this.#bringState(sessionId)
    this.#followed.delete(sessionId)
    this.#retries.delete(sessionId)
  }

  /** @returns whether the server took it; if not, the session is not followed any more */
  async #tell(sessionId, running, work) {
    if (!this.#followed.has(sessionId)) return false
    const { sharedId, sync } = this.#followed.get(sessionId)
    // What only was a part does not say what this computer has: it asks once more with that.
    const askedAt = sync.isWhole ? Date.now() : 0
    try {
      await work(sync, running?.state ?? 'closed')
      return true
    } catch (error) {
      if (error.code === 'held_elsewhere') await this.#leave(sessionId, sharedId, askedAt, running)
      else if (error.status === 404) await this.#drop(sharedId)
      else throw error
      return false
    }
  }

  /** Remembers how much of a followed session the server has, and where Orca has it. */
  async #note(sessionId, running) {
    const entry = this.#followed.get(sessionId)
    const { sharedId, sync } = entry
    const known = this.#known.get(sessionId)
    const isNewProcess = running && running.pid !== entry.pid
    if (known?.sharedId === sharedId && known.size === sync.position && known.cleaned === CLEANING && !isNewProcess) return
    entry.pid = running?.pid
    const place = isNewProcess ? await this.#placeOf(sessionId, running) : known?.place
    this.#known.set(sessionId, { sharedId, size: sync.position, cleaned: CLEANING, ...(place?.chat && { place }) })
    await this.#remember()
  }

  /** One session's trouble must not hold up the others. `what` is a session, or `stateOf` one. */
  async #attempt(what, work) {
    const retry = this.#retries.get(what)
    if (retry?.at > Date.now()) return
    try {
      await work()
      this.#retries.delete(what)
    } catch (error) {
      const delay = Math.min(retry ? retry.delay * 2 : FIRST_RETRY, LAST_RETRY)
      this.#retries.set(what, { at: Date.now() + delay, delay })
      this.#log(`会话 ${what} 没能同步，稍后再试：${error.message}`)
    }
  }

  async #drop(sharedId) {
    for (const [sessionId, { sharedId: id, sync }] of this.#followed) {
      if (id !== sharedId) continue
      this.#followed.delete(sessionId)
      this.#settled.set(sessionId, sync.changedAt)
    }
    for (const [sessionId, { sharedId: id }] of this.#known) if (id === sharedId) this.#known.delete(sessionId)
    await this.#remember()
  }

  #remember() {
    return this.#save(Object.fromEntries(this.#known))
  }
}

/** Under this name, telling whether a session is open is tried again. */
const stateOf = (sessionId) => `${sessionId} 的状态`

/** What the server gets to know about a session besides its content. */
function aboutSession({ id, title, version, copiedFrom, updatedAt, cwd, branch }, git, remote) {
  return {
    sourceId: id, title, version, copiedFrom, usedAt: updatedAt,
    project: projectName(remote, cwd), remote, branch: git.branch || branch, commit: git.commit
  }
}
