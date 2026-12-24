/** This person's place in the team: the login, the live connection, and this computer's host. */
import { homedir } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { Host } from '../host/host.mjs'
import { mayHaveArrived, ServerError, ServerLink } from '../host/link.mjs'
import type { OrcaChats } from './orca-chats'
import type { Change, Status } from './protocol'
import { Vault } from './vault'

const LOGIN = 'login'
/** The logins that their owner has left with, while their servers still take them for good. */
const LEFT = 'left'
/**
 * The login of someone who joined without connecting this computer, until they connect it. It is not under `login`:
 * the released plugin, when it is put back, connects the computer of whatever login it finds there, and looks nowhere else.
 */
const UNCONNECTED = 'unconnected'
/** Under what a login is kept: that says whether this computer connects. */
const keyFor = (connects: boolean) => (connects ? LOGIN : UNCONNECTED)
const STATUS_ITEM = 'team'
const SIGNED_OUT = '登录已失效。请管理员在“成员”里给你“重新登录码”，或者在你另一台还登录着的电脑上，到“设置和成员 → 我的电脑”里点“生成登录码”'
const NOT_LEFT_THERE = '你已经退出，但现在连不上团队服务器。连上以后会自动在服务器上也退出；在那之前，别的同事还不能连接这个系统账号'
/** How long to try for: to hear who one is right after joining, and to leave on the server each time Orca is started. */
const [HEAR_LIMIT, LEAVE_LIMIT] = [8_000, 24 * 3_600_000]
/** Changes are passed on together this often, however many the server reports. */
const TELL_EVERY = 300
/** Whether a login has ended is for the team server to say: what stands in front of one that is away may answer anything. */
const hasEnded = ({ code }: ServerError) => code === 'signed_out'
/** What the server or a computer says when it does not know whether what was asked of the computer was done. */
const UNSURE = ['timeout', 'unsure']

