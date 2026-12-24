/**
 * The program for computers that Orca reaches over SSH or WSL, as the files that a team server hands out, and the
 * fingerprint of such a download: a string that is another one as soon as anything in a file is. A plugin knows the
 * fingerprints of the programs that were released up to its own, and has a computer run nothing else.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RELEASED_PROGRAMS } from './release.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
let known = null

/**
 * The files of the program in `folder`, and which version that is: what is in them says it, so nobody has to count.
 * Each program that is handed out knows its version, and says it when it connects.
 * @returns {{ version: string, files: Record<string, string> }}
 */
export function readProgram(folder = HERE) {
  const names = readdirSync(folder, { recursive: true }).map(String).filter((name) => /\.m?js$/.test(name) && !name.startsWith('test')).sort()
  const files = Object.fromEntries(names.map((name) => [name.split(path.sep).join('/'), readFileSync(path.join(folder, name), 'utf8')]))
  const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16)
  return { version, files: { ...files, 'version.mjs': `export const VERSION = '${version}'\n` } }
}

/**
 * Of all the files that were downloaded, by name. The command that connects a computer works it out the same way
 * before it runs anything, see `connect-command.mjs`.
 * @param {Record<string, string>} files
 */
export function fingerprintOf(files) {
  const byName = Object.entries(files).sort(([one], [other]) => (one < other ? -1 : 1))
  return createHash('sha256').update(JSON.stringify(byName)).digest('hex').slice(0, 32)
}

/**
 * The fingerprints of the programs that this plugin knows: its own, and those that were released before. Its own
 * twice: as a server hands it out, which adds what version it is, and as it is in the folder, which is what a server
 * from before programs had versions gives when it is started with these files.
 */
export function knownPrograms() {
  if (known) return known
  const { files } = readProgram()
  const asItIs = { ...files, 'version.mjs': readFileSync(path.join(HERE, 'version.mjs'), 'utf8') }
  return known = [fingerprintOf(files), fingerprintOf(asItIs), ...RELEASED_PROGRAMS]
}
