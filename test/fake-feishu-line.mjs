/**
 * The long connection of the made-up Feishu: over it an app hears what happens, and says that it did. The WebSocket and the
 * frames are written once more here, and not taken from the server, so that a mistake in the server's own is seen.
 */
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

/** Feishu waits for so long until a press is answered. An event that nobody took it tells four times more, after so long each time; here that goes faster. */
const [PATIENCE, RETOLD, FASTER] = [3_000, [15_000, 5 * 60_000, 60 * 60_000, 6 * 60 * 60_000], 50]

/** @param {{ clock: () => number, company: string }} world */
export function createLine({ clock, company }) {
  return { opened, tell, cut }

  /** An app connects. */
  function opened(one, request, socket) {
    socket.on('error', () => {})
    const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'))
    one.sockets.push(socket)
    socket.on('close', () => {
      one.sockets = one.sockets.filter((other) => other !== socket)
    })
    let rest = Buffer.alloc(0)
    socket.on('data', (piece) => {
      rest = Buffer.concat([rest, piece])
      for (let found = pieceIn(rest); found; found = pieceIn(rest)) {
        rest = rest.subarray(found.length)
        if (found.kind === CLOSES) return void socket.end(pieceOf(CLOSES, found.words))
        if (found.kind === ASKS_THERE) socket.write(pieceOf(IS_THERE, found.words))
        if (found.kind === BYTES) heard(one, socket, frameIn(found.words))
      }
    })
    for (const go of one.waiting.splice(0)) go()
  }

  function heard(one, socket, { method, headers, payload }) {
    if (method === 0) {
      if (headers.type === 'ping') socket.write(pieceOf(BYTES, frameOf({ method: 0, headers: { type: 'pong' }, payload: Buffer.from('{"PingInterval":120}') })))
      return
    }
    one.answers.get(headers.message_id)?.(JSON.parse(payload.toString('utf8')))
  }

  /** The connections of an app break; it can come back at once. */
  function cut(one) {
    for (const socket of one.sockets.splice(0)) socket.destroy()
  }

  /**
   * Tells an app of something: over one of its connections, once more as long as nobody has taken it, and over the next one
   * when there is none. A press is told once, and nobody waits for longer than three seconds.
   * @returns {Promise<any>} what the app said to it
   */
  async function tell(one, type, event, { isPress = false } = {}) {
    const name = randomUUID()
    const done = new Promise((resolve) => one.answers.set(name, (said) => said.code === 200 && resolve(said)))
    const whole = { schema: '2.0', header: { event_id: randomUUID(), event_type: type, create_time: String(clock()), token: '', app_id: one.id, tenant_key: company }, event }
    const bytes = pieceOf(BYTES, frameOf({ method: 1, headers: { type: 'event', message_id: name, sum: '1', seq: '0', trace_id: name }, payload: Buffer.from(JSON.stringify(whole)) }))
    for (let times = 0; !one.isGone && times <= RETOLD.length;) {
      const socket = one.sockets.at(-1)
      if (!socket && isPress) throw new Error('Feishu says 200340: nobody hears it')
      if (!socket) {
        await new Promise((resolve) => one.waiting.push(resolve))
        continue
      }
      socket.write(bytes)
      const said = await Promise.race([done, sleep(isPress ? PATIENCE : (RETOLD[times++] ?? PATIENCE) / FASTER, null)])
      if (said) return said.data ? JSON.parse(Buffer.from(said.data, 'base64').toString('utf8')) : undefined
      if (isPress) throw new Error('Feishu says 200341: nobody answered in time')
    }
    return undefined
  }
}

// ----- a WebSocket, as far as one end needs it (RFC 6455) -----

const [GOES_ON, BYTES, CLOSES, ASKS_THERE, IS_THERE] = [0, 2, 8, 9, 10]

function pieceOf(kind, words = Buffer.alloc(0)) {
  const long = words.length > 65_535 ? Buffer.alloc(8) : words.length > 125 ? Buffer.alloc(2) : Buffer.alloc(0)
  if (long.length === 8) long.writeBigUInt64BE(BigInt(words.length))
  if (long.length === 2) long.writeUInt16BE(words.length)
  return Buffer.concat([Buffer.from([0x80 | kind, long.length === 8 ? 127 : long.length === 2 ? 126 : words.length]), long, words])
}

/** The first whole piece in these bytes; null while some of it is missing. A client masks what it sends, and what the bots answer is always one piece. */
function pieceIn(bytes) {
  if (bytes.length < 2) return null
  const kind = bytes[0] & 0x0f
  if (!(bytes[0] & 0x80) || kind === GOES_ON) throw new Error('This stand-in takes a message only in one piece')
  const short = bytes[1] & 0x7f
  const more = short === 127 ? 8 : short === 126 ? 2 : 0
  const from = 2 + more + 4
  if (bytes.length < from) return null
  const size = more === 8 ? Number(bytes.readBigUInt64BE(2)) : more === 2 ? bytes.readUInt16BE(2) : short
  if (bytes.length < from + size) return null
  const said = Buffer.from(bytes.subarray(from, from + size))
  for (let nth = 0; nth < size; nth++) said[nth] ^= bytes[from - 4 + nth % 4]
  return { kind, length: from + size, words: said }
}

// ----- a frame (protocol buffers) -----

/** Which number stands for what, as in Feishu's own SDK. */
const FRAME = { seq: 1, log: 2, service: 3, method: 4, header: 5, payload: 8 }

function number(value) {
  const bytes = []
  let rest = value
  while (rest >= 128) {
    bytes.push(rest % 128 + 128)
    rest = Math.floor(rest / 128)
  }
  return Buffer.from([...bytes, rest])
}
const words = (field, value) => Buffer.concat([number(field * 8 + 2), number(Buffer.byteLength(value)), Buffer.from(value)])

function frameOf({ method, headers, payload }) {
  const numbers = [[FRAME.seq, 7], [FRAME.log, 9], [FRAME.service, 1], [FRAME.method, method]].flatMap(([field, value]) => [number(field * 8), number(value)])
  return Buffer.concat([...numbers, ...Object.entries(headers).map(([key, value]) => words(FRAME.header, Buffer.concat([words(1, key), words(2, value)]))), words(FRAME.payload, payload)])
}

function frameIn(bytes) {
  const frame = { method: 0, headers: {}, payload: Buffer.alloc(0) }
  for (const [field, value] of fieldsIn(bytes)) {
    if (field === FRAME.method) frame.method = value
    if (field === FRAME.payload) frame.payload = value
    if (field === FRAME.header) {
      const { 1: key, 2: said } = Object.fromEntries(fieldsIn(value))
      frame.headers[key.toString()] = said.toString()
    }
  }
  return frame
}

/** @returns {[field: number, value: any][]} */
function fieldsIn(bytes) {
  const found = []
  let at = 0
  const read = () => {
    let [value, times] = [0, 1]
    for (;;) {
      const byte = bytes[at++]
      value += (byte % 128) * times
      if (byte < 128) return value
      times *= 128
    }
  }
  while (at < bytes.length) {
    const tag = read()
    const [field, way] = [Math.floor(tag / 8), tag % 8]
    if (way === 0) found.push([field, read()])
    else if (way === 2) {
      const size = read()
      found.push([field, bytes.subarray(at, at + size)])
      at += size
    } else throw new Error(`The server wrote a field of a kind that Feishu does not know: ${way}`)
  }
  return found
}
