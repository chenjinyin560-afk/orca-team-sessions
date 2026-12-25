/**
 * Instead of Orca's `transcript-zstd-decompression.ts`, which needs a Node that can read zstd to be loaded at all. That is
 * so from 22.15 on, and our program also runs on older ones: there, only the files that are packed cannot be read.
 */
import { pipeline } from 'node:stream'
import zlib from 'node:zlib'

export const isZstdTranscriptPath = (path) => /\.zstd?$/i.test(path)

export function zstdTranscriptStream(raw) {
  if (!zlib.createZstdDecompress) throw Object.assign(new Error('This Node cannot read zstd'), { code: 'no_zstd' })
  const unpacked = zlib.createZstdDecompress()
  pipeline(raw, unpacked, () => {})
  return unpacked
}

export async function readZstdTranscriptSlice(stream, length) {
  const parts = []
  let total = 0
  for await (const part of stream) {
    parts.push(part)
    total += part.length
    if (total >= length) break
  }
  return Buffer.concat(parts).subarray(0, length)
}
