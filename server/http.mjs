/** Plain HTTP: finds the route, checks the login, and reads and writes JSON. */
import { createServer } from 'node:http'
import { constants, gzip } from 'node:zlib'

/** Before anyone has signed in. */
const MAX_OPEN_BODY = 16 * 1024
/** What people search for is in the address of a request, and they paste a page of text there. Node itself reads 16 KB. */
const MAX_HEAD = 64 * 1024
/** The number that an error from SQLite has when the disk with the data is full. */
const DISK_FULL = 13
/** An answer that is longer than this goes packed to whoever takes that: every program does, and a list of sessions is an eighth of it then. */
const PACKED_FROM = 4 * 1024
/** How many of a list somebody gets who does not say how many. */
const PAGE = 50

export class Refusal extends Error {
  /** @param {string} [reason] more than the code says, for programs that know it: older ones only go by the code */
  constructor(status, code, message, reason) {
    super(message)
    this.status = status
    this.code = code
    this.reason = reason
  }
}

/**
 * @param {{ routes: [method: string, path: string, options: { open?: boolean, kind?: string, admin?: boolean, evenRemoved?: boolean, stream?: boolean, raw?: string, most?: number, off?: () => boolean, whoAsks?: Function, onPage?: boolean }, handle: Function][],
 *   whoHas: (token: string, request: import('node:http').IncomingMessage) => { hasLeft: boolean, kind: string, isAdmin: boolean } | undefined, log: (line: string) => void }} options
 *   Of a route's options, `open` needs no login, `kind` limits which logins it takes, `admin` is for
 *   administrators, `evenRemoved` takes a login of somebody who was removed from the team as well, `stream` answers by itself, `raw` is the content type of a plain text answer, and `most` is how many bytes a request may have where that is less than usual.
 *   `whoAsks` says whose a request is that has no login in its head, or refuses it: it is asked in the place of the login. `onPage`: the page of administrators
 *   asks this as well, see `admin-page/index.mjs`.
 * @param {ReturnType<typeof import('./limits.mjs').createLimits>} options.limits how much is taken from someone who is signed in
 */
export function createHttpServer({ routes, whoHas, log, limits }) {
  const patterns = routes.map(([method, path, options, handle]) => (
    { method, options, handle, pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) }
  ))

  return createServer({ maxHeaderSize: MAX_HEAD }, async (request, response) => {
    try {
      await answer(request, response)
    } catch (error) {
      const status = error.status ?? 500
      if (status !== 500) return reply(response, status, { code: error.code ?? 'error', message: error.message, reason: error.reason })
      // Behind a ? stands what somebody looked for.
      log(`${request.method} ${request.url.replace(/\?.*/, '?…')}: ${error.stack}`)
      // Not the code that the error has inside: programs take any other than `error` for something that surely was not done.
      // Of what goes wrong inside, a full disk is the one thing that people can get fixed.
      const isDiskFull = error.code === 'ERR_SQLITE_ERROR' && error.errcode === DISK_FULL
      reply(response, 500, { code: 'error', message: isDiskFull ? '团队服务器的磁盘满了，现在存不了新内容。请联系管理员腾出空间，之后再试一次' : '服务器内部出错了' })
    }
  })

  async function answer(request, response) {
    const url = new URL(request.url, 'http://server')
    // A route is not there while it says that it is `off`, as those of a block do that is turned off: the next one that fits answers.
    const route = patterns.find(({ method, pattern, options }) => method === request.method && pattern.test(url.pathname) && !options.off?.())
    if (!route) throw new Refusal(404, 'no_route', '没有这个接口')
    const { open, stream, raw, most, whoAsks: saidBy = signedIn } = route.options
    const whoAsks = () => (open ? null : saidBy(request, route.options))
    const sender = whoAsks() // nothing is read from whoever may not ask
    const params = route.pattern.exec(url.pathname).groups ?? {}
    const upload = { end: () => {} }
    try {
      const body = request.method === 'GET' ? {} : await readBody(request, open || most ? { most: most ?? MAX_OPEN_BODY } : uploadOf(sender, upload))
      // Who they are counts as of now: while the rest of a request comes, its author can be removed, or be an administrator no longer.
      const result = await route.handle({ user: whoAsks(), params, body, query: Object.fromEntries(url.searchParams), response })
      if (stream) return
      if (raw) response.writeHead(200, { 'content-type': raw }).end(result)
      else reply(response, 200, result ?? {})
    } finally {
      upload.end()
    }
  }

  /**
   * How much is read of what someone sends who is signed in. A large request is held in memory as a whole, until it
   * is answered: of those, the server takes in only so many of one person at the same time.
   */
  function uploadOf(user, upload) {
    return {
      most: limits.sessionBytes,
      tooMuch: limits.tooLarge,
      large: limits.largeRequestBytes,
      onLarge: () => {
        upload.end = limits.startUpload(user.id)
      }
    }
  }

  function signedIn(request, { kind, admin, evenRemoved }) {
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1]
    const user = token && whoHas(token, request)
    if (!user) throw new Refusal(401, 'signed_out', '登录已失效，需要重新加入')
    if (user.hasLeft && !evenRemoved) throw new Refusal(401, 'signed_out', '你已经被移出这个团队。如果是误操作，请联系管理员', 'removed')
    if (kind && user.kind !== kind) throw new Refusal(403, 'forbidden', '这个登录只能给电脑用')
    if (admin && !user.isAdmin) throw new Refusal(403, 'forbidden', '只有管理员能做这件事')
    return { ...user, token }
  }
}

