/**
 * What goes over Feishu's long connection: small binary messages, written as protocol buffers. Feishu does not describe
 * them; which number stands for what is known from its own SDK for Node, and from Orca's `lark-pbbp2.ts` (MIT), which
 * reads the same. Only these few fields are ever sent, so there is no library for it here.
 */

/** Of a frame: 1 and 2 are numbers of Feishu's own, which an answer has to say back as they were; they need 64 bits. */
const FRAME = { seq: 1, log: 2, service: 3, method: 4, header: 5, encoding: 6, type: 7, payload: 8, logId: 9 }
/** What a frame is about: the connection itself, or something that happened. */
export const [CONTROL, DATA] = [0, 1]
/** Protocol buffers have more ways to write a value; these two are all that Feishu uses, the others are only skipped. */
const [VARINT, FIXED64, BYTES, FIXED32] = [0, 1, 2, 5]
/** The longest that a number of 64 bits can be. */
const MOST_BYTES = 10

function varint(value) {
  const bytes = []
  let rest = BigInt.asUintN(64, BigInt(value))
  do {
    const low = Number(rest & 0x7fn)
    rest >>= 7n
    bytes.push(rest > 0n ? low | 0x80 : low)
  } while (rest > 0n)
  return Buffer.from(bytes)
}

const numbered = (field, value) => Buffer.concat([varint(field << 3 | VARINT), varint(value)])
function written(field, value) {
  const bytes = Buffer.from(value)
  return Buffer.concat([varint(field << 3 | BYTES), varint(bytes.length), bytes])
}

/**
 * @param {{ seq: bigint, log: bigint, service: number, method: number, headers: Record<string, string>, payload?: Uint8Array, encoding?: string, type?: string, logId?: string }} frame
 * @returns {Buffer}
 */
export function frameOf({ seq, log, service, method, headers, payload, encoding, type, logId }) {
  return Buffer.concat([
    numbered(FRAME.seq, seq), numbered(FRAME.log, log), numbered(FRAME.service, service), numbered(FRAME.method, method),
    ...Object.entries(headers).map(([key, value]) => written(FRAME.header, Buffer.concat([written(1, key), written(2, String(value))]))),
    ...(encoding === undefined ? [] : [written(FRAME.encoding, encoding)]), ...(type === undefined ? [] : [written(FRAME.type, type)]),
    ...(payload === undefined ? [] : [written(FRAME.payload, payload)]), ...(logId === undefined ? [] : [written(FRAME.logId, logId)])
  ])
}

/** The same, read. What is not known here is left out. @param {Uint8Array} bytes @throws when it is cut off, or is none */
export function frameIn(bytes) {
  const frame = { seq: 0n, log: 0n, service: 0, method: CONTROL, headers: {} }
  for (const { field, value } of fieldsIn(Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength))) {
    if (field === FRAME.seq) frame.seq = value
    else if (field === FRAME.log) frame.log = value
    else if (field === FRAME.service) frame.service = Number(value)
    else if (field === FRAME.method) frame.method = Number(value)
    else if (field === FRAME.header) {
      const [key, said] = [1, 2].map((wanted) => fieldsIn(value).find((one) => one.field === wanted)?.value?.toString() ?? '')
      frame.headers[key] = said
    } else if (field === FRAME.payload) frame.payload = value
    else if (field === FRAME.encoding) frame.encoding = value.toString()
    else if (field === FRAME.type) frame.type = value.toString()
    else if (field === FRAME.logId) frame.logId = value.toString()
  }
  return frame
}

/** @returns {{ field: number, value: any }[]} a number as a bigint, anything written as its bytes */
function fieldsIn(bytes) {
  const found = []
  let at = 0
  const number = () => {
    let value = 0n
    for (let nth = 0; nth < MOST_BYTES; nth++) {
      if (at >= bytes.length) throw new Error('the frame is cut off')
      const byte = bytes[at++]
      value |= BigInt(byte & 0x7f) << BigInt(7 * nth)
      if (byte < 0x80) return BigInt.asUintN(64, value)
    }
    throw new Error('a number in the frame does not end')
  }
  const piece = (length) => {
    if (length > bytes.length - at) throw new Error('the frame is cut off')
    at += length
    return bytes.subarray(at - length, at)
  }
  while (at < bytes.length) {
    const tag = Number(number())
    const [field, way] = [tag >>> 3, tag & 7]
    if (way === VARINT) found.push({ field, value: number() })
    else if (way === BYTES) found.push({ field, value: piece(Number(number())) })
    else if (way === FIXED64) piece(8)
    else if (way === FIXED32) piece(4)
    else throw new Error(`a field in the frame is written in an unknown way: ${way}`)
  }
  return found
}
