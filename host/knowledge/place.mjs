/**
 * Where a computer keeps its copy of the team's knowledge: in a folder of its own in the person's home, beside this program's
 * other notes. It is in no repository. All that is looked for is looked for in here, so that it does not leave this
 * computer; and it is what there is when the team server cannot be reached.
 *
 * It belongs to one member at one server, and counts only while they are signed in here: with their login it is gone at
 * once, also where the server cannot be asked. What nobody has renewed for a while does not count either: whoever was put
 * out of the team while this computer was off never heard of it.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { onceFreeNow } from '../in-use.mjs'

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
  if (mine?.login !== login) return // that has ended while the server was answering
  const key = mark(link.server, handed.owner ?? login)
  writePrivately(fileOf(key), JSON.stringify(handed))
  writePrivately(NOW, JSON.stringify({ key, login }))
  mine = { login, key }
}

/** The team has no knowledge now, as somebody has turned it off: what is here goes. The login is what it was, and so a copy can come again. @param {{ server: string, token?: string }} link */
export function clearCopy(link) {
  if (mine?.login !== loginOf(link)) return // another one has begun by now, and keeps what it has
  removeCopy()
  mine = { ...mine, key: null }
}

/** The login has ended: nothing of it is left here, and what the server still answers to it is not written down any more. @param {{ server: string, token?: string }} [link] of which login; without one, whichever it is */
export function forgetCopy(link) {
  if (link && mine && mine.login !== loginOf(link)) return
  removeCopy()
  mine = { login: '', key: null }
}

function removeCopy() {
  const noted = readJson(NOW)
  const key = mine ? mine.key : noted?.key
  if (typeof key === 'string') rmSync(fileOf(key), { force: true })
  if (noted?.key === key) rmSync(NOW, { force: true })
}

/** For somebody who is signed in here and has nothing looked after on this computer: a copy all the same, once they need it. @param {Parameters<typeof keepCopy>} given */
export function takeCopy(...given) {
  if (!mine?.login) beginCopy(given[0])
  keepCopy(...given)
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
    onceFreeNow(() => renameSync(draft, file))
  } catch (error) {
    rmSync(draft, { force: true })
    throw error
  }
}
