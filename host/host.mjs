/**
 * The part that runs on a computer with sessions of Claude Code and other agents. It connects out to the team server,
 * keeps this computer's sessions up to date there, and does what is asked for from Orca: list
 * sessions, share one, take one over, and type a teammate's message into one.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { claudeDirsToWrite } from './agent-homes.mjs'
import { CLAUDE } from './agents.mjs'
import { hostBlocks } from './blocks.mjs'
import { cleanersFor, localize } from './clean.mjs'
import { CODEX } from './codex-files.mjs'
import { buildSession } from './conversation.mjs'
import { gitState, hasCommit, permissionModeOf, projectFolders, writeSession } from './files.mjs'
import { Folders } from './folders.mjs'
import { previewOf } from './gist.mjs'
import { handOff, keepRecordsTidy } from './hand-off.mjs'
import { Inbox } from './inbox.mjs'
import { keptHere } from './kept-here.mjs'
import { Library } from './library.mjs'
import { isOutsideChats } from './live-session.mjs'
import { OwnHere } from './own-here.mjs'
import { projectName } from './repository.mjs'
import { findSession, listNewest, listOlder, listSessions, OTHERS_READ, stateNow, usedAtOf, whyNotTaken } from './sessions.mjs'
import { isUnclear } from './link.mjs'
import { sinceWhen } from './since.mjs'
import { idsIn, Notes, otherNotes, readState } from './state-file.mjs'
import { VERSION } from './version.mjs'

/** Of Claude's alone, for a plugin from before. */
const LISTED = 100
/** Of all agents together: as many as Orca lists. */
const NEWEST = 200
/** The server answers this at once, or not at all. */
const CLAIM_LIMIT = 10_000
/** So long the server is waited for by whoever sits in front of this computer. */
const PATIENCE = 200

export class Host {
  #link
  #statePath
  #place
  #log
  #chats
  #whereIs
  #userId
  /** What Orca said last that it has open: that can come before the server knows this computer. */
  #inOrca = []
  /** The workspaces that the Orca on this computer has here, as it said last; undefined where none runs. */
  #workspaces
  /** See `#taken`. */
  #why
  #library
  #folders = new Folders({}, () => {})
  #onChange = () => {}
  /** Older programs did not note whose the system account was; what the server has of this person can tell. */
  #learnWhose = async (_sessions) => {}
  #inbox
  #ownHere = new OwnHere()
  /** What this computer does for the pages beside 会话. */
  #blocks
  id = null
  /** What the server calls this very computer besides, where another Orca reaches it as well: each has a program of its own here, with the same files. */
  alsoHere = []
  /** Whether the server can reach this computer now. */
  online = false

  /**
   * @param {{ link: import('./link.mjs').ServerLink, statePath: string, place: string, orca?: string | null, log: (line: string) => void, chats?: import('./live-session.mjs').Chats,
   *   whereIs?: (sessionId: string) => Promise<import('./live-session.mjs').Place>, userId?: string }} options
   *   `place` is what the owner's Orca calls this computer: `local`, `ssh:…`, `wsl:…`. `whereIs` asks that Orca where it
   *   has a session, for a program that can ask it and a computer that does not show that itself. `orca`: which Orca of
   *   its owner's connected this computer. `userId`: whose login this is, where that is known before the server says it
   */
  constructor({ link, statePath, place, orca = null, log, chats, whereIs, userId }) {
    this.#link = link
    this.#statePath = statePath
    this.#place = place
    this.#log = log
    this.#chats = chats
    this.#whereIs = whereIs
    this.#userId = userId
    this.#blocks = hostBlocks({ link, hostId: () => this.id, sharedIdOf: (id) => this.#library?.sharedIdOf(id) ?? null, place, orca, folder: path.dirname(statePath), log })
  }

