/**
 * What this person has written on a defect and not sent: kept in Orca's storage on this computer until it is in Feishu,
 * also when the panel or Orca was closed. It is kept by who is signed in to Feishu Project, so that nobody finds what
 * somebody else wrote. The pictures of a comment are files, which only this person's account can read.
 */
import { appendFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { FileHere } from './attach'
import { LARGEST_PICTURE, type DefectRef, type Pasted, type PastedPiece, type Piece, type Unsent } from './protocol'
import type { Login } from './sign-in'
import { ToolError } from './tool'

/** Not under the name of the drafts for sessions, which the panel reads all at once. */
const KEPT = 'feishu.project.unsent '
const folderHere = () => path.join(homedir(), '.orca-team-sessions', 'unsent')
/** A picture that belongs to nothing that is kept, as Orca was closed between the two, is deleted after a day. */
const STRAY = 24 * 3_600_000
/** Orca takes no more than 1 MB in one answer to the panel. Of so many bytes, base64 can be put together again as it is. */
const PIECE = 540_000

const isEmpty = ({ text, pictures, addition }: Unsent) => !text && !addition && pictures.length === 0

function fileOf(id: string): string {
  if (!/^[\w-]{8,64}$/.test(id)) throw new ToolError('refused', '没有这张图')
  return path.join(folderHere(), id)
}
const keyOf = (owner: string, { space, number }: DefectRef) => `${KEPT}${owner} ${space}/${number}`
export const filesOf = (pictures: Pasted[]): FileHere[] => pictures.map(({ id, name, type }) => ({ path: fileOf(id), name, type }))

export class UnsentWords {
  readonly #storage: OrcaWorkerApi['storage']
  readonly #login: () => Promise<Login | null>

  /** `login`: the one that goes on, which is known also while Feishu is not reached. */
  constructor({ storage }: OrcaWorkerApi, login: () => Promise<Login | null>) {
    this.#storage = storage
    this.#login = login
  }

  /** Whose words are asked for. With a login that is over, nobody's: what they wrote waits until they sign in again. */
  async ownerOf(login: string): Promise<string> {
    const now = await this.#login()
    if (now?.id !== login) throw new ToolError('tool_signed_out')
    return now.key
  }

  async read(owner: string, ref: DefectRef): Promise<Unsent | null> {
    return await this.#storage.get(keyOf(owner, ref)) as Unsent | null
  }

  async keep(owner: string, ref: DefectRef, unsent: Unsent): Promise<void> {
    const key = keyOf(owner, ref)
    const before = await this.#storage.get(key) as Unsent | null
    if (isEmpty(unsent)) await this.#storage.delete(key)
    else await this.#storage.set(key, unsent)
    await drop((before?.pictures ?? []).filter(({ id }) => !unsent.pictures.some((one) => one.id === id)))
  }

  /** Something is in Feishu: only now that is gone from here. `less`: takes it out of what was written, see less.ts. */
  async sent(owner: string, ref: DefectRef, less: (kept: Unsent) => Unsent): Promise<void> {
    const kept = await this.read(owner, ref)
    if (kept) await this.keep(owner, ref, less(kept))
  }

  /** A picture comes in pieces, as the panel can send only so much at once: one after the other. */
  async put({ id, type, bytes, from, data }: PastedPiece): Promise<void> {
    if (!type.startsWith('image/') || bytes > LARGEST_PICTURE) throw new ToolError('refused', '只能放 10 MB 以内的图')
    const file = fileOf(id)
    const piece = Buffer.from(data, 'base64')
    if (from === 0) {
      await mkdir(folderHere(), { recursive: true, mode: 0o700 })
      return writeFile(file, piece, { mode: 0o600 })
    }
    if ((await stat(file)).size !== from || from + piece.length > bytes) throw new ToolError('refused', '这张图没有接上，再放一次')
    await appendFile(file, piece)
  }

  /** For the panel, which has forgotten a picture when it was closed. */
  async piece({ id, type }: Pasted, from: number): Promise<Piece> {
    const all = await readFile(fileOf(id)).catch(() => { throw new ToolError('refused', '这张图不在了') })
    return { type, data: all.subarray(from, from + PIECE).toString('base64'), next: from + PIECE < all.length ? from + PIECE : null }
  }

  async #all(): Promise<string[]> {
    return (await this.#storage.keys()).filter((key) => key.startsWith(KEPT))
  }

  /** With the login to the team goes whatever was written here, as in the sessions. */
  async forget(): Promise<void> {
    for (const key of await this.#all()) await this.#storage.delete(key)
    await rm(folderHere(), { recursive: true, force: true })
  }

  async tidy(): Promise<void> {
    const kept = await Promise.all((await this.#all()).map((key) => this.#storage.get(key) as Promise<Unsent | null>))
    const ids = new Set(kept.flatMap((one) => one?.pictures ?? []).map(({ id }) => id))
    for (const name of await readdir(folderHere()).catch(() => [])) {
      const info = await stat(path.join(folderHere(), name)).catch(() => null)
      if (info && !ids.has(name) && Date.now() - info.mtimeMs > STRAY) await rm(path.join(folderHere(), name), { force: true })
    }
  }
}

const drop = (pictures: Pasted[]) => Promise.all(pictures.map(({ id }) => rm(fileOf(id), { force: true })))
