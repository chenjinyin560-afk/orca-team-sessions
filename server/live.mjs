/** Open connections: event streams to people and their computers, and calls that wait for an answer. */
import { randomUUID } from 'node:crypto'
import { now } from './clock.mjs'
import { Refusal } from './http.mjs'

/**
 * How often everyone who listens is asked whether they are still there, and how long they have to say so: writing
 * to a computer that sleeps or lost its network goes well for a quarter of an hour. How long a call may take, and for
 * how long after that it still counts that the computer did it. `return`: for how long after this server has started
 * somebody who was not here yet may only not have come back to it.
 */
const TIMES = { ping: 20_000, pong: 25_000, call: 50_000, late: 10 * 60_000, return: 10 * 60_000 }
/** Why one is not connected, for whoever would wait for them: the server has only just started, and they have not been here since. */
const STARTED = 'started'
/**
 * Answers that end the asking: it was done, or may have been. `unsure`: the computer itself cannot tell; `lost`: it did it, and that came to nothing, which it alone can look into;
 * `held`, `look_again`, `agent_off`: it may not be done now, whoever is asked;
 * `not_ready`: opened, but it takes no messages yet; `not_shared` and `not_started`: nobody waits for it any more.
 */
const DONE = ['timeout', 'unsure', 'lost', 'not_ready', 'not_shared', 'not_started', 'held', 'look_again', 'agent_off']
/** For the last words on a connection to get out. */
const CLOSE_LIMIT = 2_000

export class Live {
  /** channel (`user:<id>` or `host:<id>`) -> open responses */
  #streams = new Map()
  /** Every channel that was open since this server started. */
  #came = new Set()
  #began = now()
  /** Those of programs that claim what they are asked for with `mayStart` before they do it. */
  #claiming = new WeakSet()
  #calls = new Map()
  /** Calls that nobody waits for any more, though the computer may still do what they asked. */
  #late = new Map()
  #stopped = false
  #times

  /** @param {Partial<typeof TIMES>} times */
  constructor(times = {}) {
    this.#times = { ...TIMES, ...times }
  }

