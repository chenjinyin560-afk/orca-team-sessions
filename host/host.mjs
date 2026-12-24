/**
 * The part that runs on a computer with Claude Code sessions. It connects out to the team server,
 * keeps this computer's sessions up to date there, and does what is asked for from Orca: list
 * sessions, share one, take one over, and type a teammate's message into one.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import path from 'node:path'
import { createCleaner, localize } from './clean.mjs'
import { buildSession } from './conversation.mjs'
import { claudeDirs, findSession, gitState, hasCommit, listSessions, projectFolders, writeSession } from './files.mjs'
import { Folders } from './folders.mjs'
import { previewOf } from './gist.mjs'
import { handOff, keepRecordsTidy } from './hand-off.mjs'
import { Inbox } from './inbox.mjs'
import { Library } from './library.mjs'
import { runningSessions } from './live-session.mjs'
import { projectName } from './repository.mjs'
import { sinceWhen } from './since.mjs'
import { idsIn, Notes, otherNotes, readState } from './state-file.mjs'
import { VERSION } from './version.mjs'

const LISTED = 100

export class Host {
  #link
  #statePath
  #place
  #log
  #chats
  #library
  #folders
  #onChange = () => {}
  /** Older programs did not note whose the system account was; what the server has of this person can tell. */
  #learnWhose = async (_sessions) => {}
  #inbox
  id = null
  /** Whether the server can reach this computer now. */
  online = false

  /**
   * @param {{ link: import('./link.mjs').ServerLink, statePath: string, place: string, log: (line: string) => void, chats?: import('./live-session.mjs').Chats }} options
   *   `place` is what the owner's Orca calls this computer: `local`, `ssh:…`, `wsl:…`
   */
  constructor({ link, statePath, place, log, chats }) {
    this.#link = link
    this.#statePath = statePath
    this.#place = place
    this.#log = log
    this.#chats = chats
  }

  /**
   * Runs until `signal` aborts or this login ends. `onChange` is called whenever the server can reach
   * this computer again, with '', and whenever connecting failed or the connection broke, with why.
   * @param {(problem: string) => void} onChange
   */
  async run(signal, onChange = () => {}) {
    this.#onChange = onChange
    void keepRecordsTidy(signal)
    const state = await readState(this.#statePath, this.#log)
    const others = await otherNotes(this.#statePath, this.#log)
    const { server } = this.#link
    const about = { id: state.hostId ?? null, alsoHere: idsIn(others), name: hostname(), place: this.#place }
    const failed = (error) => this.#setOnline(false, error.message)
    const { id, userId } = await this.#link.callUntilReached('POST', '/api/hosts', about, signal, failed).catch((error) => {
      if (error.code !== 'signed_out') throw error
      failed(error)
      return {}
    })
    if (!id) return // this login ended while the program was not running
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
    const notes = new Notes(this.#statePath, { server, hostId: id, userId, since, known, repositories: state.repositories ?? {} })
    await notes.save()
    this.#folders = new Folders(state.repositories ?? {}, (repositories) => {
      notes.save({ repositories }).catch((error) => this.#log(error.message)) // what was asked for can do without
    })
    this.#library = new Library({ link: this.#link, hostId: id, known, since, log: this.#log, save: (known) => notes.save({ known }), folders: this.#folders, chats: this.#chats })
    this.#inbox = new Inbox({ link: this.#link, library: this.#library, chats: this.#chats })
    const signedOut = new AbortController()
    try {
      await Promise.all([
        this.#library.run(AbortSignal.any([signal, signedOut.signal])),
        // `claims`: it asks before it types a message, so the server knows which ones were not typed.
        this.#link.listen(`/api/hosts/${id}/events?claims=1${VERSION ? `&version=${VERSION}` : ''}`, (event) => this.#hear(event), signal).then(() => signedOut.abort())
      ])
    } finally {
      await notes.close() // whoever runs next with the same notes must not find them written over by this one
    }
  }

  #hear({ type, data }) {
    if (type === 'connected' || type === 'disconnected') this.#setOnline(type === 'connected', data.message)
    if (type === 'rules') void this.#library.collect(data.repositories)
    if (type === 'sessions') {
      this.#learnWhose(data.sessions).catch((error) => this.#log(error.message))
      void this.#library.match(data.sessions) // which looks at every session again
    }
    if (type === 'removed') void this.#library.forget(data.sharedId)
    if (type === 'call') void this.#answer(data)
  }

  #setOnline(online, problem = '') {
    this.online = online
    this.#library?.setOnline(online)
    this.#log(online ? `已连接 ${this.#link.server}` : `没有连上服务器：${problem}`)
    this.#onChange(problem)
  }

  async #answer({ callId, method, params }) {
    let answer
    try {
      if (!this.#methods[method]) throw new Error(`这个版本不认识 ${method}，请更新插件`)
      answer = { value: (await this.#methods[method](params, callId)) ?? null }
    } catch (error) {
      if (error.detail) this.#log(`${method}：${error.message}：${error.detail}`)
      answer = { error: { code: error.code ?? 'failed', message: error.message } }
    }
    await this.#link.call('POST', `/api/calls/${callId}`, answer).catch((error) => this.#log(`回复 ${method} 失败：${error.message}`))
  }

  /**
   * A session as the server hands it out while this computer is asked to go on with it in a folder, and what is different
   * there. `newId`: what it is called from now on; whatever the rules say, that is its owner's alone. What an agent makes
   * of a record has a name that only the agent knows: that one is known by its prompt, see `recordIn`.
   */
  async #handedOut(sharedId, newId, folder) {
    const { session, items } = await this.#link.call('POST', `/api/sessions/${sharedId}/takeover`, { hostId: this.id, sourceId: newId })
    const git = await gitState(folder)
    const warnings = await codeWarnings(folder, { ...git, remote: await this.#folders.repositoryOf(folder) }, session)
    return { session, items, branch: git.branch, warnings }
  }

  /** Writes it into the files of Claude Code, to be resumed in this folder. */
  async #writeCopy(sharedId, cwd) {
    requireFolder(cwd)
    const dirs = claudeDirs()
    if (dirs.length === 0) throw new Error('这台电脑上没有找到 Claude Code')
    const sessionId = randomUUID()
    const { session, items, branch, warnings } = await this.#handedOut(sharedId, sessionId, cwd)
    const places = { projectRoot: cwd, home: homedir(), storeDir: (await projectFolders(dirs, cwd))[0] }
    await writeSession(dirs, cwd, sessionId, buildSession(localize(items, places), {
      sessionId, cwd, branch, version: session.version,
      title: `接自 ${session.owner}：${session.title}`, note: takeoverNote(session, warnings)
    }))
    return { sessionId, warnings }
  }

  /** Leaves it as a file, to be gone on with in `folder`; `how`: see `handOff`. */
  async #leaveRecord(sharedId, { folder, ...how }) {
    requireFolder(folder)
    const { session, items, warnings } = await this.#handedOut(sharedId, randomUUID(), folder)
    return { ...await handOff(localize(items, { projectRoot: folder, home: homedir() }), { ...how, session, warnings }), warnings }
  }

  #methods = {
    /** The server wants to know whether this computer is still there; the answer says so. */
    ping: () => null,

    'sessions.list': async () => {
      const dirs = claudeDirs()
      const [sessions, running] = await Promise.all([listSessions(dirs, LISTED), runningSessions(dirs)])
      const places = [...new Set(sessions.map(({ cwd }) => cwd))] // many sessions, few folders
      const remotes = new Map(await Promise.all(places.map(async (cwd) => [cwd, await this.#folders.repositoryOf(cwd)])))
      const cleaners = await cleanersFor(sessions)
      return sessions.map(({ id, title, updatedAt, cwd, said, model }) => ({
        id, title: cleaners.get(cwd).cleanTitle(title), updatedAt, model,
        project: projectName(remotes.get(cwd), cwd),
        preview: previewOf(said, cleaners.get(cwd).cleanText),
        state: running.get(id)?.state ?? 'closed',
        sharedId: this.#library.sharedIdOf(id)
      }))
    },

    'session.state': async ({ sessionId }) => {
      const dirs = claudeDirs()
      const session = await findSession(dirs, sessionId)
      if (!session) throw new Error('没有找到这个会话的文件')
      return { cwd: session.cwd, state: (await runningSessions(dirs)).get(sessionId)?.state ?? 'closed' }
    },

    share: ({ sessionId, ...how }, callId) => this.#library.share(sessionId, how, callId),

    /**
     * With `record`, the session is left here for an agent of any kind, see `hand-off.mjs`; else as a session of Claude Code's.
     * A program from before does not know `record`, and would do the latter: whoever asks for the former names no folder in `cwd`.
     */
    takeover: ({ sharedId, cwd, record }) => (record ? this.#leaveRecord(sharedId, record) : this.#writeCopy(sharedId, cwd)),

    say: (message, callId) => this.#inbox.take(message, callId)
  }
}

function requireFolder(folder) {
  if (!existsSync(folder)) throw new Error(`这台电脑上没有文件夹 ${folder}`)
}

/** One for each project, as making one looks through its folders for `.env` files. */
async function cleanersFor(sessions) {
  const places = new Map()
  for (const { cwd, file, folders } of sessions) {
    places.set(cwd, { projectRoot: cwd, folders: [...places.get(cwd)?.folders ?? [], ...folders], home: homedir(), storeDir: path.dirname(file) })
  }
  const cleaners = new Map(await Promise.all([...places].map(async ([cwd, place]) => [cwd, await createCleaner(place)])))
  for (const { cwd, accountRecords } of sessions) for (const record of accountRecords) cleaners.get(cwd).learn(record)
  return cleaners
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
