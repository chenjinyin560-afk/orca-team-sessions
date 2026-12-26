/**
 * What somebody puts into a project for themselves alone is not to show up as a change in Git, and not to be committed by
 * mistake. Git has a list for that which is nobody else's: `.git/info/exclude`. Only lines that were added here are taken
 * out again.
 */
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { git, writeWhole } from '../files.mjs'

/** The list, and what stands before a path of this folder in it: the folder can lie inside the repository, and a workspace has the list of its repository. */
async function listOf(folder) {
  const [file, prefix] = await Promise.all([git(folder, 'rev-parse', '--git-path', 'info/exclude'), git(folder, 'rev-parse', '--show-prefix')])
  return file ? { file: path.resolve(folder, file), prefix } : null
}

export const isInGit = async (folder) => (await listOf(folder)) !== null

/** What a line begins with that means a sign as it is, and not a pattern. */
const literal = (words) => words.replace(/[\\*?[\]!#]/g, '\\$&')

/** While a file is written there is another one beside it, see `writeWhole`: that is as little for others. */
async function rewrite(folder, places, change) {
  const list = await listOf(folder)
  if (!list) return
  const lines = places.map((place) => `/${literal(`${list.prefix}${path.relative(folder, place).split(path.sep).join('/')}`)}`).flatMap((line) => [line, `${line}.*.partial`])
  const text = await readFile(list.file, 'utf8').catch(() => '')
  const next = change(text, lines)
  if (next === text) return
  await mkdir(path.dirname(list.file), { recursive: true })
  await writeWhole(list.file, next)
}

/** @param {string} folder of the project @param {string[]} places in it */
export const leaveOut = (folder, places) => rewrite(folder, places, (text, lines) => {
  const known = new Set(text.split(/\r?\n/))
  const added = lines.filter((line) => !known.has(line))
  return added.length === 0 ? text : `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${added.join('\n')}\n`
})

export const letIn = (folder, places) => rewrite(folder, places, (text, lines) => text.split('\n').filter((line) => !lines.includes(line.replace(/\r$/, ''))).join('\n'))

/** Whether Git passes a file by, now that it is said to: other rules of the project can say otherwise. Asked of Git itself, also for what stands beside it while it is written. */
export async function isLeftOut(folder, file) {
  const asked = [file, `${file}.x.partial`]
  const said = await git(folder, 'check-ignore', '--', ...asked)
  return said.split(/\r?\n/).filter(Boolean).length === asked.length
}

/** Whether Git has a file already, so that a change in it is one that others get. */
export const isTracked = async (file) => (await git(path.dirname(file), 'ls-files', '--', path.basename(file))) !== ''
