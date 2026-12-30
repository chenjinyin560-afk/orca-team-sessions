/**
 * Signing in to Feishu Project, for this person and on this computer. The official tool keeps the login and renews it by
 * itself; the plugin never sees it. Without a browser of its own it goes in two steps: Feishu gives an address, this
 * person agrees there, and meanwhile the tool is asked every few seconds whether they have.
 */
import { randomUUID } from 'node:crypto'
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../../../host/reports/why.mjs'
import { getTool } from './get-tool'
import type { Account, InFeishu } from './protocol'
import { ask, findTool, noTool, run, ToolError, troubleWith, type ToolCode } from './tool'

const HOST = 'project.feishu.cn'
/** What it said is so for this long: the page asks whenever it is opened. */
const FRESH = 5 * 60_000
/** One time that somebody is signed in, from when it is first seen until they sign out or somebody else signs in: what is asked for by one is not for the next, however late it comes. `since`: when they agreed, where the panel saw it. */
export type Login = { id: string; key: string; since?: number }
const LOGIN = 'feishu.project.signedIn'

type Begun = { device_code: string; client_id: string; user_code: string; verification_uri: string; verification_uri_complete?: string; expires_in: number; interval: number }
type Asked = Extract<Account, { is: 'asked' }>
/** `email`: '' where Feishu has none of them. It goes to the team server, for the bots to know them by, and not to the panel. */
export type Me = InFeishu & { email: string }
/** `login`: which time of signing in it is, as this computer calls it. */
export type SignedInAs = Me & { login: string }

const unreachable = ({ code: kind, message: text, detail }: ToolError): Account => ({ is: 'unreachable', failure: { ok: false, kind, text, ...(detail && { detail }) } })

export class SignIn {
  readonly #orca: OrcaWorkerApi
  readonly #changed: () => void
  #known: { at: number; account: Account } | null = null
  /** What goes on now; that is the answer, whatever the tool says. */
  #going: Asked | { is: 'getting' } | null = null
  /** The login that goes on: also while Feishu is not reached, and when it has run out; undefined: what is kept of it was not read yet. */
  #login: Login | null | undefined
  #saved: Promise<unknown> = Promise.resolve()
  readonly #ended: (login: Login) => void
  /** Changes with each signing in and out: what the tool said before is not so any more, though it says it now. */
  #turn = 0
  /** Ends the asking of the try before. */
  #stop = new AbortController()
  #reading: Promise<Account> | null = null
  #listener: (me: SignedInAs | null) => void = () => {}
  /** Whom the listener knows of. */
  #told = ''

  /** `ended`: this login is over; not when it has only run out. */
  constructor(orca: OrcaWorkerApi, changed: () => void, ended: (login: Login) => void) {
    this.#orca = orca
    this.#changed = changed
    this.#ended = ended
  }

  /** The login that goes on; null when nobody is signed in, as far as is known here. */
  async login(): Promise<Login | null> {
    if (this.#login === undefined) {
      const kept = await this.#orca.storage.get(LOGIN).catch(() => null) as Login | null
      if (this.#login === undefined) this.#login = kept?.id ? kept : null
    }
    return this.#login ?? null
  }
  /** The same without waiting: null also when nobody has asked yet. */
  get loginId(): string | null {
    return this.#login?.id ?? null
  }

  #setLogin(login: Login | null): void {
    const before = this.#login
    this.#login = login
    const { storage } = this.#orca
    this.#saved = this.#saved.then(() => (login ? storage.set(LOGIN, login) : storage.delete(LOGIN))).catch((error: Error) => wentWrong(this.#orca.log, '没有记下飞书项目的登录', error))
    if (before && before.id !== login?.id) this.#ended(before)
  }

