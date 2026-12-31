/** This person's place in the team: the login, the live connection, and this computer's host. */
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import type { OrcaWorkerApi } from 'orca/worker'
import { Host } from '../host/host.mjs'
import { claudeDirs } from '../host/files.mjs'
import type { Reports } from '../host/reports/reports.mjs'
import { featuresOf, isAway, mayHaveArrived, ServerError, ServerLink } from '../host/link.mjs'
import { isOutsideChats, runningSessions } from '../host/live-session.mjs'
import { wentWrong } from '../host/reports/why.mjs'
import type { Told } from './in-workspace'
import { lastTeam, noteTeam } from './last-team'
import { OrcaAgents } from './orca-agents'
import type { OrcaChats } from './orca-chats'
import type { FailedInOrca } from './orca-failures'
import { askRuntime } from './orca-runtime'
import type { Another } from './orca-sessions'
import type { FileSession } from './own-list'
import type { Change, LastTeam, SessionState, Status, Unreachable } from './protocol'
import type { LeftHere } from './queue-keeper'
import { WatchedLink } from './reach'
import { unsharedIn, type Unshared } from './unshared'
import type { FateSaid } from './worker/waiting'
import { Vault } from './vault'

/** Another copy of this plugin is told by it whether this one is in a team: see two-copies/. */
export const LOGIN = 'login'
/** The logins that their owner has left with, while their servers still take them for good. `wasRemoved`: of somebody who was removed from the team, while what others had waiting with them is still in this Orca. */
const LEFT = 'left'
/**
 * The login of someone who joined without connecting this computer, until they connect it. It is not under `login`:
 * the released plugin, when it is put back, connects the computer of whatever login it finds there, and looks nowhere else.
 */
export const UNCONNECTED = 'unconnected'
/** From a server that does not say before whose login a code gives: one that turned out to be somebody's with another name than was given, until whoever joined has said whether it is theirs. The released plugin does not know of it, and so does nothing with it. */
const SOMEBODYS = 'somebodys'
/** Somebody's way in, from before the server is asked until it is known here whether they are: see `Joining`. */
const JOINING = 'joining'
/** Under what a login is kept: that says whether this computer connects. */
const keyFor = (connects: boolean) => (connects ? LOGIN : UNCONNECTED)
const STATUS_ITEM = 'team'
const SIGNED_OUT = '登录已失效。请管理员在“成员”里给你“重新登录码”，或者在你另一台还登录着的电脑上，到“设置和成员 → 我的电脑”里点“添加电脑”'
const NOT_LEFT_THERE = '你已经退出，但现在连不上团队服务器。连上以后会自动在服务器上也退出；在那之前，别的同事还不能连接这个系统账号'
/** How long to try for: to hear who one is right after joining, and to leave on the server each time Orca is started. */
const [HEAR_LIMIT, LEAVE_LIMIT] = [8_000, 24 * 3_600_000]
/** How long after Orca could not take out what others have waiting here. */
const TAKE_OUT_AGAIN = 5_000
/** Changes are passed on together this often, however many the server reports. */
const TELL_EVERY = 300
/** Whether a login has ended is for the team server to say: what stands in front of one that is away may answer anything. */
const hasEnded = ({ code }: ServerError) => code === 'signed_out'
/** What is between the sessions on a computer and their owner alone. Of this one, its program answers that here: none of what is not shared, not even a title, has to go to the server for it. */
const FOR_OWNER = ['sessions.list', 'session.state', 'own.items', 'own.about', 'own.handOut', 'own.copy', 'feishu.reach']
/** What the server or a computer says when it does not know whether what was asked of the computer was done. */
const UNSURE = ['timeout', 'unsure']

/** What the team is told of what goes wrong here. */
type TeamsReports = Pick<Reports, 'begin' | 'end' | 'asked' | 'connection' | 'lookAgain' | 'knows'>
type Login = { server: string; token: string; me: NonNullable<Status['me']> }
type Left = Pick<Login, 'server' | 'token'> & { wasRemoved?: true }
/**
 * `token` is made up here, and is the login of whoever joins from the moment on that the server takes it: when its answer is
 * lost, or Orca is closed before that, they are in all the same. `isIn`: the server has said so. Without `as` it is one from
 * before, which could not be asked whose a code is; it does not take a token either, and gives one.
 */
