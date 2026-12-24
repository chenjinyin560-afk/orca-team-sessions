/**
 * What was left out of a session once must not come back when all of it is sent anew. A project's `.env` is only read
 * as it is now: what was in it before does not look like a password any more. The server has the items that something
 * was left out of; those stay as they are there. What stood in its place in the session file is found, too, where
 * that is certain, as it can be said again elsewhere.
 */
import { MARKER, MAX_TITLE, wasCut, withoutNote } from './cut.mjs'

/** One marker or several without anything between them. */
const MARKERS = /((?:\[REDACTED:[^\]\s]*\])+)/
const FROM_ENV = /\[REDACTED:env:([^\]\s]*)\]/
/** What the marker of a password from a `.env` begins with. */
const ENV_MARKER = '[REDACTED:env:'
/** A marker that was cut in two. */
const HALF_MARKER = /\[(?:R[A-Z]*(?::[^\]\s]*)?)?$/
/** What is shorter is not taken for a password, wherever it stands in a `.env`. */
const MIN_PASSWORD = 8
/** The most that a server gives at once. */
const PAGE = 200

const idsIn = ({ blocks }) => blocks.flatMap(({ id }) => id ?? [])
/**
 * Whether an item has the same steps in it as `other`: a step of Codex holds its script at first and later the commands
 * instead, and what is left out of one says nothing about the other. Only steps and results have ids to tell that by.
 * What else is in an item differs by what a program takes of it: the released one also kept what an editor plugin said.
 */
export const isSameForm = (item, other) => String(idsIn(item)) === String(idsIn(other))

/** What the server has of the items that passwords were left out of. */
export class LeftOut {
  #link
  #items = new Map()
  #asked = new Set()
  /** Those of which it is known by now what was left out. */
  #known = new Set()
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

  /**
   * The first of these items that something was left out of, as the server has it, for this computer's `item` to stay like
   * that. An item that has another form here only does until it is known what was left out: before, nobody can tell
   * whether that is in the new form, too.
   */
  find(ids, item) {
    const found = this.#items.get(ids.find((id) => this.#items.has(id)))
    return found && this.#known.has(found.id) && !isSameForm(found, item) ? undefined : found
  }

  /** What was left out of this one is known from now on. */
  learned({ id }) {
    this.#known.add(id)
  }