  /** Somebody signs in or out: whoever asks from now on does not get what was asked before. */
  #turns(): void {
    this.#turn++
    this.#reading = null
  }

  /** Hears who is signed in, once that is known and again when it is somebody else; null after they have signed out, and not when the login has only run out. */
  whenSignedIn = (listener: (me: SignedInAs | null) => void): void => {
    this.#listener = listener
  }

  async account(anew = false): Promise<Account> {
    if (this.#going) return this.#going
    // Whoever has no tool may have fetched it themselves by now, and to look for it asks nobody.
    if (!anew && this.#known && this.#known.account.is !== 'none' && Date.now() - this.#known.at < FRESH) return this.#known.account
    if (!this.#reading) {
      const reading: Promise<Account> = this.#reading = this.#read().finally(() => { if (this.#reading === reading) this.#reading = null })
    }
    return this.#reading
  }

  /** As far as is known without asking. */
  get isIn(): boolean {
    return this.#known?.account.is === 'in'
  }

  /** Whoever is signed in; an error that says why nobody is. */
  async me(): Promise<InFeishu> {
    const account = await this.account()
    if (account.is === 'in') return account.me
    if (account.is === 'unreachable') throw new ToolError(account.failure.kind as ToolCode, account.failure.text, account.failure.detail)
    throw account.is === 'none' ? noTool(account.old ?? null) : new ToolError(account.is === 'getting' ? 'no_tool' : 'tool_signed_out')
  }

  /** Something that was asked of the tool says that nobody is signed in any more. */
  isOver(): void {
    if (this.#known?.account.is !== 'in') return
    this.#keep({ is: 'over' })
  }

  async #read(): Promise<Account> {
    const turn = this.#turn
    const before = await this.login()
    const { tool, old } = await findTool()
    if (!tool) return this.#keep({ is: 'none', ...(old !== null && { old }) })
    const status = ['auth', 'status', '--format=json']
    const who = () => ask(['user', 'me'], {}, ({ user_key: key, name_cn: chinese, name_en: english, email }): Me => {
      if (typeof key !== 'string') throw new TypeError()
      return { key, name: chinese || english || key, email: typeof email === 'string' ? email.trim() : '' }
    }).catch((error: ToolError) => error)
    // Whoever was signed in the last time does not wait for one after the other: each takes about a second. Of nobody else is Feishu asked who they are.
    const asked = before && who()
    const ended = await run(status)
    const { failed, stdout } = ended
    if (turn !== this.#turn) return this.account()
    // 2: it could not get through, which says nothing about the login.
    if (failed && failed.code !== 1) return unreachable(troubleWith(status, ended, undefined, 'no_feishu'))
    if (failed) {
      const isFirst = /no local token/i.test(stdout)
      return this.#keep({ is: isFirst ? 'out' : 'over' })
    }
    const found = await (asked ?? who())
    if (turn !== this.#turn) return this.account()
    if (found instanceof ToolError) return found.code === 'tool_signed_out' ? this.#keep({ is: 'over' }) : unreachable(found)
    const { email, ...me } = found
    const login = before?.key === me.key ? before : { id: randomUUID(), key: me.key }
    if (login !== before) this.#setLogin(login)
    if (this.#told !== `${login.id} ${email}`) {
      this.#told = `${login.id} ${email}`
      this.#listener({ ...found, login: login.id })
    }
    return this.#keep({ is: 'in', me, login: login.id, ...(login.since !== undefined && { since: login.since }) })
  }

  #keep(account: Account): Account {
    if (account.is === 'out') this.#setLogin(null)
    const isNew = JSON.stringify(account) !== JSON.stringify(this.#known?.account)
    this.#known = { at: Date.now(), account }
    if (isNew) this.#changed()
    return account
  }

  /** Fetches the tool, and goes on with signing in: that is what it was fetched for. */
  get(): Account {
    if (this.#going) return this.#going
    this.#going = { is: 'getting' }
    void getTool().then(async () => {
      this.#going = null
      this.#known = null
      const account = await this.account(true)
      if (account.is !== 'in') await this.begin()
    }).catch(async (error: Error) => {
      wentWrong(this.#orca.log, '没有装上飞书项目的命令行工具', error, { code: 'feishu.tool' })
      this.#going = null
      const { old } = await findTool()
      this.#keep({ is: 'none', why: error.message, ...(old !== null && { old }) })
    }).finally(this.#changed)
    this.#changed()
    return this.#going
  }

  async begin(): Promise<Account> {
    this.stop()
    const { signal } = this.#stop = new AbortController()
    const begun = await ask(['auth', 'login', '--device-code', '--phase=init', '--format=json'], { host: HOST }, (answer: Begun) => {
      if (!answer.device_code || !answer.client_id || !/^https:/.test(answer.verification_uri)) throw new TypeError()
      return answer
    })
    if (signal.aborted) return this.account()
    const asked: Asked = { is: 'asked', address: begun.verification_uri_complete || begun.verification_uri, code: begun.user_code, until: Date.now() + begun.expires_in * 1_000 }
    this.#going = asked
    void this.#wait(begun, asked, signal)
    this.#changed()
    return asked
  }

  /** This person has not agreed yet, and does not want to any more. */
  stop(): void {
    this.#stop.abort()
    if (this.#going?.is === 'asked') this.#going = null
    this.#changed()
  }

  async #wait({ device_code: device, client_id: client, interval }: Begun, asked: Asked, signal: AbortSignal): Promise<void> {
    let every = Math.max(interval || 5, 3) * 1_000
    while (!signal.aborted && Date.now() < asked.until) {
      await new Promise((resolve) => setTimeout(resolve, every))
      if (signal.aborted) return
      const status = await ask(['auth', 'login', '--device-code', '--phase=poll', '--once', '--format=json'], { host: HOST, 'device-code-value': device, 'client-id': client }, (answer) => String(answer.status))
        .catch(({ code }: ToolError) => (code === 'refused' ? code : 'authorization_pending'))
      if (signal.aborted) return
      if (status === 'slow_down') every += 5_000
      else if (status === 'ok') return this.#agreed()
      else if (status !== 'authorization_pending') break
    }
    if (signal.aborted) return
    this.#going = null
    // Whoever wanted to change to somebody else, and did not, is still signed in as before.
    const { is } = await this.account(true)
    if (is === 'out' || is === 'over') this.#keep({ is, why: Date.now() < asked.until ? '没有登录：你在飞书里点了“拒绝”，或者网页过期了' : '没有登录：10 分钟里没有点“同意”' })
    this.#changed()
  }

  async #agreed(): Promise<void> {
    this.#going = null
    this.#turns()
    const account = await this.account(true)
    if (account.is === 'in') {
      const since = Date.now()
      this.#setLogin({ id: account.login, key: account.me.key, since })
      this.#keep({ ...account, since })
    }
    this.#changed()
  }

  async out(): Promise<Account> {
    this.stop()
    this.#turns()
    const { failed } = await run(['auth', 'logout'])
    this.#turns()
    if (failed) throw new ToolError('odd_answer', '没有退出：飞书项目的命令行工具报错了')
    this.#told = ''
    this.#listener(null)
    return this.#keep({ is: 'out' })
  }
}
