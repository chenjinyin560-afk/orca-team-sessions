/**
 * What was left out of a session once must not come back when all of it is sent anew. A project's `.env` is only read
 * as it is now: what was in it before does not look like a password any more. The server has the items that something
 * was left out of; those stay as they are there. What stood in its place in the session file is found, too, where
 * that is certain, as it can be said again elsewhere.
 */
import { OLD_RESULT } from './conversation.mjs'

/** One marker or several without anything between them. */
const MARKERS = /((?:\[REDACTED:[^\]\s]*\])+)/
const FROM_ENV = /\[REDACTED:env:([^\]\s]*)\]/
/** What stands at the end of a text that was too long. */
const CUT = /\n…（太长，后面 \d+ 个字没有共享）$/
/** A marker that was cut in two. */
const HALF_MARKER = /\[(?:R[A-Z]*(?::[^\]\s]*)?)?$/
/** What is shorter is not taken for a password, wherever it stands in a `.env`. */
const MIN_PASSWORD = 8
/** The most that a server gives at once. */
const PAGE = 200

/** What the server has of the items that passwords were left out of. */
export class LeftOut {
  #link
  #items = new Map()
  #asked = new Set()
  /** Whether an older server gave all there is. */
  #hasAll = false
  /** What the server calls the session, if it has it. Only older ones need to be told. */
  sharedId = null

  constructor(link) {
    this.#link = link
  }

  /** Asks about the items that it did not ask about yet. */
  async ask(ids) {
    const news = ids.filter((id) => !this.#asked.has(id))
    if (news.length > 0) await this.#fetch(news)
  }

  /** The first of these items that something was left out of. */
  find(ids) {
    return this.#items.get(ids.find((id) => this.#items.has(id)))
  }

  /** The server has something else from now on. */
  forget() {
    this.#items.clear()
    this.#asked.clear()
    this.#hasAll = false
  }

  /** @returns {Promise<boolean>} false for an older server that does not let this login read a session */
  async canTell() {
    return this.#fetch([])
  }

  async #fetch(ids) {
    if (this.#hasAll) return true
    const found = await this.#link.call('POST', '/api/left-out', { ids }).catch((error) => {
      if (error.code !== 'no_route') throw error
      return this.#readAll()
    })
    for (const item of found ?? []) this.#items.set(item.id, item)
    for (const id of ids) this.#asked.add(id)
    return found !== null
  }

  /** An older server cannot look for them, but lets an Orca read all of a session; null if this is another login. */
  async #readAll() {
    const all = []
    try {
      for (let before = ''; this.sharedId && before !== undefined;) {
        const page = await this.#link.call('GET', `/api/sessions/${this.sharedId}/items?limit=${PAGE}${before && `&before=${before}`}`)
        all.push(...page.filter((item) => FROM_ENV.test(JSON.stringify(item))))
        before = page.length === PAGE ? page[0].seq : undefined
      }
    } catch (error) {
      if (error.code === 'forbidden') return null
      throw error
    }
    this.#hasAll = Boolean(this.sharedId)
    return all
  }
}

/** How many secrets of this kind were left out of this: `env:` for those from a `.env`, all of them without it. */
export const countMarkers = (value, kind = '') => JSON.stringify(value).split(`[REDACTED:${kind}`).length - 1

/**
 * @param {unknown} said something that was said, with nothing left out yet; paths as on the server
 * @param {unknown} cleaned the same as the server has it
 * @returns {{ key: string, value: string }[]} the values that certainly were left out, and what they were called in the `.env`
 */
export function leftOut(said, cleaned) {
  if (typeof said === 'string') return typeof cleaned === 'string' ? fromText(said, cleaned) : []
  if (said === null || typeof said !== 'object') return []
  return Object.keys(said).flatMap((key) => leftOut(said[key], cleaned?.[key]))
}

/** What stands between the markers is in both: whatever is between that in `said` was left out. */
function fromText(said, cleaned) {
  if (!FROM_ENV.test(cleaned)) return []
  const isCut = CUT.test(cleaned) || cleaned.length === OLD_RESULT
  const [first, ...rest] = (isCut ? cleaned.replace(CUT, '').replace(HALF_MARKER, '') : cleaned).split(MARKERS)
  const runs = rest.filter((_, at) => at % 2 === 0)
  const places = placesOf([first, ...rest.filter((_, at) => at % 2 === 1)], runs.map(shortest), said, isCut)
  return runs.flatMap((run, at) => {
    const [before, after] = [places[at], places[at + 1]]
    const key = FROM_ENV.exec(run)?.[1]
    return before && after && key ? [{ key, value: said.slice(before.end, after.start) }] : []
  })
}

/** How long that was at least, for which these markers stand. */
const shortest = (markers) => markers.split(']').slice(0, -1).reduce((length, marker) => length + (FROM_ENV.test(`${marker}]`) ? MIN_PASSWORD : 1), 0)

/**
 * Where the parts stand in `said`, with at least `gaps` between them. A password can have in it what stands beside it:
 * a place only counts if it is the first possible one and the last one, too. Null for the others, and where a marker
 * changed the words beside it.
 */
function placesOf(parts, gaps, said, isCut) {
  const last = parts.length - 1
  const fromStart = []
  for (let [at, from] = [0, 0]; at <= last; at++) {
    const start = at === 0 ? (said.startsWith(parts[0]) ? 0 : -1) : said.indexOf(parts[at], from)
    fromStart.push(start)
    from = (start === -1 ? from : start + parts[at].length) + (gaps[at] ?? 0)
  }
  const places = []
  for (let [at, to] = [last, said.length]; at >= 0; at--) {
    const isEnd = at === last && !isCut && said.endsWith(parts[at])
    const start = to < parts[at].length ? -1 : said.lastIndexOf(parts[at], to - parts[at].length)
    const isCertain = start !== -1 && fromStart[at] !== -1 && (isEnd || at === 0 || fromStart[at] === start) && !(isCut && at === last && parts[at] === '')
    places[at] = isCertain ? { start: at === 0 ? 0 : start, end: (at === 0 ? 0 : start) + parts[at].length } : null
    to = (start === -1 ? to : start) - (gaps[at - 1] ?? 0)
  }
  return places
}