  /** The server has something else from now on. */
  forget() {
    this.#items.clear()
    this.#asked.clear()
    this.#known.clear()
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
        all.push(...page.filter((item) => mayLackPassword(item.blocks)))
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

/** How many secrets were left out of this, of whatever kind. */
export const countMarkers = (value) => JSON.stringify(value).split('[REDACTED:').length - 1

/** How many passwords from a `.env` were left out of this, by the markers that say so. */
const countFromEnv = (value) => JSON.stringify(value).split(ENV_MARKER).length - 1

/**
 * Whether a password from a `.env` may have been left out of what the server has. Programs before this one cut a text
 * wherever it was too long, also in the middle of a marker. How long it is does not tell which text that was: the
 * server cleans what it has once more, and that makes it longer or shorter. So any text that ends like that counts, also
 * one that ends in an ordinary “[”: all that comes of it is that the item stays as the server has it, where missing
 * one would bring a password back.
 */
export function mayLackPassword(value) {
  if (typeof value === 'string') return value.includes(ENV_MARKER) || endsInHalf(value)
  return value !== null && typeof value === 'object' && Object.entries(value).some(([name, one]) => mayLackPassword(name) || mayLackPassword(one))
}

/**
 * Whether all that was left out of what is `kept` from the server is left out of the same as this computer has it `now`,
 * uncut. If not, nobody knows any more what it was, and the session loses its title for that. So an ordinary “[” may
 * not count here, and need not: this computer can tell, as it has what was said.
 */
export const isAllKnown = (kept, now) => countFromEnv(now) >= countFromEnv(kept) && !isEndLost(kept, now)

/** Whether a text ends in half a marker, and `now` does not have the same there. */
function isEndLost(kept, now) {
  if (typeof kept === 'string') return endsInHalf(kept) && !(typeof now === 'string' && goesOnFrom(withoutNote(kept), now))
  return kept !== null && typeof kept === 'object' && Object.keys(kept).some((key) => isEndLost(kept[key], now?.[key]))
}

/**
 * Whether `now` goes on from a `beginning` that ends in half a marker: with that of a password from a `.env`, which is
 * known then, or with ordinary words that only begin like one. A marker of another kind also begins with the same
 * characters. It says that something is called a password there, `API_TOKEN=[REDACTED:secret]`, and not that anybody
 * would know the same password where it stands alone.
 */
function goesOnFrom(beginning, now) {
  if (!now.startsWith(beginning)) return false
  const marker = MARKER.exec(now.slice(beginning.lastIndexOf('[')))
  return !marker || marker[0].startsWith(ENV_MARKER)
}

/** Whether a text ends in less than what every marker of a password from a `.env` begins with. An ordinary “[” is that, too. */
function endsInHalf(text) {
  const end = withoutNote(text).slice(1 - ENV_MARKER.length)
  const from = end.lastIndexOf('[')
  return from !== -1 && ENV_MARKER.startsWith(end.slice(from))
}

/**
 * @param {unknown} said something that was said, with nothing left out yet; paths as on the server
 * @param {unknown} cleaned the same as the server has it
 * @param {number} [more] how much of it the server's lacks at its end, where the block that it is in says so
 * @returns {{ key: string, value: string }[]} the values that certainly were left out, and what they were called in the `.env`
 */
export function leftOut(said, cleaned, more) {
  if (typeof said === 'string') return typeof cleaned === 'string' ? fromText(said, cleaned, more) : []
  if (said === null || typeof said !== 'object') return []
  const others = Object.values(cleaned ?? {}) // a field can be called otherwise there: its name was cleaned as well
  return Object.keys(said).flatMap((key, at) => leftOut(said[key], cleaned?.[key] ?? others[at], cleaned?.more))
}

/** What stands between the markers is in both: whatever is between that in `said` was left out. */
function fromText(said, cleaned, more) {
  if (!FROM_ENV.test(cleaned)) return []
  const isCut = wasCut(cleaned, more)
  const [first, ...rest] = (isCut ? withoutNote(cleaned).replace(HALF_MARKER, '') : cleaned).split(MARKERS)
  const runs = rest.filter((_, at) => at % 2 === 0)
  const places = placesOf([first, ...rest.filter((_, at) => at % 2 === 1)], runs.map(shortest), said, isCut)
  return runs.flatMap((run, at) => {
    const [before, after] = [places[at], places[at + 1]]
    const key = FROM_ENV.exec(run)?.[1]
    return before && after && key ? [{ key, value: said.slice(before.end, after.start) }] : []
  })
}

/** So much of the words behind a password tells a title from another one. */
const ALIKE = 8
/** How many passwords from a `.env` a title lacks; of the last one there may be only half a marker. */
const lackedBy = (title) => countFromEnv(title) + Number(endsInHalf(title))

/**
 * Whether a title is the one that was `known`, with something else in the place of a password from a `.env`: that is the
 * password. A computer that has no such `.env` any more, and where it was said nowhere but in the title, does not know
 * it. Titles are cut, so the words behind it can be missing at the end of either.
 */
export function isFilledIn(title, known) {
  if (lackedBy(title) >= lackedBy(known)) return false
  const [first, ...rest] = known.replace(HALF_MARKER, '').split(MARKERS)
  if (!title.startsWith(first) || title.length < first.length + MIN_PASSWORD) return false
  let at = first.length
  for (const words of rest.filter((_, nth) => nth % 2 === 1)) {
    if (words === '') return isLikePassword(title.slice(at)) || title.length >= MAX_TITLE // nothing stands behind it to go by, or it was cut there
    at = title.indexOf(words.slice(0, ALIKE), at + MIN_PASSWORD)
    if (at === -1) return title.length >= MAX_TITLE
  }
  return true
}

/** What a title ends with, where a password was: whoever gives a session another name writes words there, and those are left alone as in a `.env`. */
const isLikePassword = (text) => /^[!-~]{8,}$/.test(text) && !/^(?:[A-Za-z]+|\d{1,11})$/.test(text)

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
