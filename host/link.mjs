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

export class ServerError extends Error {
  /** @param {Error & { code?: string }} [cause] */
  constructor(status, code, message, cause) {
    super(message, { cause })
    this.status = status
    this.code = code
  }
}

const noTeamServer = (status, server) => new ServerError(status, 'no_server', `${server} 不是团队会话服务器，请检查地址`)

/** What the server said when it refused; `reason` says more than the code, where a newer server gives one. */
function refusalFrom({ status }, answer, code, server) {
  if (!answer?.code && [404, 405].includes(status)) return noTeamServer(status, server) // a team server always says a code
  return Object.assign(new ServerError(status, answer?.code ?? code, answer?.message ?? `服务器返回 ${status}`), { reason: answer?.reason })
}

const UNCLEAR = ['unreachable', 'no_server', 'error']

/**
 * Whether an error does not come from what the server decided: the connection broke, something in between answered, or
 * the server itself failed, maybe after it had done what it was asked (500, whatever code comes with it).
 */
export function isUnclear({ status, code }) {
  return status === 500 || (UNCLEAR.includes(code) && !(status > 0 && status < 500))
}

/** The server never got to hear of it. */
export const NOT_REACHED = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']

/** Whether the server may have done what this error is about. */
export const mayHaveArrived = (error) => isUnclear(error) && !NOT_REACHED.includes(error.cause?.code)

/** Whether it was refused, as far as that can be told: something that stands in front of the server may refuse as well. */
const isRefusal = ({ status, code }) => status !== 0 && status < 500 && code !== 'no_server'

export class ServerLink {
  #silence

  /** @param {{ server: string, token?: string, silence?: number }} options `silence`: how long nothing may arrive on the event stream */
  constructor({ server, token, silence = SILENCE_LIMIT }) {
    this.server = server.replace(/\/+$/, '')
    this.token = token
    this.#silence = silence
  }

  async call(method, path, body, { timeout = REQUEST_TIMEOUT } = {}) {
    const response = await fetch(this.server + path, {
      method,
      headers: { ...this.#auth(), ...(body !== undefined && { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout)
    }).catch((cause) => {
      throw new ServerError(0, 'unreachable', `连不上服务器 ${this.server}，请检查地址和网络（${cause.cause?.code ?? cause.name}）`, cause.cause)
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
   * Delivers events until `signal` aborts or this login ends.
   * @param {(event: { type: string, data: any }) => void} onEvent also gets `connected` and `disconnected`
   */
  async listen(path, onEvent, signal) {
    for (let failures = 0; !signal.aborted; failures++) {
      try {
        await this.#stream(path, (event) => {
          if (event.type === 'connected') failures = 0
          onEvent(event)
        }, signal)
      } catch (error) {
        if (signal.aborted) return
        onEvent({ type: 'disconnected', data: { message: error.message, code: error.code, reason: error.reason } })
        if (error.code === 'signed_out') return
      }
      await sleep(retryDelay(failures), undefined, { signal }).catch(() => {})
    }
  }

  async #stream(path, onEvent, signal) {
    const quiet = new AbortController()
    let timer = setTimeout(() => quiet.abort(), this.#silence)
    try {
      const response = await fetch(this.server + path, { headers: this.#auth(), signal: AbortSignal.any([signal, quiet.signal]) })
      if (!response.ok) throw refusalFrom(response, await response.json().catch(() => null), 'stream', this.server)
      onEvent({ type: 'connected', data: {} })
      const decoder = new TextDecoder()
      let text = ''
      for await (const chunk of response.body) {
        clearTimeout(timer)
        timer = setTimeout(() => quiet.abort(), this.#silence)
        text += decoder.decode(chunk, { stream: true })
        const parts = text.split('\n\n')
        text = parts.pop()
        for (const part of parts) deliver(part, onEvent)
      }
      throw new ServerError(0, 'closed', '服务器断开了连接')
    } finally {
      clearTimeout(timer)
    }
  }

  /** Who asks, and with which program. */
  #auth() {
    return this.token ? { ...ABOUT_PROGRAM, authorization: `Bearer ${this.token}` } : ABOUT_PROGRAM
  }
}

/**
 * What the team server can do beyond what the first one that was released (2e34475) did: the names of its blocks that
 * are turned `on`, and of those that whoever runs it has turned `off`, see `server/features.mjs`. A block that is in
 * neither came after that server; one from before it said what is off leaves that empty. null: it is the first one, or an
 * older one, which cannot say.
 * @param {ServerLink} link
 * @returns {Promise<{ on: string[], off: string[] } | null>}
 */
export async function featuresOf(link) {
  try {
    const { features, off = [] } = await link.call('GET', '/api/features')
    return { on: features, off }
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
