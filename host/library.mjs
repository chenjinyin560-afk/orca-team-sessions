/**
 * Brings the sessions of this computer that their owner shares to the team server, and keeps those up to date. Of any other, not a word
 * leaves this computer by itself, whatever a server from before asks for (`rules`).
 */
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isClaude, sourceOf } from './agents.mjs'
import { beganAnew, untitled } from './begun-anew.mjs'
import { createPortable, storeOf } from './clean.mjs'
import { codeCounter } from './code.mjs'
import { claudeDirs, gitState, originOf } from './files.mjs'
import { featuresOf, TAKES_EARLIER } from './link.mjs'
import { isOutsideChats, placeOf, runningSessions } from './live-session.mjs'
import { whyOnlyEnter } from './send-key.mjs'
import { withoutAccount } from './no-answer.mjs'
import { lacksNothing, READING } from './passed-by.mjs'
import { wentWrong } from './reports/why.mjs'
import { projectName } from './repository.mjs'
import { describeSession, findSession, isTakenBackWhole, sessionFiles, stateNow, whyNotIn } from './sessions.mjs'
import { settleShare } from './settle-share.mjs'
import { countBefore, switchedChats } from './switched/chats.mjs'
import { claimOf, HEAD_START, SessionSync } from './sync.mjs'

const ROUND = 1_000
/** So often it is looked within that whether something was written into one of those that are followed. */
const GLANCE = 200
/** How often to look for sessions that changed but are not followed: that takes a look at every file. */
const LOOK_AROUND = 5 * ROUND
/** How long a round may spend on those, so that the followed ones stay live. */
const BACKLOG_TIME = 700
/**
 * What an older program passed by of a session is brought later (passed-by.mjs), one session at a time: only once nothing was said for so long in any that
 * is open here, and after a rest of so many times what the one before took. All of a session goes over the same line as what somebody says just now.
 */
