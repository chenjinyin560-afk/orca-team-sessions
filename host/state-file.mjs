/** The small JSON files in which this program notes where it was. It can go on without them. */
import { mkdir, readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { writeWhole } from './files.mjs'
import { onceFree } from './in-use.mjs'

/**
 * What was saved last; empty when there is nothing, or nothing that can be used. Such a file is
 * kept as `<name>.broken`, to find out what happened.
 * @param {(line: string, about?: import('./reports/reports.mjs').About) => void} log
 */
export async function readState(file, log) {
  try {
    const state = JSON.parse(await onceFree(() => readFile(file, 'utf8')))
    if (state && typeof state === 'object' && !Array.isArray(state)) return state
  } catch (error) {
    if (error.code === 'ENOENT') return {}
  }
  await onceFree(() => rename(file, `${file}.broken`)).catch((error) => fail(file, error))
  log(`${file} 坏了，已改名为 ${path.basename(file)}.broken，当作没有它继续`, { what: `${path.basename(file)} 坏了，当作没有它继续` })
  return {}
}

const NOTES = ['desktop.json', 'host.json']

/** The notes of the other programs in the same home folder: Orca's own, and the one it starts from another computer. */
export function otherNotes(file, log) {
  return Promise.all(NOTES.filter((name) => name !== path.basename(file)).map((name) => readState(path.join(path.dirname(file), name), log)))
}

/** What the server calls this system account in those. @param {{ hostId?: string }[]} notes */
export const idsIn = (notes) => notes.flatMap(({ hostId }) => hostId ?? [])

export const saveState = (file, state) => savePrivately(file, JSON.stringify(state))

/** Writes a file of this program's own, which nobody but its owner can read, nor list the folder it is in. */
export async function savePrivately(file, text) {
  try {
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    await writeWhole(file, text)
  } catch (error) {
    fail(file, error)
  }
}

/** One of these files, while several parts of the program note things in it. */
export class Notes {
  #file
  #state
  /** A save that has not begun yet: whatever is noted until then goes along. */
  #next = null
  #last = Promise.resolve()
  #closed = false

  constructor(file, state) {
    this.#file = file
    this.#state = state
  }

  /** One save after the other, so that the newest state stays. */
  save(changes) {
    Object.assign(this.#state, changes)
    if (this.#closed) return this.#last
    this.#next ??= this.#last.catch(() => {}).then(() => {
      this.#next = null
      this.#last = saveState(this.#file, this.#state)
      return this.#last
    })
    return this.#next
  }

  /**
   * The program that keeps these notes has stopped. What it was saving is saved; after that it writes nothing more,
   * whatever of it is still on its way and notes its end: the file belongs to whoever is started next.
   */
  async close() {
    this.#closed = true
    await (this.#next ?? this.#last).catch(() => {})
  }
}

function fail(file, error) {
  throw new Error(`没能写入 ${file}，请检查磁盘空间和文件夹权限（${error.code ?? error.message}）`, { cause: error })
}