type Login = { server: string; token: string; me: NonNullable<Status['me']> }
type Left = Pick<Login, 'server' | 'token'>
export type HostCall = { callId: string; method: string; params: Record<string, string> }
type ServerEvent = { type: string; data: Record<string, string> }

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
  readonly #vault: Vault
  /** Ends what goes on without a login, too. */
  readonly #end = new AbortController()
  #login: Login | null = null
  #link: ServerLink | null = null
  #host: Host | null = null
  #stop = new AbortController()
  #online = false
  #problem = ''
  /** Whether this computer's sessions are read and brought to the server. */
  #connects = true
  /** The logins that are still to be ended on their servers, as they are kept. */
  #left: Left[] = []
  #leftKept: Promise<unknown> = Promise.resolve()
  #untold = new Map<string, Change>()
  readonly #tidying: (() => Promise<void>)[] = []

  /** `answer` does what the server asks of this Orca. */
  constructor(orca: OrcaWorkerApi, answer: (call: HostCall) => Promise<void>, chats: OrcaChats) {
    this.#orca = orca
    this.#answer = answer
    this.#chats = chats
    this.#vault = new Vault(orca)
  }

  get status(): Status {
    return { me: this.#login?.me ?? null, server: this.#login?.server ?? '', online: this.#online, problem: this.#problem, connects: this.#connects }
  }

  get link(): ServerLink {
    if (!this.#link) throw new NotJoinedError()
    return this.#link
  }

  /** What the server calls this computer; null until it is connected. */
  get hostId(): string | null {
    return this.#host?.id ?? null
  }

  /** Whether the server can reach this computer now, which takes a moment longer than getting an id. */
  get isHostOnline(): boolean {
    return this.#host?.online ?? false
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
    if (saved && !this.#end.signal.aborted) this.#connect(saved)
  }

  /** `connect`: false to only see what colleagues share; this computer's sessions are not read then, until `connectHere`. */
  async join({ server: typed, name, code, connect = true }: { server: string; name: string; code: string; connect?: boolean }): Promise<Status> {
    const server = addressFrom(typed)
    const { token } = await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name, code }).catch((error: ServerError) => {
      if (!mayHaveArrived(error) || error.code === 'no_server') throw error
      throw new Error(`${error.message}。也可能已经加入了，只是没收到回音：再试一次，如果说邀请码不对，请管理员在“成员”里给你“重新登录码”`, { cause: error })
    })
    const me = await new ServerLink({ server, token }).callUntilReached('GET', '/api/me', undefined, AbortSignal.timeout(HEAR_LIMIT)).catch((cause: Error) => {
      throw new Error('你已经加入了，但接着就连不上服务器了，登录信息没能保存。请管理员在“成员”里给你“重新登录码”，用它再加入一次', { cause })
    })
    const login = { server, token, me }
    await this.#keep(login, connect)
    this.#connect(login)
    return this.status
  }

  /** Begins to read this computer's sessions, for someone who joined without that. */
  async connectHere(): Promise<void> {
    if (this.#connects || !this.#login || !this.#link) return
    await this.#keep(this.#login, true)
    this.#runHost(this.#link, this.#stop.signal)
    this.#statusChanged()
  }

  /** Keeps a login where it belongs by whether this computer connects from now on, and not where it was otherwise. */
  async #keep(login: Login, connects: boolean): Promise<void> {
    await this.#vault.save(keyFor(connects), login)
    await this.#vault.forget(keyFor(!connects))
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
    const isOver = await new ServerLink(left).callUntilReached('POST', '/api/logout', undefined, signal, undefined, hasEnded).then(() => true, hasEnded)
    if (!isOver || signal.aborted) return
    await this.#keepLeft(this.#left.filter((one) => one !== left))
    if (this.#left.length > 0 || this.#problem !== NOT_LEFT_THERE) return
    this.#problem = ''
    this.#statusChanged()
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

  stop(): void {
    this.#disconnect()
    this.#end.abort()
  }

  #disconnect(): void {
    this.#stop.abort()
  }

  /** Asks one of this person's computers to do something. */
  async ask(hostId: string, method: string, params: object = {}, timeout = 60_000) {
    return (await this.link.call('POST', `/api/hosts/${hostId}/call`, { method, params }, { timeout })).value
  }

  #connect(login: Login): void {
    this.#disconnect()
    this.#stop = new AbortController()
    this.#login = login
    this.#problem = ''
    const { signal } = this.#stop
    this.#link = new ServerLink(login)
    this.#host = null
    if (this.#connects) this.#runHost(this.#link, signal)
    void this.#link.listen('/api/events', (event: ServerEvent) => this.#hear(event), signal)
    this.#statusChanged()
  }

  /** Reads this computer's sessions and keeps the server up to date about them, until `signal` aborts. */
  #runHost(link: ServerLink, signal: AbortSignal): void {
    const log = (line: string) => this.#orca.log(line)
    this.#host = new Host({ link, statePath: path.join(homedir(), '.orca-team-sessions', 'desktop.json'), place: 'local', log, chats: this.#chats })
    this.#host.run(signal, () => this.tell({ what: 'computers' })).catch((error: Error) => {
      if (signal.aborted) return
      log(`这台电脑没能连上团队服务器：${error.message}`)
      this.#problem = `${error.message}。处理好以后，重新打开 Orca 会再连一次`
      this.#statusChanged()
    })
  }

  #hear({ type, data }: ServerEvent): void {
    switch (type) {
      case 'connected':
        this.#online = true
        this.#statusChanged()
        void this.#checkWhoIAm()
        this.tell({ what: 'sessions', mine: true }) // they may have changed while disconnected
        break
      case 'disconnected':
        this.#online = false
        if (data.code === 'signed_out') void this.#forgetLogin(data.reason === 'removed' ? data.message : SIGNED_OUT)
        else this.#statusChanged()
        break
      case 'sessions':
        this.tell({ what: 'sessions', mine: data.ownerId === this.#login?.me.id })
        break
      case 'hosts':
        this.tell({ what: 'computers' })
        break
      case 'items':
        this.tell({ what: 'items', sessionId: data.sessionId })
        break
      case 'notice':
        void this.#orca.host.call('notifications.show', { title: '团队会话', body: data.text })
        break
      case 'call':
        void this.#answer(data as unknown as HostCall)
    }
  }

  /** One can become an administrator at any time. */
  async #checkWhoIAm(): Promise<void> {
    const login = this.#login
    const me = await this.link.call('GET', '/api/me').catch(() => null)
    if (!login || login !== this.#login || !me || me.isAdmin === login.me.isAdmin) return
    this.#login = { ...login, me }
    await this.#vault.save(keyFor(this.#connects), this.#login)
    this.#statusChanged()
  }

  async #forgetLogin(problem: string): Promise<void> {
    this.#disconnect()
    this.#login = null
    this.#link = null
    this.#host = null
    this.#online = false
    this.#problem = problem
    this.#connects = true
    await this.#vault.forget(LOGIN)
    await this.#vault.forget(UNCONNECTED)
    for (const tidy of this.#tidying) await tidy()
    this.#statusChanged()
  }

  #statusChanged(): void {
    this.tell({ what: 'status' })
    const [tone, tooltip] = this.#login && this.#problem ? ['warning', '这台电脑上的会话没有连上团队服务器'] as const
      : this.#online ? ['neutral', `已连接 ${this.#login?.server}`] as const
        : this.#login ? ['warning', `连不上 ${this.#login.server}，正在重试`] as const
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
    const key = change.what === 'items' ? change.sessionId : change.what
    const before = this.#untold.get(key)
    const mine = change.what === 'sessions' && (change.mine || (before?.what === 'sessions' && before.mine))
    this.#untold.set(key, change.what === 'sessions' ? { ...change, mine } : change)
  }
}

/** Whether what a computer was asked for may have been done although this came back: nobody heard how it went, or the answer got lost. */
export function mayBeDone(error: unknown): boolean {
  return error instanceof ServerError && (UNSURE.includes(error.code) || mayHaveArrived(error))
}

/** People type it with or without what comes before the name, and with a slash or a space at the end. */
function addressFrom(typed: string): string {
  const address = typed.trim().replace(/\/+$/, '')
  const [scheme = ''] = /^https?:\/\//i.exec(address) ?? []
  return `${scheme.toLowerCase() || 'https://'}${address.slice(scheme.length)}`
}