const [QUIET, RESTS] = [2 * 60_000, 10]
const FOLLOW_AFTER_CHANGE = 10 * 60_000
/** Most trouble is over in a moment. */
const [FIRST_RETRY, LAST_RETRY] = [3_000, 60 * 60_000]
/** Until Claude Code has noted which session it has open, and Orca that a chat of its goes on in it. */
const OPENING = 30_000
/** So often Orca is asked whether two sessions are one chat before it is taken that they are not. */
const ASKED = 6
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
  #onRewound
  #onGone
  /** The sessions that had a file here when it was looked last. */
  #there = new Set()
  /** What of the code in a folder nobody else has yet, see `code.mjs`. */
  codeOf = codeCounter()
  #since
  #online = false
  /** The sessions of other agents than Claude that Orca has open here, by id: see `hear`. */
  #inOrca = { sessions: new Map(), failed: new Map(), until: 0 }
  /**
   * What the server has, by session id, how it was read (passed-by.mjs), and where Orca last had the session.
   * `cleaned`: a program from before brought it, see `wasCleaned` in sync.mjs.
   * `isRewound`: a chat goes on in it since it was rewound.
   * `before`: how many sessions of other agents its chat had before it, when it was brought, see switched/.
   * `onlyListed`: this computer has the file, but it only knows from the server that the session is there, which
   * may have it from another computer of its owner.
   * `begunAnew`: its owner took all of it back: when that was, what the chat goes on in once something is said, how large the file
   * was then if that is the same one, and whether the server heard of it.
   * @type {Map<string, { sharedId: string, size: number, cleaned?: number, read?: number, before?: number, place?: object, isRewound?: boolean, onlyListed?: boolean, begunAnew?: { at: number, now: string, size?: number, isTold?: true } }>}
   */
  #known
  /** What the server says that it can do, as `featuresOf` gives it; undefined until it was asked, and whenever the connection broke or is back. */
  #features
  /** @type {Map<string, { sharedId: string, ino: number, file: string, sync: SessionSync, pid?: number }>} followed second by second */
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
  /** The files that there were when it was looked last, by session. */
  #files = new Map()
  /** Which session one was split off from, by what its file says; null for none. */
  #origins = new Map()
  /** Sessions of the same origin as one that others read, of which it was not said yet whether they are what that one's chat was, or is by now: see `#findRelated`. */
  #related = new Set()
  /** In which of its chats Orca has or had a session, and how often it said that it is in none. */
  #inChat = new Map()
  #inNone = new Map()
  /** Those of which nothing may be left in their chat, until Orca says so: what that goes on in, how large the file was, and how often Orca was asked. */
  #mayBeEmpty = new Map()
  /** What a session that runs here was before, see `#wasInItsChat`, and how often that was asked. */
  #wasAsked = new Map()
  /** In which session one goes on whose chat was rewound, or that was moved to another folder, by the one from before. */
  #goesOnIn
  #saveGoesOn
  /** While the server is told that a session goes on in another file: that file, and what the server calls the session. It goes by it before its answer is here. */
  #beingTold = null
  #backlog = []
  /** Until then nothing is brought that an older program passed by. */
  #restsUntil = 0
  /** When all files are looked through the next time. */
  #looksAround = 0
  #queue = Promise.resolve()

  /**
   * @param {{ link: import('./link.mjs').ServerLink, hostId: string, known: object, since?: number,
   *   save: (known: object) => Promise<void>, log: (line: string) => void, folders: import('./folders.mjs').Folders, chats?: import('./live-session.mjs').Chats,
   *   goesOnIn?: Map<string, string>, saveGoesOn?: () => void, onRewound?: (before: string, now: string) => void, onGone?: () => void }} options
   *   `since`: when this system account came to be this person's, if somebody else had it before
   *   `goesOnIn`: what was known of that before; `saveGoesOn` is called when there is more of it, so that nobody has to find it out again
   *   `onRewound`: hears of a chat of Orca's that was rewound, or a session that was moved, whoever has it: which session it was, and which one it is now
   *   `onGone`: hears that files of sessions went away, shared or not, as their owner, or their agent after a while, deleted them: whoever has a list of them has to read it anew
   */
  constructor({ link, hostId, known, since = 0, save, log, folders, chats, goesOnIn = new Map(), saveGoesOn = () => {}, onRewound = () => {}, onGone = () => {} }) {
    this.#link = link
    this.#hostId = hostId
    this.#known = new Map(Object.entries(known))
    this.#save = save
    this.#log = log
    this.#folders = folders
    this.#chats = chats
    this.#goesOnIn = goesOnIn
    this.#saveGoesOn = saveGoesOn
    this.#onRewound = onRewound
    this.#onGone = onGone
    this.#since = since
  }

  /** Something that decides about sessions is another by now: also those of which it could not be said, or that failed, have their turn at once. */
  #lookAtAllAgain() {
    this.#settled.clear()
    this.#retries.clear()
    this.#looksAround = 0
  }

  /**
   * What the server has of this person. This computer may have missed that some went away, and may
   * have the files of others that another program of theirs followed until now. The server says it
   * again when another of their computers is gone.
   * @param {{ sharedId: string, sourceId: string }[]} sessions
   */
  match(sessions) {
    const telling = this.#tellWhichAreOpen(sessions).catch((error) => {
      wentWrong(this.#log, '没能先说明哪些会话开着', error)
      return []
    })
    return this.#inTurn(async () => {
      const told = await telling
      const there = new Map(sessions.map(({ sourceId, sharedId }) => [sourceId, sharedId]))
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

  /**
   * Orca has another session in a chat than before: there may be a file in which that goes on, which is looked for with the next
   * round, as what its owner took back is there for others until it is found. Of Claude's there is no such file where all of
   * the chat was taken back.
   * @param {{ before: string | null, now: string, chat?: string, isAtRest: boolean, hasWorked: boolean }} another by the names that their agent has for them; see `Another` in orca-sessions.ts
   */
  hasAnother({ before, now, chat, isAtRest, hasWorked }) {
    this.#looksAround = 0
    for (const what of [this.#settled, this.#retries, this.#inNone]) what.delete(now) // what could not be said of it before, Orca can say now
    if (chat) for (const one of before ? [before, now] : [now]) this.#inChat.set(one, chat)
    // The one before can itself be a file that was not looked at yet: a chat is taken back faster than anybody looks.
    if (before && isAtRest && hasWorked && isClaude(sourceOf(before).agent)) this.#mayBeEmpty.set(before, { now, times: 0 })
  }

  /**
   * What was in a chat is nobody's to read any more once Orca itself says that it is the same chat and that nothing is in it. That
   * alone proves nothing: of a chat that it has only just been given, Orca says so, too, until it has read what was said before. So
   * only those are looked at of which something else shows that they were taken back: an agent was at work in the chat before, or
   * the file says it.
   * @param {{ id: string }[]} files all that there are
   */
  async #lookIfEmpty(files) {
    for (const [asked, one] of [...this.#mayBeEmpty]) {
      const sessionId = this.#nowIn(asked, one.now) // taken back to something in between just before that
      const known = this.#known.get(sessionId)
      const goesOn = one.now !== sessionId && files.some(({ id }) => id === one.now)
      if (goesOn || (!known && one.times >= ASKED)) this.#mayBeEmpty.delete(asked)
      else if (one.times++ < ASKED && known && await this.#isEmpty(sessionId, one.now)) {
        this.#mayBeEmpty.delete(asked)
        this.#followed.delete(sessionId)
        known.begunAnew = { at: Date.now(), ...known.begunAnew, now: one.now, size: one.size }
        await this.#remember()
      }
    }
  }

  async #isEmpty(sessionId, now) {
    if (!this.#chats?.isEmpty) return false
    const [was, is] = await Promise.all([sessionId, now].map((one) => this.#chats.find(sourceOf(one).id)))
    return Boolean(is) && was?.id === is.id && this.#chats.isEmpty(is)
  }

  /** What was said in it is gone from the server, and so is the title that was made of that. One that its owner gave it stays, as in Orca. */
  async #bringBegunAnew(sessionId) {
    const { sharedId, begunAnew } = this.#known.get(sessionId)
    const [at, address] = [new Date(begunAnew.at).toISOString(), `/api/sessions/${sharedId}`]
    try {
      const answer = await this.#link.call('PUT', `${address}/items`, { hostId: this.#hostId, items: [beganAnew(at)], currentFrom: 0, claim: claimOf([at], 'closed'), sentAt: Date.now() })
      if (answer?.askAgain) return // another computer counted for it until now, and nothing was replaced: from here on this one does, and says it with the next round
      if (!(await findSession(sessionId))?.isGivenTitle) {
        const { project } = await this.#link.call('GET', address)
        await this.#link.call('PUT', `${address}/state`, { hostId: this.#hostId, state: 'closed', title: untitled(project, begunAnew.at), isRenamed: true })
      }
    } catch (error) {
      if (error.status === 404) return this.#drop(sharedId)
      throw error
    }
    begunAnew.isTold = true
    await this.#remember()
  }

  /** Which one this was before all of it was taken back. */
  #wasEmptied = (sessionId) => [...this.#known].find(([, { begunAnew }]) => begunAnew?.now === sessionId)?.[0]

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

  /** Sessions last used before this may be somebody else's. 0: nobody else ever had this system account. */
  set since(time) {
    this.#since = time
  }

  get since() {
    return this.#since
  }

  sharedIdOf(sessionId) {
    return this.#known.get(sessionId)?.sharedId ?? (this.#beingTold?.sessionId === sessionId ? this.#beingTold.sharedId : null)
  }

  /** What a session that the server has is called on this computer. */
  idOf(sharedId) {
    return [...this.#known].find(([, known]) => known.sharedId === sharedId)?.[0] ?? null
  }

  lastPlaceOf(sessionId) {
    return this.#known.get(sessionId)?.place
  }

  /** What waits to get into a session, as others read what is in it. @returns {string | null} null for one of which it is not known here where it is */
  wordsForOthers(sessionId, text) {
    return this.#followed.get(sessionId)?.sync.wordsForOthers(text) ?? null
  }

  async run(signal) {
    await Promise.all([this.#goRound(signal), this.#bringEarlier(signal)])
  }

  /**
   * What was said before what the server has, of the sessions of which not all is there: beside the rounds, so that no other session and nothing that
   * its owner does waits for it, and a piece of each in turn. A session that is not shared any more is not followed any more either.
   */
  async #bringEarlier(signal) {
    while (!signal.aborted) {
      let isBrought = false
      for (const [sessionId, entry] of this.#online ? [...this.#followed] : []) {
        if (!entry.sync.hasEarlier || signal.aborted || !this.#online) continue
        await this.#attempt(earlierOf(sessionId), async () => {
          if (this.#followed.get(sessionId) !== entry) return
          await this.#bringPiece(sessionId, entry)
          isBrought = true
        })
      }
      if (!isBrought) await sleep(ROUND / 4, undefined, { signal }).catch(() => {})
    }
  }

  async #bringPiece(sessionId, { sharedId, sync }) {
    try {
      await sync.bringEarlier()
    } catch (error) {
      // What becomes of the session itself is for the rounds.
      const then = error.code === 'held_elsewhere' ? () => this.#leave(sessionId, sharedId, 0)
        : ['out_of_sync', 'no_route'].includes(error.code) ? () => sync.beginAnew()
          : error.status === 404 ? () => this.#drop(sharedId) : null
      if (!then) throw error
      return this.#inTurn(() => (this.#followed.get(sessionId)?.sync === sync ? then() : undefined))
    }
    if (!sync.isUnfinished) await this.#inTurn(() => (this.#followed.get(sessionId)?.sync === sync ? this.#note(sessionId) : undefined))
  }

  async #goRound(signal) {
    while (!signal.aborted) {
      if (this.#online) await this.#inTurn(() => this.#round()).catch((error) => wentWrong(this.#log, '同步会话时出错', error))
      await this.#untilNews(signal)
    }
  }

  /** Until it is time for the next round, or something is written into a session that is followed: whoever reads that one waits for it. */
  async #untilNews(signal) {
    const files = [...this.#followed.keys()].flatMap((id) => this.#files.get(id)?.file ?? [])
    const asTheyAre = async () => (await Promise.all(files.map((file) => stat(file).then(({ size, mtimeMs }) => `${size} ${mtimeMs}`, () => '')))).join()
    const before = await asTheyAre()
    for (const end = performance.now() + ROUND; performance.now() < end && !signal.aborted;) {
      await sleep(GLANCE, undefined, { signal }).catch(() => {})
      if (await asTheyAre() !== before) return
    }
  }

  /**
   * Puts a session on the server and opens it to others, both at once: until the server has it, nothing changes here or there.
   * Of a long one that is what was said last; what was said before follows by itself, see `#bringEarlier`.
   * @param {{ access: object, atOnce?: boolean, askFirst?: boolean }} how `atOnce`: whether the server can take it in
   *   like that. `askFirst`: a panel from before asks, which has told its owner that passwords are taken out. It can say that they may be left
   *   in it, and asks its owner then: so that is what it hears, and nothing is shared yet
   * @param {string} callId the server's request for this; it takes nothing in once its owner no longer waits
   * @returns {Promise<{ sharedId: string | null, removed: number } & import('./code.mjs').CodeState>} no id: its owner has to decide first.
   *   `removed`: how many passwords were taken out, for a panel from before, which would else say that nobody knows
   */
  share(sessionId, { access, atOnce = false, askFirst = false }, callId) {
    const end = Date.now() + SHARE_LIMIT
    if (askFirst) return Promise.resolve({ sharedId: null, removed: 0, changed: 0 })
    return this.#inTurn(async () => {
      await this.#requireTaken(sessionId)
      const session = await findSession(sessionId)
      if (!session) throw new Error('没有找到这个会话的文件')
      if (session.byProgram && !this.#known.has(sessionId)) throw new Error('这个会话是程序自己跑的（claude -p 或者 Agent SDK），不能共享')
      const running = (await this.running()).get(sessionId)
      if (!this.#known.has(sessionId)) session.isRewound = Boolean(await this.#wasBeforeIn(session, running).catch(() => null))
      const sync = this.#syncOf(session)
      sync.takesEarlier = atOnce && await this.#takesEarlier()
      // Its owner waits for this: what is said of its folder is found out while its file is read.
      const [git, code, remote, content] = await Promise.all([gitState(session.cwd), this.codeOf(session.cwd), this.#folders.repositoryOf(session.cwd), sync.begin(running?.state)])
      if (!atOnce) return this.#shareInSteps(session, access, end)
      const all = { ...aboutSession(session, git, remote), ...content, ...code, state: content.claim.state, inChat: isInChat(running) }
      const askedAt = Date.now()
      const { sharedId, isElsewhere } = await this.#link.call('POST', `/api/calls/${callId}/share`, { ...all, sentAt: askedAt }, { timeout: Math.max(end - askedAt, 1) }).then((answer) => {
        if (answer.askAgain) sync.askAgain()
        else sync.isTakenIn()
        return answer
      }, async (error) => ({ sharedId: await settleShare(this.#link, this.#hostId, { sessionId, access }, error), isElsewhere: false }))
      this.#retries.delete(sessionId)
      if (isElsewhere) await this.#leave(sessionId, sharedId, askedAt, running)
      else {
        this.#goOn(session, sharedId, sync)
        await this.#note(sessionId, running)
      }
      return { sharedId, removed: 0, ...code }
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
    return { sharedId, removed: 0, ...await this.codeOf(session.cwd) }
  }

  /** Which one this was before, as far as that is known. */
  #wasBefore = (sessionId) => [...this.#goesOnIn].findLast(([, now]) => now === sessionId)?.[0]

  /** A session goes on in the file of this name, that was written for it just now (moved-copy.mjs). Once this is done the server knows it by that; what was said in it stays there, and more of it comes as with any other. */
  goesOn(sessionId) {
    return this.#inTurn(async () => {
      const file = (await sessionFiles([sessionId])).find(({ id }) => id === sessionId)
      if (!file) throw new Error('没有找到这个会话的文件')
      await this.#offer(file)
    })
  }

  /** A chat that its owner has go on with another agent goes on in a session of that one, as one that was taken back does in another file. Orca knows which: see switched/. */
  noteSwitched() {
    for (const { ids } of switchedChats()) {
      for (const [at, id] of ids.slice(0, -1).entries()) if (this.#nowIn(id) !== this.#nowIn(ids[at + 1])) this.#tellRewound(id, ids[at + 1])
    }
  }

  /** The sessions in which chats go on that others read, and that the server does not know yet. */
  #switchedTo() {
    this.noteSwitched()
    return switchedChats().flatMap(({ ids }) => (!this.#known.has(ids.at(-1)) && ids.some((id) => this.#known.has(id)) ? [ids.at(-1)] : []))
  }

  /** The server has it without what was said to other agents before in the same chat: a program from before did not know of that. */
  #lacksEarlier = (sessionId) => this.#known.has(sessionId) && (this.#known.get(sessionId).before ?? 0) < countBefore(sessionId)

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
      const isDone = !running.has(sessionId) && !isTried && !sync.isUnfinished && sync.size > 0 && Date.now() - sync.changedAt > FOLLOW_AFTER_CHANGE
      if (isDone) this.#followed.delete(sessionId)
    }
    let files = null
    if (performance.now() >= this.#looksAround) {
      this.#looksAround = performance.now() + LOOK_AROUND
      const switchedTo = this.#switchedTo()
      files = await sessionFiles([...this.#known.keys(), ...switchedTo])
      for (const id of [...this.#followed.keys()]) if (this.#lacksEarlier(id)) this.#followed.delete(id)
      for (const [sessionId, asked] of this.#elsewhere) if (!running.has(sessionId)) asked.wasRunning = false
      // Another account's folder can have a copy of its own that goes on; and the very same file can lie in another folder by now.
      for (const { id, ino, file } of files) {
        const followed = this.#followed.get(id)
        if (!followed || (followed.ino === ino && followed.file === file)) continue
        this.#followed.delete(id)
        if (followed.file !== file) this.#retries.delete(id) // it failed for want of the file, which is there again
      }
      for (const { id, size } of files) this.#followed.get(id)?.sync.wasListed(size)
      this.#files = new Map(files.map((file) => [file.id, file]))
      const there = new Set(this.#files.keys())
      if ([...this.#there].some((id) => !there.has(id))) this.#onGone()
      this.#there = there
      for (const sessionId of [...this.#followed.keys()]) if (!there.has(sessionId)) await this.#attempt(stateOf(sessionId), () => this.#endWithoutFile(sessionId))
      this.#related = new Set([...await this.#findRelated(files), ...switchedTo])
      const due = files.filter((file) => this.#isDue(file, running.get(file.id)))
      const isAllThere = (file) => this.#isAllThere(file, running.has(file.id))
      const toLookThrough = due.filter((file) => isAllThere(file) && !(this.#retries.get(file.id)?.at > Date.now()))
      const passedBy = this.#isQuiet(files, running) ? toLookThrough.sort((one, other) => other.mtimeMs - one.mtimeMs).slice(0, 1) : []
      const isNews = ({ id, mtimeMs }) => running.has(id) || isNew(mtimeMs)
      // A chat that was taken back twice since it was looked last is in two files that nobody knows: the first one comes first.
      const unknown = due.filter(({ id }) => !this.#known.has(id)).sort(byAge)
      this.#backlog = [...unknown.filter(isNews), ...due.filter((file) => this.#known.has(file.id) && !isAllThere(file)), ...unknown.filter((file) => !isNews(file)), ...passedBy.map((file) => ({ ...file, isPassedBy: true }))]
    }
    for (const end = Date.now() + BACKLOG_TIME; this.#backlog.length > 0 && Date.now() < end;) {
      const file = this.#backlog.shift()
      const begun = Date.now()
      await this.#attempt(file.id, () => this.#offer(file, running.get(file.id)))
      if (this.#followed.has(file.id)) await this.#keepUp(file.id, running.get(file.id))
      if (file.isPassedBy) this.#restsUntil = Date.now() + RESTS * (Date.now() - begun)
    }
    if (files) await this.#lookIfEmpty(files)
    for (const [sessionId, { begunAnew }] of [...this.#known]) if (begunAnew && !begunAnew.isTold) await this.#attempt(sessionId, () => this.#bringBegunAnew(sessionId))
  }

  /** Nothing was said just now in a session that is open here and that others read, and it is not the time to rest. */
  #isQuiet(files, running) {
    return Date.now() > this.#restsUntil && !files.some(({ id, mtimeMs }) => running.has(id) && this.#known.has(id) && Date.now() - mtimeMs < QUIET)
  }

  #isDue({ id, size, mtimeMs, isUnreadable }, runs) {
    if (this.#followed.has(id) || this.#settled.get(id) === mtimeMs || isUnreadable) return false
    const [asked, known, isRunning] = [this.#elsewhere.get(id), this.#known.get(id), runs !== undefined]
    // Claude adds to its file when it ends, too. Only somebody who opened it once more goes on with what was taken back.
    if (known?.begunAnew) return known.begunAnew.now === id ? size !== known.begunAnew.size : (runs?.startedAt ?? 0) > known.begunAnew.at
    if (!known && !isRunning) return isNew(mtimeMs) || this.#related.has(id)
    if (!asked) return isRunning || known?.size !== size || known.read !== READING || this.#lacksEarlier(id)
    // Something was said since, and the computer that counts had the time to bring it, if it has it, too.
    const isNews = mtimeMs + HEAD_START > asked.askedAt && Date.now() > asked.askedAt + HEAD_START
    return isNews || (isRunning && !asked.wasRunning)
  }

  /** @returns {Promise<boolean | null>} null: a server from before does not know the question */
  async #isCutThere(sessionId) {
    return this.#link.call('GET', `/api/sessions/${this.#known.get(sessionId).sharedId}/old-cuts`).then(({ isCut }) => isCut, (error) => {
      if (error.code === 'no_route') return null
      throw error
    })
  }

  /** The server has all of it, as an older program read it. */
  #isAllThere({ id, size }, isRunning) {
    return !isRunning && !this.#elsewhere.has(id) && this.#known.get(id)?.size === size && !this.#lacksEarlier(id)
  }

  /** Tells the server about a session that changed, and follows it if the server wants it from here. */
  async #offer(file, running) {
    if (!(await this.#mayBring(file.id))) return void this.#settled.set(file.id, file.mtimeMs)
    const askedAt = Date.now()
    const session = await this.#belonging(file, running)
    if (session === undefined) return
    const lacks = session && !running ? await lacksNothing(this.#known.get(file.id), file, session, () => this.#isCutThere(file.id)) : false
    if (lacks !== false) {
      this.#settled.set(file.id, file.mtimeMs) // with a server that cannot say it yet, until the connection is there anew
      return this.#remember()
    }
    const sync = session && this.#syncOf(session, file.size)
    if (session && await this.#mustWait(file, running)) return void this.#settled.set(file.id, file.mtimeMs)
    const claim = session && claimOf(session.times, stateNow(session.id, running, session.state, session.hasEnded))
    if (session?.continues) this.#beingTold = { sessionId: file.id, sharedId: session.continues }
    const { id, isElsewhere } = session ? await this.#register({ ...session, title: null }, { claim }).finally(() => { this.#beingTold = null }) : {}
    if (!id) {
      this.#settled.set(file.id, file.mtimeMs)
      if (this.#known.delete(file.id)) await this.#remember()
      return
    }
    if (session.continues) {
      sync.wasCleaned = sync.goesWhole = this.#known.get(session.copiedFrom)?.cleaned !== undefined
      for (const sessions of [this.#known, this.#followed]) sessions.delete(session.copiedFrom)
    }
    if (isElsewhere) return this.#leave(file.id, id, askedAt, running)
    this.#goOn(session, id, sync)
    if (!session.continues) return
    // What is said in it comes under its new name from now on, and does not wait until all of it is on the server. No size, as all of it has yet to be brought.
    this.#known.set(file.id, { sharedId: id, size: -1, isRewound: true, ...beforeIt(file.id), ...(sync.wasCleaned && { cleaned: 1 }) })
    await this.#remember()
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

  #takesEarlier = async () => (await this.#whatItCan())?.can.includes(TAKES_EARLIER) === true

  async #requireTaken(sessionId) {
    if (!(await this.#mayBring(sessionId))) throw new Error(`团队服务器更新以后才能共享 ${sourceOf(sessionId).agent.name} 的会话`)
  }

  async #whatItCan() {
    if (this.#features === undefined) this.#features = await featuresOf(this.#link)
    return this.#features
  }

  /**
   * The session behind a changed file, if the server has it: also one that such a one goes on in since its chat was rewound. null for any other:
   * it stays here until its owner shares it. Undefined while it is too early to tell: it is looked at again.
   */
  async #belonging(file, running) {
    if (this.#known.has(file.id)) {
      const session = await describeSession(file)
      if (session) return session
      // Nothing is read in it. Unless all of it was taken back, what the server has stays until something is said.
      if (this.#mayBeEmpty.get(file.id)?.size !== file.size && await isTakenBackWhole(file)) this.#mayBeEmpty.set(file.id, { now: file.id, size: file.size, times: 0 })
      return undefined
    }
    if ((this.#goesOnIn.has(file.id) && this.#wasBefore(file.id)) || (!running && !isNew(file.mtimeMs) && !this.#related.has(file.id))) return null
    const session = await describeSession(file)
    const before = session && !session.byProgram ? await this.#wasBeforeIn(session, running) : null
    if (!before) return (this.#inNone.get(file.id) ?? ASKED) < ASKED || (!running && isNew(file.mtimeMs)) ? undefined : null // a chat that is just being rewound?
    // One that was found late: the chat was taken back again since, and what is in this file is nobody's to see any more.
    if (this.#wasBefore(file.id) !== before && this.#files.has(before) && byAge(file, this.#files.get(before)) < 0) return this.#tellRewound(file.id, before)
    this.#tellRewound(before, file.id)
    const last = this.#nowIn(file.id)
    if (last !== file.id) {
      this.#settled.delete(last) // that one was found first, and nobody could say then which session goes on in it
      return null
    }
    session.isRewound = true
    // It still is the session that others follow. As soon as the new file is there, also with nothing said in it yet: what was taken back is nobody's to read any more.
    session.copiedFrom = [...this.#known.keys(), ...this.#followed.keys()].find((one) => one !== file.id && this.#nowIn(one) === file.id) ?? before
    session.continues = (this.#known.get(session.copiedFrom) ?? this.#followed.get(session.copiedFrom))?.sharedId ?? null
    return session.continues ? session : null
  }

  /**
   * Which session the chat of this one was before, as its owner took it back to something said earlier; null where this is another session. Orca splits
   * the file for that off from the one in which those words were said, which need not be the one that the chat was in last. So it is each one of the same
   * origin that is in the same chat: what was split off into a chat of its own is of that origin, too, and what is said in a chat after /clear is in that chat.
   * @throws while Orca cannot say it
   */
  async #wasBeforeIn({ id, copiedFrom }, running) {
    const before = this.#wasBefore(id) ?? this.#wasEmptied(id) ?? null
    if (before && (this.#known.has(before) || !this.#related.has(id))) return before
    if (!copiedFrom && !this.#related.has(id)) return this.#wasInItsChat(id, running)
    const chat = await this.#chatOf(id, running)
    if (!chat) return before
    const line = await this.#lineOf(id)
    for (const one of new Set([...this.#known.keys(), ...this.#followed.keys(), this.#nowIn(copiedFrom ?? id, id)])) {
      if (one !== id && (await this.#lineOf(one)).some((each) => line.includes(each)) && await this.#chatOf(one) === chat) return one
    }
    return before
  }

  /** In which of Orca's chats a session is, or was before it was taken back; null for none. Orca can note that some time after the file is there. @throws while Orca cannot say it */
  async #chatOf(id, running) {
    if (this.#inChat.has(id)) return this.#inChat.get(id)
    const times = this.#inNone.get(id) ?? 0
    if (times >= ASKED) return null
    const ask = this.#chats && ((one) => (this.#chats.which ? this.#chats.which(one) : this.#chats.find(one)))
    const place = running ? await placeOf(id, { running, chats: ask && { find: ask } }) : this.#known.get(id)?.place ?? { chat: (await ask?.(id))?.id }
    if (place.chat) this.#inChat.set(id, place.chat)
    else if (ask) this.#inNone.set(id, times + 1)
    return place.chat ?? null
  }

  /** This one, the one that it was split off from, and so on, as far as is known here. */
  async #lineOf(id) {
    const line = []
    for (let one = id; one && !line.includes(one); one = this.#origins.get(one) ?? this.#wasBefore(one)) {
      line.push(one)
      const file = this.#files.get(one)
      const origin = file && isClaude(sourceOf(one).agent) && !this.#origins.has(one) ? await originOf(file).catch(() => undefined) : undefined // one that cannot be read just now does not hold up the others
      if (origin !== undefined) this.#origins.set(one, origin)
    }
    return line
  }

  /**
   * What is of the same origin as a session that others read, in the same folder: its chat can have been taken back while this program did not run or had
   * no connection, or with an older one, which did not find that out. Of each it is found out once, also which ones are only what the chat was before.
   */
  async #findRelated(files) {
    const claudes = files.filter(({ id }) => isClaude(sourceOf(id).agent))
    const folderOf = ({ file }) => path.basename(path.dirname(file))
    const shared = claudes.filter(({ id }) => this.#known.has(id))
    const [folders, family, related] = [new Set(shared.map(folderOf)), new Set(), new Set()]
    const others = claudes.filter((one) => folders.has(folderOf(one)) && !this.#known.has(one.id) && !this.#goesOnIn.has(one.id) && this.#settled.get(one.id) !== one.mtimeMs)
    const end = Date.now() + BACKLOG_TIME // each file is read only once, and one that there is no time for has its turn when it is looked next
    for (const { id } of shared) if (Date.now() < end) for (const one of await this.#lineOf(id)) family.add(one)
    for (const { id } of others) if (Date.now() < end && (await this.#lineOf(id)).some((one) => family.has(one))) related.add(id)
    return related
  }

  /** In which file a chat is by now that was in this one: it can have been taken back more than once. `besides`: one that does not count. */
  #nowIn(sessionId, besides) {
    let now = sessionId
    for (const seen = new Set([sessionId, besides]); this.#goesOnIn.has(now) && !seen.has(this.#goesOnIn.get(now)); seen.add(now)) now = this.#goesOnIn.get(now)
    return now
  }

  /**
   * Which one that the server has the chat of this session was before. The file does not say it where all of the chat was taken
   * back; whoever saw that happen knows it (`#wasEmptied`), and else Orca, which has both in one chat. Not after /clear: then
   * the one from before is none of that chat any more.
   */
  async #wasInItsChat(sessionId, running) {
    const inChats = [...this.#known].filter(([, { place }]) => place?.chat)
    const asked = this.#wasAsked.get(sessionId) ?? { was: null, times: 0 }
    if (asked.was || asked.times >= ASKED || !running || !this.#chats || inChats.length === 0) return asked.was
    const { chat } = await this.#placeOf(sessionId, running)
    const [before] = inChats.findLast(([, { place }]) => place.chat === chat) ?? []
    const was = before && (await this.#chats.find(sourceOf(before).id))?.id === chat ? before : null
    this.#wasAsked.set(sessionId, { was, times: asked.times + 1 })
    return was
  }

  /** It can have been rewound more than once before anybody looked. @returns {null} */
  #tellRewound(before, id) {
    if (this.#goesOnIn.get(before) !== id) {
      this.#goesOnIn.set(before, id)
      this.#saveGoesOn()
    }
    this.#onRewound(before, this.#nowIn(id, before))
    return null
  }

  #placeOf = (sessionId, running) => placeOf(sessionId, { running, chats: this.#chats })

  /** Tells the server about a session that its owner shares, and starts following it. */
  async #start(session) {
    const { id } = await this.#register({ ...session, title: null }, { shared: true })
    return this.#goOn(session, id, this.#syncOf(session))
  }

  /** @param {number} [size] how large its file was found, where it was found in a list */
  #syncOf(session, size = 0) {
    const portable = createPortable({ projectRoot: session.cwd, home: homedir(), storeDir: storeOf(session) })
    const sync = new SessionSync({ session, hostId: this.#hostId, link: this.#link, portable })
    sync.wasListed(size)
    const known = this.#known.get(session.id)
    if (known) sync.sharedId = known.sharedId
    sync.wasCleaned = known?.cleaned !== undefined
    sync.goesWhole = sync.wasCleaned || (known?.size > 0 && known.read !== READING) || this.#lacksEarlier(session.id)
    sync.isRewound = session.isRewound ?? known?.isRewound ?? false
    return sync
  }

  #goOn(session, sharedId, sync) {
    sync.sharedId = sharedId
    const entry = { sharedId, ino: session.ino, file: session.file, sync }
    this.#followed.set(session.id, entry)
    this.#elsewhere.delete(session.id)
    delete this.#known.get(session.id)?.begunAnew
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
    this.#known.set(sessionId, { sharedId, size: -1, ...(place?.chat && { place }), ...(known?.isRewound && { isRewound: true }), ...(known?.cleaned !== undefined && { cleaned: known.cleaned }), ...(known?.before && { before: known.before }) })
    await this.#remember()
  }

  /**
   * @param {{ title: string | null }} session null while not all of it was read: its title is told with what it is at. The server takes a title from here only for a session that it does not have, and nobody sees that before its content is there
   * @param {{ shared?: boolean, access?: object, claim?: object }} how `shared`: its owner shares it now, and with `access` with whom
   * @returns {Promise<{ id: string | null, isElsewhere?: boolean }>} no id: the server does not want it
   */
  async #register(session, { shared = false, access = null, claim }) {
    await this.#requireTaken(session.id) // while a long one was brought, an older server can have taken the place of this one
    const about = aboutSession(session, await gitState(session.cwd), await this.#folders.repositoryOf(session.cwd))
    about.title ??= untitled(about.project, about.usedAt)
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
    const noKey = running?.pid && !isInChat(running) ? await whyOnlyEnter(running) : ''
    await this.#tell(sessionId, running, (sync, state) => sync.report(state, { startedAt: running?.startedAt, isInChat: isInChat(running), noKey, failed: this.failedSince(sessionId, sync.saidAt) ?? sync.retrying }).catch((error) => {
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
    if (!(await this.#mayBring(sessionId))) return !this.#followed.delete(sessionId)
    const { sharedId, sync } = this.#followed.get(sessionId)
    sync.takesEarlier = await this.#takesEarlier()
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

  /** Remembers how much of a followed session the server has, and where Orca has it. No size while not all of it is there: whoever starts anew goes on with it then. */
  async #note(sessionId, running) {
    const entry = this.#followed.get(sessionId)
    const { sharedId, sync } = entry
    const known = this.#known.get(sessionId)
    const isNewProcess = running?.pid && running.pid !== entry.pid
    const size = sync.isUnfinished ? -1 : sync.size
    if (known?.sharedId === sharedId && known.size === size && known.read === READING && !isNewProcess && !this.#lacksEarlier(sessionId)) return
    entry.pid = running?.pid
    const place = isNewProcess ? await this.#placeOf(sessionId, running) : known?.place
    this.#known.set(sessionId, { sharedId, size, ...(sync.wasCleaned && { cleaned: known?.cleaned ?? 1 }), read: READING, ...beforeIt(sessionId), ...(place?.chat && { place }), ...(sync.isRewound && { isRewound: true }) })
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
      wentWrong(this.#log, `会话 ${what} 没能同步，稍后再试`, error)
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
    await this.#remember()
  }

  #remember() {
    return this.#save(Object.fromEntries(this.#known))
  }
}

const beforeIt = (sessionId) => (countBefore(sessionId) > 0 ? { before: countBefore(sessionId) } : {})

/** Which of two files came to be first; not every disk says when that was. */
const byAge = (one, other) => (one.bornMs && other.bornMs ? one.bornMs - other.bornMs : 0) || one.mtimeMs - other.mtimeMs

/** Whether a file was written just now: Claude Code may not have noted yet which session it has open. */
const isNew = (mtimeMs) => Date.now() - mtimeMs < OPENING

/** Under this name, telling whether a session is open is tried again; and under the other, bringing what was said before. */
const stateOf = (sessionId) => `${sessionId} 的状态`
const earlierOf = (sessionId) => `${sessionId} 的更早内容`

/** What the server gets to know about a session besides its content. */
export function aboutSession({ id, title, version, copiedFrom, updatedAt, cwd, branch }, git, remote) {
  return {
    sourceId: id, title, version, copiedFrom, usedAt: updatedAt,
    project: projectName(remote, cwd), remote, branch: git.branch || branch, commit: git.commit
  }
}
