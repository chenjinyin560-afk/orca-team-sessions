/**
 * Instead of Orca's `wsl-transcript-fs-access.ts`, which reads files of a stopped or slow WSL through processes of its
 * own, and draws in all that Orca knows about WSL. Our program runs on the computer that the files are on.
 */
import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'

export const openTranscriptReadStream = (path, options, _priority, signal) => createReadStream(path, { ...options, signal })

export const wslGatedStat = (path) => stat(path)

export async function readTranscriptSlice(path, position, length) {
  const handle = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, position)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}
