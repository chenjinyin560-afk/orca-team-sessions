/**
 * Where a computer keeps its copy of the team's knowledge: in a folder of its own in the person's home, beside this program's
 * other notes. It is in no repository. The copy is only for when the team server cannot be reached.
 */
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export const FOLDER = path.join(homedir(), '.orca-team-sessions', 'knowledge')
/** The entries that are in use, as the server gave them last: `{ at, entries }`. */
export const LIST = path.join(FOLDER, 'list.json')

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
