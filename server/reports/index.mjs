/**
 * What went wrong at anybody's computer, so that whoever looks into it finds it here, and does not have to ask for a
 * picture: which step failed, why, and in which version. A plugin reports it by itself, to the server of its own team only, and
 * says nothing of what somebody works on (`host/report-words.mjs`). What this server writes into its own log is here as well.
 *
 * Administrators read all of it, everybody else what came from their own computers; `node server/reports.mjs` puts together what is
 * the same. It is no part of what people do: that nothing is kept here, or that this is turned off, changes nothing else.
 * What a block is made of, `../blocks.mjs` says.
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { arch, platform, release } from 'node:os'
import path from 'node:path'
import { RELEASE } from '../../host/release.mjs'
import { REPORT, stackForReport, wordsForReport } from '../../host/report-words.mjs'
import { every, now } from '../clock.mjs'
import { pageSize, Refusal } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { createKept, REPORTS_FILE } from './kept.mjs'
import { entriesFrom, originFrom } from './taking-in.mjs'

const MINUTE = 60_000
/** So many at once are read at most. */
const PAGE = 200
/** Of so many different lines the server knows that it wrote them a moment ago. */
const LINES = 200
/** Where the server itself reports. */
const HERE = { person: '', login: 'server', from: { place: 'server', computer: '', plugin: versionHere(), program: RELEASE, orca: '', os: `${platform()} ${arch()} ${release()}`, tools: { node: process.version } } }

/** @type {import('../blocks.mjs').Block} */
export const reports = { name: 'reports', create }

/** @param {import('../blocks.mjs').Needs} needs */
function create({ store, log, isOn }) {
  const file = store.file()
  let isSaying = false
  const kept = createKept({ file: file && path.join(path.dirname(file), REPORTS_FILE), say })
  /** What this server wrote into its log -> which report that is, and since when. */
  const written = new Map()
  const tidy = () => unasked(log, () => kept.tidy(store.listUsers().map(({ id }) => id)))
  tidy()
  const stop = every(10 * MINUTE, tidy)
  if (isOn()) note({ level: 'info', code: 'env.now', text: '服务器启动' })

  return {
    routes: [
      ['POST', '/api/reports', { most: REPORT.bytes }, ({ user, body }) => take(user, body)],
      ['GET', '/api/reports', { kind: 'app' }, ({ user, query }) => list(user, query)]
    ],
    logged,
    // What they reported goes with them. Where that cannot be written now, `tidy` does it later.
    left: (userId) => store.afterwards(() => kept.forget(userId)),
    stop() {
      stop()
      kept.close()
    }
  }

  async function take(user, body) {
    if (!Array.isArray(body.entries)) throw new Refusal(400, 'bad_input', 'entries 不对')
    const [from, entries] = [originFrom(body.from), await entriesFrom(body.entries)]
    // They can have been removed while this was read, and what they reported before is deleted by now.
    if (store.findUser(user.id)?.leftAt) return { taken: 0 }
    const { taken, until } = readable(kept.add({ person: user.id, login: user.loginId ?? user.id, from }, entries))
    return { taken, ...(until && { until }) }
  }

  function list(user, { since, before, level, where, person, code, plugin, limit }) {
    const asked = { since: moment(since), before: moment(before), level, where, code, plugin, person: user.isAdmin ? person : user.id }
    const size = pageSize(limit, PAGE)
    const found = readable(kept.list(asked, size + 1))
    const names = new Map(store.listUsers().map(({ id, name }) => [id, name]))
    return {
      reports: found.slice(0, size).map((report) => ({ ...report, person: report.person ? { id: report.person, name: names.get(report.person) ?? '' } : null })),
      next: found.length > size ? found[size - 1].seq : null
    }
  }

  /** A line that the server wrote into its log, or an error that ended it. The same one is counted for a minute. */
  function logged(line, code = 'log.line') {
    if (isSaying) return
    const before = written.get(line)
    if (before && now() - before.since < MINUTE && kept.again(before.seq, now())) return
    const calls = /\n\s+at /.exec(line)?.index ?? line.length
    const isError = calls < line.length || code !== 'log.line'
    const seq = note({ level: isError ? 'error' : 'warn', code, text: wordsForReport(line.slice(0, calls)), stack: stackForReport(line.slice(calls)) })
    if (written.size >= LINES) written.clear()
    if (seq) written.set(line, { seq, since: now() })
  }

  function note({ level, code, text, stack = '' }) {
    return kept.add(HERE, [{ id: randomUUID(), at: now(), where: 'server', level, code, text, stack, times: 1, ms: null, trail: [] }])?.last
  }

  /** That this cannot be kept is a line in the log like any other, but none to be kept. */
  function say(line) {
    isSaying = true
    try {
      log(line)
    } finally {
      isSaying = false
    }
  }
}

/** @template T @param {T | null} found @returns {T} */
function readable(found) {
  if (found === null) throw new Refusal(503, 'unavailable', '运行日志现在存不了，也读不了，原因写在服务器自己的日志里')
  return found
}

/** A number as it stands in an address, or nothing. */
const moment = (asked) => (Number.isSafeInteger(Number(asked)) && Number(asked) > 0 ? Number(asked) : undefined)

function versionHere() {
  return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version
}
