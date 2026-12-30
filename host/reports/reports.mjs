/**
 * What went wrong on this computer, on its way to the team's server: so that whoever has to find out why sees which step it
 * was, and need not ask for a picture of the screen. It goes to the server of the team that this person is in, and nowhere
 * else; while they are in none, nothing is kept. What people wrote, what things of theirs are called and where they lie is
 * taken out before it is noted at all: see `report-words.mjs`. Nor is told what somebody does while all goes well.
 *
 * Nobody waits for it, nothing depends on it, and what goes wrong with it itself is not told of anywhere.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { arch, homedir, hostname, platform, release, userInfo } from 'node:os'
import path from 'node:path'
import { featuresOf, ServerLink } from '../link.mjs'
import { REPORT, stackForReport, wordsForReport } from '../report-words.mjs'
import { nameOfCall } from './call-names.mjs'
import { Steps } from './steps.mjs'
import { whyOf } from './why.mjs'

const [MINUTE, HOUR] = [60_000, 3_600_000]
/** How long an error waits for more of its kind, and everything else. */
const [SOON, LATER] = [3_000, MINUTE]
/** What stands around the entries in a request. */
const BYTES_AROUND = 8 * 1024
/** What this computer keeps while they cannot be brought there. */
const [MOST_KEPT, MOST_BYTES] = [1_000, 1024 * 1024]
/** How long to wait after it did not work, at first and at most. */
const [TRY_AGAIN, SELDOM] = [5_000, 5 * MINUTE]
/** Everybody's connection comes back in the same moment after the server was started anew. */
const SPREAD = 10_000
const LIMIT = 20_000
/** So long one of these requests to the server may take before it is told of. */
const SLOW = 10_000
/** How often it is looked again which versions there are, and how soon what waits is written down. */
const [LOOK_AGAIN, WRITE_AFTER] = [10 * MINUTE, 10_000]
const MOST_NAMES = 1_000
/** Of how many different ones it is remembered that they were told of. */
const MOST_REMEMBERED = 500

/** What was done, as `steps` in the panel and here say it: words of ours alone. */
const OUR_STEP = /^(?:panel|link|worker|program)[a-z.]* [\w .:\/…-]{1,120}$/i

/** Somewhat more than `wordsForReport` looks at, which then knows that there was more. */
const MOST_READ = 9_000
const NOT_CLEAN = '〈没能把不该报的去掉，所以没有写〉'
const hashOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)

/** @type {(ms: number, work: () => void) => () => void} */
const byTimer = (ms, work) => {
  const timer = setTimeout(work, Math.min(ms, HOUR)).unref()
  return () => clearTimeout(timer)
}

/** What nobody has to be told of this computer but that somebody can have in an error: who works on it, and what it is called. */
function namesOfThis() {
  try {
    return [userInfo().username, hostname()]
  } catch {
    return [hostname()]
  }
}

/** @typedef {import('./codes.mjs').CODES} Codes @typedef {keyof Codes} Code */
/** @typedef {'panel' | 'worker' | 'program'} Where @typedef {'error' | 'warn' | 'info'} Level */
/** @typedef {{ plugin?: string, program?: number, orca?: string, tools?: Record<string, string> }} Versions */
/**
 * @typedef {object} Said what goes wrong, as it is, before anything is taken out of it
 * @property {Code} code @property {Level} [level] @property {string} [text] in one sentence @property {string} [stack]
 * @property {number} [ms] how long it took, where that is what is wrong @property {number} [times] @property {number} [at]
 * @property {Where} [where] @property {import('./steps.mjs').Step[]} [trail] what was done before it, where that is not what was done here
 */
/**
 * Beside a line of the log. `what`: the line without what the error says. `link`: whether there is a connection, by whose that is.
 * @typedef {{ what?: string, error?: any, code?: Code, level?: Level, link?: { of: string, isUp: boolean } }} About
 */

