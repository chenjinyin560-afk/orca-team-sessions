/**
 * Opens for somebody what an agent serves on the computer of a session (`http://localhost:3000`): one connection of their browser goes to
 * the program on that computer, which connects to the port there, and what either says is passed on to the other. Nothing of it is
 * kept: whoever sends waits until the other side has taken it.
 *
 * Whoever may write into the session can have it, and only to a port that the conversation speaks of (host/side-acts/ports.mjs); the
 * computer looks once more by itself. As soon as either is not so any more, or the computer is gone, it is cut.
 *
 * Both sides are plain requests, as everything else that goes to this server: what stands in front of it need not know anything new.
 * Each has a name for its end that nobody else knows. What comes for it is one answer that goes on, of pieces that say how long they are.
 */
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { ENDS, framed, STILL_THERE } from '../../host/side-acts/pipe.mjs'
import { HOSTS, isPort, portsIn } from '../../host/side-acts/ports.mjs'
import { Refusal } from '../http.mjs'
import { isOld, oldProgram } from './old-program.mjs'

const MB = 1024 * 1024
/** Tests have their own. */
export const LIMITS = {
  /** So many connections one person can have at once, and so many everybody together. A browser has six to one address, and some that stay open. */
  ofPerson: 48, ofAll: 256,
  /** So much goes to and from one person within an hour. */
  bytes: 1024 * MB, hour: 60 * 60_000,
  /** So long a computer has to say whether something is there, and either side to come. */
  connect: 15_000, comes: 15_000,
  /** So long whoever gets something may take no more. */
  stuck: 60_000,
  /** So often it is looked whether each may still go on, and it is said that the line is there. */
  look: 2_000, beat: 20_000,
  /** So long a port counts as spoken of without another look into the conversation. */
  known: 30_000
}
/** One piece as it comes in a request, in the letters of base64. */
export const MOST = 512 * 1024

