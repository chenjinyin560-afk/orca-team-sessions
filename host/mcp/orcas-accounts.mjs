/**
 * Orca can have several Claude accounts, each with a folder and settings of its own. Whenever it opens Claude for one, it
 * brings the servers for all projects out of ~/.claude.json into the settings of that account, with what was filled in, and takes
 * none out there that is gone. Those of a single project it does take out, the next time. The files are Orca's: here it
 * is only looked, so that whoever takes a server off is told where it is still.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import { orcaFolders } from '../agent-homes.mjs'
import { childFolders } from '../files.mjs'
import { under } from './edit.mjs'
import { settingsIn } from './servers.mjs'

/** @param {string} name @param {(entry: object) => boolean} isIt whether what stands under that name is the one that is meant @returns {Promise<string[]>} the settings of the accounts that have it for all projects */
export async function accountsWith(name, isIt) {
  const folders = new Set([...orcaFolders(), path.join(homedir(), '.orca')])
  const all = [...folders].flatMap((orca) => childFolders(path.join(orca, 'claude-profiles'))).map((account) => path.join(account, 'home', '.claude.json'))
  const found = await Promise.all(all.map(async (file) => {
    const entry = under(await settingsIn({ file, format: 'json' }) ?? {}, ['mcpServers', name])
    return entry !== undefined && isIt(entry) ? [file] : []
  }))
  return found.flat()
}
