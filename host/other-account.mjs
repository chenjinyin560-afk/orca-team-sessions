/**
 * Whoever has several accounts of Claude Code has a folder for each, and from one of them Claude does not find what began
 * in another. Those that Orca makes lead to the same sessions, which Orca sees to before it opens Claude there. Of any other, a session gets into the folder of the
 * account that its owner chose to go on with, as one and the same file: so it stays one session, whichever account it goes
 * on with. Into no other folder: whoever uses that account has not been given it.
 */
import { existsSync } from 'node:fs'
import { link, mkdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { isOrcasPlace } from './agent-homes.mjs'
import { claudeDirs, findSession } from './files.mjs'

/**
 * @param {string} sessionId of Claude's
 * @param {string} home the folder of the account that it is to go on with
 * @returns {Promise<{ isThere: boolean, takeBack: () => Promise<void> }>} `isThere`: whether that account finds this very file.
 *   If not, as where the folder is on another disk or has a file of its own under the same name, what is said there would
 *   never be in this one: it cannot go on there. `takeBack`: as if this had not been done, for when that account is not
 *   chosen in the end. What was there before stays, and so does a file that is another one by then
 */
export async function intoAccount(sessionId, home, dirs = claudeDirs()) {
  const session = await findSession(dirs, sessionId)
  const nothing = async () => {}
  if (!session) return { isThere: false, takeBack: nothing }
  const place = path.join(home, 'projects', path.basename(path.dirname(session.file)))
  const file = path.join(place, path.basename(session.file))
  if (isOrcasPlace(home)) return { isThere: existsSync(path.join(home, 'projects')) ? await isSameFile(session.file, file) : await isOnSameDisk(session.file, home), takeBack: nothing }
  const isNew = await mkdir(place, { recursive: true, mode: 0o700 }).then(() => link(session.file, file)).then(() => true, () => false) // what is there then is what counts
  const takeBack = async () => {
    if (await isSameFile(session.file, file)) await unlink(file)
  }
  return { isThere: await isSameFile(session.file, file), takeBack: isNew ? takeBack : nothing }
}

/** One that Orca has not opened yet has no `projects`: before the first time, Orca puts a link there, but not to another disk. */
async function isOnSameDisk(...places) {
  const [one, other] = await Promise.all(places.map((place) => stat(place, { bigint: true }).catch(() => null)))
  return one !== null && other !== null && one.dev === other.dev
}

async function isSameFile(...files) {
  const [one, other] = await Promise.all(files.map((file) => stat(file, { bigint: true }).catch(() => null)))
  return one !== null && other !== null && one.dev === other.dev && one.ino === other.ino
}
