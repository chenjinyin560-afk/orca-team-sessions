/**
 * What this person had themselves under a name that a server of the team takes: put by with all that was in it, and put
 * back. There are keys in it, so it lies in a folder of this program's own, in a file that nobody else can read, and
 * nothing of it is said to anybody. Of one in Orca's own list only what it starts is known: the keys, Orca tells nobody.
 */
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { isTracked } from '../skills/git-exclude.mjs'
import { ownFolder } from '../skills/notes.mjs'
import { readState, savePrivately } from '../state-file.mjs'
import { ownFiles, projectFiles } from './agent-files.mjs'
import { EditError, readSettings, under, withEntry, withoutEntry } from './edit.mjs'
import { rewrite } from './install.mjs'
import { settingsIn } from './servers.mjs'

/** @typedef {import('./agent-files.mjs').AgentFile} AgentFile */
/** @typedef {import('../skills/notes.mjs').How} How */
/** One entry as it stood there. @typedef {{ file: AgentFile, entry: object }} Entry */

/** Where one of this name can stand that would be in the way of another for these agents in this place. @param {How} how @returns {AgentFile[]} */
function filesOf({ agents, where }, { env, home }) {
  const own = ownFiles(env, home)
  // For a project, what stands among its own files counts before what is there for all: that may stay for the others.
  const all = where === 'everywhere' ? own
    : [...own.filter(({ agent }) => agent === 'claude').map((one) => ({ ...one, under: ['projects', where.folder, 'mcpServers'], project: where.name })), ...projectFiles(where)]
  return all.filter(({ agent }) => agents === 'all' || agents.includes(agent))
}

/** @returns {Promise<Entry[]>} */
export async function entriesNamed(name, how, { env = process.env, home = homedir() } = {}) {
  const found = await Promise.all(filesOf(how, { env, home }).map(async (file) => {
    const entry = under(await settingsIn(file) ?? {}, [...file.under, name])
    if (entry === undefined) return []
    // What goes with the code is everybody's: for this person alone nothing is taken out of it.
    const isOnlyMine = how.where !== 'everywhere' && how.where.git !== 'code'
    return isOnlyMine && file.under[0] !== 'projects' && await isTracked(file.file) ? [] : [{ file, entry }]
  }))
  return found.flat()
}

/**
 * Takes them out of their files, once all of them are written down elsewhere.
 * @param {{ env?: NodeJS.ProcessEnv, home?: string, orca?: import('./card.mjs').McpServer | null }} [given] `orca`: what stood in Orca's own list, as far as
 *   Orca says it: without its keys
 * @returns {Promise<string>} what `putBack` needs; '' when there was nothing
 */
export async function putAside(name, how, { env = process.env, home = homedir(), orca = null } = {}) {
  const entries = await entriesNamed(name, how, { env, home })
  if (entries.length === 0 && !orca) return ''
  const at = path.join(ownFolder(home), 'replaced', 'mcp', `${name}-${Date.now()}-${randomUUID().slice(0, 4)}.json`)
  await savePrivately(at, JSON.stringify({ name, entries, orca }))
  const out = []
  try {
    for (const one of entries) {
      await rewrite(one.file, (text) => withoutEntry(text, one.file, name), home)
      out.push(one)
    }
  } catch (error) {
    for (const one of out) await intoFile(one, name, home).catch(() => {})
    throw error
  }
  return at
}

/** What stands there under this name by now is not touched. @param {Entry} one */
const intoFile = ({ file, entry }, name, home) => rewrite(file, (text) => {
  const there = under(readSettings(text, file.format), [...file.under, name])
  if (there === undefined) return withEntry(text, file, name, entry)
  if (isDeepStrictEqual(there, entry)) return text
  throw new EditError('已经有一个同名的')
}, home)

/** What was in Orca's own list, of what lies there. @param {string} at @returns {Promise<import('./card.mjs').McpServer | null>} */
export const orcaOf = async (at) => (await readState(at, () => {})).orca ?? null

/**
 * Into the files that they were in.
 * @param {string} at @param {{ home?: string, agents?: string[] }} [given] `agents`: of these alone, as the others have the new one
 * @returns {Promise<{ left: string[] }>} `left`: of which agents it is not back
 */
export async function putBack(at, { home = homedir(), agents } = {}) {
  const { name, entries = [] } = await readState(at, () => {})
  if (!name) throw new Error('没有找到存下来的那一份')
  const left = []
  for (const one of entries.filter(({ file }) => !agents || agents.includes(file.agent))) {
    const isBack = await intoFile(one, name, home).then(() => true, () => false)
    if (!isBack) left.push(one.file.agent)
  }
  // As long as one of them is not back, this is the only place where it still stands.
  if (left.length === 0 && !agents) await rm(at, { force: true })
  return { left }
}
