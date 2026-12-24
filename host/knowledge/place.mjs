/**
 * Where a computer keeps its copy of the team's knowledge: in a folder of its own in the person's home, beside this program's
 * other notes. It is in no repository. The copy is for when the team server cannot be reached, and for a session that is
 * not open to the whole team: what is looked for in there does not leave this computer.
 *
 * It belongs to one member at one server, and counts only while they are signed in here: with their login it is gone at
 * once, also where the server cannot be asked. What nobody has renewed for a while does not count either: whoever was put
 * out of the team while this computer was off never heard of it.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export const FOLDER = path.join(homedir(), '.orca-team-sessions', 'knowledge')
/** Whose copy counts here, for a command that runs while no program is there that is signed in: `{ key, login }`. */
const NOW = path.join(FOLDER, 'now.json')
const COPY = /^list(?:-[0-9a-f]+)?\.json$/
const KEPT_FOR = 14 * 86_400_000
const mark = (...words) => createHash('sha256').update(words.join('\n')).digest('hex').slice(0, 24)
const loginOf = ({ server, token }) => mark(server, token ?? '')
const fileOf = (key) => path.join(FOLDER, `list-${key}.json`)

/** Of the program that this is a part of: with which login it looks after a copy, and which one. null: it is none, but a command alone. @type {{ login: string, key: string | null } | null} */
let mine = null

/** A login begins here. Until the server has given something for it, only a copy counts that was made with the very same. @param {{ server: string, token?: string }} link */
export function beginCopy(link) {
  const [login, noted] = [loginOf(link), readJson(NOW)]
  mine = { login, key: noted?.login === login ? noted.key : null }
  if (noted && noted.login !== login) rmSync(NOW, { force: true })
  for (const name of filesIn(FOLDER)) if (COPY.test(name) && (name === 'list.json' || Date.now() - statSync(path.join(FOLDER, name)).mtimeMs > KEPT_FOR)) rmSync(path.join(FOLDER, name), { force: true })
}

/** @param {{ server: string, token?: string }} link @param {{ at: number, owner?: string, entries: object[] }} handed what the server gave for this login */
export function keepCopy(link, handed) {
  const login = loginOf(link)
  if (mine?.login !== login) return // it has ended while the server was answering
  const key = mark(link.server, handed.owner ?? login)
  writePrivately(fileOf(key), JSON.stringify(handed))
  writePrivately(NOW, JSON.stringify({ key, login }))
  mine = { login, key }
}

/** The login has ended, or the team has no knowledge any more: nothing of it is left here. @param {{ server: string, token?: string }} [link] of which login; another one can have begun by now, and keeps what it has */
export function forgetCopy(link) {
  if (link && mine && mine.login !== loginOf(link)) return
  const key = mine ? mine.key : readJson(NOW)?.key
  if (typeof key === 'string') rmSync(fileOf(key), { force: true })
  if (readJson(NOW)?.key === key) rmSync(NOW, { force: true })
  mine = { login: '', key: null }
}

/** @returns {{ at: number, entries: any[] } | null} the copy of whoever is signed in here now */
export function copyHere() {
  const key = mine ? mine.key : readJson(NOW)?.key
  if (typeof key !== 'string' || !/^[0-9a-f]+$/.test(key)) return null
  const kept = readJson(fileOf(key))
  return Array.isArray(kept?.entries) && Date.now() - statSync(fileOf(key)).mtimeMs < KEPT_FOR ? kept : null
}

function filesIn(folder) {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

/** null where there is no such file, or nothing that can be read. */
export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** All of it or nothing: whoever reads it meanwhile has the one of before. */
export function writePrivately(file, text) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const draft = `${file}.${process.pid}.${randomBytes(3).toString('hex')}`
  try {
    writeFileSync(draft, text, { mode: 0o600 })
    renameSync(draft, file)
  } catch (error) {
    rmSync(draft, { force: true })
    throw error
  }
}
