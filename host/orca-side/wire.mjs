/**
 * The connection between an Orca and a “remote Orca”: WebSocket frames, and in them Orca's own encryption. Only what Node has
 * by itself is used, as on a colleague's computer there is nothing else.
 *
 * The format is Orca's (https://github.com/stablyai/orca, MIT, at 302b45e6; its licence is in ORCA-LICENSE here): see
 * src/shared/remote-runtime/e2ee/ in its source (mobile-e2ee-v2-contract, mobile-e2ee-v2-framing, paired-e2ee-client-handshake),
 * and src/main/runtime/rpc/mobile/e2ee/e2ee-channel.ts for this side of it. Orca takes X25519 and XSalsa20-Poly1305 from tweetnacl.
 * Here X25519, AES-GCM, SHA-256 and HKDF come from node:crypto, and XSalsa20-Poly1305, which Node does not have, is written out:
 * an Orca uses it until the other side has said once that it can AES.
 */
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'

/** So much may one message of an Orca have, and so much one of whoever has not said yet who they are; they may take so long to say it. */
const [MOST, FIRST, HANDSHAKE] = [16 * 1024 * 1024, 64 * 1024, 10_000]

// ----- XSalsa20-Poly1305, “secretbox” of NaCl -----

const SIGMA = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]
const words = (bytes) => Array.from({ length: bytes.length / 4 }, (_, n) => bytes.readUInt32LE(n * 4))

/** The 20 rounds of Salsa20 on 16 words. */
function rounds(start) {
  const x = Int32Array.from(start)
  const mix = (to, a, b, by) => { const sum = (x[a] + x[b]) | 0; x[to] ^= (sum << by) | (sum >>> (32 - by)) }
  const quarter = (a, b, c, d) => { mix(b, a, d, 7); mix(c, b, a, 9); mix(d, c, b, 13); mix(a, d, c, 18) }
  for (let n = 0; n < 10; n++) {
    quarter(0, 4, 8, 12); quarter(5, 9, 13, 1); quarter(10, 14, 2, 6); quarter(15, 3, 7, 11)
    quarter(0, 1, 2, 3); quarter(5, 6, 7, 4); quarter(10, 11, 8, 9); quarter(15, 12, 13, 14)
  }
  return x
}
const stateOf = (k, n) => [SIGMA[0], ...k.slice(0, 4), SIGMA[1], ...n, SIGMA[2], ...k.slice(4), SIGMA[3]]

function hsalsa20(key, input) {
  const x = rounds(stateOf(words(key), words(input)))
  const out = Buffer.alloc(32)
  ;[0, 5, 10, 15, 6, 7, 8, 9].forEach((at, n) => out.writeInt32LE(x[at], n * 4))
  return out
}

/** The stream for a 24 byte nonce, XORed over `bytes`. */
function xsalsa20(key, nonce, bytes) {
  const [k, n] = [words(hsalsa20(key, nonce.subarray(0, 16))), words(nonce.subarray(16, 24))]
  const out = Buffer.from(bytes)
  const block = Buffer.alloc(64)
  for (let at = 0, count = 0; at < out.length; at += 64, count++) {
    const start = stateOf(k, [...n, count >>> 0, 0])
    const x = rounds(start)
    for (let w = 0; w < 16; w++) block.writeInt32LE((x[w] + (start[w] | 0)) | 0, w * 4)
    for (let i = 0; i < 64 && at + i < out.length; i++) out[at + i] ^= block[i]
  }
  return out
}

