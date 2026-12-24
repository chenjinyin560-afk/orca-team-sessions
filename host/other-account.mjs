/**
 * Whoever has several accounts of Claude Code has a folder for each, and from one of them Claude does not find what began
 * in another. Those that Orca makes lead to the same sessions already. Of any other, a session gets into the folder of the
 * account that its owner chose to go on with, as one and the same file: so it stays one session, whichever account it goes
 * on with. Into no other folder: whoever uses that account has not been given it.
 */
import { link, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { claudeDirs, findSession } from './files.mjs'

/**
 * @param {string} sessionId of Claude's
 * @param {string} home the folder of the account that it is to go on with
 * @returns {Promise<boolean>} whether that account finds this very file. If not, as where the folder is on another disk or has
 *   a file of its own under the same name, what is said there would never be in this one: it cannot go on there
 */
export async function intoAccount(sessionId, home, dirs = claudeDirs()) {
  const session = await findSession(dirs, sessionId)
  if (!session) return false
  const place = path.join(home, 'projects', path.basename(path.dirname(session.file)))
  const file = path.join(place, path.basename(session.file))
  await mkdir(place, { recursive: true, mode: 0o700 }).then(() => link(session.file, file)).catch(() => {}) // what is there then is what counts
  return isSameFile(session.file, file)
}

async function isSameFile(...files) {
  const [one, other] = await Promise.all(files.map((file) => stat(file, { bigint: true }).catch(() => null)))
  return one !== null && other !== null && one.dev === other.dev && one.ino === other.ino
}
