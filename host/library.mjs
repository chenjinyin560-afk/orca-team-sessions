/**
 * Decides which of this computer's sessions are on the team server, and keeps those up to date:
 * the ones their owner shared, and all in the repositories the team collects.
 */
import { homedir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { isClaude, sourceOf } from './agents.mjs'
import { CLEANING, createCleaner, storeOf } from './clean.mjs'
import { codeCounter } from './code.mjs'
import { claudeDirs, gitState } from './files.mjs'
import { keptHere } from './kept-here.mjs'
import { featuresOf } from './link.mjs'
import { isOutsideChats, placeOf, runningSessions } from './live-session.mjs'
import { withoutAccount } from './no-answer.mjs'
import { lacksNothing, READING } from './passed-by.mjs'
import { isCollected, projectName } from './repository.mjs'
import { describeSession, findSession, sessionFiles, stateNow, whyNotIn } from './sessions.mjs'
import { settleShare } from './settle-share.mjs'
import { claimOf, HEAD_START, SessionSync } from './sync.mjs'

const ROUND = 1_000
/** Every how many rounds to look for sessions that changed but are not followed. */
const LOOK_AROUND = 5
/** How long a round may spend on those, so that the followed ones stay live. */
const BACKLOG_TIME = 700
/** Of sessions that only need to be cleaned once more, by rules that were not there before, or looked through, so many are taken each time that it looks: everybody gets those rules with the same update. */
const CLEANED_ANEW = 3
const FOLLOW_AFTER_CHANGE = 10 * 60_000
/** Most trouble is over in a moment. */
const [FIRST_RETRY, LAST_RETRY] = [3_000, 60 * 60_000]
/** Sessions last used before this are collected once they are used again. */
const COLLECT_DAYS = 30
const DAY = 86_400_000
/** Until Claude Code has noted which session it has open. */
const OPENING = 10_000
const SHARE_LIMIT = 105_000
/** For so long it holds what Orca said that it has open. It says so again before that. */
const ORCAS_WORD = 60_000

/** Whether a session that runs here is in one of Orca's chats: Orca says so of all others, and Claude Code of its own. */
const isInChat = (running) => running?.isInChat ?? (running !== undefined && !isOutsideChats(running))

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
  /** The sessions of other agents than Claude that Orca has open here, by id: see `hear`. */
  #inOrca = { sessions: new Map(), failed: new Map(), until: 0 }
  /**
   * What the server has, by session id, by which rules it was cleaned, how it was read (passed-by.mjs), and where Orca last had the session.
   * `onlyListed`: this computer has the file, but it only knows from the server that the session is there, which
   * may have it from another computer of its owner.
   * @type {Map<string, { sharedId: string, size: number, cleaned?: number, read?: number, place?: object, onlyListed?: boolean }>}
   */
  #known
  /**
   * All sessions that the server has of this person, whichever of their computers brought them: what each is called there.
   * @type {Map<string, string>}
   */
  #onServer = new Map()
  /** What the server says that it can do, as `featuresOf` gives it; undefined until it was asked, and whenever the connection broke or is back. */
  #features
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
      this.#lookAtAllAgain()
    })
  }

  /** Something that decides about sessions is another by now: also those of which it could not be said, or that failed, have their turn at once. */
  #lookAtAllAgain() {
    this.#settled.clear()
    this.#retries.clear()
    this.#rounds = 0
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
      this.#onServer = there
      const isGone = ([sessionId, { sharedId }]) => there.get(sessionId) !== sharedId
      for (const [sessionId] of [...this.#known].filter(isGone)) this.#known.delete(sessionId)
      for (const [sessionId] of [...this.#followed].filter(isGone)) this.#followed.delete(sessionId)
      for (const { id } of await sessionFiles(there.keys())) {
        if (there.has(id) && !this.#known.has(id)) this.#known.set(id, { sharedId: there.get(id), size: -1, onlyListed: true })
      }
      for (const id of told) if (this.#known.has(id)) this.#known.get(id).size = -1 // looked at again, also if it was closed since
      this.#elsewhere.clear()
      this.#lookAtAllAgain()
      for (const { sync } of this.#followed.values()) sync.reportAgain()
      await this.#remember()
    })
  }

  /**
   * What Orca has open on this computer. Only Claude Code notes by itself which sessions it has open and what they are at,
   * so of all others this is all that is known.
   * @param {{ id: string, state: string, isInChat: boolean }[]} sessions of other agents than Claude, all that are open now
   * @param {{ id: string, text: string, at: number, resetsAt?: number }[]} [failed] of all agents: see `Host.hearOrca`
   */
  hear(sessions, failed = []) {
    const byId = (all) => new Map(all.map((one) => [one.id, one]))
    this.#inOrca = { sessions: byId(sessions), failed: byId(failed), until: performance.now() + ORCAS_WORD }
  }

  /** Why the agent of a session gave no answer, as Orca says it, if that was after the last thing in its file. Fit for `previewOf`. */
  failedSince(sessionId, saidAt) {
    const failed = performance.now() < this.#inOrca.until ? this.#inOrca.failed.get(sessionId) : undefined
    return failed && failed.at > saidAt ? { ...failed, from: 'agent', text: withoutAccount(failed.text), failed: true } : null
  }

  /** The sessions that are known to be open here. @returns {Promise<Map<string, { state: string, pid?: number, isInChat?: boolean }>>} `pid`: only for those of Claude */
  async running() {
    const { sessions, until } = this.#inOrca
    return new Map([...performance.now() < until ? sessions : [], ...await runningSessions(claudeDirs())])
  }

  /**
   * The server only waits for a moment to hear which sessions are open on a computer that is back, and what was said
   * in them can take longer to bring. Trouble with this is no matter: each is told again once its content is there.
   * @returns {Promise<string[]>} those that the server heard of
   */
  async #tellWhichAreOpen(sessions) {
    const [files, running] = await Promise.all([sessionFiles([]), this.running()])
    const there = new Set(files.map(({ id }) => id))
    const open = sessions.filter(({ sourceId }) => running.has(sourceId) && (there.has(sourceId) || !isClaude(sourceOf(sourceId).agent)))
    const told = await Promise.all(open.map(async ({ sharedId, sourceId }) => {
      const isTold = await this.#mayBring(sourceId) && await this.#link.call('PUT', `/api/sessions/${sharedId}/state`, { hostId: this.#hostId, state: running.get(sourceId).state })
      return isTold === false ? [] : [sourceId]
    }).map((one) => one.catch(() => [])))
    return told.flat()
  }

  setOnline(online) {
    this.#online = online
    this.#features = undefined // from now on it can be another program: updated, or taken back
    if (online) this.#retries.clear()
  }

  /** Sessions last used before this are collected once they are used again, as they may be somebody else's. 0: nobody else ever had this system account. */
  set since(time) {
    this.#since = time
  }

  get since() {
    return this.#since
  }

  sharedIdOf(sessionId) {
    return this.#known.get(sessionId)?.sharedId ?? null
  }

  lastPlaceOf(sessionId) {
    return this.#known.get(sessionId)?.place
  }

  /** What waits to get into a session, cleaned like that. @returns {string | null} null for one whose rules are not known here */
  cleanWords(sessionId, text) {
    return this.#followed.get(sessionId)?.sync.cleanWords(text) ?? null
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
   *   like that. `askFirst`: if passwords may be left in it because a project's `.env` cannot be read, or keys because what
   *   its agent keeps of its account cannot (`accountUnread`), nothing is shared yet
   * @param {string} callId the server's request for this; it takes nothing in once its owner no longer waits
   * @returns {Promise<{ sharedId: string | null, removed: number } & import('./code.mjs').CodeState>} no id: its owner has to decide first,
   *   and nothing was counted
   */
  share(sessionId, { access, atOnce = false, askFirst = false }, callId) {
    const end = Date.now() + SHARE_LIMIT
    return this.#inTurn(async () => {
      await this.#requireTaken(sessionId)
      const session = await findSession(sessionId)
      if (!session) throw new Error('没有找到这个会话的文件')
      if (session.byProgram && !this.#known.has(sessionId)) throw new Error('这个会话是程序自己跑的（claude -p 或者 Agent SDK），不能共享')
      const sync = await this.#syncOf(session)
      const running = (await this.running()).get(sessionId)
      const { removed, ...content } = await sync.read(running?.state)
      if (askFirst && sync.isEnvMissing) return { sharedId: null, removed, changed: 0, ...(sync.isAccountUnread && { accountUnread: true }) }
      if (!atOnce) return this.#shareInSteps(session, access, end)
      const [git, code] = [await gitState(session.cwd), await this.#codeOf(session.cwd)]
      const all = { ...aboutSession(session, git, await this.#folders.repositoryOf(session.cwd)), ...content, removed, ...code, state: content.claim.state, inChat: isInChat(running), ...(sync.isRenamed && { isRenamed: true }) }
      const askedAt = Date.now()
      const { sharedId, isElsewhere } = await this.#link.call('POST', `/api/calls/${callId}/share`, { ...all, sentAt: askedAt }, { timeout: Math.max(end - askedAt, 1) }).then((answer) => {
        if (answer.askAgain) sync.askAgain()
        else {
          sync.isTakenIn()
          sync.titleIsTold()
        }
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
    const running = (await this.running()).get(session.id)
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
    const running = await this.running()
    for (const [sessionId, { sync }] of [...this.#followed]) {
      await this.#keepUp(sessionId, running.get(sessionId))
      const isTried = this.#retries.has(sessionId) || this.#retries.has(stateOf(sessionId))
      // One that no list has measured yet would be taken for one that changed, and be brought once more.
      const isDone = !running.has(sessionId) && !isTried && sync.size > 0 && Date.now() - sync.changedAt > FOLLOW_AFTER_CHANGE
      if (isDone) this.#followed.delete(sessionId)
    }
    if (this.#rounds++ % LOOK_AROUND === 0) {
      const files = await sessionFiles(this.#known.keys())
      for (const [sessionId, asked] of this.#elsewhere) if (!running.has(sessionId)) asked.wasRunning = false
      // Another account's folder can have a copy of its own that goes on.
      for (const { id, ino } of files) if (this.#followed.get(id)?.ino !== ino) this.#followed.delete(id)
      for (const { id, size } of files) this.#followed.get(id)?.sync.wasListed(size)
      const there = new Set(files.map(({ id }) => id))
      for (const sessionId of [...this.#followed.keys()]) if (!there.has(sessionId)) await this.#attempt(stateOf(sessionId), () => this.#endWithoutFile(sessionId))
      const due = files.filter((file) => this.#isDue(file, running.has(file.id)))
      const isOnlyToClean = (file) => this.#isOnlyToClean(file, running.has(file.id))
      const toClean = due.filter((file) => isOnlyToClean(file) && !(this.#retries.get(file.id)?.at > Date.now()))
      this.#backlog = [...due.filter((file) => !isOnlyToClean(file)), ...toClean.slice(0, CLEANED_ANEW)]
    }
    for (const end = Date.now() + BACKLOG_TIME; this.#backlog.length > 0 && Date.now() < end;) {
      const file = this.#backlog.shift()
      await this.#attempt(file.id, () => this.#offer(file, running.get(file.id)))
      if (this.#followed.has(file.id)) await this.#keepUp(file.id, running.get(file.id))
    }
  }

  #isDue({ id, size, mtimeMs, isUnreadable }, isRunning) {
    if (this.#followed.has(id) || this.#settled.get(id) === mtimeMs || isUnreadable) return false
    const asked = this.#elsewhere.get(id)
    const known = this.#known.get(id)
    if (!asked) return isRunning || known?.size !== size || known.cleaned !== CLEANING || known.read !== READING
    // Something was said since, and the computer that counts had the time to bring it, if it has it, too.
    const isNews = mtimeMs + HEAD_START > asked.askedAt && Date.now() > asked.askedAt + HEAD_START
    return isNews || (isRunning && !asked.wasRunning)
  }

  /** The server has all of it, as an older program cleaned it. */
  #isOnlyToClean({ id, size }, isRunning) {
    return !isRunning && !this.#elsewhere.has(id) && this.#known.get(id)?.size === size
  }

  /** Tells the server about a session that changed, and follows it if the server wants it from here. */
  async #offer(file, running) {
    if (!(await this.#mayBring(file.id))) return void this.#settled.set(file.id, file.mtimeMs)
    const askedAt = Date.now()
    const session = await this.#belonging(file, running)
    if (session === undefined) return
    if (session && !running && await lacksNothing(this.#known.get(file.id), file, session)) {
      this.#settled.set(file.id, file.mtimeMs)
      return this.#remember()
    }
    const sync = session && await this.#syncOf(session, file.size)
    // Not every older server can say what was left out: by now that could be more than what is left out today.
    const isOnlyCleaned = session && !running && this.#known.get(file.id)?.size === file.size
    if (isOnlyCleaned && !(await sync.canTellLeftOut())) return void this.#settled.set(file.id, file.mtimeMs)
    if (session && await this.#mustWait(file, running)) return void this.#settled.set(file.id, file.mtimeMs)
    const claim = session && claimOf(session.times, stateNow(session.id, running, session.state))
    const { id, isElsewhere } = session ? await this.#register({ ...session, title: null }, { claim }) : {}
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
    return await this.#whatItCan() === null
  }

  /**
   * Whether a word of this session may go to the server at all. One from before its agent stores whatever it is brought as
   * one of Claude's; it can even have one of another agent, when an update was taken back. One that knows the agent refuses
   * by itself what it does not take now, and is asked again until it does.
   */
  async #mayBring(sessionId) {
    const { agent } = sourceOf(sessionId)
    return isClaude(agent) || whyNotIn(await this.#whatItCan(), agent) !== 'old_server'
  }

  async #requireTaken(sessionId) {
    if (!(await this.#mayBring(sessionId))) throw new Error(`团队服务器更新以后才能共享 ${sourceOf(sessionId).agent.name} 的会话`)
  }

  async #whatItCan() {
    if (this.#features === undefined) this.#features = await featuresOf(this.#link)
    return this.#features
  }

  /**
   * The session behind a changed file, if it may belong on the server; the server has the last word. Undefined while it
   * is too early to tell: it is looked at again. Fails when it cannot be told: then it is tried again after a while, and
   * after a longer one each time.
   */
  async #belonging(file, running) {
    // Nothing in it any more: a chat that was taken back to its very beginning. What the server has stays until something is said.
    if (this.#known.has(file.id)) return await describeSession(file) ?? undefined
    if (file.mtimeMs < Math.max(Date.now() - COLLECT_DAYS * DAY, this.#since)) return null // too old, or somebody else's
    const session = await describeSession(file)
    if (!session || session.byProgram) return null
    if (!running && this.#known.get(session.copiedFrom)?.place && Date.now() - file.mtimeMs < OPENING) return undefined // a chat that is just being rewound?
    session.continues = await this.#continuedBy(session, running)
    if (session.continues) return session
    if (!(await this.#isCollected(session))) return null
    const stays = await this.#staysHere(session)
    if (stays === 'unknown') throw new Error('它是从另一个会话分出来的，那个会话现在哪里都找不到，不知道能不能给团队看，所以先留在这台电脑上')
    return stays ? null : session
  }

  async #isCollected({ id, cwd }) {
    return isCollected({ sourceId: id, remote: await this.#folders.repositoryOf(cwd) }, this.#repositories)
  }

  /**
   * Whether a session in a folder of which all are collected is to stay here all the same: it was made of one that is on no
   * server and that the team does not collect either, wherever that was. That is noted of the copies that this program made
   * (kept-here.mjs); of what Claude Code or Orca split off from a session, its file says from which. What is split off from
   * such a one stays, too, though the ones before it be deleted by then.
   * @returns {Promise<boolean | 'unknown'>} 'unknown': it was split off from one that is neither here nor on the server, so
   *   that nobody can say where that belonged. It is not brought until that is known; its owner can share it all the same
   */
  async #staysHere({ id, origins = [], records = [] }, asked = new Set()) {
    asked.add(id)
    const kept = await keptHere.all()
    if (kept.has(id)) return true
    const stays = [...origins, ...records].some((one) => kept.has(one)) || (origins.length > 0 && await this.#originStays(origins[0], asked))
    if (stays === true) await keptHere.note(id)
    return stays
  }

  /** The one that it was split off from last decides: that one had all that is in it. */
  async #originStays(origin, asked) {
    if (asked.has(origin) || this.#known.has(origin) || this.#onServer.has(origin)) return false
    const session = await findSession(origin).catch(() => null)
    if (!session) return 'unknown'
    return !(await this.#isCollected(session)) || this.#staysHere(session, asked)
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
    const { id } = await this.#register({ ...session, title: null }, { shared: true })
    return this.#goOn(session, id, sync)
  }

  /** @param {number} [size] how large its file was found, where it was found in a list */
  async #syncOf(session, size = 0) {
    const cleaner = await createCleaner({ projectRoot: session.cwd, folders: session.folders, home: homedir(), storeDir: storeOf(session) })
    // What tells whose account it is comes again with what was said, but the title goes to the server before that.
    for (const record of session.accountRecords ?? []) cleaner.learn(record)
    const sync = new SessionSync({ session, hostId: this.#hostId, link: this.#link, cleaner })
    sync.wasListed(size)
    const known = this.#known.get(session.id)
    if (known) sync.sharedId = known.sharedId
    sync.wasCalled = known?.called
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
    const place = running?.pid ? await this.#placeOf(sessionId, running) : known?.place
    if (known?.sharedId === sharedId && known.size === -1 && known.place?.chat === place?.chat) return
    this.#known.set(sessionId, { sharedId, size: -1, ...(place?.chat && { place }), ...(known?.called !== undefined && { called: known.called }) })
    await this.#remember()
  }

  /**
   * @param {{ title: string | null }} session null while not all of it was read: only then it is known what has to be left out of its title,
   *   which is told with what it is at. The server takes a title from here only for a session that it does not have, and nobody sees that before its content is there
   * @param {{ shared?: boolean, access?: object, claim?: object }} how `shared`: its owner shares it now, and with `access` with whom
   * @returns {Promise<{ id: string | null, isElsewhere?: boolean }>} no id: the server does not want it
   */
  async #register(session, { shared = false, access = null, claim }) {
    await this.#requireTaken(session.id) // while a long one was brought, an older server can have taken the place of this one
    const about = aboutSession(session, await gitState(session.cwd), await this.#folders.repositoryOf(session.cwd))
    about.title ??= untilRead(about)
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

  async #bringState(sessionId, running) {
    const isTold = await this.#tell(sessionId, running, (sync, state) => sync.report(state, { startedAt: running?.startedAt, isInChat: isInChat(running), failed: this.failedSince(sessionId, sync.saidAt) ?? sync.retrying }).catch((error) => {
      // This computer may come to count for the session once all of it is there.
      if (error.code === 'held_elsewhere' && sync.isWhole) throw new Error(error.message)
      throw error
    }))
    const [known, called] = [this.#known.get(sessionId), this.#followed.get(sessionId)?.sync.wasCalled]
    if (!isTold || !known || called === undefined || known.called === called) return
    known.called = called
    await this.#remember()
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
    if (!(await this.#mayBring(sessionId))) return !this.#followed.delete(sessionId)
    const { sharedId, sync } = this.#followed.get(sessionId)
    // What only was a part does not say what this computer has: it asks once more with that.
    const askedAt = sync.isWhole ? Date.now() : 0
    try {
      await work(sync, running?.state)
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
    const isNewProcess = running?.pid && running.pid !== entry.pid
    if (known?.sharedId === sharedId && known.size === sync.size && known.cleaned === CLEANING && known.read === READING && !isNewProcess) return
    entry.pid = running?.pid
    const place = isNewProcess ? await this.#placeOf(sessionId, running) : known?.place
    this.#known.set(sessionId, { sharedId, size: sync.size, cleaned: CLEANING, read: READING, ...(place?.chat && { place }), ...(sync.wasCalled !== undefined && { called: sync.wasCalled }) })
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

  /** The server has it no longer, and this computer need not have known more of it than its name. */
  async #drop(sharedId) {
    for (const [sessionId, { sharedId: id, sync }] of this.#followed) {
      if (id !== sharedId) continue
      this.#followed.delete(sessionId)
      this.#settled.set(sessionId, sync.changedAt)
    }
    for (const [sessionId, { sharedId: id }] of this.#known) if (id === sharedId) this.#known.delete(sessionId)
    for (const [sessionId, id] of this.#onServer) if (id === sharedId) this.#onServer.delete(sessionId)
    await this.#remember()
  }

  #remember() {
    return this.#save(Object.fromEntries(this.#known))
  }
}

/** Under this name, telling whether a session is open is tried again. */
const stateOf = (sessionId) => `${sessionId} 的状态`

/** What a session goes by meanwhile: web · 12-24 15:20. */
function untilRead({ project, usedAt }) {
  const [at, two] = [new Date(usedAt), (number) => String(number).padStart(2, '0')]
  return `${project} · ${at.getMonth() + 1}-${at.getDate()} ${two(at.getHours())}:${two(at.getMinutes())}`
}

/** What the server gets to know about a session besides its content. */
export function aboutSession({ id, title, version, copiedFrom, updatedAt, cwd, branch }, git, remote) {
  return {
    sourceId: id, title, version, copiedFrom, usedAt: updatedAt,
    project: projectName(remote, cwd), remote, branch: git.branch || branch, commit: git.commit
  }
}