const littleEndian = (bytes) => BigInt(`0x${Buffer.from(bytes).reverse().toString('hex') || '0'}`)
function poly1305(key, message) {
  const [p, r, s] = [(1n << 130n) - 5n, littleEndian(key.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn, littleEndian(key.subarray(16, 32))]
  let sum = 0n
  for (let at = 0; at < message.length; at += 16) {
    const part = message.subarray(at, at + 16)
    sum = ((sum + littleEndian(part) + (1n << BigInt(8 * part.length))) * r) % p
  }
  const tag = Buffer.from(((sum + s) & ((1n << 128n) - 1n)).toString(16).padStart(32, '0'), 'hex')
  return tag.reverse()
}

export function sealBox(message, nonce, key) {
  const all = xsalsa20(key, nonce, Buffer.concat([Buffer.alloc(32), message]))
  return Buffer.concat([poly1305(all.subarray(0, 32), all.subarray(32)), all.subarray(32)])
}
export function openBox(box, nonce, key) {
  if (box.length < 16) return null
  const [tag, sealed] = [box.subarray(0, 16), box.subarray(16)]
  const all = xsalsa20(key, nonce, Buffer.concat([Buffer.alloc(32), sealed]))
  return timingSafeEqual(tag, poly1305(all.subarray(0, 32), sealed)) ? all.subarray(32) : null
}

// ----- keys -----

const [PUBLIC, PRIVATE] = [Buffer.from('302a300506032b656e032100', 'hex'), Buffer.from('302e020100300506032b656e04220420', 'hex')]
const publicKey = (raw) => createPublicKey({ key: Buffer.concat([PUBLIC, raw]), format: 'der', type: 'spki' })
const privateKey = (raw) => createPrivateKey({ key: Buffer.concat([PRIVATE, raw]), format: 'der', type: 'pkcs8' })
/** @returns {{ publicKey: Buffer, secretKey: Buffer }} */
export function newKeys() {
  const pair = generateKeyPairSync('x25519')
  return { publicKey: pair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32), secretKey: pair.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32) }
}
/** What NaCl calls box.before. */
export const sharedKey = (secret, theirs) => hsalsa20(diffieHellman({ privateKey: privateKey(secret), publicKey: publicKey(theirs) }), Buffer.alloc(16))

/** What `orca environment add --pairing-code` takes. */
export const pairingCode = (offer) => `orca://pair?code=${Buffer.from(JSON.stringify({ v: 2, scope: 'runtime', ...offer })).toString('base64url')}`

/** What a login looks like: this program's own ones, and those that an Orca makes for itself. Nothing else is one, and least of all no words at all. */
export const isToken = (one) => typeof one === 'string' && /^[0-9a-f]{48,128}$/.test(one)

// ----- one connection, encrypted -----

const uint32 = (value) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes }
const listOf = (texts) => Buffer.concat([uint32(texts.length), ...texts.flatMap((text) => [uint32(Buffer.byteLength(text)), Buffer.from(text)])])
const sha256 = (bytes) => createHash('sha256').update(bytes).digest()

function transcriptOf(hello, ready) {
  const context = (prefix, { protocol, initiator, responder, transport, relayHostId = '' }) => [['protocol', protocol], ['initiator', initiator], ['responder', responder], ['transport', transport], ['relay-host-id', relayHostId]].map(([name, value]) => [`${prefix}.context.${name}`, Buffer.from(value)])
  const [from, to] = ['mobile-to-desktop', 'desktop-to-mobile']
  const [asks, picks] = [hello.capabilities, ready.selection]
  const fields = [
    ['domain', Buffer.from('orca-mobile-e2ee/v2/transcript')],
    [`${from}.type`, Buffer.from(hello.type)], [`${from}.version`, uint32(hello.v)],
    [`${from}.client-public-key`, Buffer.from(hello.clientPublicKeyB64, 'base64')], [`${from}.client-nonce`, Buffer.from(hello.clientNonceB64, 'base64')],
    [`${from}.capabilities.framing`, Buffer.concat([uint32(asks.framing.length), ...asks.framing.map(uint32)])], [`${from}.capabilities.payload-kinds`, listOf(asks.payloadKinds)],
    ...(asks.ciphers ? [[`${from}.capabilities.ciphers`, listOf(asks.ciphers)]] : []), ...context(from, hello.context),
    [`${to}.type`, Buffer.from(ready.type)], [`${to}.version`, uint32(ready.v)],
    [`${to}.desktop-public-key`, Buffer.from(ready.desktopPublicKeyB64, 'base64')], [`${to}.client-nonce-echo`, Buffer.from(ready.clientNonceB64, 'base64')], [`${to}.desktop-nonce`, Buffer.from(ready.desktopNonceB64, 'base64')],
    [`${to}.selection.framing`, uint32(picks.framing)], [`${to}.selection.payload-kinds`, listOf(picks.payloadKinds)],
    ...(picks.cipher ? [[`${to}.selection.cipher`, Buffer.from(picks.cipher)]] : []), ...context(to, ready.context)
  ]
  return Buffer.concat(fields.flatMap(([name, value]) => [uint32(name.length), Buffer.from(name), uint32(value.length), value]))
}

