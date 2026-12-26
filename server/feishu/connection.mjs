/**
 * Feishu's long connection: this server connects out to Feishu, and hears over that what happens to one app. So nobody has
 * to reach this server from outside.
 *
 * It is our own and not Feishu's SDK, for three reasons. The server runs without any package, and the SDK with what it
 * needs is some megabytes, of which this is the part that counts. Node has a WebSocket and `fetch` of its own by now. And
 * the SDK of today waits for ever when a connection hangs while it is opened, and gives up for good when Feishu says that it
 * is busy (written down in Orca's `lark-ws-manager.ts`, which left it for the same reasons).
 *
 * Feishu gives every event to one of the connections that an app has, whichever: so there is one for each app, and nowhere
 * else may the app be connected. What Feishu tells nobody can hear a second time: an event counts as heard once it was
 * answered, within three seconds.
 */
import { CONTROL, DATA, frameIn, frameOf } from './frames.mjs'

const ENDPOINT = '/callback/ws/endpoint'
/** How long to wait for the address and for the connection to open. */
const OPEN_LIMIT = 15_000
/** Feishu says how often it wants to be asked whether it is still there; this is what it says otherwise. It may take so long over the answer. */
const [PING, PONG] = [120_000, 30_000]
const RETRY_DELAYS = [1_000, 2_000, 5_000, 15_000, 60_000]
/** Feishu waits no longer than three seconds for what a press on a card leads to. */
const ANSWER_LIMIT = 2_500
/** The parts of a large event come one by one; what is not whole after so long never will be. */
const [PARTS_KEPT, MOST_PARTS] = [10_000, 1_024]
/** What Feishu says to an app that it does not know, or with another secret. */
const REFUSED = [1000040345, 10003, 10014, 514]

/** Up to two fifths shorter, so that not all apps come back in the same moment. */
const delayAfter = (failures) => RETRY_DELAYS[Math.min(failures, RETRY_DELAYS.length - 1)] * (1 - 0.4 * Math.random())

/**
 * @param {{ address: string, appId: string, secret: string, hear: (type: string, event: object) => unknown, changed: (state: 'online' | 'away' | 'refused', why?: string) => void,
 *   log: (line: string) => void, WebSocket?: typeof globalThis.WebSocket }} options
 *   `hear`: what it gives back, or what its promise comes to, goes to Feishu as the answer to a press on a card; what it throws
 *   means that the event was not heard, and Feishu tells it again. `changed`: `refused` is the end, until there is another secret
 * @returns {{ stop: () => void }}
 */
