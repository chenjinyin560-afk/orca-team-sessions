/**
 * Instead of Orca's `sync-database.ts`, which also makes databases and writes them. This one opens a database of another
 * program to read it, and has nothing to write with: it takes questions, and the beginning and the end of a look at one
 * state of it. Node has what it needs from 22.13 on; before that, whoever asks is told so (`no_database_reader`).
 */
import { closeSync, existsSync, openSync, readSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { note } from '../native-chat/transcript-filesystem/wsl-transcript-fs-access'

const sqlite = () => process.getBuiltinModule?.('node:sqlite')
export const isSqliteAvailable = () => sqlite() !== undefined

/** For our own questions to a database of another program. It waits a moment for one that is just being written. */
export const openToRead = (path) => new SyncDatabase(path, { timeout: 1500 })

/**
 * Opens a database so that nothing is left beside it. SQLite puts two files there (`-wal`, `-shm`), also for one that only
 * reads, and who only reads cannot take them away again. While its own program has it open, they are there anyway. Once that has
 * closed it they are gone, and all that was written is in the database itself: so it is read as a file that does not change.
 */
function databaseAt(path, options) {
  const { DatabaseSync } = sqlite()
  const address = pathToFileURL(path)
  // Of an address on another computer SQLite knows nothing.
  if (address.host || existsSync(`${path}-wal`) || !hasNewsBeside(path)) return new DatabaseSync(path, options)
  address.search = 'immutable=1'
  try {
    return new DatabaseSync(address, options)
  } catch (error) {
    if (error.code !== 'ERR_INVALID_ARG_TYPE') throw error
    return new DatabaseSync(path, options) // Node takes an address from 22.15 on
  }
}

/** Whether this is a database of the kind that has what is new in a file beside it: it says so near its beginning, once for who writes it and once for who reads it. */
function hasNewsBeside(path) {
  const how = Buffer.alloc(2)
  try {
    const file = openSync(path)
    try {
      readSync(file, how, 0, how.length, 18)
    } finally {
      closeSync(file)
    }
  } catch {
    return false // what is the matter with it, SQLite says better
  }
  return how.every((one) => one === 2)
}

/** What may be asked for without an answer. */
const ONE_STATE = /^\s*(?:BEGIN|COMMIT|ROLLBACK)\s*;?\s*$/i
const QUESTION = /^\s*(?:SELECT|WITH|PRAGMA\s+(?:schema_version\s*;?\s*$|(?:table_info|table_xinfo|index_list)\s*\())/i

export default class SyncDatabase {
  #database

  constructor(path, { timeout = 0, readBigInts = false } = {}) {
    if (!isSqliteAvailable()) throw Object.assign(new Error('This Node cannot read databases'), { code: 'no_database_reader' })
    note(path)
    note(`${path}-wal`) // where what was written last stands until it is put into the database itself
    this.#database = databaseAt(path, { readOnly: true, timeout, readBigInts })
    this.#database.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF')
  }

  /** What Orca asks for here is so already. */
  pragma(what) {
    if (what !== 'query_only = ON') throw new Error('A reader only asks')
  }

  exec(sql) {
    if (!ONE_STATE.test(sql)) throw new Error('A reader only asks')
    this.#database.exec(sql)
  }

  prepare(sql) {
    if (!QUESTION.test(sql)) throw new Error('A reader only asks')
    return this.#database.prepare(sql)
  }

  close() {
    this.#database.close()
  }
}
