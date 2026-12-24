/**
 * What on this computer was made of a session that is on no server: copies of it, and records for an agent to go on with.
 * They look like any other session of their folder, and the team may collect all of those. None of these goes to a server
 * before its owner shares it, nor does what is split off from one, whoever does that.
 *
 * Noted in a file of this program's own, one name on a line: every program in the same home folder goes by it and adds to
 * it, and none writes over what another has noted.
 */
import { mkdir, open, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

const placeOf = () => path.join(homedir(), '.orca-team-sessions', 'kept-here')

export const keptHere = {
  /**
   * That a session, or a record, is to stay here. It is on the disk once this is over: only then may it be written itself.
   * @param {string} name the session's, or the file name of the record
   */
  async note(name) {
    const file = placeOf()
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    const notes = await open(file, 'a', 0o600)
    try {
      await notes.write(`\n${name}\n`) // what was written last can have been cut off with the power
      await notes.sync()
    } finally {
      await notes.close()
    }
  },

  /** Fails when that cannot be read: then nobody knows, and nothing is to be taken for a session like any other. @returns {Promise<Set<string>>} */
  async all() {
    const text = await readFile(placeOf(), 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return ''
      throw new Error(`读不了 ${placeOf()}，不知道哪些会话不能自动上传（${error.code}）`, { cause: error })
    })
    return new Set(text.split('\n').filter(Boolean))
  }
}
