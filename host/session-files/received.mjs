/**
 * Pictures and files that colleagues give to a session of this computer: in a folder of this program's own, never in that of the
 * session, where its agent reads them by the path that stands in the message. After a week they are gone.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readdir, realpath, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isIn, missing, NotGiven } from './place.mjs'
import { inWords, LARGEST, PIECE, pieceAt } from './reading.mjs'

const [HOUR, GB] = [3_600_000, 1024 ** 3]
const KEPT_FOR = 7 * 24 * HOUR
/** One that nobody goes on with is given up after so long. */
const GIVEN_UP = HOUR
/** So much of all together: it is somebody's own disk. */
const ROOM = 2 * GB
const AT_ONCE = 10
/** So many pieces of one file may be on their way at once, in whichever order they come. A computer from before takes one after the other, and says nothing of this. */
const UNDER_WAY_AT_ONCE = 6
/** By this folder an Orca knows a path for something that was given to a chat (src/shared/agent-session/agent-session-attachments.ts in its source). */
const STORE = 'agent-session-attachments'
const UNDER_WAY = '.upload.part'
const IS_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

const everything = () => path.join(homedir(), '.orca-team-sessions', 'received')
/** Each session has its own, so that nobody gets to one by another. */
const folderOf = (sessionId) => path.join(everything(), createHash('sha256').update(sessionId).digest('hex').slice(0, 16), STORE)