type Joining = { server: string; name: string; code: string; as?: string | null; connect: boolean; token: string; isIn?: true }
/** Whose login a code gives; `isNamed`: the name that was given is theirs, as the server compares names. */
type Whose = { id: string; name: string; isNamed: boolean }
/** What nobody has said yet to be theirs: a code that was not used, or a login from a server that could not be asked before. */
type Unsure = { server: string; connect: boolean; name: string } & ({ code: string; id: string } | { login: Login })
export type HostCall = { callId: string; method: string; params: Record<string, string> }
type ServerEvent = { type: string; data: Record<string, string> }
/** What is neither told of sessions nor of computers, for whichever page knows it. */
type Listener = (type: string, data: Record<string, unknown>) => void
/** `connected`: the server is there, again or for the first time. `waited`: what became of a message of this person's that waited. */
type News = { connected(): void; /** Something is new in the conversation of a session. */ said(sessionId: string): void; waited(said: FateSaid & { id: string }): void; /** See `GoesAlong`. */ rewound(before: string, now: string, signal: AbortSignal): void; /** See `QueueKeeper`. */ takeOutLeft(left: LeftHere[]): Promise<boolean> }

/** What was asked for needs a login, and there is none in this Orca. */
export class NotJoinedError extends Error {
  constructor() {
    super('还没有加入团队')
  }
}

export class Team {
  readonly #orca: OrcaWorkerApi
  readonly #answer: (call: HostCall) => Promise<void>
  readonly #chats: OrcaChats
  readonly #reports: TeamsReports
  readonly #vault: Vault
  /** Only on Windows: elsewhere the process of a session shows itself where that is. */
  readonly #agents: OrcaAgents | null
  /** Ends what goes on without a login, too. */
  readonly #end = new AbortController()
  #login: Login | null = null
  #link: WatchedLink | null = null
  #host: Host | null = null
  #stop = new AbortController()
  /** The server tells of what changes: its stream of events is there. */
  #hears = false
  #problem = ''
  /** Whether this computer's sessions are read and brought to the server. */
  #connects = true
  /** The logins that are still to be ended on their servers, as they are kept. */
  #left: Left[] = []
  #leftKept: Promise<unknown> = Promise.resolve()
  #untold = new Map<string, Change>()
  readonly #tidying: (() => Promise<void>)[] = []
  readonly #listeners: Listener[] = []
  /** Those who follow all that the server says, whoever else does something with it. */
  readonly #followers: ((event: ServerEvent) => void)[] = []
  #news: News = { connected: () => {}, said: () => {}, waited: () => {}, rewound: () => {}, takeOutLeft: async () => true }
  /** What this server can do, as it said last, and what whoever runs it has turned off. */
  #blocks: { on: string[]; off: string[] } | undefined
  /** All that it knows of, turned on or off. */
  #knows: string[] | undefined
  /** Where this person was last, for as long as they are in no team here. */
  #before: LastTeam | null = null
  /** The noting of where this person is, as it goes on. */
  #noting: Promise<void> = Promise.resolve()
  #unsure: Unsure | null = null

  /** `answer` does what the server asks of this Orca. `reports` goes to the server of the team that this person is in. */
  constructor(orca: OrcaWorkerApi, answer: (call: HostCall) => Promise<void>, chats: OrcaChats, reports: TeamsReports) {
    this.#orca = orca
    this.#answer = answer
    this.#chats = chats
    this.#reports = reports
    this.#vault = new Vault(orca)
    this.#agents = process.platform === 'win32' ? new OrcaAgents(orca) : null
  }

  get status(): Status {
    return { me: this.#login?.me ?? null, server: this.#login?.server ?? '', online: this.#online, problem: this.#problem, connects: this.#connects, ...(this.#blocks && { blocks: this.#blocks.on }), ...(this.#blocks && this.#blocks.off.length > 0 && { off: this.#blocks.off }), ...(!this.#login && this.#before && { before: this.#before }), ...(!this.#login && this.#unsure && { unsure: { name: this.#unsure.name, server: this.#unsure.server, connect: this.#unsure.connect } }) }
  }

  get #online(): boolean {
    return this.#hears && this.#link !== null && !this.#link.isAway
  }