export class Reports {
  #where
  #place
  #file
  #versions
  #now
  #later
  #linkTo
  #steps
  /** Undefined until it is known whether anybody is in a team here, null while nobody is. @type {{ key: string, server: string, link: ServerLink, takes?: boolean, told?: string } | null | undefined} */
  #login
  /** The oldest first. `isOpen`: it can still be counted up, as it was not brought anywhere. @type {{ entry: any, from: string | null, due: number, size: number, isOpen: boolean }[]} */
  #waiting = []
  /** What was told of last, by what it is before anything is taken out, and by what is left. @type {Map<string, any>} */
  #lately = new Map()
  /** In the order in which they were heard of, the last one last. It stays the same list until there is another name: see `wordsForReport`. */
  #names = namesOfThis()
  /** Which versions these are, as the server gets it. @type {string | null} */
  #from = null
  #lookedAt = -Infinity
  /** Since when which connection is gone. @type {Map<string, number>} */
  #lost = new Map()
  #cancel = () => {}
  #cancelWrite = null
  #isSending = false
  #failures = 0
  /** Until then nothing is brought to the server; `#fullUntil`: as it said itself; `#deafUntil`: it does not know what this is, and nothing is kept for it. */
  #notBefore = 0
  #fullUntil = 0
  #deafUntil = 0
  /** There is something in the file. */
  #isWritten = true
  #isOver = false

  /**
   * @param {{ where: Where, place: 'local' | 'ssh' | 'wsl', file: string, versions?: () => Promise<Versions>, now?: () => number,
   *   later?: (ms: number, work: () => void) => () => void, linkTo?: (login: { server: string, token: string }) => ServerLink }} options
   *   `file`: where this computer keeps what could not be brought to the server
   */
  constructor({ where, place, file, versions = async () => ({}), now = Date.now, later = byTimer, linkTo = (login) => new ServerLink(login) }) {
    this.#where = where
    this.#place = place
    this.#file = file
    this.#versions = versions
    this.#now = now
    this.#later = later
    this.#linkTo = linkTo
    this.#steps = new Steps(now)
  }

