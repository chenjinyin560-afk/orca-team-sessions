/** Whether the team server can be reached, asked with the lightest question that it answers. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { About } from '../host/reports/reports.mjs'
import { isAway, ServerLink } from '../host/link.mjs'

/** While it cannot be, it is asked this often. */
const EVERY = 2_000
const LIMIT = 5_000
/** When nothing was heard of a request for so long, it is asked whether the server is there at all, and from then on as often. */
export const ASK_AFTER = 3_000
/** How long that may take at first. A line that is only slow is taken for dead then: so it is twice as long each time, for as long as it is slow. */
export const PATIENCE = 2_000
/** One that is lost again so soon after it was back is asked after less and less often, up to this: something other than the network is wrong with it. */
const [SOON, SELDOM] = [30_000, 30_000]

type Link = Pick<ServerLink, 'call'>
/** Hears of each request how long it took: see `ServerLink`. */
export type Asked = ConstructorParameters<typeof ServerLink>[0]['asked']

/** Also when it says no: then it was there to say so. */
export async function isThere(link: Link, limit = LIMIT): Promise<boolean> {
  return link.call('GET', '/api/me', undefined, { timeout: limit }).then(() => true, (error) => !isAway(error))
}

/**
 * Not asked at once, as something has just failed: whoever tries that again is not to do so without a pause. Nor is one
 * question waited for before the next: on a line that was dead, what was asked then gets no answer any more.
 * @returns true once the server answers, false when `signal` aborted before that
 */
export async function untilThere(link: Link, signal: AbortSignal, every = EVERY): Promise<boolean> {
  const found = new AbortController()
  const over = AbortSignal.any([signal, found.signal])
  while (!over.aborted) {
    await sleep(every, undefined, { signal: over }).catch(() => {})
    if (!over.aborted) void isThere(link).then((isSo) => isSo && found.abort())
  }
  return !signal.aborted
}

/**
 * The way to the team server, which finds out from its own requests when nothing gets through any more: the stream of
 * events notices a dead line only after close to a minute. Then whatever only reads is given up at once, as whoever asked
 * for it is told so, and asks again when the server is back. What changes something may have been done, and is waited for.
 */
export class WatchedLink extends ServerLink {
  readonly #plain: ServerLink
  readonly #signal: AbortSignal
  readonly #log: (line: string, about?: About) => void
  readonly #changed: () => void
  #isAway = false
  #backAt = 0
  #every = EVERY
  #patience = PATIENCE
  #asked: Promise<boolean> | null = null

  /** `signal`: the login is over. `changed` is told whenever the server is lost, and when it is back. */
  constructor(login: { server: string; token: string }, signal: AbortSignal, log: (line: string, about?: About) => void, changed: () => void, asked?: Asked) {
    super({ ...login, asked })
    this.#plain = new ServerLink(login)
    this.#signal = signal
    this.#log = log
    this.#changed = changed
  }

  get isAway(): boolean {
    return this.#isAway
  }

  override async call(method: string, path: string, body?: unknown, how: { timeout?: number; signal?: AbortSignal } = {}) {
    if (method !== 'GET') return this.#watched(super.call(method, path, body, how), () => {})
    const cut = new AbortController()
    return this.#watched(super.call(method, path, body, { ...how, signal: how.signal ? AbortSignal.any([how.signal, cut.signal]) : cut.signal }), () => cut.abort())
  }

  #watched<T>(answer: Promise<T>, giveUp: () => void): Promise<T> {
    void this.#watch(answer.then(() => null, (error) => (isAway(error) ? error : null)), giveUp)
    return answer
  }

  /** @param ended null when the server was there, whatever it said; else why it was not */
  async #watch(ended: Promise<Error | null>, giveUp: () => void): Promise<void> {
    for (;;) {
      const how = await Promise.race([ended, sleep(ASK_AFTER, 'waits' as const, { ref: false })])
      if (how === null) return
      if (how === 'waits' && !this.#isAway && await this.#answers()) continue
      giveUp()
      return this.#lost(how === 'waits' ? '一直没有回音' : (how as Error & { inFull?: string }).inFull ?? how.message)
    }
  }

  /** One question for all that wait. */
  #answers(): Promise<boolean> {
    const began = Date.now()
    return this.#asked ??= isThere(this.#plain, this.#patience).then((isSo) => {
      this.#asked = null
      if (!isSo) this.#patience = Math.min(this.#patience * 2, SELDOM)
      else if (Date.now() - began < PATIENCE) this.#patience = PATIENCE
      return isSo
    })
  }

  async #lost(why: string): Promise<void> {
    if (this.#isAway || this.#signal.aborted) return
    this.#every = Date.now() - this.#backAt < SOON ? Math.min(this.#every * 2, SELDOM) : EVERY
    this.#isAway = true
    this.#log(`连不上团队服务器：${why}`, { link: { of: 'Orca', isUp: false }, error: why })
    this.#changed()
    const isBack = await untilThere(this.#plain, this.#signal, this.#every)
    this.#isAway = false
    this.#backAt = Date.now()
    if (!isBack) return
    this.#log('又连上团队服务器了', { link: { of: 'Orca', isUp: true } })
    this.retryNow()
    this.#changed()
  }
}
