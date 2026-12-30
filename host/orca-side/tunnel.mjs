/**
 * How an Orca has connections of its browser go to a remote machine: many in one, each with a number, and each side says how much more
 * it takes. The format is Orca's (https://github.com/stablyai/orca, MIT, at 302b45e6; its licence is in ORCA-LICENSE here): see
 * src/shared/browser/network/tunnels/browser-network-tunnel-protocol.ts in its source, and browser-network-tunnel-session.ts for this
 * side of it. Of the two ways to count, this is the older one, that every Orca knows: so much for each connection, and nothing for all.
 */
const [KIND, VERSION, HEAD] = [0x6e, 1, 16]
const [OPEN, OPENED, DATA, MORE, HALF, CLOSE, FAILED, PING, PONG] = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const [WINDOW, MOST_DATA, MOST_STREAMS] = [256 * 1024, 64 * 1024, 256]
const NOTHING = Buffer.alloc(0)

/** What a browser begins with. Anything else is told nothing: it would not know what to do with a page. */
const ASKS_A_PAGE = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) \S+ HTTP\/1\.[01]\r\n/

/**
 * @typedef {{ onData: (bytes: Buffer) => Promise<void> | undefined, onEnd: () => void, onClose: () => void }} Side what a connection is told
 * @typedef {import('../side-acts/pipe.mjs').Pipe} Pipe
 *
 * @param {object} about
 * @param {number} about.generation above 0: which tunnel this is
 * @param {(frame: Buffer) => void} about.send
 * @param {(target: { host: string, port: number }, side: Side) => Promise<Pipe>} about.connect fails with why, in words for whoever opened the page
 * @param {() => void} [about.onBroken] what came is not what an Orca says: its line is to be closed, or it would wait for ever
 * @returns {{ takes: (frame: Buffer) => void, close: () => void }}
 */
export function tunnelOf({ generation, send, connect, onBroken = () => {} }) {
  /** @type {Map<number, { id: number, pipe: Promise<Pipe>, credit: number, waiting: Buffer[], isFree: (() => void) | null, isEnding: boolean, isClosing: boolean, hasEnded: boolean }>} */
  const streams = new Map()
  /** The numbers go up: what comes for one that is not there any more is late, and no mistake. */
  let newest = 0
  let isOver = false

  function says(code, id, bytes = NOTHING) {
    const frame = Buffer.alloc(HEAD + bytes.length)
    frame[0] = KIND
    frame[1] = VERSION
    frame[2] = code
    frame.writeUInt32BE(generation, 4)
    frame.writeUInt32BE(id, 8)
    frame.writeUInt32BE(bytes.length, 12)
    bytes.copy(frame, HEAD)
    send(frame)
  }
  const givesMore = (id, count) => {
    const bytes = Buffer.alloc(4)
    bytes.writeUInt32BE(count)
    says(MORE, id, bytes)
  }

  function takes(frame) {
    if (isOver) return
    if (frame.length < HEAD || frame[0] !== KIND || frame[1] !== VERSION || frame.readUInt32BE(12) !== frame.length - HEAD) return breaks()
    if (frame.readUInt32BE(4) !== generation) return
    const [code, id, bytes] = [frame[2], frame.readUInt32BE(8), frame.subarray(HEAD)]
    if (code === PING) return says(PONG, id, bytes)
    if (code === PONG || id === 0) return
    if (code === OPEN) return opens(id, bytes)
    const stream = streams.get(id)
    if (!stream) return id > newest ? breaks() : undefined
    if (code === DATA) void hears(stream, Buffer.from(bytes))
    else if (code === MORE) {
      stream.credit += bytes.readUInt32BE(0)
      flush(stream)
    } else if (code === HALF) void stream.pipe.then((pipe) => pipe.end())
    else if (code === CLOSE || code === FAILED) forgets(stream)
    else breaks()
  }

  /** It is told at once that it is open: an Orca waits ten seconds for that, and why there is nothing can only be said on a page. */
  function opens(id, bytes) {
    if (id <= newest || bytes.length < 5) return breaks()
    newest = id
    if (streams.size >= MOST_STREAMS) return says(FAILED, id, Buffer.from('stream_limit_exceeded'))
    const target = { port: bytes.readUInt16BE(0), host: bytes.subarray(4).toString() }
    const stream = { id, credit: 0, waiting: [], isFree: null, isEnding: false, isClosing: false, hasEnded: false, pipe: null }
    streams.set(id, stream)
    says(OPENED, id)
    givesMore(id, WINDOW)
    const side = {
      onData: (piece) => {
        if (!streams.has(id)) return undefined
        stream.waiting.push(Buffer.from(piece))
        flush(stream)
        return stream.waiting.length > 0 ? new Promise((resolve) => { stream.isFree = resolve }) : undefined
      },
      onEnd: () => { stream.isEnding = true; flush(stream) },
      onClose: () => { stream.isClosing = true; flush(stream) }
    }
    stream.pipe = connect(target, side).then((pipe) => {
      if (!streams.has(id)) pipe.close()
      return pipe
    }, (error) => pageSaying(error.message, side))
  }

  /** So much as was passed on may come again. */
  async function hears({ id, pipe }, bytes) {
    await (await pipe).write(bytes)
    if (streams.has(id) && bytes.length > 0) givesMore(id, bytes.length)
  }

  function flush(stream) {
    if (!streams.has(stream.id)) return
    while (stream.credit > 0 && stream.waiting.length > 0) {
      const [first] = stream.waiting
      const piece = first.subarray(0, Math.min(stream.credit, MOST_DATA))
      stream.credit -= piece.length
      if (piece.length === first.length) stream.waiting.shift()
      else stream.waiting[0] = first.subarray(piece.length)
      says(DATA, stream.id, piece)
    }
    if (stream.waiting.length > 0) return
    stream.isFree?.()
    stream.isFree = null
    if ((stream.isEnding || stream.isClosing) && !stream.hasEnded) {
      stream.hasEnded = true
      says(HALF, stream.id)
    }
    if (!stream.isClosing) return
    says(CLOSE, stream.id)
    forgets(stream)
  }

  function forgets(stream) {
    if (!streams.delete(stream.id)) return
    stream.isFree?.()
    void stream.pipe.then((pipe) => pipe.close())
  }

  function close() {
    if (isOver) return
    isOver = true
    for (const stream of [...streams.values()]) forgets(stream)
  }
  function breaks() {
    close()
    onBroken()
  }

  return { takes, close }
}

/** In the place of a program that cannot be reached: a browser that asks for a page is given one that says why. @param {string} why @param {Side} side @returns {Pipe} */
function pageSaying(why, side) {
  let isOver = false
  const over = () => {
    if (isOver) return
    isOver = true
    side.onEnd()
    side.onClose()
  }
  return {
    write(bytes) {
      if (isOver) return undefined
      if (ASKS_A_PAGE.test(bytes.toString('latin1'))) side.onData(answerSaying(why))
      over()
      return undefined
    },
    end: over, close: over
  }
}

const inHtml = (text) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`)
function answerSaying(why) {
  const page = Buffer.from(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>打不开预览</title><body style="font:16px/1.7 system-ui,sans-serif;max-width:36em;margin:15vh auto;padding:0 1.5em"><h1 style="font-size:1.3em">打不开这个预览</h1><p>${inHtml(why)}</p><p style="opacity:.6">这是 Orca 左边“团队会话”里同事的会话给的地址，程序在他的电脑上。</p></body></html>`)
  return Buffer.concat([Buffer.from(`HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${page.length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n`), page])
}