/** Both directions of one connection, where every frame has its number; `isHost`: this side is the remote Orca. */
export class Sealed {
  constructor({ hello, ready, secret, theirs, isHost }) {
    const [transcript, clientNonce, hostNonce] = [transcriptOf(hello, ready), Buffer.from(hello.clientNonceB64, 'base64'), Buffer.from(ready.desktopNonceB64, 'base64')]
    const hash = sha256(transcript)
    const all = Buffer.from(hkdfSync('sha256', sharedKey(secret, theirs), sha256(Buffer.concat([Buffer.from('orca-mobile-e2ee/v2/salt\0'), clientNonce, hostNonce])), Buffer.concat([Buffer.from('orca-mobile-e2ee/v2/session\0'), hash]), 96))
    this.hash = hash.toString('base64')
    this.id = all.subarray(64)
    this.isAes = ready.selection.cipher === 'aes-256-gcm'
    const [up, down] = [{ key: all.subarray(0, 32), direction: 0, count: 0n }, { key: all.subarray(32, 64), direction: 1, count: 0n }]
    ;[this.inward, this.outward] = isHost ? [up, down] : [down, up]
  }
  #header({ direction, count }, kind) {
    const header = Buffer.alloc(42)
    this.id.copy(header); header[32] = direction; header[33] = kind; header.writeBigUInt64BE(count, 34)
    return header
  }
  #nonce({ direction, count }, kind) {
    if (this.isAes) { const iv = Buffer.from([this.id[0], this.id[1], 2, (direction << 1) | kind, 0, 0, 0, 0, 0, 0, 0, 0]); iv.writeBigUInt64BE(count, 4); return iv }
    const nonce = Buffer.alloc(24)
    this.id.copy(nonce, 0, 0, 12); nonce[12] = 2; nonce[13] = direction; nonce[14] = kind; nonce.writeBigUInt64BE(count, 16)
    return nonce
  }
  seal(bytes, kind) {
    const [way, header, nonce] = [this.outward, this.#header(this.outward, kind), this.#nonce(this.outward, kind)]
    way.count++
    if (!this.isAes) return Buffer.concat([nonce, sealBox(Buffer.concat([header, bytes]), nonce, way.key)])
    const cipher = createCipheriv('aes-256-gcm', way.key, nonce).setAAD(header)
    const sealed = Buffer.concat([cipher.update(bytes), cipher.final()])
    return Buffer.concat([nonce, cipher.getAuthTag(), sealed])
  }
  open(frame, kind) {
    const [way, header, nonce] = [this.inward, this.#header(this.inward, kind), this.#nonce(this.inward, kind)]
    if (!frame.subarray(0, nonce.length).equals(nonce)) return null
    let bytes = null
    if (this.isAes) {
      try {
        const cipher = createDecipheriv('aes-256-gcm', way.key, nonce).setAAD(header).setAuthTag(frame.subarray(12, 28))
        bytes = Buffer.concat([cipher.update(frame.subarray(28)), cipher.final()])
      } catch { return null }
    } else {
      const all = openBox(frame.subarray(24), nonce, way.key)
      if (!all || !all.subarray(0, 42).equals(header)) return null
      bytes = all.subarray(42)
    }
    way.count++
    return bytes
  }
}

/** The first kind of framing, which an Orca still uses towards a host that it has not heard speak the second one. */
export class Legacy {
  constructor(key) { this.key = key; this.hash = null }
  seal(bytes) { const nonce = randomBytes(24); return Buffer.concat([nonce, sealBox(bytes, nonce, this.key)]) }
  open(frame) { return openBox(frame.subarray(24), frame.subarray(0, 24), this.key) }
}

/**
 * The side of the remote Orca on one socket: hello, ready, who it is, and then requests.
 * @typedef {object} Caller one Orca that is let in
 * @property {string} token @property {string[]} capabilities what it says that it understands
 * @property {(text: string) => void} send @property {(bytes: Buffer) => void} sendBinary @property {(bytes: Buffer) => void} [onBinary] set by whoever takes what is no text: the connections of a browser, see previews.mjs
 * @property {(code?: number, why?: string) => void} close
 * @param {ReturnType<typeof accept>} socket
 * @param {object} about
 * @param {{ publicKey: Buffer, secretKey: Buffer }} about.keys
 * @param {(token: string) => boolean} about.isKnown
 * @param {(caller: Caller, said: { id: string, method: string, params?: object }) => void} about.onRequest
 * @param {(caller: Caller) => void} about.onOpen @param {(caller: Caller) => void} about.onClose
 */
export function hostSide(socket, { keys, isKnown, onRequest, onOpen, onClose }) {
  let [sealed, state, caller] = [null, 'hello', null]
  const send = (text) => { if (state !== 'over') socket.sendText(sealed.seal(Buffer.from(text), 0).toString('base64')) }
  const sendBinary = (bytes) => { if (state !== 'over') socket.sendBinary(sealed.seal(bytes, 1)) }
  const giveUp = (why) => { state = 'over'; socket.close(4001, why) }
  const late = setTimeout(() => { if (state !== 'open') giveUp('E2EE handshake timeout') }, HANDSHAKE)
  late.unref()

  function greets(hello) {
    if (hello?.type !== 'e2ee_hello') return giveUp('Invalid e2ee_hello')
    if (hello.v !== 2) {
      sealed = new Legacy(sharedKey(keys.secretKey, rawKey(hello.publicKeyB64)))
      return socket.sendText(JSON.stringify({ type: 'e2ee_ready' }))
    }
    const ciphers = hello.capabilities?.ciphers
    const selection = { framing: 2, payloadKinds: ['text', 'binary'], ...(ciphers && { cipher: ciphers.includes('aes-256-gcm') ? 'aes-256-gcm' : 'xsalsa20-poly1305' }) }
    const ready = { type: 'e2ee_ready', v: 2, desktopPublicKeyB64: keys.publicKey.toString('base64'), clientNonceB64: hello.clientNonceB64, desktopNonceB64: randomBytes(32).toString('base64'), selection, context: hello.context }
    sealed = new Sealed({ hello, ready, secret: keys.secretKey, theirs: rawKey(hello.clientPublicKeyB64), isHost: true })
    socket.sendText(JSON.stringify(ready))
  }
  function signsIn(said) {
    if (said?.type !== 'e2ee_auth' || !isToken(said.deviceToken) || !isKnown(said.deviceToken)) {
      send(JSON.stringify({ type: 'e2ee_error', error: { code: 'unauthorized', message: 'Unauthorized' } }))
      return giveUp('Unauthorized')
    }
    state = 'open'
    socket.most = MOST
    clearTimeout(late)
    caller = { token: said.deviceToken, capabilities: Array.isArray(said.clientCapabilities) ? said.clientCapabilities : [], send, sendBinary, close: (code = 1000, why = '') => { state = 'over'; socket.close(code, why) } }
    send(JSON.stringify(sealed.hash ? { type: 'e2ee_authenticated', v: 2, transcriptHashB64: sealed.hash } : { type: 'e2ee_authenticated' }))
    onOpen(caller)
  }

  socket.onText = (raw) => {
    if (state === 'over') return
    if (state === 'hello') {
      const hello = parsed(raw)
      state = 'sign-in'
      return greets(hello)
    }
    const said = parsed(sealed.open(Buffer.from(raw, 'base64'), 0)?.toString())
    if (!said) return giveUp('Unauthorized')
    if (state === 'sign-in') signsIn(said)
    else onRequest(caller, said)
  }
  socket.onBinary = (raw) => {
    if (state !== 'open') return
    const bytes = sealed.open(raw, 1)
    if (!bytes) return giveUp('Unauthorized')
    caller.onBinary?.(bytes)
  }
  socket.onClose = () => {
    state = 'over'
    clearTimeout(late)
    if (caller) onClose(caller)
  }
}

function parsed(text) {
  try { return JSON.parse(text) } catch { return null }
}
function rawKey(text) {
  const raw = Buffer.from(String(text), 'base64')
  if (raw.length !== 32) throw new Error('not a key')
  return raw
}

// ----- WebSocket, the side that listens -----

/** Answers the upgrade; `onText`, `onBinary` and `onClose` are set by whoever uses the socket. */
export function accept(request, tcp, head) {
  const key = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  tcp.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`)
  tcp.setNoDelay(true)
  const frame = (code, bytes) => {
    const long = bytes.length
    const top = long < 126 ? Buffer.from([0x80 | code, long]) : long < 65536 ? Buffer.from([0x80 | code, 126, long >> 8, long & 255]) : Buffer.alloc(10)
    if (long >= 65536) { top[0] = 0x80 | code; top[1] = 127; top.writeBigUInt64BE(BigInt(long), 2) }
    if (tcp.writable) tcp.write(Buffer.concat([top, bytes]))
  }
  const socket = {
    onText() {}, onBinary() {}, onClose() {}, most: FIRST,
    sendText: (text) => frame(1, Buffer.from(text)), sendBinary: (bytes) => frame(2, bytes), ping: () => frame(9, Buffer.alloc(0)),
    close: (code = 1000, why = '') => { const body = Buffer.alloc(2 + Buffer.byteLength(why)); body.writeUInt16BE(code); body.write(why, 2); frame(8, body); tcp.end() },
    destroy: () => tcp.destroy()
  }
  let [rest, parts, kind, size] = [head, [], 0, 0]
  const read = () => {
    for (;;) {
      if (rest.length < 2) return
      const code = rest[0] & 15
      let [long, at] = [rest[1] & 127, 2]
      if (long === 126) { if (rest.length < 4) return; long = rest.readUInt16BE(2); at = 4 } else if (long === 127) { if (rest.length < 10) return; long = Number(rest.readBigUInt64BE(2)); at = 10 }
      const mask = rest[1] & 128 ? rest.subarray(at, at + 4) : null
      if (mask) at += 4
      if (size + long > socket.most) return tcp.destroy()
      if (rest.length < at + long) return
      const bytes = Buffer.from(rest.subarray(at, at + long))
      if (mask) for (let n = 0; n < bytes.length; n++) bytes[n] ^= mask[n & 3]
      const isLast = Boolean(rest[0] & 128)
      rest = rest.subarray(at + long)
      if (code === 8) { socket.close(); continue }
      if (code === 9) { frame(10, bytes); continue }
      if (code === 10) continue
      if (code) kind = code
      parts.push(bytes)
      size += long
      if (!isLast) continue
      const whole = Buffer.concat(parts)
      ;[parts, size] = [[], 0]
      try { if (kind === 1) socket.onText(whole.toString()); else if (kind === 2) socket.onBinary(whole) } catch { socket.close(1011, 'error') } // whoever says nonsense is put out
    }
  }
  tcp.on('data', (piece) => { rest = Buffer.concat([rest, piece]); read() })
  tcp.on('error', () => {})
  tcp.on('close', () => socket.onClose())
  if (head.length) read()
  return socket
}
