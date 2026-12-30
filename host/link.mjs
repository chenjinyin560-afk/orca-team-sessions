/** Talks to the team server: plain requests, and one event stream that reconnects by itself. */
import { setTimeout as sleep } from 'node:timers/promises'
import { ABOUT_PROGRAM } from './release.mjs'

const REQUEST_TIMEOUT = 60_000
/** The server says something every 20 s; silence for longer means the connection is dead. */
const SILENCE_LIMIT = 50_000
/** Short, as nobody sees this computer's sessions meanwhile: a team's server can take that. */
const RETRY_DELAYS = [1_000, 2_000, 5_000]

/** Up to two fifths shorter, so that a server which starts again does not get everyone at the same moment. */
const retryDelay = (failures) => RETRY_DELAYS[Math.min(failures, RETRY_DELAYS.length - 1)] * (1 - 0.4 * Math.random())

/** `message` is for whoever sees it on their screen; `inFull` is the same with the address and the code of the system, for logs. */
export class ServerError extends Error {
  /** @param {Error & { code?: string }} [cause] @param {string} [inFull] */
  constructor(status, code, message, cause, inFull = message) {
    super(message, { cause })
    this.status = status
    this.code = code
    this.inFull = inFull
  }
}

/** One wording for all that does not get through: whoever reads it can do nothing about an address or a code. */
const AWAY = '连不上服务器'
const unreached = (server, error) => new ServerError(0, 'unreachable', AWAY, error.cause, `${AWAY} ${server}（${error.cause?.code ?? error.name}）`)
/** @param {number} status 502 where it did answer: that is then something that stands in front of the server */
const noTeamServer = (status, server) => new ServerError(status, 'no_server', status < 500 ? '服务器的地址上现在不是团队会话服务器，请告诉管理员' : AWAY, undefined, `${server} 不是团队会话服务器`)

/** What the server said when it refused; `reason` says more than the code, where a newer server gives one. */
function refusalFrom({ status }, answer, code, server) {
  if (!answer?.code && [404, 405].includes(status)) return noTeamServer(status, server) // a team server always says a code
  const said = `服务器返回 ${status}`
  return Object.assign(new ServerError(status, answer?.code ?? code, answer?.message ?? (status > 500 ? AWAY : said), undefined, answer?.message ?? `${said}（${server}）`), { reason: answer?.reason })
}

const UNCLEAR = ['unreachable', 'no_server', 'error']

/**
 * Whether an error does not come from what the server decided: the connection broke, something in between answered, or
 * the server itself failed, maybe after it had done what it was asked (500, whatever code comes with it).
 */
export function isUnclear({ status, code }) {
  return status === 500 || (UNCLEAR.includes(code) && !(status > 0 && status < 500))
}

/** Whether it did not get through to the server and back. That the server itself failed is something else. */
export const isAway = (error) => isUnclear(error) && error.status !== 500

/** The server never got to hear of it. */
export const NOT_REACHED = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']

/** Whether the server may have done what this error is about. */
export const mayHaveArrived = (error) => isUnclear(error) && !NOT_REACHED.includes(error.cause?.code)

/** Whether it was refused, as far as that can be told: something that stands in front of the server may refuse as well. */
const isRefusal = ({ status, code }) => status !== 0 && status < 500 && code !== 'no_server'

export class ServerLink {
  #silence
  #asked
  /** Aborts when the server is known to be there again: whoever waits to try it once more does so then. */
  #isBack = new AbortController()

  /**
   * @param {{ server: string, token?: string, silence?: number, asked?: (method: string, path: string, body: any, ms: number, ok: boolean) => void }} options
   *   `silence`: how long nothing may arrive on the event stream. `asked` hears of each request how long it took, and whether it worked
   */
  constructor({ server, token, silence = SILENCE_LIMIT, asked = () => {} }) {
    this.server = server.replace(/\/+$/, '')
    this.token = token
    this.#silence = silence
    this.#asked = asked
  }

  /**
   * @param {string} method @param {string} path @param {any} [body]
   * @param {{ timeout?: number, signal?: AbortSignal }} [how] `signal`: nobody waits for the answer any more once it aborts
   * @returns {Promise<any>}
   */
  async call(method, path, body, how) {
    const began = Date.now()
    try {
      const answer = await this.#answerTo(method, path, body, how)
      this.#asked(method, path, body, Date.now() - began, true)
      return answer
    } catch (error) {
      this.#asked(method, path, body, Date.now() - began, false)
      throw error
    }
  }

  async #answerTo(method, path, body, { timeout = REQUEST_TIMEOUT, signal } = {}) {
    const response = await fetch(this.server + path, {
      method,
      headers: { ...this.#auth(), ...(body !== undefined && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([AbortSignal.timeout(timeout), signal]) : AbortSignal.timeout(timeout)
    }).catch((error) => {
      throw unreached(this.server, error)
    })
    const answer = await response.json().catch(() => null)
    if (!response.ok) throw refusalFrom(response, answer, 'error', this.server)
    if (answer === null) throw noTeamServer(502, this.server)
    return answer
  }

