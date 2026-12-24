/**
 * What is done to the folders of skills, written down before each step of it: where something goes to, where something new
 * comes, which link is taken away. When the program ends in the middle, or one of the steps does not work out, all of them
 * are taken back, the last one first, and it is as it was before. The notes say when all was done (`lastChange`): they are
 * written last, so that folders and notes never tell two different things.
 */
import { lstatSync } from 'node:fs'
import { cp, mkdir, readlink, rename, rm, symlink, unlink } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { readState, saveState } from '../state-file.mjs'

/** Windows says for a moment that a folder is in use, whenever a scanner or an editor looks at it. */
const WAITS = [50, 100, 200, 400, 800]
const IN_USE = ['EPERM', 'EACCES', 'EBUSY']
/** Nothing here takes so long: whoever began it is gone, whatever else has its number now. */
const TOO_OLD = 10 * 60_000

/** All of it is there under its new name, or none: also from one disk to another, where it is copied. */
export async function move(from, to) {
  await mkdir(path.dirname(to), { recursive: true })
  for (let tried = 0; ; tried++) {
    try {
      return await rename(from, to)
    } catch (error) {
      if (error.code === 'EXDEV') {
        const partial = `${to}.partial`
        await rm(partial, { recursive: true, force: true })
        await cp(from, partial, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false })
        await rename(partial, to)
        return rm(from, { recursive: true, force: true })
      }
      if (process.platform !== 'win32' || !IN_USE.includes(error.code) || tried === WAITS.length) throw error
      await sleep(WAITS[tried])
    }
  }
}

/** Also a link that leads to nothing from where it lies now. */
export const isThere = (at) => lstatSync(at, { throwIfNoEntry: false }) !== undefined
const isLink = (at) => lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink() ?? false

function isRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** @typedef {{ do: 'move', from: string, to: string } | { do: 'put', folder: string } | { do: 'unlink', folder: string, target: string }} Step */

export class UndoLog {
  #file
  #aside
  /** @type {{ id: string, pid: number, at: number, steps: Step[] } | null} */
  #now = null

  /** @param {string} file @param {() => string} aside a place for what was new when it is taken back: somebody may have written into it since */
  constructor(file, aside) {
    this.#file = file
    this.#aside = aside
  }

  /**
   * Sees to what was begun before and did not come to its end. To be called while nobody else changes the notes.
   * @param {string} lastChange which one the notes have
   */
  async settle(lastChange) {
    const found = await readState(this.#file, () => {})
    if (!Array.isArray(found.steps)) return
    if (found.id === lastChange) return this.end()
    if (found.pid !== process.pid && Date.now() - found.at < TOO_OLD && isRunning(found.pid)) throw new Error('另一个 Orca 正在这台电脑上装技能，等一会儿再试')
    await this.#takeBack(found.steps)
    await this.end()
  }

  begin(id) {
    this.#now = { id, pid: process.pid, at: Date.now(), steps: [] }
  }

  /** All of it is done, and stands in the notes; or all of it is taken back. */
  async end() {
    this.#now = null
    await rm(this.#file, { force: true })
  }

  /** Of what was begun here. What another program has begun is not this one's. */
  async takeBack() {
    if (!this.#now) return
    await this.#takeBack(this.#now.steps)
    await this.end()
  }

  /** Whether something was begun that did not come to its end. */
  isOpen() {
    return isThere(this.#file)
  }

  /** @param {Step} step */
  async #note(step) {
    this.#now?.steps.push(step)
    if (this.#now) await saveState(this.#file, this.#now)
  }

  async move(from, to) {
    await this.#note({ do: 'move', from, to })
    await move(from, to)
  }

  /** Something new comes where nothing is. @param {() => Promise<unknown>} work */
  async put(folder, work) {
    await this.#note({ do: 'put', folder })
    return work()
  }

  async unlink(folder) {
    await this.#note({ do: 'unlink', folder, target: await readlink(folder) })
    await unlink(folder)
  }

  /** @param {Step[]} steps */
  async #takeBack(steps) {
    for (const step of steps.toReversed()) {
      if (step.do === 'unlink' && !isThere(step.folder)) await symlink(step.target, step.folder, 'dir')
      if (step.do === 'put') await this.#clear(step.folder)
      if (step.do === 'move' && isThere(step.to)) {
        await this.#clear(step.from)
        await move(step.to, step.from)
      }
    }
  }

  async #clear(folder) {
    if (isLink(folder)) await unlink(folder)
    else if (isThere(folder)) await move(folder, this.#aside())
  }
}
