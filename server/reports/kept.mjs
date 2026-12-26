/**
 * What was reported, in a file of its own beside the data of the team: `reports.db`. Nothing else of the server needs it. Where
 * it cannot be opened or written, the server says so once in its own log and goes on, and tries again a while later; whoever
 * brings or asks for something meanwhile hears that. No backup has to have it.
 */
import { DatabaseSync } from 'node:sqlite'
import { now } from '../clock.mjs'
import { kindOf, readKinds, readOrigin, readReports, readWhose } from './reading.mjs'

/** Beside `team-sessions.db`. */
export const REPORTS_FILE = 'reports.db'
const [MINUTE, DAY] = [60_000, 86_400_000]
export const KEPT = {
  /** For how long, and how much of all together: the oldest goes first. */
  time: 30 * DAY,
  bytes: 200 * 1024 * 1024,
  /** So many of one login within a day: that is one Orca, or one computer behind SSH or in WSL. */
  aDay: 2_000
}
/** So many go at once when there are too many or too old ones: whoever wants something else of the server does not notice. */
const GO_AT_ONCE = 100
/** Pages of the file that are given back at once, likewise. */
const PAGES_AT_ONCE = 1_000
const TRY_AGAIN = MINUTE
/** The numbers of errors from SQLite where the file itself is broken. */
const BROKEN = [11, 26]

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS reports (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, person TEXT NOT NULL, id TEXT NOT NULL, login TEXT NOT NULL, came_at INTEGER NOT NULL, at INTEGER NOT NULL,
    part TEXT NOT NULL, level TEXT NOT NULL, code TEXT NOT NULL, text TEXT NOT NULL, stack TEXT NOT NULL, times INTEGER NOT NULL, ms INTEGER, trail TEXT NOT NULL,
    plugin TEXT NOT NULL, origin TEXT NOT NULL, kind TEXT NOT NULL, UNIQUE (person, id));
  CREATE INDEX IF NOT EXISTS reports_by_time ON reports (came_at);
  CREATE INDEX IF NOT EXISTS reports_by_login ON reports (login, came_at);`

/**
 * Every one of these gives null where there is nothing to read or write now.
 * @param {{ file: string, say: (line: string) => void, limits?: Partial<typeof KEPT> }} place `file`: '' for none, as in a test. `say`: into the server's own log
 */
export function createKept({ file, say, limits: other = {} }) {
  const limits = { ...KEPT, ...other }
  /** @type {DatabaseSync | null} */
  let data = null
  let statements = new Map()
  /** When to try again, once it failed. */
  let next = 0
  let isSaid = false
  let isOver = false
  return {
    add: (whose, entries) => use(() => together(() => add(whose, entries))),
    again: (seq, at) => use(() => prepared('UPDATE reports SET times = times + 1, at = ? WHERE seq = ?').run(at, seq).changes > 0),
    list: (asked, limit) => use(() => readReports(prepared, asked, limit)),
    kinds: (asked) => use(() => readKinds(prepared, asked)),
    whose: (asked) => use(() => readWhose(prepared, asked)),
    origin: (login) => use(() => readOrigin(prepared, login)),
    forget: (person) => use(() => forget(person)),
    tidy: (members) => use(() => tidy(members)),
    close
  }

  /** @template T @param {() => T} work @returns {T | null} */
  function use(work) {
    if (isOver || (!data && now() < next)) return null
    try {
      data ??= opened()
      const result = work()
      isSaid = false
      return result
    } catch (error) {
      letGo()
      next = now() + TRY_AGAIN
      if (!isSaid) {
        isSaid = true
        say(`运行日志存不了，别的都照常。文件 ${file} ${BROKEN.includes(error.errcode) ? '坏了：把它删掉，一分钟以后会自己新建一个，不用重启' : `用不了，过一分钟再试：${error.message}`}`)
      }
      return null
    }
  }

  function opened() {
    const made = new DatabaseSync(file || ':memory:')
    try {
      // The file gets smaller again only where it was made for that, before its first table.
      made.exec('PRAGMA auto_vacuum = INCREMENTAL; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 100; PRAGMA secure_delete = ON;')
      made.exec(SCHEMA)
      return made
    } catch (error) {
      made.close()
      throw error
    }
  }

  function letGo() {
    statements = new Map()
    try {
      data?.close()
    } catch {
      // It is given up either way.
    }
    data = null
  }

  function close() {
    isOver = true
    letGo()
  }

  function prepared(sql) {
    if (!statements.has(sql)) statements.set(sql, data.prepare(sql))
    return statements.get(sql)
  }

  /** All of it or nothing: what fails here has the file closed, which undoes it. */
  function together(work) {
    data.exec('BEGIN IMMEDIATE')
    const result = work()
    data.exec('COMMIT')
    return result
  }

  /**
   * @param {{ person: string, login: string, from: { plugin: string } }} whose
   * @param {Omit<import('./reading.mjs').Report, 'seq' | 'person' | 'came' | 'from'>[]} entries as they are read later: nothing is cleaned here
   * @returns {{ taken: number, until?: number, last?: number }} how many of them were not here before; `until`: this login has reported enough for a day, and the rest can come then; `last`: the `seq` of the last one
   */
  function add({ person, login, from }, entries) {
    const [came, origin] = [now(), JSON.stringify(from)]
    const isHere = prepared('SELECT 1 FROM reports WHERE person = ? AND id = ?')
    const insert = prepared(`INSERT INTO reports (person, id, login, came_at, at, part, level, code, text, stack, times, ms, trail, plugin, origin, kind) VALUES (${Array(16).fill('?').join(', ')})`)
    let { count } = prepared('SELECT count(*) AS count FROM reports WHERE login = ? AND came_at > ?').get(login, came - DAY)
    const result = { taken: 0 }
    for (const entry of entries) {
      if (isHere.get(person, entry.id)) continue
      if (count >= limits.aDay) {
        result.until = roomFrom(login, came - DAY, count)
        break
      }
      const { id, at, where, level, code, text, stack, times, ms, trail } = entry
      result.last = Number(insert.run(person, id, login, came, Math.min(at, came), where, level, code, text, stack, times, ms, JSON.stringify(trail), from.plugin, origin, kindOf(entry)).lastInsertRowid)
      result.taken++
      count++
    }
    makeRoom()
    return result
  }

  /** When one more of this login is not too many any more. */
  function roomFrom(login, since, count) {
    return prepared('SELECT came_at AS came FROM reports WHERE login = ? AND came_at > ? ORDER BY came_at LIMIT 1 OFFSET ?').get(login, since, count - limits.aDay).came + DAY
  }

  function makeRoom() {
    while (bytes() > limits.bytes && prepared('DELETE FROM reports WHERE seq IN (SELECT seq FROM reports ORDER BY seq LIMIT ?)').run(GO_AT_ONCE).changes > 0);
  }

  /** Of what is in the file, without what is free in it. */
  function bytes() {
    const { used, size } = prepared('SELECT page_count - freelist_count AS used, page_size AS size FROM pragma_page_count, pragma_freelist_count, pragma_page_size').get()
    return used * size
  }

  /**
   * What is too old goes, and what is of nobody who is in the team: somebody can have left while this could not be written.
   * @param {string[]} members their ids
   */
  function tidy(members) {
    const isIn = new Set(['', ...members])
    for (const { person } of prepared('SELECT DISTINCT person FROM reports').all()) if (!isIn.has(person)) forget(person)
    prepared('DELETE FROM reports WHERE seq IN (SELECT seq FROM reports WHERE came_at < ? ORDER BY came_at LIMIT ?)').run(now() - limits.time, GO_AT_ONCE)
    data.exec(`PRAGMA incremental_vacuum(${PAGES_AT_ONCE})`)
  }

  /** Nothing of what they reported is left, also not in the file that SQLite writes to first. */
  function forget(person) {
    if (prepared('DELETE FROM reports WHERE person = ?').run(person).changes > 0) data.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }
}
