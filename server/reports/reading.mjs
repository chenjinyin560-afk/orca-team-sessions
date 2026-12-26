/** Reading what was reported: for the server, and for `node server/reports.mjs`, which reads the same file by itself. */
import { createHash } from 'node:crypto'

/** `person`: whose computer it was, '' for the server itself. `came`: when it got here, which can be long after `at`. */
const COLUMNS = 'seq, person, id, at, came_at AS came, part, level, code, text, stack, times, ms, trail, origin'
const LEVELS = ['error', 'warn', 'info']

/**
 * @typedef {object} Report
 * @property {number} seq in the order in which they came
 * @property {string} person
 * @property {string} id
 * @property {number} at
 * @property {number} came
 * @property {string} where
 * @property {string} level
 * @property {string} code
 * @property {string} text
 * @property {string} stack
 * @property {number} times
 * @property {number | null} ms
 * @property {{ at: number, what: string, ms?: number, ok?: boolean }[]} trail what was done before, the last of it last
 * @property {{ place: string, plugin: string }} from
 */
/**
 * @typedef {object} Asked what is looked for; whatever is not said counts for nothing
 * @property {number} [since] what came from then on
 * @property {number} [before] what came before the one with this `seq`
 * @property {string} [person]
 * @property {string} [level]
 * @property {string} [where]
 * @property {string} [code]
 * @property {string} [plugin] a version
 */

const isOwn = /(?:src|host|server)\/[\w./-]+/

/**
 * What makes one failure the same as another, whoever it happens to: the same words but for the numbers in them, out of the same
 * function. Where in a file that is changes with every version.
 * @param {{ where: string, code: string, text: string, stack: string }} report
 */
export function kindOf({ where, code, text, stack }) {
  const calls = stack.split('\n')
  const from = (calls.find((call) => isOwn.test(call)) ?? calls[0]).replace(/(?::\d+){1,2}(?=\)?$)/, '')
  const words = text.replace(/#[0-9a-f]{8}\b/g, '#').replace(/\d+/g, '0')
  return createHash('sha256').update(JSON.stringify([where, code, words, from])).digest('hex').slice(0, 12)
}

/** @param {Asked} asked */
function conditions({ since, before, person, level, where, code, plugin }) {
  const all = Object.entries({ 'came_at >= ?': since, 'seq < ?': before, 'person = ?': person, 'level = ?': level, 'part = ?': where, 'code = ?': code, 'plugin = ?': plugin })
    .filter(([, value]) => value !== undefined)
  return { sql: all.length > 0 ? `WHERE ${all.map(([sql]) => sql).join(' AND ')}` : '', values: all.map(([, value]) => value) }
}

/** @returns {Report} */
const asReport = ({ part, trail, origin, ...row }) => ({ ...row, where: part, trail: JSON.parse(trail), from: JSON.parse(origin) })

/**
 * The newest first.
 * @param {(sql: string) => import('node:sqlite').StatementSync} prepared @param {Asked} asked @param {number} limit
 */
export function readReports(prepared, asked, limit) {
  const { sql, values } = conditions(asked)
  return prepared(`SELECT ${COLUMNS} FROM reports ${sql} ORDER BY seq DESC LIMIT ?`).all(...values, limit).map(asReport)
}

/** Whose computers something came from since then, '' for the server itself, and in which versions of the plugin. */
export function readWhose(prepared, { since = 0 }) {
  const each = (column) => prepared(`SELECT DISTINCT ${column} AS one FROM reports WHERE came_at >= ? ORDER BY one`).all(since).map(({ one }) => one)
  return { people: each('person'), versions: each('plugin').filter(Boolean) }
}

/** What the program that uses this login said last of itself and of its computer. @returns {Report['from'] | null} */
export function readOrigin(prepared, login) {
  const { origin } = prepared('SELECT origin FROM reports WHERE login = ? ORDER BY came_at DESC, seq DESC LIMIT 1').get(login) ?? {}
  return origin ? JSON.parse(origin) : null
}

/**
 * Each kind once, with the newest of it: what is worst first, and then what was there most often.
 * @param {(sql: string) => import('node:sqlite').StatementSync} prepared @param {Asked} asked
 * @returns {{ kind: string, times: number, people: string[], versions: string[], first: number, last: number, newest: Report }[]}
 */
export function readKinds(prepared, asked) {
  const { sql, values } = conditions(asked)
  const newest = prepared(`SELECT ${COLUMNS} FROM reports WHERE seq = ?`)
  const listed = (joined) => joined.split(',').filter(Boolean).sort()
  return prepared(`
    SELECT kind, sum(times) AS times, group_concat(DISTINCT person) AS people, group_concat(DISTINCT plugin) AS versions, min(at) AS first, max(at) AS last, max(seq) AS seq
    FROM reports ${sql} GROUP BY kind`).all(...values)
    .map(({ seq, people, versions, ...kind }) => ({ ...kind, people: listed(people), versions: listed(versions), newest: asReport(newest.get(seq)) }))
    .sort((one, other) => LEVELS.indexOf(one.newest.level) - LEVELS.indexOf(other.newest.level) || other.times - one.times || other.last - one.last)
}