function reply(response, status, body) {
  if (response.headersSent) return response.end()
  const [head, words] = [{ 'content-type': 'application/json; charset=utf-8' }, JSON.stringify(body)]
  if (words.length < PACKED_FROM || !/\bgzip\b/.test(response.req.headers['accept-encoding'] ?? '')) return response.writeHead(status, head).end(words)
  gzip(words, { level: constants.Z_BEST_SPEED }, (error, packed) => {
    if (response.headersSent || response.destroyed) return
    if (error) response.writeHead(status, head).end(words)
    else response.writeHead(status, { ...head, 'content-encoding': 'gzip', vary: 'accept-encoding' }).end(packed)
  })
}

/**
 * Of a request that is refused for its size, the rest is still taken, and thrown away, before its author is told. To
 * stop in the middle cuts the connection while they send, and then the answer often does not get to them: they
 * read that the server cannot be reached.
 * @param {{ most: number, tooMuch?: () => Error, large?: number, onLarge?: () => void }} how `most`: how many bytes
 *   it may have. `onLarge` hears of one that has more than `large`, and throws if it is not to be taken.
 */
async function readBody(request, { most, tooMuch = () => new Refusal(413, 'too_large', '请求太大了'), large = Infinity, onLarge }) {
  let chunks = []
  let size = 0
  let refusal = null
  for await (const chunk of request) {
    const wasLarge = size > large
    size += chunk.length
    if (!refusal && !wasLarge && size > large) {
      try {
        onLarge()
      } catch (error) {
        refusal = error
      }
    }
    if (!refusal && size > most) refusal = tooMuch()
    if (refusal) chunks = []
    else chunks.push(chunk)
  }
  if (refusal) throw refusal
  if (size === 0) return {}
  try {
    return Object(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  } catch {
    throw new Refusal(400, 'bad_json', '请求内容不是 JSON')
  }
}

/** What programs send in the field `name`. */
export function text(value, name, max = 500) {
  const clean = readable(value)
  if (!clean || clean.length > max) throw new Refusal(400, 'bad_input', `${name} 不对`)
  return clean
}

/** Text from people ends up in other people's terminals, so control characters are left out. Empty if there is nothing to read. */
export function readable(value) {
  return typeof value === 'string' ? value.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').trim() : ''
}

export function oneOf(value, allowed, name) {
  if (!allowed.includes(value)) throw new Refusal(400, 'bad_input', `${name} 不对`)
  return value
}

/**
 * How many of a list somebody asks for at once, as it stands in the address of a request: a whole number above
 * nothing, and no more than `most`. Whatever else stands there counts like nothing at all. It goes into a `LIMIT`,
 * where SQLite takes a number below nothing for everything there is, and refuses one that is not whole.
 */
export function pageSize(asked, most = Infinity) {
  const size = Number(asked)
  return Math.min(Number.isSafeInteger(size) && size > 0 ? size : PAGE, most)
}
