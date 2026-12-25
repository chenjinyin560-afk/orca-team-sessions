/**
 * The files that go along with a draft, on this computer until it is sent. What an agent put at one time lies in a folder of its own, and
 * the name of that begins with the one of the Orca whose draft it is: two Orcas on one computer both count from one.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { FILES } from '../../host/cli/place.mjs'
import type { Piece } from '../feishu/project/protocol'

const FOLDER = path.join(FILES, 'drafts')
/** A whole number of threes: in base64, the pieces are one text again. */
const PIECE = 540_000
const [MOST_FILES, MOST_BYTES] = [10, 10 * 1024 * 1024]

/** Where it lies, its number and name say (`placeOf`), and nothing that is written down. */
export type File = { name: string; bytes: number; hash: string }
/** `folder`: what its Orca is called, its number, and that of the version it came with; without the first, from before 0.2.0 was finished. */
type Of = { folder: string }
type Given = { name: string; data: Buffer }

const hashOf = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const nameFor = (name: string) => path.basename(name).replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^\.+/, '').slice(-80) || '文件'
const placeOf = (folder: string, nth: number, name: string) => path.join(folder, `${nth + 1}-${nameFor(name)}`)
const folderOf = ({ folder }: Of) => {
  if (!/^(?:[a-z0-9]{4}-)?\d+-\d+$/.test(folder)) throw new Error('附件的位置不对，没有发。让 AI 重新放一份')
  return path.join(FOLDER, folder)
}

export function filesFrom(files: { name: string; data: string }[] = []): Given[] {
  const given = files.map(({ name, data }) => ({ name: nameFor(name), data: Buffer.from(data, 'base64') }))
  if (given.length > MOST_FILES || given.some(({ data }) => data.length > MOST_BYTES)) throw new Error(`一次最多放 ${MOST_FILES} 个文件，每个不超过 10 MB`)
  return given
}
export const aboutFiles = (given: Given[]): File[] => given.map(({ name, data }) => ({ name, bytes: data.length, hash: hashOf(data) }))

export const putFiles = (of: Of, given: Given[]) => writeAll(folderOf(of), given)
export const dropFiles = async (of: Of) => rm(folderOf(of), { recursive: true, force: true }).catch(() => {})
/** All that this Orca has there. */
export async function dropAll(orca: string): Promise<void> {
  const own = (await readdir(FOLDER).catch(() => [])).filter((name) => name.startsWith(`${orca}-`))
  await Promise.all(own.map((name) => rm(path.join(FOLDER, name), { recursive: true, force: true })))
}

/** @throws when what is in a file now is not what was in it */
export async function dataOf({ files, ...of }: Of & { files: readonly File[] }): Promise<Buffer[]> {
  return Promise.all(files.map(async ({ name, hash }, nth) => {
    const data = await readFile(placeOf(folderOf(of), nth, name)).catch(() => null)
    if (!data || hashOf(data) !== hash) throw new Error(`附件 ${name} 不在了，或者被改过，没有发。让 AI 重新放一份`)
    return data
  }))
}

/**
 * Has them lie, while `work` goes on, under a name that nobody knows beforehand and with just what was looked at: what
 * lies where it was before may have been changed since.
 */
export async function whileSending<T>(of: Of & { files: readonly File[] }, work: (files: { name: string; path: string }[]) => Promise<T>): Promise<T> {
  const data = await dataOf(of)
  const folder = `${folderOf(of)}-sending-${randomUUID()}`
  try {
    return await work(await writeAll(folder, of.files.map(({ name }, nth) => ({ name, data: data[nth] }))))
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {})
  }
}

/** A piece of one of them, as `next` says where the one after that begins. */
export async function pieceOf(of: Of & { files: readonly File[] }, nth: number, from: number): Promise<Piece> {
  const data = (await dataOf(of))[nth]
  const end = Math.min(from + PIECE, data.length)
  return { type: typeOf(data), data: data.subarray(from, end).toString('base64'), next: end < data.length ? end : null }
}

async function writeAll(folder: string, files: Given[]): Promise<{ name: string; path: string }[]> {
  if (files.length === 0) return []
  await mkdir(folder, { recursive: true, mode: 0o700 })
  return Promise.all(files.map(async ({ name, data }, nth) => {
    const at = placeOf(folder, nth, name)
    await writeFile(at, data, { mode: 0o600 })
    return { name, path: at }
  }))
}

/** By what is in it, whatever it is called. */
function typeOf(data: Buffer): string {
  const [head, mark] = [data.subarray(0, 12).toString('latin1'), data.subarray(0, 4).toString('hex')]
  if (mark === '89504e47') return 'image/png'
  if (mark.startsWith('ffd8ff')) return 'image/jpeg'
  if (head.startsWith('GIF8')) return 'image/gif'
  if (head.startsWith('RIFF') && head.endsWith('WEBP')) return 'image/webp'
  return data.includes(0) ? 'application/octet-stream' : 'text/plain'
}
