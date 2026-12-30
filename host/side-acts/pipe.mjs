/**
 * One end of a connection that the team server passes on, for the preview of what an agent serves: the computer of the session has one,
 * and the Orca of whoever looks at it the other (server/side-acts/previews.mjs). What the other side says comes as one answer that goes
 * on; what is said here goes there in requests, one after the other. Nothing waits on the server, so little of it does here.
 */

/** In front of each piece stands how long it is. Nothing at all says that the line is there; and all ones, that the other side has said its last. */
const LAST = 0xffff_ffff
export const STILL_THERE = Buffer.alloc(4)
export const ENDS = Buffer.from([255, 255, 255, 255])
export const framed = (bytes) => {
  const head = Buffer.alloc(4)
  head.writeUInt32BE(bytes.length)
  return Buffer.concat([head, bytes])
}

/** So much goes in one request, give or take a piece; and so much may wait here before whoever reads is to stop. */
const [PIECE, ENOUGH] = [256 * 1024, 512 * 1024]
/** The server says every 20 s that it is there. A request is answered once the other side has taken what it brought. */
const [SILENCE, TAKES] = [50_000, 90_000]

/**
 * @typedef {object} Pipe
 * @property {(bytes: Uint8Array) => Promise<void> | undefined} write what it gives is to be waited for before more is read
 * @property {() => void} end nothing more is said here; what the other side says still comes
 * @property {() => void} close
 *
 * @param {object} about
 * @param {import('../link.mjs').ServerLink} about.link @param {string} about.key the name of this end
 * @param {(bytes: Buffer) => Promise<unknown> | void} about.onData no more is taken until that is done
 * @param {() => void} about.onEnd the other side has said its last
 * @param {() => void} about.onClose it is over, whoever ended it and why; called once
 * @returns {Pipe}
 */
export function joinPipe({ link, key, onData, onEnd, onClose }) {
  const address = `/api/side-acts/ends/${key}`
  const gone = new AbortController()
  let [waiting, size, readers] = [[], 0, []]
  /** `isLast`: this side has said its last, and that is still to be told; `hasTold`, `hasHeard`: it was, and the other side has as well. */
  let [isSending, isLast, hasTold, hasHeard] = [false, false, false, false]
  receive().then(close, close)
  return { write, end, close }

  async function receive() {
    let rest = Buffer.alloc(0)
    let silence
    const hears = () => {
      clearTimeout(silence)
      silence = setTimeout(close, SILENCE)
      silence.unref()
    }
    try {
      hears()
      for await (const piece of await link.bytes(address, gone.signal)) {
        hears()
        rest = Buffer.concat([rest, piece])
        while (rest.length >= 4) {
          const long = rest.readUInt32BE(0)
          if (long === LAST) {
            rest = rest.subarray(4)
            hasHeard = true
            onEnd()
            closeIfDone()
            continue
          }
          if (rest.length < 4 + long) break
          const said = rest.subarray(4, 4 + long)
          rest = rest.subarray(4 + long)
          if (long === 0) continue
          clearTimeout(silence) // whoever takes it may be slow, and nothing is read meanwhile
          await onData(said)
          hears()
        }
      }
    } finally {
      clearTimeout(silence)
    }
  }

  function write(bytes) {
    if (gone.signal.aborted || isLast || hasTold) return undefined
    waiting.push(Buffer.from(bytes))
    size += bytes.length
    if (!isSending) void send()
    return size > ENOUGH ? new Promise((resolve) => { readers.push(resolve) }) : undefined
  }

  function end() {
    if (isLast || hasTold) return
    isLast = true
    if (!isSending) void send()
  }

  async function send() {
    isSending = true
    try {
      while (!gone.signal.aborted && (waiting.length > 0 || isLast)) {
        const pieces = []
        for (let taken = 0; waiting.length > 0 && taken < PIECE; taken += pieces.at(-1).length) pieces.push(waiting.shift())
        const bytes = Buffer.concat(pieces)
        const isAll = isLast && waiting.length === 0
        if (isAll) [isLast, hasTold] = [false, true]
        await link.call('POST', address, { data: bytes.toString('base64'), ...(isAll && { isLast: true }) }, { timeout: TAKES, signal: gone.signal })
        size -= bytes.length
        if (size <= ENOUGH) goOn()
      }
      closeIfDone()
    } catch {
      close()
    } finally {
      isSending = false
    }
  }

  function goOn() {
    for (const go of readers.splice(0)) go()
  }
  function closeIfDone() {
    if (hasTold && hasHeard && !isLast && waiting.length === 0) close()
  }

  /** The server hears of it as nobody takes its answer any more, and ends the other side. */
  function close() {
    if (gone.signal.aborted) return
    gone.abort()
    waiting = []
    goOn()
    onClose()
  }
}
