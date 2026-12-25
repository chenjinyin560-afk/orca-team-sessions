/** Whether words that were typed into a session of Claude Code's are in it: it writes them into the session's file as soon as it takes them, also while it is at work. */
import { open, stat } from 'node:fs/promises'
import { atEdge, newestFiles, parse, slice } from './files.mjs'

/**
 * How words are in a session: `alone`, or `joined` with others that stood in the box when they were sent, as its owner was
 * typing there. Then they are one message, and nobody can part them any more.
 * @typedef {'alone' | 'joined'} Said
 */

/** What a record says that a person has sent, whether Claude has it by now or it waits for the end of a step. */
function sentIn({ type, message, content, attachment }) {
  const said = type === 'user' ? message?.content : type === 'queue-operation' ? content : type === 'attachment' ? attachment?.prompt : ''
  return typeof said === 'string' ? [said] : [said ?? []].flat().flatMap(({ text }) => text ?? [])
}

/**
 * Claude does not write words down quite as they were typed: a tab is four spaces, signs that nobody sees are gone, an accent and its
 * letter are one, and what is long has a tag around it. Seen with the real one, 2.1.358.
 */
const plain = (text) => text.replace(/<\/?pasted_content\b[^>]*>/g, '').replace(/[\u200b-\u200d\u2060\ufeff]/g, '').normalize('NFC').replace(/\s+/g, ' ').trim()

/** A command of Claude's, or one for the shell: only its owner can send one, and it is written down in other words. */
export const isCommand = (words) => /^\s*[/!]/.test(words)

/** @returns {Said | null} null when nobody has sent them */
function howSent(records, words) {
  const wanted = plain(words)
  if (!wanted) return null // nothing but signs that nobody sees
  const sent = records.flatMap(sentIn).map(plain).filter((text) => text.includes(wanted))
  if (sent.length === 0) return null
  return sent.includes(wanted) ? 'alone' : 'joined'
}

const recordsIn = (text, since) => text.split('\n').map(parse).filter((record) => Date.parse(record?.timestamp) >= since)
const fileOf = async (dirs, sessionId) => (await newestFiles(dirs)).find(({ id }) => id === sessionId)?.file

/**
 * @param {string[]} dirs see `claudeDirs`
 * @param {string} words as they were typed, all of them
 * @param {number} since when that was: whoever says the same twice, as 继续, has said it before
 * @returns {Promise<Said | null>} null when they are nowhere, or that cannot be known: they need not have been sent, as they can have got into the answer to a question of Claude's
 */
export function saidSince(dirs, sessionId, words, since) {
  const inFile = JSON.stringify(words).slice(1, -1)
  return lookBack(dirs, sessionId, (text) => howSent(recordsIn(text, since), words) ?? (text.split('\n').some((line) => line.includes(inFile) && Date.parse(parse(line)?.timestamp) >= since) ? 'alone' : null))
}

/**
 * Whether these words are a message of their own in a session since then: what a person sent there, and the agent took, is just that. Not where somebody
 * quotes them, nor in what the agent or a command says; nor while they wait for the end of a step, as its owner can have them back until then. For whoever
 * would not look any more once this says yes.
 * @param {string[]} dirs @param {string} sessionId @param {string} words @param {number} since @returns {Promise<boolean>}
 */
export async function isTakenSince(dirs, sessionId, words, since) {
  const wanted = plain(words)
  const isIt = (record) => {
    const taken = record.type === 'user' ? sentIn(record) : record.attachment?.type === 'queued_command' ? sentIn(record) : []
    return taken.length === 1 && plain(taken[0]) === wanted
  }
  return wanted !== '' && await lookBack(dirs, sessionId, (text) => recordsIn(text, since).some(isIt) || null) !== null
}

/** @template T @param {(text: string) => T | null} find is given the end of the session's file, and more of it for as long as it finds nothing @returns {Promise<T | null>} */
async function lookBack(dirs, sessionId, find) {
  try {
    const file = await fileOf(dirs, sessionId)
    if (!file) return null
    const { size } = await stat(file)
    const handle = await open(file)
    try {
      return await atEdge(size, async (length) => find(await slice(handle, size - length, length)), Boolean)
    } finally {
      await handle.close()
    }
  } catch { // it is another program's file, which can be in use, or gone
    return null
  }
}

/**
 * The same of words that are typed after this: only what is written from now on is read, as often as it is asked.
 * @returns {Promise<() => Promise<Said | null | undefined>>} undefined where the file does not say, now or ever: the session has none yet, it cannot be read, or the words are a command, or nothing that is to be seen
 */
export async function listenFor(dirs, sessionId, words) {
  const since = Date.now()
  if (isCommand(words) || !plain(words)) return async () => undefined
  let file = await fileOf(dirs, sessionId).catch(() => undefined)
  const from = file ? await stat(file).then(({ size }) => size, () => 0) : 0
  return async () => {
    try {
      file ??= await fileOf(dirs, sessionId)
      if (!file) return undefined
      const handle = await open(file)
      try {
        return howSent(recordsIn(await slice(handle, from, (await handle.stat()).size - from), since), words)
      } finally {
        await handle.close()
      }
    } catch {
      return undefined
    }
  }
}
