/**
 * What a settings file of an agent's said before this program changed it, kept whole, so that somebody can have it back.
 * There are keys in it: it lies in a folder of this program's own that nobody else can read. Once a server of the team is
 * taken off a computer, or another key took the place of one, that key is to be nowhere of ours: so it goes out of these
 * copies as well, and all else in them stays. What agents and other programs keep of the same files is theirs: there it is
 * only looked whether the key is in it, for its owner to be told.
 */
import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { ownFolder } from '../skills/notes.mjs'
import { savePrivately } from '../state-file.mjs'
import { readSettings, under, withoutEntry } from './edit.mjs'
import { inTurn } from './in-turn.mjs'

/** @typedef {import('./agent-files.mjs').AgentFile} AgentFile */

/** So many of each agent. */
const KEPT = 5
/** What is shorter stands in many a file and says nothing of a key. */
const SHORTEST_KEY = 6

const folderOf = (home) => path.join(ownFolder(home), 'backups')
const namesIn = (folder) => readdir(folder).catch((error) => {
  if (error.code === 'ENOENT') return []
  throw error
})

/** @param {string} agent @param {string} file whose copy it is @param {string} text what that said @param {string} home */
export function keepCopy(agent, file, text, home) {
  const folder = folderOf(home)
  return inTurn(folder, async () => {
    await savePrivately(path.join(folder, `${agent}-${Date.now()}-${path.basename(file)}`), text)
    const older = (await readdir(folder).catch(() => [])).filter((name) => name.startsWith(`${agent}-`)).sort().slice(0, -KEPT)
    for (const name of older) await rm(path.join(folder, name), { force: true })
  })
}

/**
 * Takes what stands under this name out of the copies of an agent's files, wherever `isIt` says that it is the one that is meant.
 * @param {AgentFile} file @param {string} name @param {(entry: object) => boolean} isIt @param {string} home
 * @returns {Promise<{ left: string[], gone: object[] }>} `left`: the copies in which it may be still; `gone`: what was taken out
 */
export function dropFromCopies(file, name, isIt, home) {
  const folder = folderOf(home)
  return inTurn(folder, async () => {
    const [left, gone] = [[], []]
    const copies = await namesIn(folder).catch(() => { left.push(folder); return [] })
    for (const one of copies.filter((copy) => copy.startsWith(`${file.agent}-`))) {
      const at = path.join(folder, one)
      try {
        const text = await readFile(at, 'utf8')
        if (!text.includes(name)) continue
        const entry = under(readSettings(text, file.format), [...file.under, name])
        if (entry === undefined || !isIt(entry)) continue
        await savePrivately(at, withoutEntry(text, file, name))
        gone.push(entry)
      } catch (error) {
        if (error.code !== 'ENOENT') left.push(at)
      }
    }
    return { left, gone }
  })
}

/** Where a file lies with which one agent was started with a server, for that time alone; the key is in it. */
export const onceFolder = (home) => path.join(ownFolder(home), 'once')

/**
 * Deletes those of these files that were for the one that is meant: an agent reads its own when it starts, and never again.
 * @param {string} name @param {(entry: object) => boolean} isIt @param {string} home @returns {Promise<string[]>} those that could not be deleted
 */
export async function dropOnceFiles(name, isIt, home) {
  const folder = onceFolder(home)
  const left = []
  for (const one of await namesIn(folder).catch(() => [])) {
    const at = path.join(folder, one, 'mcp.json')
    try {
      const entry = under(readSettings(await readFile(at, 'utf8'), 'json'), ['mcpServers', name])
      if (entry !== undefined && isIt(entry)) await rm(path.join(folder, one), { recursive: true, force: true })
    } catch (error) {
      if (error.code !== 'ENOENT') left.push(at)
    }
  }
  return left
}

/**
 * The copies that others keep of this file, in which one of these keys stands. Claude Code has a folder for its own; other
 * programs put theirs beside the file, under its name with something behind it.
 * @param {AgentFile} file @param {string[]} keys @param {string} home @returns {Promise<string[]>}
 */
export async function othersCopiesWith(file, keys, home) {
  const [folder, name] = [path.dirname(file.file), path.basename(file.file)]
  const meant = keys.filter((key) => key.length >= SHORTEST_KEY).flatMap((key) => [key, JSON.stringify(key).slice(1, -1)])
  if (meant.length === 0) return []
  const places = [folder, ...(file.agent === 'claude' ? [path.join(folder === home ? path.join(home, '.claude') : folder, 'backups')] : [])]
  const all = await Promise.all(places.map(async (place) => (await namesIn(place).catch(() => [])).filter((one) => one.startsWith(`${name}.`)).map((one) => path.join(place, one))))
  const found = await Promise.all(all.flat().map(async (at) => {
    const text = await readFile(at, 'utf8').catch(() => '')
    return meant.some((key) => text.includes(key)) ? [at] : []
  }))
  return found.flat()
}
