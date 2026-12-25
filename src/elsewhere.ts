/**
 * Whether a session of this computer is open in a program that Orca knows nothing of. Orca does not look for that: it goes
 * on with such a session beside the other one, and two write into it. Every agent leaves something else to go by, and
 * some leave next to nothing: that a session is not seen here does not say that it is closed.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { constants, open, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { claudeDirs } from '../host/files.mjs'
import { isOutsideChats, programOf, runningSessions } from '../host/live-session.mjs'
import { CLAUDE } from './agents'
import { runsWith } from './processes'
import type { InOrca } from './protocol'
import { codexHomes } from './session-files'

const run = promisify(execFile)
/** For `open` on Windows, where Node has no name for it: that nobody else may have the file open (UV_FS_O_EXLOCK in libuv). */
const ALONE = 0x10000000

/** `program`: what has it open, for a sentence, where that is known. `isInOrca`: a chat of an Orca has, and not of this one. */
export type Elsewhere = { program?: string; isInOrca?: true }

/**
 * Claude notes down for each of its processes what started it. Codex locks a session while it has it open, and any other
 * agent has at most the session's name in its command line. A chat of Orca's leaves the same traces of those two, so where
 * `isInChat` says that one has it, they tell nothing. Where it says that none does, a chat of another Orca has it: people can
 * have two, which use the same folders.
 */
export async function elsewhere({ agent, sessionId }: Pick<InOrca, 'agent' | 'sessionId'>, isInChat: boolean): Promise<Elsewhere | null> {
  if (agent === CLAUDE.kind) {
    const running = (await runningSessions(claudeDirs())).get(sessionId)
    if (!running) return null
    return isOutsideChats(running) ? { program: programOf(running) } : isInChat ? null : { isInOrca: true }
  }
  if (isInChat) return null
  const isLocked = agent === 'codex' ? await isLockedByCodex(sessionId) : null
  if (isLocked !== null) return isLocked ? { program: '别处的 Codex ' } : null
  return await runsWith(sessionId) ? {} : null
}

/** @returns null where no Codex here locks its sessions, as older ones do not */
async function isLockedByCodex(sessionId: string): Promise<boolean | null> {
  const folders = (await codexHomes()).map((home) => path.join(home, 'thread-writer-locks')).filter((folder) => existsSync(folder))
  if (folders.length === 0) return null
  const held = await Promise.all(folders.map((folder) => isHeld(path.join(folder, `${sessionId}.lock`))))
  return held.includes(true)
}

/** Whether a program has this lock now: after a crash the file stays, and nobody has it. Where that cannot be told, somebody does. */
async function isHeld(file: string): Promise<boolean> {
  const it = await stat(file).catch(() => null)
  if (!it) return false
  if (process.platform === 'linux') return readFile('/proc/locks', 'utf8').then((locks) => locks.includes(`:${it.ino} `), () => true)
  if (process.platform === 'win32') return open(file, constants.O_RDONLY | ALONE).then((lock) => lock.close().then(() => false), () => true)
  return run('/usr/sbin/lsof', ['-t', file]).then(({ stdout }) => stdout.trim() !== '', ({ stdout, code }) => code !== 1 || stdout.trim() !== '')
}
