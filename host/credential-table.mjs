/**
 * The keys that an agent keeps in a database. Of the ones that are known to do so, each has them in a table of their own:
 * OpenCode since its second version (`credential`, `account`, `control_account`), OMP (`auth_credentials`) and Kiro
 * (`auth_kv`). Cursor's editor has them among all else that its window notes, under names that begin alike. The rest of such
 * a database, as the conversations of sessions that nobody shared, is never read here.
 */
import { open } from 'node:fs/promises'
import { isSqliteAvailable, openToRead } from './vendor/orca-readers/readers.mjs'

const BEGINS = 'SQLite format 3\0'
const TABLES = ['credential', 'account', 'control_account', 'auth_credentials', 'auth_kv']
/** In these a row says by its name what it is, and that is no key. */
const NAMES = ['key', 'id', 'name', 'label']

/** By what it begins with: it can have any name. */
export async function isDatabase(file) {
  const handle = await open(file)
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(BEGINS.length), 0, BEGINS.length, 0)
    return buffer.toString('latin1', 0, bytesRead) === BEGINS
  } finally {
    await handle.close()
  }
}

/** @returns {string} what stands in those tables, as one JSON text @throws on a Node that reads no databases: nobody knows what is in there */
export function credentialsIn(file) {
  if (!isSqliteAvailable()) throw new Error('This Node reads no databases')
  const database = openToRead(file)
  try {
    const all = (sql, ...values) => database.prepare(sql).all(...values)
    const there = new Set(all("SELECT name FROM sqlite_master WHERE type = 'table'").map(({ name }) => name))
    const rows = TABLES.filter((table) => there.has(table)).flatMap((table) => all(`SELECT * FROM ${table}`).map(plain))
    const ofCursor = there.has('ItemTable') ? all("SELECT key, value FROM ItemTable WHERE key >= 'cursorAuth/' AND key < 'cursorAuth0'").map(({ key, value }) => ({ [key.split('/').at(-1)]: said(value) })) : []
    return JSON.stringify([...rows, ...ofCursor])
  } finally {
    database.close()
  }
}

const plain = (row) => Object.fromEntries(Object.entries(row).filter(([name]) => !NAMES.includes(name)).map(([name, value]) => [name, said(value)]))

/** What is in one field: a text, or JSON that was written into it. */
function said(value) {
  const text = value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value ?? '')
  if (!/^\s*[[{"]/.test(text)) return text
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
