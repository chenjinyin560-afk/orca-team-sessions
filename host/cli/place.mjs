/**
 * Where a computer has what belongs to the command `team`: a folder of this person's own, in which nobody else can look.
 * The programs that answer it, Orca with the plugin or the one that Orca started on a computer behind SSH or in WSL, note
 * there where they listen, each in a file of its own, as two of them can run at a time.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, hostname, tmpdir } from 'node:os'
import path from 'node:path'
import { onceFreeNow } from '../in-use.mjs'

const FOLDER = path.join(homedir(), '.orca-team-sessions')
export const DOORS = path.join(FOLDER, 'cli')
/** The command is always at this path, whatever is updated: agents ask once whether they may run it. */
export const BIN = path.join(FOLDER, 'bin')
/** As it is written for an agent: each of the shells that agents use finds the program by this, on any system. */
export const TEAM = '~/.orca-team-sessions/bin/team'
/** What was attached to drafts and has not gone out, and the pictures of defects that somebody looked at. */
export const FILES = path.join(DOORS, 'files')

const OWN = { recursive: true, mode: 0o700 }
/** Computers can share this folder, and what one of them listens on, the others cannot reach. */
const HERE = createHash('sha256').update(hostname()).digest('hex').slice(0, 8)
const NOTE = new RegExp(`^door-${HERE}-(\\d+)\\.json$`)
/** Longer than this, no system takes the name of a socket. */
const LONGEST = 100

/** All of it or nothing: whoever reads it meanwhile has the one of before. What says the same already is left alone, as somebody may be running it. */
export function writePrivately(file, text, mode = 0o600) {
  if (isSame(file, text)) return
  mkdirSync(path.dirname(file), OWN)
  const beside = `${file}.${process.pid}.${randomBytes(3).toString('hex')}`
  try {
    writeFileSync(beside, text, { mode })
    onceFreeNow(() => renameSync(beside, file))
  } catch (error) {
    rmSync(beside, { force: true })
    throw error
  }
}

function isSame(file, text) {
  try {
    return readFileSync(file, 'utf8') === text
  } catch {
    return false
  }
}

/** Something new to listen on: on Windows a pipe with a name that nobody can guess, elsewhere a socket in a folder of this person's own. */
export function newEndpoint() {
  const name = randomBytes(6).toString('hex')
  if (process.platform === 'win32') return `\\\\.\\pipe\\orca-team-sessions-${randomBytes(16).toString('hex')}`
  mkdirSync(DOORS, OWN)
  const usual = path.join(DOORS, `${HERE}-${process.pid}-${name}.sock`)
  return Buffer.byteLength(usual) <= LONGEST ? usual : path.join(mkdtempSync(path.join(tmpdir(), 'team-')), 's')
}

/** @typedef {{ endpoint: string, key: string, pid: number, place: string, orca: string | null }} Door */
const noteOf = (pid) => path.join(DOORS, `door-${HERE}-${pid}.json`)
/** @param {Door} door */
export const noteDoor = (door) => writePrivately(noteOf(door.pid), JSON.stringify(door))
export const forgetDoor = (pid) => rmSync(noteOf(pid), { force: true })

function isRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/**
 * Those that are open on this computer, the best one first: the one of the Orca that this was started from, then the newest.
 * What a program left there that is gone is cleared away. @returns {Door[]}
 */
export function openDoors() {
  const names = namesIn(DOORS).filter((name) => NOTE.test(name))
  const found = names.flatMap((name) => {
    const pid = Number(NOTE.exec(name)[1])
    try {
      if (!isRunning(pid)) return rmSync(path.join(DOORS, name), { force: true }), []
      return [{ at: statSync(path.join(DOORS, name)).mtimeMs, door: JSON.parse(readFileSync(path.join(DOORS, name), 'utf8')) }]
    } catch {
      return []
    }
  })
  const isOwn = ({ door }) => Boolean(door.orca) && door.orca === process.env.ORCA_USER_DATA_PATH
  return found.sort((one, other) => Number(isOwn(other)) - Number(isOwn(one)) || Number(other.door.place === 'local') - Number(one.door.place === 'local') || other.at - one.at).map(({ door }) => door)
}

export function namesIn(folder) {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}