  /**
   * Like `call`, but waits while the server cannot be reached, also when something else answers in its place; `onFailure`
   * hears of each time that it could not.
   * @param {(error: ServerError) => boolean} [isFinal] which errors it does not try again after
   */
  async callUntilReached(method, path, body, signal, onFailure = () => {}, isFinal = isRefusal) {
    for (let failures = 0; ; failures++) {
      try {
        return await this.call(method, path, body)
      } catch (error) {
        if (isFinal(error)) throw error
        onFailure(error)
        await sleep(retryDelay(failures), undefined, { signal })
      }
    }
  }

  /**
   * An answer that goes on: its bytes as they come, until the server ends it, or `signal` aborts.
   * @param {string} path @param {AbortSignal} signal @returns {Promise<AsyncIterable<Uint8Array>>}
   */
  async bytes(path, signal) {
    const response = await fetch(this.server + path, { headers: this.#auth(), signal }).catch((error) => {
      throw unreached(this.server, error)
    })
    if (!response.ok) throw refusalFrom(response, await response.json().catch(() => null), 'stream', this.server)
    return response.body
  }

  /** The server is there again: a stream that is not connected is not left waiting, for the next try or for an answer that will not come. */
  retryNow() {
    this.#isBack.abort()
    this.#isBack = new AbortController()
  }

  /**
   * Delivers events until `signal` aborts or this login ends.
   * @param {(event: { type: string, data: any }) => void} onEvent also gets `connected` and `disconnected`
   */
  async listen(path, onEvent, signal) {
    for (let failures = 0; !signal.aborted; failures++) {
      const isBack = this.#isBack.signal
      try {
        await this.#stream(path, (event) => {
          if (event.type === 'connected') failures = 0
          onEvent(event)
        }, signal, isBack)
      } catch (error) {
        if (signal.aborted) return
        onEvent({ type: 'disconnected', data: { message: error.message, inFull: error.inFull, code: error.code, reason: error.reason } })
        if (error.code === 'signed_out') return
      }
      await sleep(retryDelay(failures), undefined, { signal: AbortSignal.any([signal, isBack]) }).catch(() => {})
    }
  }

  /** @param {AbortSignal} isBack see `retryNow`: it ends a try that has no answer yet */
  async #stream(path, onEvent, signal, isBack) {
    const quiet = new AbortController()
    const giveUp = () => quiet.abort()
    let timer = setTimeout(giveUp, this.#silence)
    isBack.addEventListener('abort', giveUp, { once: true })
    try {
      const response = await fetch(this.server + path, { headers: this.#auth(), signal: AbortSignal.any([signal, quiet.signal]) }).catch((error) => {
        throw unreached(this.server, error)
      })
      isBack.removeEventListener('abort', giveUp)
      if (!response.ok) throw refusalFrom(response, await response.json().catch(() => null), 'stream', this.server)
      onEvent({ type: 'connected', data: {} })
      const decoder = new TextDecoder()
      let text = ''
      for await (const chunk of response.body) {
        clearTimeout(timer)
        timer = setTimeout(giveUp, this.#silence)
        text += decoder.decode(chunk, { stream: true })
        const parts = text.split('\n\n')
        text = parts.pop()
        for (const part of parts) deliver(part, onEvent)
      }
      throw new ServerError(0, 'closed', '服务器断开了连接')
    } finally {
      clearTimeout(timer)
      isBack.removeEventListener('abort', giveUp)
    }
  }

  /** Who asks, and with which program. */
  #auth() {
    return this.token ? { ...ABOUT_PROGRAM, authorization: `Bearer ${this.token}` } : ABOUT_PROGRAM
  }
}

/** Among what a server can do (`can`): it takes in a session as far as it was said last, and what was said before that in pieces. */
export const TAKES_EARLIER = 'earlier'

/**
 * What the team server can do beyond what the first one that was released (2e34475) did: the names of its blocks that
 * are turned `on`, and of those that whoever runs it has turned `off`, see `server/features.mjs`. A block that is in
 * neither came after that server; one from before it said what is off leaves that empty. null: it is the first one, or an
 * older one, which cannot say.
 * @param {ServerLink} link
 * @returns {Promise<{ on: string[], off: string[], can: string[] } | null>} `can`: what it can do besides, see `CAN` there
 */
export async function featuresOf(link) {
  try {
    const { features, off = [], can = [] } = await link.call('GET', '/api/features')
    return { on: features, off, can }
  } catch (error) {
    if (error.code !== 'no_route') throw error
    return null
  }
}

function deliver(part, onEvent) {
  const field = (name) => part.split('\n').find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2)
  const [type, data] = [field('event'), field('data')]
  if (type && data) onEvent({ type, data: JSON.parse(data) })
}