/** What a file may be called on any computer. */
export function nameFrom(said) {
  const last = String(said).split(/[\\/]/).findLast((part) => part !== '') ?? ''
  const name = last.replace(/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029<>:"|?*［］]/gu, '_').trim().replace(/^\.+/, '').replace(/[. ]+$/, '')
  if (!name) return 'file'
  const kind = /\.[A-Za-z0-9]{1,12}$/.exec(name)?.[0] ?? ''
  const short = `${[...name.slice(0, name.length - kind.length)].slice(0, 60).join('')}${kind}`
  return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(short) ? `_${short}` : short
}

export class Received {
  /** Those that are still coming: { sessionId, by, folder, name, size, got, at, turn, early }. `early`: the pieces that came before their turn, by where they begin. */
  #coming = new Map()

  /** @param {{ sessionId: string, by: string, name: string, size: number }} given @returns {Promise<{ uploadId: string, path: string, atOnce: number }>} `path`: where it will be, for the agent. `atOnce`: how many pieces may be on their way */
  async begin({ sessionId, by, name, size }) {
    if (!Number.isSafeInteger(size) || size < 0) throw new NotGiven('bad_input', '没有说这个文件有多大')
    if (size > LARGEST) throw new NotGiven('too_large', `这个文件有 ${inWords(size)}，太大了，最多发 ${inWords(LARGEST)} 的`)
    for (const [id, { at }] of this.#coming) if (Date.now() - at > GIVEN_UP) await this.#drop(id)
    if ([...this.#coming.values()].filter((one) => one.by === by).length >= AT_ONCE) throw new NotGiven('too_many', '同时发的文件太多了，等前面的发完再发')
    if (await sizeOf(everything()) + [...this.#coming.values()].reduce((sum, one) => sum + one.size - one.got, 0) + size > ROOM) throw new NotGiven('no_room', '那台电脑上放同事发来的文件的地方满了，七天前的会自己删掉')
    const [uploadId, called] = [randomUUID(), nameFrom(name)]
    const folder = path.join(folderOf(sessionId), uploadId)
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await (await open(path.join(folder, UNDER_WAY), 'wx', 0o600)).close()
    this.#coming.set(uploadId, { sessionId, by, folder, name: called, size, got: 0, at: Date.now(), turn: Promise.resolve(), early: new Map() })
    return { uploadId, path: path.join(folder, called), atOnce: UNDER_WAY_AT_ONCE }
  }

  /** One piece after the other is written, whichever comes first: one that came early waits for those before it. */
  async add({ sessionId, by, uploadId, offset, data }) {
    const one = this.#one({ sessionId, by, uploadId })
    const bytes = Buffer.from(String(data), 'base64')
    const isWrong = !Number.isSafeInteger(offset) || offset < one.got || bytes.length > PIECE || offset + bytes.length > one.size || one.early.has(offset) || one.early.size >= UNDER_WAY_AT_ONCE
    if (isWrong) throw new NotGiven('out_of_order', '这个文件没有传完整，重新发一次')
    const written = new Promise((resolve, reject) => one.early.set(offset, { bytes, resolve, reject }))
    one.turn = one.turn.then(() => this.#write(one))
    return written
  }

  /** All that has its turn by now. */
  async #write(one) {
    for (let next = one.early.get(one.got); next; next = one.early.get(one.got)) {
      try {
        const handle = await open(path.join(one.folder, UNDER_WAY), 'a')
        try {
          await handle.write(next.bytes)
        } finally {
          await handle.close()
        }
      } catch (error) {
        one.early.delete(one.got)
        return next.reject(error)
      }
      one.early.delete(one.got)
      Object.assign(one, { got: one.got + next.bytes.length, at: Date.now() })
      next.resolve({ receivedBytes: one.got })
    }
  }

  async finish(which) {
    const one = this.#one(which)
    await one.turn
    if (one.got !== one.size) throw new NotGiven('out_of_order', '这个文件没有传完整，重新发一次')
    const file = path.join(one.folder, one.name)
    await rename(path.join(one.folder, UNDER_WAY), file)
    this.#coming.delete(which.uploadId)
    return { path: file, name: one.name, size: one.size }
  }

  async giveUp(which) {
    this.#one(which)
    await this.#drop(which.uploadId)
    return {}
  }

  /** A piece of one that is there, for whoever sees the message that it came with. */
  async pieceOf({ sessionId, uploadId, offset, length }) {
    if (!IS_ID.test(uploadId)) throw missing()
    const folder = path.join(folderOf(sessionId), uploadId)
    const name = (await readdir(folder).catch(() => [])).find((one) => one !== UNDER_WAY)
    const file = name && await realpath(path.join(folder, name)).catch(() => null)
    if (!file || !isIn(await realpath(folder), file)) throw new NotGiven('no_file', '这个文件已经不在了：发过去的只留七天')
    return pieceAt(file, { offset, length })
  }

  /** What is older than a week goes, now and every hour until `signal` aborts. @param {AbortSignal} signal */
  keepTidy(signal) {
    const looking = setInterval(removeOld, HOUR).unref()
    signal.addEventListener('abort', () => clearInterval(looking), { once: true })
    return removeOld()
  }

  #one({ sessionId, by, uploadId }) {
    const one = this.#coming.get(uploadId)
    if (!one || one.sessionId !== sessionId || one.by !== by) throw new NotGiven('no_file', '这个文件没有传完，重新发一次')
    return one
  }

  async #drop(uploadId) {
    const { folder, early } = this.#coming.get(uploadId)
    for (const { reject } of early.values()) reject(new NotGiven('no_file', '这个文件没有传完，重新发一次'))
    this.#coming.delete(uploadId)
    await rm(folder, { recursive: true, force: true }).catch(() => {}) // on Windows something can have it open: then it goes after a week
  }
}

/** The folders of all that came, each with one file in it. */
async function foldersIn(all) {
  const sessions = await readdir(all).catch(() => [])
  const each = await Promise.all(sessions.map(async (one) => {
    const store = path.join(all, one, STORE)
    return (await readdir(store).catch(() => [])).map((name) => path.join(store, name))
  }))
  return each.flat()
}

async function sizeOf(all) {
  const sizes = await Promise.all((await foldersIn(all)).map(async (folder) => {
    const files = await Promise.all((await readdir(folder).catch(() => [])).map((name) => stat(path.join(folder, name)).then(({ size }) => size, () => 0)))
    return files.reduce((sum, size) => sum + size, 0)
  }))
  return sizes.reduce((sum, size) => sum + size, 0)
}

async function removeOld() {
  await Promise.all((await foldersIn(everything())).map(async (folder) => {
    const info = await stat(folder).catch(() => null)
    if (info && Date.now() - info.mtimeMs > KEPT_FOR) await rm(folder, { recursive: true, force: true }).catch(() => {})
  }))
}
