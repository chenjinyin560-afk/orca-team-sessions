/**
 * Instead of Orca's `wsl-transcript-fs-access.ts`, which reads files of a stopped or slow WSL through processes of its
 * own, and draws in all that Orca knows about WSL. Our program runs on the computer that the files are on.
 *
 * All that the readers of whole sessions look at goes through here, and nothing here can write. `whileNoting` tells what
 * that was: whoever follows a session looks at the same files again, and need not know which ones its agent has.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { createReadStream } from 'node:fs'
import { access, lstat, open, readdir, readFile, stat } from 'node:fs/promises'

const noting = new AsyncLocalStorage()
/** Notes that a session is made of this file, too. */
export const note = (path) => void noting.getStore()?.add(path)

/** @returns {Promise<{ result: any, files: string[] }>} what `work` gives, and the files and folders that it looked into */
export async function whileNoting(work) {
  const files = new Set()
  const result = await noting.run(files, work)
  return { result, files: [...files] }
}

export function openTranscriptReadStream(path, options, _priority, signal) {
  note(path)
  return createReadStream(path, { ...options, signal })
}

export function wslGatedReadFile(path, encoding) {
  note(path)
  return readFile(path, encoding)
}

export function wslGatedReaddir(path) {
  note(path)
  return readdir(path, { withFileTypes: true })
}

export const wslGatedAccess = (path) => access(path).then(() => true)
export const wslGatedStat = (path) => stat(path)
export const wslGatedLstat = (path) => lstat(path)

export async function readTranscriptSlice(path, position, length) {
  const handle = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, position)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}