  /**
   * One who listens stays connected for as long as they answer, even if only to say that they do not know what a ping is.
   * @returns {() => void} closes this one alone, as `close` does all on its channel
   */
  open(channel, response, onClose = () => {}, { claims = false } = {}) {
    if (claims) this.#claiming.add(response)
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    response.write(': hello\n\n')
    const pinging = setInterval(() => {
      this.#ask(channel, response, 'ping', {}, this.#times.pong).catch(({ code }) => {
        if (code === 'timeout') response.socket?.resetAndDestroy() // what they have not got yet, they should not get later
      })
    }, this.#times.ping)
    const streams = this.#streams.get(channel) ?? new Set()
    this.#streams.set(channel, streams.add(response))
    this.#came.add(channel)
    response.on('close', () => {
      clearInterval(pinging)
      streams.delete(response)
      if (streams.size === 0 && this.#streams.get(channel) === streams) this.#streams.delete(channel)
      for (const [callId, call] of this.#calls) {
        if (call.response === response) this.#giveUp(callId, '那台电脑断开了', '不确定这一步做完没有')
      }
      if (!this.#stopped) onClose()
    })
    return () => end(response)
  }

  /** Closes all that are open on a channel. */
  close(channel) {
    for (const response of this.#streams.get(channel) ?? []) end(response)
  }

  isOpen(channel) {
    return this.#streams.has(channel)
  }

  /** Not open, though it may be so within moments: whoever was connected before this server was started comes back one after the other. */
  mayReturn(channel) {
    return !this.#came.has(channel) && now() - this.#began < this.#times.return
  }

  /** Fails with `error` where it is not open; that says then as well whether it may return. */
  requireOpen(channel, error) {
    if (!this.isOpen(channel)) throw this.mayReturn(channel) ? Object.assign(error, { reason: STARTED }) : error
  }

  send(channel, type, data) {
    for (const response of this.#streams.get(channel) ?? []) write(response, event(type, data))
  }

  /** To every open channel whose name starts with `prefix`. */
  sendAll(prefix, type, data) {
    for (const channel of this.#streams.keys()) if (channel.startsWith(prefix)) this.send(channel, type, data)
  }

  /**
   * Asks those who listen on `channel` to do something: one after the other, until one of them can.
   * The newest goes first, as an old connection may be dead without anyone knowing; one that did
   * it, or may have done it without saying so, is the last to be asked.
   * @param {{ timeout?: number, mayStart?: (said?: object) => void, words?: { notStarted: string, unsure: string }, onLate?: () => void }} how
   *   `mayStart` throws if it should not be done any more; it is asked at the last moment, when the computer claims
   *   the call. Then `not_started` means that it was not done and will not be; `words` say so, and that nobody knows. With
   *   `isUnheard` that is only because the computer was gone before it claimed it, or did not in time: later it may.
   *   `onLate` is called when the computer says that it did it after this failed for want of an answer.
   * @throws `offline` where nobody listens, with the reason `started` where they may return
   */
  async call(channel, method, params, { timeout = this.#times.call, ...how } = {}) {
    let failure = Object.assign(new Error('那台电脑现在没有连上'), { status: 503, code: 'offline', ...(this.mayReturn(channel) && { reason: STARTED }) })
    for (const response of [...(this.#streams.get(channel) ?? [])].reverse()) {
      if (!this.#streams.get(channel)?.has(response)) continue // gone while another was asked
      try {
        return await this.#ask(channel, response, method, params, timeout, how)
      } catch (error) {
        failure = error
        if (DONE.includes(error.code)) break
      }
    }
    throw failure
  }

  #ask(channel, response, method, params, timeout, { mayStart, words, onLate } = {}) {
    const callId = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.#giveUp(callId, '那台电脑没有及时回应'), timeout)
      this.#calls.set(callId, { channel, response, method, params, mayStart, words, onLate, isClaimed: false, resolve, reject, timer })
      write(response, event('call', { callId, method, params }))
    })
  }

  /**
   * The computer is about to do it. From now on nobody can say that it was not done, unless the computer does.
   * @param {object} [said] what it says of that with which it is about to do something, for `mayStart`. `again`: it has begun, and
   *   asks once more before what cannot be undone. If it may not be done any more, it says itself how far it had come
   */
  claim(callId, said) {
    const call = this.#calls.get(callId)
    if (!call?.mayStart) throw new Refusal(409, 'not_waited', '已经不等这一步了')
    try {
      call.mayStart(said)
    } catch (error) {
      if (!(said?.again && call.isClaimed)) this.answer(callId, { error })
      throw error
    }
    call.isClaimed = true
    call.timer.refresh()
  }

  #giveUp(callId, why, unsure = '') {
    const call = this.#calls.get(callId)
    const { response, mayStart, isClaimed, words, onLate } = call
    const isSure = mayStart && !isClaimed && this.#claiming.has(response)
    const rest = isSure ? words?.notStarted : words?.unsure ?? unsure
    this.answer(callId, { error: { code: isSure ? 'not_started' : 'timeout', message: rest ? `${why}，${rest}` : why, isUnheard: Boolean(isSure) } })
    if (!onLate) return
    this.#late.set(callId, call)
    setTimeout(() => this.#late.delete(callId), this.#times.late).unref()
  }

  /** @returns {{ channel: string, method: string, params: object } | undefined} what is still waited for, or would still count, and who was asked */
  asked(callId) {
    return this.#calls.get(callId) ?? this.#late.get(callId)
  }

  /** Stops waiting for these. */
  end(matches, error) {
    for (const [callId, call] of this.#calls) if (matches(call)) this.answer(callId, { error })
  }

  /** @returns {object[]} the params with which `channel` is being asked for `method` right now */
  asking(channel, method) {
    return [...this.#calls.values()].filter((call) => call.channel === channel && call.method === method).map(({ params }) => params)
  }

  /** @returns {object | undefined} the one of these that is like this */
  askedFor(channel, method, matches) {
    return this.asking(channel, method).find(matches)
  }

  answer(callId, { value, error }) {
    const call = this.#calls.get(callId)
    if (!call) return this.#answerLate(callId, error)
    this.#calls.delete(callId)
    clearTimeout(call.timer)
    if (error) call.reject(Object.assign(new Error(error.message), { status: 422, code: error.code, ...(error.isUnheard === true && { isUnheard: true }) }))
    else call.resolve(value)
  }

  #answerLate(callId, error) {
    const call = this.#late.get(callId)
    if (this.#late.delete(callId) && !error) call.onLate()
  }

  /** Nobody who disconnects from now on is news. */
  stop() {
    this.#stopped = true
    for (const call of this.#calls.values()) clearTimeout(call.timer)
  }
}

const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`

/** What was sent before this still arrives; whoever does not take it is cut off. */
function end(response) {
  response.end()
  setTimeout(() => response.destroy(), CLOSE_LIMIT).unref()
}

/** One that is being closed takes no more, and writing to it would be an error that nobody catches. */
function write(response, text) {
  if (!response.writableEnded) response.write(text)
}