export function longConnection({ address, appId, secret, hear, changed, log, WebSocket = globalThis.WebSocket }) {
  const over = new AbortController()
  /** The parts of events that are not whole yet, by the event. */
  const parts = new Map()
  let socket = null
  void keepOpen()
  return {
    stop() {
      over.abort()
      socket?.close()
    }
  }

  async function keepOpen() {
    for (let failures = 0; !over.signal.aborted; failures++) {
      try {
        const { url, ping } = await whereTo()
        await listen(url, ping, () => {
          failures = 0
          changed('online')
        })
        changed('away')
      } catch (error) {
        if (over.signal.aborted) return
        if (error.isRefused) return changed('refused', error.message)
        changed('away', error.message)
        log(`飞书长连接（${appId}）：${error.message}`)
      }
      await pause(delayAfter(failures))
    }
  }

  function pause(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms)
      over.signal.addEventListener('abort', () => {
        clearTimeout(timer)
        resolve()
      }, { once: true })
    })
  }

  /** Feishu gives an address that is good for one connection. */
  async function whereTo() {
    const response = await fetch(address + ENDPOINT, {
      method: 'POST', headers: { 'content-type': 'application/json', locale: 'zh' }, body: JSON.stringify({ AppID: appId, AppSecret: secret }),
      signal: AbortSignal.any([over.signal, AbortSignal.timeout(OPEN_LIMIT)])
    }).catch(({ cause, name }) => {
      throw new Error(`连不上飞书（${cause?.code ?? name}）`)
    })
    const said = await response.json().catch(() => null)
    if (REFUSED.includes(said?.code)) throw Object.assign(new Error('飞书不认这个应用的密钥'), { isRefused: true })
    if (!said?.data?.URL) throw new Error(`飞书没有给出连接的地址（${response.status}，${said?.code ?? '没有回话'}）`)
    const every = Number(said.data.ClientConfig?.PingInterval) * 1_000
    return { url: said.data.URL, ping: every > 0 ? every : PING }
  }

  /** Ends when the connection does; with an error, if it never was one. */
  function listen(url, ping, onOpen) {
    const service = Number(new URL(url).searchParams.get('service_id')) || 0
    return new Promise((resolve, reject) => {
      const mine = socket = new WebSocket(url)
      mine.binaryType = 'arraybuffer'
      let isOpen = false
      const timers = {}
      const opening = setTimeout(() => end(new Error('连飞书的时候没有回音')), OPEN_LIMIT)
      const end = (error) => {
        clearTimeout(opening)
        clearInterval(timers.ping)
        clearTimeout(timers.pong)
        parts.clear()
        try {
          mine.close()
        } catch {
          // One that is still being opened cannot be closed everywhere: nobody listens to it any more.
        }
        if (isOpen) resolve()
        else reject(error ?? new Error('飞书断开了连接'))
      }
      const ask = () => {
        mine.send(frameOf({ seq: 0n, log: 0n, service, method: CONTROL, headers: { type: 'ping' } }))
        // From the first question that nobody answered: asked more often than that, it would never be over.
        timers.pong ??= setTimeout(end, PONG)
      }
      mine.addEventListener('open', () => {
        clearTimeout(opening)
        if (over.signal.aborted) return end()
        isOpen = true
        onOpen()
        ask()
        timers.ping = setInterval(ask, ping)
      })
      mine.addEventListener('message', ({ data }) => {
        clearTimeout(timers.pong)
        timers.pong = undefined
        void take(new Uint8Array(data), (frame) => mine.readyState === WebSocket.OPEN && mine.send(frame)).catch((error) => log(`飞书送来的一条没能读懂：${error.message}`))
      })
      mine.addEventListener('error', ({ message }) => !isOpen && end(new Error(`连不上飞书（${message || '没有说原因'}）`)))
      mine.addEventListener('close', () => end())
    })
  }

  async function take(bytes, send) {
    const frame = frameIn(bytes)
    if (frame.method !== DATA || frame.headers.type !== 'event') return
    const whole = wholeOf(frame)
    if (!whole) return
    const since = Date.now()
    const said = { code: 200 }
    try {
      const { type, event } = eventIn(JSON.parse(whole.toString('utf8')))
      const answer = await Promise.race([hear(type, event), new Promise((resolve) => setTimeout(resolve, ANSWER_LIMIT).unref())])
      if (answer) said.data = Buffer.from(JSON.stringify(answer)).toString('base64')
    } catch (error) {
      said.code = 500
      log(`没能处理飞书送来的一件事：${error.stack}`)
    }
    send(frameOf({ ...frame, headers: { ...frame.headers, biz_rt: String(Date.now() - since) }, payload: Buffer.from(JSON.stringify(said)) }))
  }

  /** @returns {Buffer | null} null while parts of the event are missing */
  function wholeOf({ headers, payload = Buffer.alloc(0) }) {
    const [sum, seq] = [Number(headers.sum) || 1, Number(headers.seq) || 0]
    if (sum === 1) return payload
    if (sum > MOST_PARTS || seq < 0 || seq >= sum) throw new Error('它的一部分说不清是哪一部分')
    for (const [id, { at }] of parts) if (Date.now() - at > PARTS_KEPT) parts.delete(id)
    const one = parts.get(headers.message_id) ?? { at: Date.now(), pieces: new Array(sum).fill(null) }
    parts.set(headers.message_id, one)
    one.pieces[seq] = payload
    if (one.pieces.includes(null)) return null
    parts.delete(headers.message_id)
    return Buffer.concat(one.pieces)
  }
}

/** Feishu has an older and a newer way to write an event down. @returns {{ type: string, event: object }} `event` has its number in it, as `event_id` */
function eventIn(said) {
  if (!said.schema) return { type: String(said.event?.type ?? ''), event: { ...said.event, event_id: said.uuid } }
  const { event_type: type, event_id, create_time, tenant_key } = said.header ?? {}
  return { type: String(type ?? ''), event: { event_id, create_time, tenant_key, ...said.event } }
}