/** @param {Pick<import('../blocks.mjs').Needs, 'store' | 'live' | 'access' | 'features' | 'isOn'>} needs */
export function createPreviews({ store, live, access, features, isOn }) {
  /** @type {Set<Preview>} */
  const open = new Set()
  /** The name of an end -> which it is. @type {Map<string, { preview: Preview, side: 'here' | 'there' }>} */
  const ends = new Map()
  /** Person -> what went to and from them, and since when that is counted. */
  const sent = new Map()
  /** Session and port -> until when it is known that it is spoken of. */
  const spokenOf = new Map()
  const { all } = store.tables('')
  let timer = null
  return { begin, takes, gives, recheck, stop: () => { for (const one of open) cut(one) } }

  /**
   * @typedef {object} Preview
   * @property {{ id: string, token: string }} user @property {{ id: string, hostId: string, sourceId: string }} session as it was when this began
   * @property {{ here: End, there: End }} sides `here`: whoever opened it; `there`: the computer of the session
   * @property {number} at
   * @typedef {{ key: string, response: import('node:http').ServerResponse | null, came: Promise<unknown>, comes: (is: boolean) => void }} End
   */

  /** @returns {Promise<{ key: string }>} the name of this person's end */
  async function begin(user, sessionId, { port }) {
    const session = access.allowed(user, sessionId, 'edit')
    features.requireTaken(session.sourceId, '现在打不开它给的预览')
    if (!isPort(port)) throw new Refusal(400, 'bad_input', '端口不对')
    if (!isSpokenOf(session.id, port)) throw new Refusal(403, 'not_said', `这个会话的对话里没有出现过 localhost:${port}，只能打开它自己给出的地址`)
    requireRoom(user)
    live.requireOpen(`host:${session.hostId}`, new Refusal(409, 'offline', `${session.owner} 的电脑没连上，打不开`))
    const preview = { user, session, sides: { here: endOf(), there: endOf() }, at: Date.now() }
    open.add(preview)
    for (const side of /** @type {const} */ (['here', 'there'])) ends.set(preview.sides[side].key, { preview, side })
    looks()
    try {
      await live.call(`host:${session.hostId}`, 'side-acts.connect', { key: preview.sides.there.key, sessionId: session.sourceId, port }, { timeout: LIMITS.connect })
    } catch (error) {
      cut(preview)
      throw isOld(error) ? oldProgram(session.owner) : error.code === 'offline' ? new Refusal(409, 'offline', `${session.owner} 的电脑没连上，打不开`) : error
    }
    if (!mayGoOn(preview)) {
      cut(preview)
      throw new Refusal(403, 'forbidden', '你现在不能往这个会话里发话了，它的预览也打不开')
    }
    return { key: preview.sides.here.key }
  }

  function endOf() {
    const { promise, resolve } = Promise.withResolvers()
    return { key: randomUUID(), response: null, came: promise, comes: resolve }
  }

  function requireRoom({ id }) {
    const mine = [...open].filter(({ user }) => user.id === id).length
    if (mine >= LIMITS.ofPerson || open.size >= LIMITS.ofAll) throw new Refusal(429, 'too_many', '同时打开的预览连接太多了，关掉几个页面再试')
    if ((countOf(id)?.bytes ?? 0) >= LIMITS.bytes) throw new Refusal(429, 'too_much', '这一小时里看预览传的东西太多了，过一会儿再试')
  }

  function countOf(userId) {
    const known = sent.get(userId)
    if (known && Date.now() - known.since < LIMITS.hour) return known
    sent.delete(userId)
    return null
  }

  function counts({ user }, bytes) {
    const count = countOf(user.id) ?? { bytes: 0, since: Date.now() }
    count.bytes += bytes
    sent.set(user.id, count)
    return count.bytes <= LIMITS.bytes
  }

  /** As it is stored here. A conversation is long, and a browser connects again and again: that it is so holds for a while. */
  function isSpokenOf(sessionId, port) {
    const key = `${sessionId} ${port}`
    if (spokenOf.get(key) > Date.now()) return true
    const marks = [80, 443].includes(port) ? HOSTS : HOSTS.map((host) => `${host}:${port}`)
    const found = all('SELECT json FROM items WHERE session_id = ? AND (instr(json, ?) > 0 OR instr(json, ?) > 0) ORDER BY seq DESC LIMIT 500', sessionId, ...marks)
    if (!found.some(({ json }) => portsIn(JSON.parse(json)).includes(port))) return false
    for (const [one, until] of spokenOf) if (until <= Date.now()) spokenOf.delete(one)
    spokenOf.set(key, Date.now() + LIMITS.known)
    return true
  }

  // ----- passing on -----

  /** Whose end this is. Its name is known to that side alone, and is good for nobody else all the same. */
  function endFor(user, key) {
    const { preview, side } = ends.get(key) ?? {}
    const isTheirs = side === 'here' ? preview.user.id === user.id : side === 'there' && store.ownerOfHost(preview.session.hostId) === user.id && (user.kind === 'app' || user.hostId === preview.session.hostId)
    if (!isTheirs) throw new Refusal(404, 'not_found', '这条连接已经断了')
    return { preview, mine: preview.sides[side], other: preview.sides[side === 'here' ? 'there' : 'here'] }
  }

  /** What the other side says goes out here, until it is over. */
  function takes(user, key, response) {
    const { preview, mine } = endFor(user, key)
    if (mine.response) throw new Refusal(409, 'taken', '这条连接已经有人接着了')
    mine.response = response
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    response.write(STILL_THERE) // so that the head goes out
    const beat = setInterval(() => response.write(STILL_THERE), LIMITS.beat)
    response.on('error', () => {})
    response.on('close', () => {
      clearInterval(beat)
      cut(preview)
    })
    mine.comes(true)
  }

  /** Says something to the other side. This is answered once that has gone on its way: so nobody sends faster than the other side takes it. */
  async function gives(user, key, { data = '', isLast = false }) {
    const { preview, other } = endFor(user, key)
    const bytes = Buffer.from(String(data), 'base64')
    if (!counts(preview, bytes.length)) {
      cut(preview)
      throw new Refusal(429, 'too_much', '这一小时里看预览传的东西太多了，过一会儿再试')
    }
    await other.came
    const { response } = other
    if (!open.has(preview) || !response || response.writableEnded) throw new Refusal(404, 'not_found', '这条连接已经断了')
    const isFree = bytes.length === 0 || response.write(framed(bytes))
    if (isLast) response.write(ENDS)
    if (isFree) return {}
    await once(response, 'drain', { signal: AbortSignal.any([AbortSignal.timeout(LIMITS.stuck), closed(response)]) }).catch(() => cut(preview))
    return {}
  }

  // ----- until it may not go on -----

  function cut(preview) {
    if (!open.delete(preview)) return
    for (const { key, response, comes } of Object.values(preview.sides)) {
      ends.delete(key)
      comes(false)
      response?.end()
    }
    if (open.size > 0) return
    clearInterval(timer)
    timer = null
  }

  /** By what is so now: its owner can have taken it back, or let them only read, they can have left or signed out, and its computer can be gone. */
  function mayGoOn({ user, session: { id, hostId, sourceId } }) {
    try {
      access.requireStillIn(user)
      const now = access.allowed(user, id, 'edit')
      return isOn() && live.isOpen(`host:${hostId}`) && now.hostId === hostId && now.sourceId === sourceId
    } catch {
      return false
    }
  }

  function recheck() {
    for (const preview of open) {
      const isLate = Date.now() - preview.at > LIMITS.connect + LIMITS.comes && Object.values(preview.sides).some(({ response }) => !response)
      if (isLate || !mayGoOn(preview)) cut(preview)
    }
  }

  /** What is told at once (`shared`, `left` …) cuts it at once. This is for the rest, like a computer that fell asleep. */
  function looks() {
    timer ??= setInterval(recheck, LIMITS.look).unref()
  }
}

function closed(response) {
  const gone = new AbortController()
  response.once('close', () => gone.abort())
  return gone.signal
}