  /** Somebody is in a team here, from now on or still. What was kept with another login goes nowhere. @param {{ server: string, token: string }} login */
  begin({ server, token }) {
    const key = hashOf(`${server} ${token}`)
    if (this.#isOver || this.#login?.key === key) return
    if (this.#login) this.end()
    // Of its own, not the one that everything else uses: a slow answer to this must not have anybody told that the server is away.
    this.#login = { key, server, link: this.#linkTo({ server, token }) }
    this.#waiting.unshift(...this.#read(key))
    void this.#look()
    this.#plan()
  }

  /** Nobody is in a team here, or not in that one any more: nothing of it is told to whichever comes next. */
  end() {
    this.#login = null
    this.#waiting = []
    this.#lately.clear()
    this.#lost.clear()
    this.#steps = new Steps(this.#now)
    this.#failures = this.#notBefore = this.#fullUntil = this.#deafUntil = 0
    this.#cancel()
    this.#erase()
  }

  /** The server is there again, or can do something else now. */
  lookAgain() {
    if (!this.#login) return
    const wasDeaf = this.#deafUntil > 0
    this.#login.takes = undefined
    this.#failures = this.#deafUntil = 0
    this.#notBefore = this.#now() + Math.random() * SPREAD
    if (wasDeaf) void this.#look()
    this.#plan()
  }

  /** The program ends. What was not brought to the server yet is there when it starts again. */
  stop() {
    this.writeNow()
    this.#isOver = true
    this.#cancel()
    this.#cancelWrite?.()
  }

  /** Names of this computer's that can stand in what a program says: of workspaces, projects, branches and people. @param {(string | undefined)[]} names */
  knows(names) {
    const known = new Set(this.#names)
    const more = names.filter((name) => name && !known.has(name))
    if (more.length > 0) this.#names = [...new Set([...this.#names, ...more])].slice(-MOST_NAMES)
  }

  /** What was done, by its name alone: told with the next error, and only then. @param {string} what @param {number} [ms] @param {boolean} [ok] */
  step(what, ms, ok) {
    this.#steps.add(what, ms, ok)
  }

  /** The same of a request to the server. @param {string} method @param {string} path @param {any} body @param {number} ms @param {boolean} ok */
  asked = (method, path, body, ms, ok) => {
    const name = nameOfCall(method, path, body)
    this.step(`link ${name}`, ms, ok)
    if (ms > SLOW) this.note({ code: 'link.slow', level: 'warn', text: `${name} ${ok ? '答得慢' : '等了很久，没有成'}`, ms })
  }

  /** Whether a connection to the server is there. @param {string} of whose, in our own words @param {boolean} isUp @param {string} [why] */
  connection(of, isUp, why = '') {
    const lostAt = this.#lost.get(of)
    if (isUp === (lostAt === undefined)) return
    this.step(`link ${of} ${isUp ? 'back' : 'lost'}`)
    if (!isUp) {
      this.#lost.set(of, this.#now())
      return this.note({ code: 'link.lost', level: 'warn', text: `${of}：${why}` })
    }
    this.#lost.delete(of)
    this.note({ code: 'link.back', level: 'info', text: of, ms: this.#now() - lostAt })
    this.lookAgain()
  }

  /** A line of the log of whoever runs this. @param {string} line @param {About} [about] */
  line(line, { what = line, error, code = 'log.line', level = error ? 'error' : 'warn', link } = {}) {
    try {
      const why = error === undefined ? '' : whyOf(error)
      if (link) return this.connection(link.of, link.isUp, why)
      this.note({ code, level, text: why ? `${what}：${why}` : what, stack: error?.stack })
    } catch {
      // As in `note`: whatever was thrown can throw by itself when one looks into it.
    }
  }

  /** @param {Said} said */
  note(said) {
    try {
      this.#note(said)
    } catch {
      // What cannot be told of is not to be in the way as well.
    }
  }

  #note({ code, level = 'error', text = '', stack = '', ms, times = 1, at = this.#now(), where = this.#where, trail }) {
    const now = this.#now()
    if (this.#isOver || this.#login === null || now < this.#deafUntil) return
    const known = this.#remembered({ code, level, text, stack, where })
    const isAgain = now < known.until
    const goesOn = !isAgain && now < known.until + known.lasts
    if (!isAgain) {
      // What does not end is told of less and less often.
      known.lasts = goesOn ? Math.min(known.lasts * 2, HOUR) : MINUTE
      known.until = now + known.lasts
    } else if (known.one?.isOpen) {
      known.one.entry.times += times
      if (ms !== undefined) known.one.entry.ms = Math.max(ms, known.one.entry.ms ?? 0)
      return
    }
    const steps = trail ?? this.#steps.list()
    known.one = this.#add({
      id: randomUUID(), at, where, level, code, ...known.said, times, ...(ms !== undefined && { ms: Math.round(ms) }),
      ...(level === 'error' && !isAgain && !goesOn && steps.length > 0 && { trail: steps.map((step) => (OUR_STEP.test(step.what) ? step : { ...step, what: this.#words(step.what, REPORT.what) })) })
    }, isAgain || goesOn ? known.until : now + (level === 'error' ? SOON : LATER))
  }

  /** What is known of the same one from before; it is only looked through for what is not to leave this computer where it was not told of lately. */
  #remembered({ stack, text, ...how }) {
    const rest = { ...how, text: String(text).slice(0, MOST_READ) }
    const raw = JSON.stringify([rest, String(stack).slice(0, 2_000)])
    const before = this.#lately.get(raw)
    if (before) return before
    const said = { text: this.#words(rest.text), ...(stack && { stack: stackForReport(String(stack)) }) }
    const clean = JSON.stringify([rest.code, rest.level, rest.where, said])
    const known = this.#lately.get(clean) ?? { said, until: 0, lasts: 0, one: null }
    for (const key of [raw, clean]) this.#lately.set(key, known)
    const now = this.#now()
    if (this.#lately.size > MOST_REMEMBERED) for (const [key, { until, lasts }] of this.#lately) if (until > 0 && now > until + lasts) this.#lately.delete(key)
    for (const key of this.#lately.keys()) {
      if (this.#lately.size <= MOST_REMEMBERED) break
      this.#lately.delete(key)
    }
    return known
  }

  /** Where that cannot be done, nothing of the words is told: that something went wrong, and which kind it is, still is. */
  #words = (text, most = REPORT.text) => {
    try {
      return wordsForReport(String(text), { names: this.#names, server: this.#login?.server ?? '', most })
    } catch {
      return NOT_CLEAN
    }
  }

  #add(entry, due) {
    const one = { entry, from: this.#from, due, size: Buffer.byteLength(JSON.stringify(entry)), isOpen: true }
    this.#waiting.push(one)
    let bytes = this.#waiting.reduce((sum, { size }) => sum + size, 0)
    while (this.#waiting.length > MOST_KEPT || bytes > MOST_BYTES) {
      const least = ['info', 'warn'].map((level) => this.#waiting.findIndex((other) => other.entry.level === level)).find((at) => at !== -1) ?? 0
      const [gone] = this.#waiting.splice(least, 1)
      gone.isOpen = false
      bytes -= gone.size
    }
    this.#plan()
    this.#writeSoon()
    return one
  }

  #plan() {
    this.#cancel()
    if (!this.#login || this.#isSending || this.#isOver || this.#waiting.length === 0) return
    const due = this.#waiting.reduce((first, one) => Math.min(first, one.due), Infinity)
    const wait = Math.max(due, this.#notBefore, this.#fullUntil) - this.#now()
    // Not longer than an hour at once: a timer cannot wait for more than some weeks.
    this.#cancel = this.#later(Math.min(Math.max(wait, 0), HOUR), () => (wait > HOUR ? this.#plan() : void this.#send()))
  }

  /** Of those that are due, as many as go at once, all from the same versions. */
  #batch() {
    const now = this.#now()
    const due = this.#waiting.filter((one) => one.due <= now)
    const batch = []
    let bytes = 0
    for (const one of due) {
      if (one.from !== due[0].from || batch.length === REPORT.entries || (batch.length > 0 && bytes + one.size > REPORT.bytes - BYTES_AROUND)) break
      batch.push(one)
      bytes += one.size + 1
    }
    return batch
  }

  async #send() {
    const login = this.#login
    if (!login || this.#isSending || this.#isOver) return
    this.#isSending = true
    /** @type {any[]} */
    let batch = []
    const isDone = () => { this.#waiting = this.#waiting.filter((one) => !batch.includes(one)) }
    try {
      await this.#look()
      login.takes ??= (await featuresOf(login.link))?.on.includes('reports') === true
      if (this.#login !== login) return
      if (!login.takes) return this.#isDeaf()
      for (batch = this.#batch(); batch.length > 0; batch = this.#batch()) {
        for (const one of batch) one.isOpen = false // it may arrive though nothing is heard of that, and must be the same one then
        const { until } = await login.link.call('POST', '/api/reports', { from: JSON.parse(batch[0].from ?? this.#from ?? '{}'), entries: batch.map(({ entry }) => entry) }, { timeout: LIMIT })
        if (this.#login !== login) return
        this.#failures = 0
        if (until) return void (this.#fullUntil = until)
        isDone()
      }
    } catch (error) {
      if (this.#login !== login) return
      if (error.code === 'no_route') return this.#isDeaf()
      // It is there and does not want these: it will not want them later either.
      if (error.status >= 400 && error.status < 500 && ![401, 429].includes(error.status) && error.code !== 'no_server') isDone()
      this.#notBefore = this.#now() + Math.min(TRY_AGAIN * 2 ** Math.min(this.#failures++, 10), SELDOM) * (1 - 0.4 * Math.random())
    } finally {
      this.#isSending = false
      this.#plan()
      this.#writeSoon()
    }
  }

  /** The server is from before this, or it is turned off there: then nothing is kept either, until it can have become another one. */
  #isDeaf() {
    this.#login.takes = this.#login.told = undefined
    this.#deafUntil = this.#now() + HOUR
    this.#waiting = []
    this.#lately.clear()
  }

  /** Which versions there are here, and tells that where it is not what was told last. */
  async #look() {
    const login = this.#login
    if (this.#now() - this.#lookedAt >= LOOK_AGAIN || !this.#from) {
      this.#lookedAt = this.#now()
      const versions = await this.#versions().catch(() => ({}))
      const tools = Object.fromEntries(Object.entries(versions.tools ?? {}).filter(([, version]) => version))
      this.#from = JSON.stringify({ place: this.#place, computer: hashOf(`${hostname()} ${homedir()}`), ...versions, os: `${platform()} ${arch()} ${release()}`.slice(0, 60), tools })
    }
    if (!login || login !== this.#login || login.told === this.#from || this.#deafUntil > this.#now()) return
    const isFirst = login.told === undefined
    login.told = this.#from
    for (const one of this.#waiting) one.from ??= this.#from
    this.note({ code: 'env.now', level: 'info', text: isFirst ? '启动' : '有的版本变了' })
  }

  #writeSoon() {
    if (this.#cancelWrite || this.#isOver || (this.#waiting.length === 0 && !this.#isWritten)) return
    this.#cancelWrite = this.#later(WRITE_AFTER, () => {
      this.#cancelWrite = null
      this.writeNow()
    })
  }

  /** All at once, also for a program that ends in this moment: with one that is still being written, what was taken away meanwhile would be there again. */
  writeNow() {
    if (this.#login === null || this.#isOver || (this.#waiting.length === 0 && !this.#isWritten)) return
    if (this.#waiting.length === 0) return this.#erase()
    try {
      this.#isWritten = true
      mkdirSync(path.dirname(this.#file), { recursive: true, mode: 0o700 })
      writeFileSync(this.#file, this.#kept(), { mode: 0o600 })
    } catch {
      // On a full disk, they are told of from memory.
    }
  }

  /** Without a login it ended before that was read: the next one that is read here is the same. */
  #kept() {
    return JSON.stringify({ key: this.#login?.key ?? null, waiting: this.#waiting.map(({ entry, from }) => ({ entry, from: from ?? this.#from })) })
  }

  #erase() {
    this.#isWritten = false
    try {
      rmSync(this.#file, { force: true })
    } catch {
      // It says of which login it is.
    }
  }

  #read(key) {
    try {
      const { key: whose, waiting } = JSON.parse(readFileSync(this.#file, 'utf8'))
      if (whose !== key && whose !== null) return []
      const due = this.#now() + Math.random() * SPREAD
      return waiting.filter(({ entry }) => typeof entry?.id === 'string').slice(-MOST_KEPT).map(({ entry, from }) => ({ entry, from, due, size: Buffer.byteLength(JSON.stringify(entry)), isOpen: false }))
    } catch {
      return [] // nothing was kept, or nothing that can be read
    }
  }
}

/**
 * Hears of an error that nobody caught, right before the program ends by it, which it does as before.
 * @param {Reports} reports @param {Code} code @returns ends that
 */
export function watchUncaught(reports, code) {
  const heard = (error, text) => {
    reports.note({ code, text: `${text}${whyOf(error)}`, stack: error?.stack })
    reports.writeNow()
  }
  const thrown = (error) => heard(error, '')
  const refused = (error) => heard(error, '没有人接的 Promise：')
  process.on('uncaughtExceptionMonitor', thrown)
  // Whoever listens to this one keeps the program from ending by it: only where somebody does anyway, who then ends it.
  if (process.listenerCount('unhandledRejection') > 0) process.prependListener('unhandledRejection', refused)
  return () => {
    process.off('uncaughtExceptionMonitor', thrown)
    process.off('unhandledRejection', refused)
  }
}
