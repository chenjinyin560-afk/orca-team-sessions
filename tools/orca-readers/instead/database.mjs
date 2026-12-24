/**
 * Instead of Orca's `sync-database.ts`, which also makes databases and writes them. This one opens a database of another
 * program to read it, and has nothing to write with: it takes questions, and the beginning and the end of a look at one
 * state of it. Node has what it needs from 22.13 on; before that, whoever asks is told so (`no_database_reader`).
 */
import { note } from '../native-chat/transcript-filesystem/wsl-transcript-fs-access'

const sqlite = () => process.getBuiltinModule?.('node:sqlite')
export const isSqliteAvailable = () => sqlite() !== undefined

/** For our own questions to a database of another program. It waits a moment for one that is just being written. */
export const openToRead = (path) => new SyncDatabase(path, { timeout: 1500 })

/** What may be asked for without an answer. */
const ONE_STATE = /^\s*(?:BEGIN|COMMIT|ROLLBACK)\s*;?\s*$/i
const QUESTION = /^\s*(?:SELECT|WITH|PRAGMA\s+(?:schema_version\s*;?\s*$|(?:table_info|table_xinfo|index_list)\s*\())/i

export default class SyncDatabase {
  #database

  constructor(path, { timeout = 0, readBigInts = false } = {}) {
    if (!isSqliteAvailable()) throw Object.assign(new Error('This Node cannot read databases'), { code: 'no_database_reader' })
    note(path)
    note(`${path}-wal`) // where what was written last stands until it is put into the database itself
    this.#database = new (sqlite().DatabaseSync)(path, { readOnly: true, timeout, readBigInts })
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