  /**
   * Runs until `signal` aborts or this login ends. `onChange` is called whenever the server can reach
   * this computer again, with '', and whenever connecting failed or the connection broke, with why. Where it ran for the
   * same person before, their sessions here can be asked for from the first moment on, though the server be away.
   * @param {(problem: string, inFull?: string) => void} onChange see `ServerError` for the two
   */
  async run(signal, onChange = () => {}) {
    this.#onChange = onChange
    void keepRecordsTidy(signal)
    const state = await readState(this.#statePath, this.#log)
    const others = await otherNotes(this.#statePath, this.#log)
    this.alsoHere = idsIn(others)
    const { server } = this.#link
    const about = { id: state.hostId ?? null, alsoHere: this.alsoHere, name: hostname(), place: this.#place }
    const failed = (error) => this.#setOnline(false, error)
    const isKnown = state.server === server && Boolean(state.hostId && state.userId) && state.userId === this.#userId
    const before = isKnown ? this.#begin({ id: state.hostId, userId: state.userId }, state, others) : null
    const { id, userId } = await this.#link.callUntilReached('POST', '/api/hosts', about, signal, failed).catch((error) => {
      this.id = null // it is not this person's any more, or somebody else uses it
      if (error.code !== 'signed_out') throw error
      failed(error)
      return {}
    })
    if (!id) return // this login ended while the program was not running
    const notes = before && id === state.hostId && userId === state.userId ? before : this.#begin({ id, userId }, state, others)
    await notes.save()
    const signedOut = new AbortController()
    try {
      await Promise.all([
        this.#library.run(AbortSignal.any([signal, signedOut.signal])),
        this.#blocks.run(AbortSignal.any([signal, signedOut.signal])),
        // `claims`: it asks before it types a message, so the server knows which ones were not typed.
        this.#link.listen(`/api/hosts/${id}/events?claims=1${VERSION ? `&version=${VERSION}` : ''}`, (event) => this.#hear(event), signal).then(() => signedOut.abort())
      ])
    } finally {
      await notes.close() // whoever runs next with the same notes must not find them written over by this one
    }
  }

  /**
   * What is known here of the sessions of this person, and who may be asked for them.
   * @param {{ id: string, userId: string }} now what the server calls this computer and whoever it runs for
   * @param {any} state what this program noted before @param {any[]} others the same of the other ones in this home folder
   */
  #begin({ id, userId }, state, others) {
    const { server } = this.#link
    this.id = id
    const isSamePerson = id === state.hostId || state.userId === userId
    const known = state.server === server && isSamePerson ? state.known ?? {} : {}
    // As a new computer there, it offers what it had before again.
    if (id !== state.hostId) for (const one of Object.values(known)) one.size = -1
    const { since, ifOwn } = sinceWhen([state, ...others], { server, hostId: id, userId })
    this.#learnWhose = async (sessions) => {
      if (!ifOwn?.notes.every((known) => sessions.some(({ sharedId }) => known.has(sharedId)))) return
      this.#library.since = ifOwn.since
      await notes.save({ since: ifOwn.since })
    }
    const notes = new Notes(this.#statePath, { server, hostId: id, userId, since, known, repositories: state.repositories ?? {}, remotes: state.remotes ?? {} })
    this.#folders = new Folders(state.remotes ?? {}, (remotes) => {
      notes.save({ remotes }).catch((error) => this.#log(error.message)) // what was asked for can do without
    }, state.repositories)
    this.#library = new Library({ link: this.#link, hostId: id, known, since, log: this.#log, save: (known) => notes.save({ known }), folders: this.#folders, chats: this.#chats })
    this.#library.hear(this.#inOrca)
    this.#inbox = new Inbox({ link: this.#link, library: this.#library, chats: this.#chats, whereIs: this.#whereIs })
    return notes
  }

  /** What their owner hands to one of the sessions here: see `Inbox.takeOwn`. @param {string} sessionId @param {string} text @param {() => Promise<unknown>} [claim] */
  async takeOwn(sessionId, text, claim) {
    if (!this.#inbox) throw new Error('这台电脑还没有连上团队服务器，稍等一下再点一次')
    return this.#inbox.takeOwn(sessionId, text, claim)
  }

  /**
   * What the Orca on this computer says of the sessions that it has open: see `Library.hear`. Only its plugin can ask it.
   * @param {{ id: string, state: string, isInChat: boolean }[]} sessions
   * @param {{ name: string, project: string, branch: string, folder: string }[]} [workspaces] for this person's Orca on
   *   another computer, which lists the sessions here by them; left out where Orca did not say
   * @param {{ id: string, text: string, at: number, resetsAt?: number }[]} [failed] of all agents, those that came to no answer, and why
   */
  hearOrca(sessions, workspaces = this.#workspaces, failed = []) {
    this.#inOrca = sessions
    this.#workspaces = workspaces
    this.#library?.hear(sessions, failed)
  }

  /** What the panel of the Orca on this very computer asks for: that need not go through the server. */
  answerHere(method, params) {
    return (this.#methods[method] ?? this.#blocks.methods[method])(params)
  }

  /** What waits to get into one of this computer's sessions, less its passwords; null for one that it does not follow. */
  cleanWords(sessionId, text) {
    return this.#library?.cleanWords(sessionId, text) ?? null
  }

  /** One that waits for its owner; `sharedId`: what the server calls it, if it has it. */
  async aboutWaiting(sessionId) {
    return { ...await this.#ownHere.waiting(sessionId, this.#folders), sharedId: this.#library?.sharedIdOf(sessionId) ?? null }
  }

  #hear({ type, data }) {
    if (type === 'connected' || type === 'disconnected') this.#setOnline(type === 'connected', data)
    if (type === 'rules') void this.#library.collect(data.repositories)
    if (type === 'sessions') {
      this.#learnWhose(data.sessions).catch((error) => this.#log(error.message))
      void this.#library.match(data.sessions) // which looks at every session again
    }
    if (type === 'removed') void this.#library.forget(data.sharedId)
    if (type === 'call') void this.#answer(data)
    this.#blocks.hear(type, data)
  }

  /** @param {{ message?: string, inFull?: string }} [problem] */
  #setOnline(online, { message = '', inFull = message } = {}) {
    this.online = online
    this.#library?.setOnline(online)
    this.#log(online ? `已连接 ${this.#link.server}` : `没有连上服务器：${inFull}`)
    this.#onChange(message, inFull)
  }

  async #answer({ callId, method, params }) {
    let answer
    try {
      const does = this.#methods[method] ?? this.#blocks.methods[method]
      if (!does) throw new Error(`这个版本不认识 ${method}，请更新插件`)
      if (OF_ONE.includes(method) && params?.sessionId) await this.#requireTheirs(params.sessionId)
      answer = { value: (await does(params, callId)) ?? null }
    } catch (error) {
      if (error.detail) this.#log(`${method}：${error.message}：${error.detail}`)
      answer = { error: { code: error.code ?? 'failed', message: error.message } }
    }
    await this.#link.call('POST', `/api/calls/${callId}`, answer).catch((error) => this.#log(`回复 ${method} 失败：${error.message}`))
  }

  /**
   * Whoever had this system account before left their sessions in it, and nothing in those says whose they are. In front of
   * this computer its owner sees which are theirs. Nothing of what was last used before it was theirs goes to another one,
   * unless it is on the server as theirs already.
   */
  async #requireTheirs(sessionId) {
    if (this.#library.since === 0) return
    const usedAt = await usedAtOf(sessionId)
    if (usedAt !== null && !this.#isTheirs({ id: sessionId, usedAt })) throw new Error('这个会话是那台电脑的系统账号换人以前的，可能不是你的，在别的电脑上不能看，也不能复制。是你的话，到那台电脑上打开它')
  }

  #isTheirs = ({ id, usedAt }) => usedAt >= this.#library.since || this.#library.sharedIdOf(id) !== null

  /** Which sessions count in a list that goes to another computer: they are asked for before the list is cut off, as a page that is short of some looks like the last one. */
  #ofTheirs = ({ isPassedOn }) => (isPassedOn && this.#library.since > 0 ? { isWanted: this.#isTheirs } : {})

  /** The kinds of agents whose sessions the server takes, and why it takes none of the others: see `whyNotTaken`. While it is away, that is as it said last; where it never did, nothing speaks against any of them yet. In front of this computer nobody waits long for that: one that does not answer is taken to be away. */
  async #taken({ isPassedOn }) {
    const asked = whyNotTaken(this.#link).then((why) => { this.#why = why }).catch((error) => { if (!isUnclear(error)) throw error })
    await (isPassedOn ? asked : Promise.race([asked, sleep(PATIENCE, undefined, { ref: false })]))
    const why = this.#why ?? {}
    return { why, agents: [CLAUDE.kind, ...OTHERS_READ.filter((kind) => !why[kind])] }
  }

  /**
   * The newest sessions of every agent at once, and from which moment on that is all there are. Those of others than Claude
   * are among them where the server takes them, as a list can go through it to its owner's panel; `others` says how that
   * went, for each that has any here. Of each, `byProgram` says that nobody but a program had it. `agents`: whose they can be.
   * `codex` is for a plugin that knows of no others than that one.
   */
  async #newest(how) {
    const { why, agents } = await this.#taken(how)
    const { sessions, counted } = await listNewest(agents, NEWEST, this.#ofTheirs(how))
    const others = Object.fromEntries(Object.entries(counted).map(([kind, { unreadable, isLacking }]) => [kind, isLacking ? { kind: 'no_database' } : why[kind] ? { kind: why[kind] } : { kind: 'read', unreadable }]))
    const codex = others[CODEX.kind] ?? (why[CODEX.kind] ? { kind: why[CODEX.kind] } : { kind: 'read', unreadable: 0 })
    return { sessions: await this.#asListed(sessions, how), agents, others, codex, alsoHere: this.alsoHere, ...this.#inWorkspaces(), ...(sessions.length === NEWEST && { allSince: Math.floor(sessions.at(-1).usedAt) + 1 }) }
  }

  /** Those that were last used before a moment. Of each, `updatedAt` is the moment that the next question goes on from. `agents`: whose they can be. */
  async #older(before, limit, how) {
    const { agents } = await this.#taken(how)
    const sessions = await listOlder(agents, before, limit, this.#ofTheirs(how))
    return { older: await this.#asListed(sessions.map((session) => ({ ...session, updatedAt: session.usedAt })), how), agents, alsoHere: this.alsoHere, ...this.#inWorkspaces() }
  }

  #inWorkspaces() {
    return this.#workspaces && { workspaces: this.#workspaces }
  }

  /**
   * What their owner's panel gets to know of these sessions: cleaned, like everything that leaves this computer. `folder`:
   * which workspace each is in, their Orca finds out. `isPassedOn`: the panel is on another computer, and the list goes
   * through the server. What is said in a session that the server does not have, only goes that way once its owner opens
   * that one, and not with every list; its title does, which of one without a name of its own is how it begins.
   */
  async #asListed(sessions, { isPassedOn }) {
    const running = await this.#library.running()
    const places = [...new Set(sessions.map(({ cwd }) => cwd))] // many sessions, few folders
    const remotes = new Map(await Promise.all(places.map(async (cwd) => [cwd, await this.#folders.repositoryOf(cwd)])))
    const cleaners = await cleanersFor(sessions)
    return sessions.map(({ id, title, isOwnTitle, updatedAt, cwd, said, model, branch, state, byProgram, origins = [], sharedId = this.#library.sharedIdOf(id) }) => ({
      id, title: cleaners.get(cwd).cleanTitle(title, { isOwnTitle }), updatedAt, model, branch, folder: cwd, ...(byProgram && { byProgram }),
      ...(!isPassedOn && origins.length > 0 && { splitFrom: origins[0] }), // whether it goes on in the place of that one, the Orca on this computer knows
      project: projectName(remotes.get(cwd), cwd),
      ...(!(isPassedOn && sharedId === null) && { preview: previewOf(this.#library.failedSince(id, updatedAt) ?? said, cleaners.get(cwd).cleanText) }),
      state: stateNow(id, running.get(id), state), ...(isInChat(running.get(id)) && { inChat: true }),
      sharedId
    }))
  }

  /**
   * The server hands out a session while this computer is asked to go on with it. `newId`: what it is called from now on;
   * whatever the rules say, that is its owner's alone. What an agent makes of a record has a name that only the agent
   * knows: that one is known by its prompt, see `recordIn`.
   */
  #fromServer = (sharedId) => (newId) => this.#link.call('POST', `/api/sessions/${sharedId}/takeover`, { hostId: this.id, sourceId: newId })

  /** A session to be gone on with in a folder, and what is different there. */
  async #handedOut(handOut, newId, folder) {
    const { session, items } = await handOut(newId)
    const git = await gitState(folder)
    const warnings = await codeWarnings(folder, { ...git, remote: await this.#folders.repositoryOf(folder) }, session)
    return { session, items, branch: git.branch, warnings }
  }

  /** Of one that is on no server. */
  #fromHere = ({ sessionId, owner }) => () => this.#ownHere.handOut(sessionId, owner, this.#folders)

  /** Writes it into the files of Claude Code, to be resumed in this folder. `beforeWritten` hears what the copy will be called. */
  async #writeCopy(handOut, cwd, beforeWritten = async () => {}) {
    requireFolder(cwd)
    const dirs = claudeDirsToWrite()
    if (dirs.length === 0) throw new Error('这台电脑上没有找到 Claude Code')
    const sessionId = randomUUID()
    const { session, items, branch, warnings } = await this.#handedOut(handOut, sessionId, cwd)
    const places = { projectRoot: cwd, home: homedir(), storeDir: (await projectFolders(dirs, cwd))[0] }
    await beforeWritten(sessionId)
    await writeSession(dirs, cwd, sessionId, buildSession(localize(items, places), {
      sessionId, cwd, branch, version: session.version,
      title: `接自 ${session.owner}：${session.title}`, note: takeoverNote(session, warnings)
    }))
    return { sessionId, warnings }
  }

  #copy(handOut, { cwd, record }, beforeWritten) {
    return record ? this.#leaveRecord(handOut, record, beforeWritten) : this.#writeCopy(handOut, cwd, beforeWritten)
  }

  /** Leaves it as a file, to be gone on with in `folder`; `how`, `beforeWritten`: see `handOff`. */
  async #leaveRecord(handOut, { folder, ...how }, beforeWritten) {
    requireFolder(folder)
    const { session, items, warnings } = await this.#handedOut(handOut, randomUUID(), folder)
    return { ...await handOff(localize(items, { projectRoot: folder, home: homedir() }), { ...how, session, warnings }, beforeWritten), warnings }
  }

  #methods = {
    /** The server wants to know whether this computer is still there; the answer says so. */
    ping: () => null,

    /**
     * Those that people had with Claude alone, for a plugin from before there were others; with `everyAgent`, all of them.
     * A program from before does not know the word, and answers with Claude's alone. Nor does it know `before`, and
     * answers as without it: with that, the answer is `older`, and `limit` says how many.
     */
    'sessions.list': async ({ everyAgent = false, before, limit } = {}, callId) => {
      const how = { isPassedOn: callId !== undefined }
      if (before !== undefined) return this.#older(before, limit, how)
      return everyAgent ? this.#newest(how) : this.#asListed(await listSessions(CLAUDE.kind, LISTED, this.#ofTheirs(how)), how)
    },

    /**
     * `withMode`: also whether its agent asks before it does something, as Claude
     * Code calls that, '' of every other agent's; and whether it runs in one of Orca's chats, where that is chosen otherwise than
     * in a terminal. `folders`: also which of these are there. A program from before knows none of these words, and says where
     * it is and what it is at; not whether that folder is there still.
     */
    'session.state': async ({ sessionId, withMode = false, folders }) => {
      const session = await findSession(sessionId)
      if (!session) throw new Error('没有找到这个会话的文件')
      const running = (await this.#library.running()).get(sessionId)
      return {
        cwd: session.cwd, hasFolder: existsSync(session.cwd), ...(Array.isArray(folders) && { there: folders.map((folder) => existsSync(String(folder))) }), state: stateNow(sessionId, running, session.state),
        ...(withMode && { mode: running?.pid ? await permissionModeOf(session, running.startedAt) : '', inChat: isInChat(running) })
      }
    },

    share: ({ sessionId, ...how }, callId) => this.#library.share(sessionId, how, callId),

    /**
     * With `record`, the session is left here for an agent of any kind, see `hand-off.mjs`; else as a session of Claude Code's.
     * A program from before does not know `record`, and would do the latter: whoever asks for the former names no folder in `cwd`.
     */
    takeover: ({ sharedId, ...how }) => this.#copy(this.#fromServer(sharedId), how),

    say: (message, callId) => this.#inbox.take(message, callId),

    // Their owner's own ones that are on no server, see `OwnHere`: asked for by the panel of the Orca here, or by that of
    // another one of theirs, for which the server passes it on and keeps nothing.
    'own.items': ({ sessionId, before, limit }) => this.#ownHere.items(sessionId, { before, limit }),
    'own.about': ({ sessionId }) => this.#ownHere.about(sessionId, this.#folders),
    'own.handOut': (which) => this.#fromHere(which)(),
    /**
     * The same as `takeover`. `given`: what `own.handOut` gave on another computer; without it, the session is one of this one's.
     * Nor does the copy leave this computer by itself, whatever the team collects: that is noted before it is written.
     * `mustClaim`: whoever asked can have signed out while it was made, so that is asked right before.
     */
    'own.copy': ({ sessionId, owner, given, mustClaim = false, ...how }, callId) => this.#copy(given ? () => given : this.#fromHere({ sessionId, owner }), how, async (name) => {
      if (mustClaim) await this.#link.call('POST', `/api/calls/${callId}/claim`, {}, { timeout: CLAIM_LIMIT })
      await keptHere.note(name)
    })
  }
}

/** What another computer can ask of one session here, by its name. To share one is the server's to ask, also for the panel in front of this computer. */
const OF_ONE = ['session.state', 'say', 'own.items', 'own.about', 'own.handOut', 'own.copy']

/** Whether what runs is in one of Orca's chats, where that is known. */
const isInChat = (running) => running !== undefined && (running.isInChat ?? !isOutsideChats(running))

function requireFolder(folder) {
  if (!existsSync(folder)) throw new Error(`这台电脑上没有文件夹 ${folder}`)
}

/** All that differs between the code the conversation is about and the code in this folder. In another repository, nothing else is worth saying. */
async function codeWarnings(cwd, git, session) {
  if (session.remote && git.remote !== session.remote) return [`这个文件夹不是同一个代码仓库（原来是 ${session.remote}）`]
  const lacking = (await hasCommit(cwd, session.commit)) ? [] : [`这里还没有原来的提交 ${session.commit.slice(0, 8)}，先拉一下代码`]
  const elsewhere = session.branch && git.branch !== session.branch ? [`原来在分支 ${session.branch}${git.branch && `，这里是 ${git.branch}`}`] : []
  return [...lacking, ...elsewhere]
}

function takeoverNote(session, warnings) {
  const lines = [
    `（这个会话接自 ${session.owner}。从这里开始，电脑、账号和文件夹都换了，之前读过的文件可能和这里不一样，改代码前先看一下 git 状态和文件内容。）`,
    ...warnings.map((warning) => `注意：${warning}`)
  ]
  return lines.join('\n')
}
