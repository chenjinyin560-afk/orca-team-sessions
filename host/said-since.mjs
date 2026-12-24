/** Whether words that were typed into a session of Claude Code's are in it: it writes them into the session's file as soon as it takes them, also while it is at work. */
import { open, stat } from 'node:fs/promises'
import { atEdge, newestFiles, parse, slice } from './files.mjs'

/**
 * @param {string[]} dirs see `claudeDirs`
 * @param {string} words as they were typed, all of them
 * @param {number} since when that was: whoever says the same twice, as 继续, has said it before
 */
export async function isSaidSince(dirs, sessionId, words, since) {
  const found = (await newestFiles(dirs)).find(({ id }) => id === sessionId)
  if (!found) return false
  const { size } = await stat(found.file)
  const handle = await open(found.file)
  const inFile = JSON.stringify(words).slice(1, -1)
  const isIt = (line) => line.includes(inFile) && Date.parse(parse(line)?.timestamp) >= since
  try {
    return await atEdge(size, async (length) => (await slice(handle, size - length, length)).split('\n').some(isIt), Boolean)
  } finally {
    await handle.close()
  }
}