  get link(): ServerLink {
    if (!this.#link) throw new NotJoinedError()
    return this.#link
  }

  /** What the server calls this computer; null until it is connected. */
  get hostId(): string | null {
    return this.#host?.id ?? null
  }

  /** What the server calls it besides, where another Orca of this person's reaches it as well. */
  get alsoHere(): string[] {
    return this.#host?.alsoHere ?? []
  }

  /** Whether the server can reach this computer now, which takes a moment longer than getting an id. */
  get isHostOnline(): boolean {
    return this.#host?.online ?? false
  }

  /** Whether the server is known to be from before it told a computer that a session's owner wrote something: there it is refused like anybody's while the agent waits for them. */
  get isBeforeOwnWords(): boolean {
    return this.#knows !== undefined && !this.#knows.includes('session-circle')
  }

  /** Whether this computer's sessions are read here. */
  get readsHere(): boolean {
    return this.#host !== null
  }

  /** Passes on to this computer's program which sessions Orca has open here, its workspaces, if it said, and which of the sessions came to no answer: see `OrcaWord`. */
  hearOrca(open: { id: string; state: SessionState; isInChat: boolean }[], workspaces?: Told[], failed: FailedInOrca[] = []): void {
    this.#host?.hearOrca(open, workspaces, failed)
  }

  /** A chat may have been taken back to something said before: this computer's program sees that now, and not with its next look around. */
  hasAnother(another: Another): void {
    this.#host?.hasAnother(another)
  }

  /** Words that wait to get into a session, as others read what is in it; null if that is on another computer, or not followed here: only its own computer knows where it is. */
  wordsForOthers(hostId: string, sessionId: string, words: string): string | null {
    return this.#host && hostId === this.hostId ? this.#host.wordsForOthers(sessionId, words) : null
  }

  /** Words of this person's own for one of their sessions here, by the way that a colleague's message has into it. `claim`: see `say` in host/live-session.mjs. */
  async intoOwn(sourceId: string, words: string, claim: () => Promise<void>, messageId: string): Promise<void> {
    if (!this.#host) throw new Error('这个会话开在终端里，要送字进去，得先在右上角“设置和成员 → 我的电脑”里连接这台电脑')
    await this.#host.takeOwn(sourceId, words, claim, messageId)
  }

  /** Whether words of this person's own are in one of their sessions here since then. */
  async isInOwn(sourceId: string, words: string, since: number): Promise<boolean> {
    return await this.#host?.isThere(sourceId, words, since) ?? false
  }

  /**
   * What the sessions of Claude's on this computer are at right now, as Claude Code itself notes it, by its own names for
   * them; those that are not open are not in it. The server hears the same from this computer's program, some seconds later.
   * null where this computer's sessions are not read here.
   */
  async claudesNow(): Promise<Map<string, { state: SessionState; inChat: boolean }> | null> {
    if (!this.#host) return null
    const running = await runningSessions(claudeDirs())
    return new Map([...running].map(([id, one]) => [id, { state: one.state, inChat: !isOutsideChats(one) }]))
  }

  /** Which of these sessions of Claude's on this computer are open where nothing can be typed into them, and why. One in a chat of Orca's takes words there. */
  async unreachable(sessions: { id: string; state: SessionState }[]): Promise<Map<string, Unreachable>> {
    if (!this.#agents || sessions.length === 0) return new Map()
    const running = await runningSessions(claudeDirs())
    return this.#agents.unreachable(sessions.filter(({ id }) => !running.has(id) || isOutsideChats(running.get(id))))
  }

  /** The program on this computer, for what the server has no part in: sessions that are nowhere else. */
  get #here(): Host {
    if (!this.#host) throw new Error('这台电脑还没有连接。到右上角的“设置和成员 → 我的电脑”里点“连接”')
    return this.#host
  }

  /** Asks for something about one of this person's sessions that is on no server, on whichever of their computers that is. */
  async askOwn({ hostId, sourceId }: Unshared, method: 'own.items' | 'own.about' | 'own.handOut' | 'session.state', params: object = {}) {
    const about = { sessionId: sourceId, ...params }
    return hostId === null ? this.#here.answerHere(method, about) : this.ask(hostId, method, about)
  }

  /** Puts this person's words into one of those on this very computer, which its program does by itself. */
  async sayHere(sourceId: string, words: { text: string; messageId: string; ago?: number }): Promise<{ repeated?: boolean; queued?: string | null; joined?: boolean } | undefined> {
    return this.#here.answerHere('say', { sessionId: sourceId, from: '', own: true, isUnshared: true, ...words })
  }

  /** See `Inbox.hasArrived`. */
  async arrivedHere(sourceId: string, messageId: string): Promise<boolean | { lost: { toOwner: string } }> {
    return this.#here.answerHere('say.hasArrived', { sessionId: sourceId, messageId })
  }

  /** What a session on this very computer is called by now: see `MovesOn`. */
  nowCalled(sourceId: string): string {
    return this.#here.nowCalled(sourceId)
  }

  placeLike(sourceId: string, folders: string[]): Promise<string | null> {
    return this.#here.placeLike(sourceId, folders)
  }

  moveTo(sourceId: string, folder: string | null, place: string): Promise<{ goesOnIn: string; said: string }> {
    return this.#here.moveTo(sourceId, folder, place)
  }

  /** One of this computer's sessions that waits for its owner: what it is called, and what it is at. */
  async aboutWaiting(sourceId: string): Promise<Pick<FileSession, 'title' | 'project' | 'branch' | 'updatedAt' | 'model' | 'messages' | 'doing' | 'byProgram' | 'sharedId'>> {
    return this.#here.aboutWaiting(sourceId)
  }

  /**
   * Has one of this person's computers write a session into its files, to be gone on with there. One that is not shared is
   * copied where it is, or from another computer to the one that they sit at, and nowhere else.
   */
  async takeOver(hostId: string, id: string, how: { cwd: string; record?: object }) {
    const own = unsharedIn(id)
    if (!own) return this.ask(hostId, 'takeover', { sharedId: id, ...how })
    const [isHere, owner] = [(hostId || null) === this.hostId, this.status.me!.name] // which the server need not have heard of
    if (own.hostId === null && isHere) return this.#here.answerHere('own.copy', { sessionId: own.sourceId, owner, ...how })
    if (own.hostId === hostId) return this.ask(hostId, 'own.copy', { sessionId: own.sourceId, owner, ...how })
    if (!isHere) throw new Error('这个会话没有共享，只能放到你眼前这台电脑上，或者它自己所在的那台。要放到别的电脑，先共享它')
    return this.ask(hostId, 'own.copy', { given: await this.askOwn(own, 'own.handOut', { owner, everything: how.record !== undefined }), ...how })
  }

  async start(): Promise<void> {
    // A build from before there could be several kept the one login by itself.
    const left = await this.#vault.read<Left | Left[]>(LEFT).catch(() => null)
    this.#left = left ? [left].flat() : []
    for (const one of this.#left) void this.#leaveThere(one)
    const read = (key: string) => this.#vault.read<Login>(key).catch((error: Error) => {
      this.#problem = `${error.message}。解锁密码库以后，重新打开 Orca；打不开的话，请管理员在“成员”里给你“重新登录码”`
      this.#statusChanged()
      throw error
    })
    // If both are there, the released plugin was put back for a while, and someone joined anew with it: that login is the newer one.
    const connecting = await read(keyFor(true))
    const saved = connecting ?? await read(keyFor(false))
    this.#connects = saved === connecting
    // Stopped while this was read: nothing would ever end what is begun now.
    if (saved && !this.#end.signal.aborted) return this.#connect(saved)
    if (!this.#link) this.#reports.end()
    this.#unsure = await this.#vault.read<Unsure>(SOMEBODYS).then((one) => (one && 'login' in one ? one : null), () => null)
    await this.#readBefore()
    const joining = this.#unsure ? null : await this.#vault.read<Joining>(JOINING).catch(() => null)
    if (joining) void this.#goOnJoining(joining)
  }

  async #readBefore(): Promise<void> {
    this.#before = await lastTeam(this.#orca.log)
    if (!this.#login) this.#statusChanged()
  }

  /**
   * `connect`: false to only see what colleagues share; this computer's sessions are not read then, until `connectHere`.
   * Whom the team knows by the code keeps the name that they have there. `as`: whose login they have said that it is, by the
   * id. It may be somebody else's code, which ends that person's other logins once it is used: so where they have neither
   * said that nor given that very name, they are asked first, and nothing is done until then: see `Status.unsure`.
   */
  async join({ server: typed, name, code, as, connect = true }: { server: string; name: string; code: string; as?: string; connect?: boolean }): Promise<Status> {
    const server = addressFrom(typed)
    const whose = await whoseCode(server, code, name)
    if (whose && whose.id !== as && !whose.isNamed) {
      this.#unsure = { server, code, connect, name: whose.name, id: whose.id }
      this.#statusChanged()
      return this.status
    }
    return this.#signIn(server, { name, code, ...(whose !== undefined && { as: whose?.id ?? as ?? null }) }, connect)
  }

  /**
   * Uses the code. The same one once more goes on where it was broken off: that may have been after the server had let them in.
   * An invitation is for many: with another name it is somebody else, who begins anew. Whose any other code is, it says itself.
   */
  async #signIn(server: string, said: { name: string; code: string; as?: string | null }, connect: boolean): Promise<Status> {
    if (!this.#login) this.#reports.end() // what went wrong before is nothing for the team that they come to now
    const begun = await this.#vault.read<Joining>(JOINING).catch(() => null)
    const isSame = begun?.server === server && begun.code === said.code && (typeof said.as === 'string' || begun.name === said.name)
    let joining: Joining = isSame ? { ...begun, ...said, connect } : { server, ...said, connect, token: `ots_${randomBytes(32).toString('base64url')}` }
    await this.#vault.save(JOINING, joining)
    if (!joining.isIn) {
      joining = { ...joining, token: await this.#letIn(joining), isIn: true }
      await this.#vault.save(JOINING, joining)
    }
    const me = await new ServerLink(joining).callUntilReached('GET', '/api/me', undefined, AbortSignal.timeout(HEAR_LIMIT)).catch(async (cause: ServerError) => {
      if (!hasEnded(cause)) throw new Error('你已经加入了，但接着就连不上服务器了。连上以后再点一次“加入”，就从这里接着，不用换码', { cause })
      await this.#vault.forget(JOINING)
      throw cause
    })
    return this.#isIn(joining, me)
  }

  /** @returns what they are signed in with now: their own token, or from a server from before the one that it gave */
  async #letIn({ server, name, code, as, token: own }: Joining): Promise<string> {
    const [link, isNew] = [new ServerLink({ server, token: '' }), as !== undefined]
    const said = { name, code, ...(isNew && { as, token: own }) }
    try {
      const { token } = await link.call('POST', '/api/join', said).catch((error: ServerError) => {
        // Told the same once more, a server from before would only say that the code was used.
        if (!isNew || !mayHaveArrived(error) || error.code === 'no_server') throw error
        return link.callUntilReached('POST', '/api/join', said, AbortSignal.timeout(HEAR_LIMIT)).catch((again) => { throw again instanceof ServerError ? again : error })
      })
      return token
    } catch (caught) {
      const error = withAddress(caught, server)
      if (!(error instanceof ServerError) || !mayHaveArrived(error) || error.code === 'no_server') {
        await this.#vault.forget(JOINING)
        throw error
      }
      throw new Error(isNew
        ? `${error.message}。也可能已经加入了，只是没收到回音：连上以后再点一次“加入”，就从这里接着，不用换码`
        : `${error.message}。也可能已经加入了，只是没收到回音：再试一次，如果说这个码不能用，请管理员在“成员”里给你“重新登录码”`, { cause: error })
    }
  }

  /** Orca was closed before it was known here whether they are in. The server says so once it can be reached; what it does not know of can be tried again with the same code. */
  async #goOnJoining(joining: Joining): Promise<void> {
    if (joining.as === undefined && !joining.isIn) return
    const me = await new ServerLink(joining).callUntilReached('GET', '/api/me', undefined, this.#end.signal).catch(() => null)
    if (me && !this.#login && !this.#end.signal.aborted) await this.#isIn(joining, me)
  }

  /** The server has let them in, as `me`. */
  async #isIn({ server, token, name, as, connect }: Joining, me: Login['me']): Promise<Status> {
    const login = { server, token, me }
    if (as === undefined && name.trim() !== me.name) {
      this.#unsure = { server, connect, name: me.name, login }
      await this.#vault.save(SOMEBODYS, this.#unsure)
      await this.#vault.forget(JOINING)
      this.#statusChanged()
      return this.status
    }
    await this.#keep(login, connect)
    this.#connect(login)
    return this.status
  }

  /** Whether the login is theirs that `Status.unsure` asks about. If it is not, nothing was done with it: the code was not used, or, from a server from before, the login ends. */
  async settle(isMine: boolean): Promise<Status> {
    const unsure = this.#unsure
    if (!unsure) return this.status
    const { server, connect, name } = unsure
    if ('code' in unsure) {
      if (isMine) return this.#signIn(server, { name, code: unsure.code, as: unsure.id }, connect)
      this.#unsure = null
      this.#problem = `没有登录成 ${name}，那个码还能用。请告诉发码的人贴错了`
      this.#statusChanged()
      return this.status
    }
    const { login } = unsure
    if (isMine) {
      await this.#keep(login, connect)
      this.#connect(login)
      return this.status
    }
    const left = { server, token: login.token }
    await this.#keepLeft([...this.#left, left])
    await this.#vault.forget(SOMEBODYS)
    this.#unsure = null
    this.#problem = `已经退出 ${name} 的登录，这台电脑上的会话一个都没有读。那个码已经用掉了：请告诉发码的人贴错了，给 ${name} 再生成一个`
    void this.#leaveThere(left)
    this.#statusChanged()
    return this.status
  }

  /** Begins to read this computer's sessions, for someone who joined without that. */
  async connectHere(): Promise<void> {
    if (this.#connects || !this.#login || !this.#link) return
    await this.#keep(this.#login, true)
    this.#runHost(this.#link, this.#login!.me.id, this.#stop.signal)
    this.#statusChanged()
  }

  /** Keeps a login where it belongs by whether this computer connects from now on, and not where it was otherwise. */
  async #keep(login: Login, connects: boolean): Promise<void> {
    await this.#vault.save(keyFor(connects), login)
    await this.#vault.forget(keyFor(!connects))
    await this.#vault.forget(SOMEBODYS)
    await this.#vault.forget(JOINING)
    this.#unsure = null
    this.#connects = connects
  }

  /** The login ends here even if the server cannot be reached; there, it ends once that can be. */
  async leave(): Promise<Status> {
    const { link } = this
    const { server, token = '' } = link
    const left = { server, token }
    const isLeftThere = await link.call('POST', '/api/logout').then(() => true, hasEnded)
    // Noted before the login is forgotten here: after that, nothing else says what is to be ended there.
    if (!isLeftThere) await this.#keepLeft([...this.#left, left])
    // Whoever told it twice may have joined again before the second answer: that login stays.
    if (!this.#link || this.#link === link) await this.#forgetLogin(isLeftThere ? '' : NOT_LEFT_THERE)
    if (!isLeftThere) void this.#leaveThere(left)
    return this.status
  }

  /** Ends one login on its server, however long that cannot be reached, or something in front of it refuses; only this one is no longer kept then. */
  async #leaveThere(left: Left): Promise<void> {
    const signal = AbortSignal.any([this.#end.signal, AbortSignal.timeout(LEAVE_LIMIT)])
    const link = new ServerLink(left)
    const isOver = left.wasRemoved ? await this.#takeOutLeft(link, signal) : await link.callUntilReached('POST', '/api/logout', undefined, signal, undefined, hasEnded).then(() => true, hasEnded)
    if (!isOver || signal.aborted) return
    await this.#keepLeft(this.#left.filter((one) => one !== left))
    if (this.#left.length > 0 || this.#problem !== NOT_LEFT_THERE) return
    this.#problem = ''
    this.#statusChanged()
  }

  /** What others have waiting here is not to go in any more, which they were told as this person was removed: it is asked for with the login of then, however long it takes until it is out. @returns whether it is */
  async #takeOutLeft(link: ServerLink, signal: AbortSignal): Promise<boolean> {
    const left: LeftHere[] = await link.callUntilReached('GET', '/api/queues/left', undefined, signal).catch(() => []) // a server from before, or they are in the team again, and it asks for this itself
    while (!signal.aborted) {
      if (await this.#news.takeOutLeft(left)) return true
      await sleep(TAKE_OUT_AGAIN, undefined, { signal }).catch(() => {})
    }
    return false
  }

  /** Written one after the other: two logins can end in the same moment, and what is kept has to be the list as it was last. */
  #keepLeft(left: Left[]): Promise<void> {
    this.#left = left
    const kept = this.#leftKept.then(() => (left.length > 0 ? this.#vault.save(LEFT, left) : this.#vault.forget(LEFT)))
    this.#leftKept = kept.catch(() => {})
    return kept
  }

  /** `tidy` puts away what belongs to a login, each time one ends here. */
  whenLoginEnds(tidy: () => Promise<void>): void {
    this.#tidying.push(tidy)
  }

  /** `listener` hears what the server sends that is not about sessions, computers or a notice. */
  whenHeard(listener: Listener): void {
    this.#listeners.push(listener)
  }

  /** `follower` hears everything that the server says to this Orca, as it came. */
  whenTold(follower: (event: ServerEvent) => void): void {
    this.#followers.push(follower)
  }

  /** Who wants to hear what the server tells besides what changed. */
  onNews(news: News): void {
    this.#news = news
  }

  stop(): void {
    this.#disconnect()
    this.#end.abort()
  }

  #disconnect(): void {
    this.#stop.abort()
  }

  /** Names that can stand in what a program says: none of them is to be in a report of what went wrong. */
  hasNames(names: (string | undefined)[]): void {
    this.#reports.knows(names)
  }

  /** Asks one of this person's computers to do something. */
  async ask(hostId: string, method: string, params: object = {}, timeout = 60_000) {
    if (this.#host && hostId === this.#host.id && FOR_OWNER.includes(method)) return this.#host.answerHere(method, params)
    return (await this.link.call('POST', `/api/hosts/${hostId}/call`, { method, params }, { timeout })).value
  }

  #connect(login: Login): void {
    this.#disconnect()
    this.#stop = new AbortController()
    this.#login = login
    this.#problem = ''
    const { signal } = this.#stop
    this.#reports.begin(login)
    this.#link = new WatchedLink(login, signal, this.#orca.log, () => this.#statusChanged(), this.#reports.asked)
    this.#host = null
    this.#blocks = this.#knows = undefined
    if (this.#connects) this.#runHost(this.#link, login.me.id, signal)
    void this.#link.listen('/api/events', (event: ServerEvent) => this.#hear(event), signal)
    this.#statusChanged()
  }

  /** Reads this computer's sessions and keeps the server up to date about them, until `signal` aborts. */
  #runHost(link: ServerLink, userId: string, signal: AbortSignal): void {
    const log = this.#orca.log
    const agents = this.#agents
    const whereIs = agents ? (sessionId: string) => agents.whereIs(sessionId) : undefined
    this.#host = new Host({ link, statePath: path.join(homedir(), '.orca-team-sessions', 'desktop.json'), place: 'local', log, knows: (names) => this.#reports.knows(names), chats: this.#chats, whereIs, itself: askRuntime, userId, onRewound: (before, now) => this.#news.rewound(before, now, signal), onGone: () => this.tell({ what: 'agents' }) })
    this.#host.run(signal, () => {
      this.tell({ what: 'computers' })
      if (this.isHostOnline) this.#noteTeam() // from here on it is known which of them is this one
    }).catch((error: Error) => {
      if (signal.aborted) return
      wentWrong(log, '这台电脑没能连上团队服务器', error)
      this.#problem = `${error.message}。处理好以后，重新打开 Orca 会再连一次`
      this.#statusChanged()
    })
  }

  #hear(event: ServerEvent): void {
    for (const follower of this.#followers) follower(event)
    const { type, data } = event
    switch (type) {
      case 'connected':
        this.#hears = true
        this.#reports.connection('Orca', true)
        this.#statusChanged()
        void this.#checkWhoIAm()
        void this.#askForBlocks()
        this.#noteTeam()
        this.tell({ what: 'sessions', mine: true }) // they may have changed while disconnected
        this.#news.connected()
        break
      case 'disconnected':
        this.#hears = false
        this.#reports.connection('Orca', false, [data.code, data.reason].filter(Boolean).join(' '))
        if (data.code === 'signed_out') void (data.reason === 'removed' ? this.#wasRemoved(data.message) : this.#forgetLogin(SIGNED_OUT))
        else this.#statusChanged()
        break
      case 'sessions':
        this.tell({ what: 'sessions', mine: data.ownerId === this.#login?.me.id })
        break
      case 'hosts':
        this.tell({ what: 'computers' })
        break
      case 'items':
        this.tell({ what: 'items', sessionId: data.sessionId, ...(data.isEarlier && { isEarlier: true as const }) })
        if (!data.isEarlier) this.#news.said(data.sessionId)
        break
      case 'queue':
        this.tell({ what: 'queue', sessionId: data.sessionId })
        break
      case 'waited':
        this.#news.waited(data as unknown as FateSaid & { id: string })
        break
      case 'me':
        void this.#checkWhoIAm()
        break
      case 'features':
        this.#reports.lookAgain()
        void this.#askForBlocks()
        break
      case 'notice':
        void this.#orca.host.call('notifications.show', { title: '团队会话', body: data.text })
        break
      case 'call':
        void this.#answer(data as unknown as HostCall)
        break
      default:
        for (const listener of this.#listeners) listener(type, data)
    }
  }

  /** Somebody looks at the panel, or presses 刷新: an administrator can have turned something off or on again since the server was asked. */
  lookAgain(): void {
    if (this.#online) void this.#askForBlocks()
  }

  /** Asked each time that the server is there again, as it may have been updated. While it does not answer, what it said before holds. One of the first that were released does not know the question: it has none. */
  async #askForBlocks(): Promise<void> {
    const { link } = this
    const said = await featuresOf(link).catch(() => undefined)
    if (link !== this.#link || said === undefined) return
    if (said) this.#knows = [...said.on, ...said.off]
    const blocks = said ?? { on: [], off: [] }
    if (isDeepStrictEqual(blocks, this.#blocks)) return
    this.#blocks = blocks
    this.#statusChanged()
  }

  /** Under another name from now on. */
  async rename(name: string): Promise<void> {
    await this.link.call('PUT', '/api/settings/name', { name })
    await this.#checkWhoIAm()
  }

  /** One can become an administrator at any time, or take another name on another computer. */
  async #checkWhoIAm(): Promise<void> {
    const login = this.#login
    const me = await this.link.call('GET', '/api/me').catch(() => null)
    if (!login || login !== this.#login || !me || (me.isAdmin === login.me.isAdmin && me.name === login.me.name)) return
    this.#login = { ...login, me }
    await this.#vault.save(keyFor(this.#connects), this.#login)
    this.#statusChanged()
    this.#noteTeam()
  }

  /** For the day on which somebody has to come back: where they were, and as whom. One after the other, so that what was asked last is what stands there. */
  #noteTeam(): void {
    const link = this.#link
    this.#noting = this.#noting.then(async () => {
      if (!link || link !== this.#link || !this.#login) return
      await noteTeam(link, { server: link.server, me: this.#login.me, hostId: this.hostId, isBeingConnected: this.#host !== null && this.hostId === null }, this.#orca.log)
    })
  }

  async #wasRemoved(why: string): Promise<void> {
    const { server, token = '' } = this.link
    const left: Left = { server, token, wasRemoved: true }
    const kept = this.#keepLeft([...this.#left, left]).catch((error: Error) => wentWrong(this.#orca.log, '没能记下要撤的排队消息', error))
    await this.#forgetLogin(why)
    await kept
    void this.#leaveThere(left)
  }

  async #forgetLogin(problem: string): Promise<void> {
    this.#disconnect()
    this.#reports.end()
    this.#login = null
    this.#link = null
    this.#host = null
    this.#hears = false
    this.#problem = problem
    this.#connects = true
    try {
      await this.#vault.forget(LOGIN)
      await this.#vault.forget(UNCONNECTED)
    } finally {
      // One that fails keeps none of the others from it: what is left of this login is not for whoever signs in here next.
      for (const tidy of this.#tidying) await tidy().catch((error: Error) => wentWrong(this.#orca.log, '退出以后有一样没收拾好', error))
    }
    await this.#readBefore()
  }

  #statusChanged(): void {
    this.tell({ what: 'status' })
    const [tone, tooltip] = this.#login && this.#problem ? ['warning', '这台电脑上的会话没有连上团队服务器'] as const
      : this.#online ? ['neutral', `已连接 ${this.#login?.server}`] as const
        : this.#login ? ['warning', '连不上团队服务器，正在重试'] as const
          : ['neutral', '还没有加入团队'] as const
    void this.#orca.host.call('statusBar.update', { id: STATUS_ITEM, tone, tooltip })
  }

  /** Tells the open panels what changed, together with what else changes in the same moment. */
  tell(change: Change): void {
    if (this.#untold.size === 0) {
      setTimeout(() => {
        for (const one of this.#untold.values()) this.#orca.panels.post('changed', one)
        this.#untold.clear()
      }, TELL_EVERY)
    }
    const key = 'sessionId' in change ? `${change.what} ${change.sessionId}` : change.what === 'page' ? `${change.page} ${change.about ?? ''}` : change.what
    const before = this.#untold.get(key)
    const mine = change.what === 'sessions' && (change.mine || (before?.what === 'sessions' && before.mine))
    this.#untold.set(key, change.what === 'sessions' ? { ...change, mine } : change)
  }
}

/** Whether what a computer was asked for may have been done although this came back: nobody heard how it went, or the answer got lost. */
export function mayBeDone(error: unknown): boolean {
  return error instanceof ServerError && (UNSURE.includes(error.code) || mayHaveArrived(error))
}

/** An address that only a company's own network has. */
const INSIDE = /^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/

/** Nobody can look at the server for what never got there: so it is said what to look at on this computer. */
function notReached(server: string, { cause }: Error): string {
  const code = (cause as { code?: string } | undefined)?.code
  const about = `连不上服务器 ${server}${code ? `（${code}）` : ''}。`
  if (!INSIDE.test(server)) return `${about}请检查地址和网络`
  const mac = process.platform === 'darwin' ? '浏览器打得开、这里不行的，到“系统设置 → 隐私与安全性 → 本地网络”里允许 Orca。' : ''
  return `${about}这是公司内网的地址，这台电脑要连着公司的网络或者 VPN。先用浏览器打开它试试：打不开就是网络没通。${mac}`
}

/** For whoever types the address of a server: they have to see when that is wrong. Everybody else is in a team, and can do nothing about it. */
function withAddress(error: unknown, server: string): unknown {
  if (!(error instanceof ServerError) || !(isAway(error) || error.code === 'no_server')) return error
  const why = error.code === 'no_server' ? `${server} 不是团队会话服务器，请检查地址` : notReached(server, error)
  return new ServerError(error.status, error.code, why, error.cause as Error, error.inFull)
}

/** Whether a team server answers at this address. */
export async function reaches(server: string): Promise<true> {
  const address = addressFrom(server)
  await new ServerLink({ server: address, token: '' }).call('GET', '/api/health').catch((error: ServerError) => { throw withAddress(error, address) })
  return true
}

/** Without using it up. null: it is for somebody new, or for nothing; undefined: the server is one from before, and does not say. `name`: what whoever has it says that they are called. */
export async function whoseCode(server: string, code: string, name = ''): Promise<Whose | null | undefined> {
  const address = addressFrom(server)
  const answer = await new ServerLink({ server: address, token: '' }).call('POST', '/api/join/whose', { code, name }).catch((error: ServerError) => {
    if (error.code !== 'no_route') throw withAddress(error, address)
  }) as ({ kind: string | null } & Whose) | undefined
  if (!answer) return undefined
  return answer.kind === 'known' ? { id: answer.id, name: answer.name, isNamed: answer.isNamed } : null
}

/** People type it with or without what comes before the name, and with a slash or a space at the end. */
function addressFrom(typed: string): string {
  const address = typed.trim().replace(/\/+$/, '')
  const [scheme = ''] = /^https?:\/\//i.exec(address) ?? []
  return `${scheme.toLowerCase() || 'https://'}${address.slice(scheme.length)}`
}
