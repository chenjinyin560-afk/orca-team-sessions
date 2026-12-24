/**
 * What is done to the folders of skills, and to the files and lists in which agents have their MCP servers, written down
 * before each step of it: where something goes to, where something new comes, what stood there before. When the program
 * ends in the middle, or one of the steps does not work out, all of them are taken back, the last one first, and it is as
 * it was before. The notes say when all was done (`lastChange`): they are written last, so that they and what is there
 * never tell two different things. What is written down can have keys in it: nobody else can read it, and it is gone with the change.
 */
import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { cp, mkdir, readlink, rename, rm, symlink, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { readState, saveState } from '../state-file.mjs'
import { ownFolder } from './notes.mjs'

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
        // Never half of it is left there, which would look like the whole. The name is one that no agent looks at.
        const gone = path.join(path.dirname(from), `.${path.basename(from)}.orca-team-${randomUUID().slice(0, 8)}`)
        await rename(from, gone)
        return rm(gone, { recursive: true, force: true })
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

/**
 * What was done, before it was. Those with folders are this file's own; any other kind belongs to whoever says in `ways`
 * how it is taken back.
 * @typedef {{ do: 'move', from: string, to: string } | { do: 'put', folder: string } | { do: 'unlink', folder: string, target: string } | ({ do: string } & Record<string, any>)} Step
 * How one kind of step is taken back. It is done again when the program ended in the middle of that, so that what is there
 * already as it was before stays; and so does what somebody else has put there since. `finish`: of a step after which the
 * one before cannot be had again: whether it came to that. Then it has put into the notes what belongs there, and the
 * whole change is brought to its end in the place of being taken back.
 * @typedef {{ back: (step: any) => Promise<unknown>, finish?: (step: any, notes: import('./notes.mjs').Notes) => Promise<boolean> }} Way
 */

/** Changes to folders, files and notes that are done as a whole, or not at all. */
export class WholeChanges {
  #notes
  #file
  #home
  /** @type {{ id: string, pid: number, at: number, steps: Step[] } | null} */
  #now = null
  /** By what a step is called. @type {Record<string, Way>} */
  ways = {
    unlink: { back: async ({ folder, target }) => { if (!isThere(folder)) await symlink(target, folder, 'dir') } },
    put: { back: ({ folder }) => this.#clear(folder) },
    move: {
      back: async ({ from, to }) => {
        if (!isThere(to)) return // it is back already, or never went
        await this.#clear(from)
        await move(to, from)
      }
    }
  }

  /** @param {{ notes: import('./notes.mjs').SkillNotes, home?: string }} given */
  constructor({ notes, home = homedir() }) {
    this.#notes = notes
    this.#home = home
    this.#file = path.join(ownFolder(home), 'unfinished.json')
  }

  /**
   * All that `work` does stands in the notes at the end, or none of it was done.
   * @template T
   * @param {(notes: import('./notes.mjs').Notes) => Promise<T>} work whatever it does to folders and files, it says to `note` first, or does by `move`, `put` and `unlink`
   * @returns {Promise<T>}
   */
  change(work) {
    return this.#notes.inTurn(async (turn) => {
      await this.#settle(turn)
      const notes = await turn.read()
      this.#now = { id: randomUUID(), pid: process.pid, at: Date.now(), steps: [] }
      try {
        const result = await work(notes)
        notes.lastChange = this.#now.id
        await turn.save(notes)
        // Should it stay there, the notes say that nothing of it is to be taken back.
        await this.#end().catch(() => {})
        return result
      } catch (error) {
        const isDone = await this.#settle(turn).catch((cause) => { throw new Error(`${error.message}。原来的也还没有放回去：${cause.message}`, { cause: error }) })
        throw isDone ? new Error(`${error.message}。不过这一次已经做完了，不用再点`, { cause: error }) : error
      }
    })
  }

  /** Sees to what was begun before and did not come to its end, as when the computer went off in the middle of it. */
  async recover() {
    if (isThere(this.#file)) await this.#notes.inTurn((turn) => this.#settle(turn))
  }

  /** @returns {Promise<boolean>} whether what was begun is at its end, and was not taken back */
  async #settle({ read, save }) {
    this.#now = null
    const found = await readState(this.#file, () => {})
    if (!Array.isArray(found.steps)) return false
    const notes = await read()
    const isDone = found.id === notes.lastChange
    if (!isDone && found.pid !== process.pid && Date.now() - found.at < TOO_OLD && isRunning(found.pid)) throw new Error('另一个 Orca 正在这台电脑上装技能，等一会儿再试')
    if (!isDone && !await this.#finish(found, notes, save)) {
      await this.#takeBack(found)
      await this.#end()
      return false
    }
    await this.#end()
    return true
  }

  async #finish({ id, steps }, notes, save) {
    for (const step of steps) {
      if (!await this.ways[step.do]?.finish?.(step, notes)) continue
      notes.lastChange = id
      await save(notes)
      return true
    }
    return false
  }

  /**
   * The last one first. Each is struck out as soon as it is taken back: should the program end in the middle of this as
   * well, whoever goes on with it does not take what is there again for what was new.
   */
  async #takeBack({ id, steps }) {
    const left = [...steps]
    while (left.length > 0) {
      const step = left.at(-1)
      const way = this.ways[step.do]
      if (!way) throw new Error('上次没做完的，是另一个版本的插件做的，先更新插件')
      await way.back(step)
      left.pop()
      await saveState(this.#file, { id, pid: process.pid, at: Date.now(), steps: left })
    }
  }

  async #end() {
    this.#now = null
    await rm(this.#file, { force: true })
  }

  /** Writes down what is about to be done. @param {Step} step */
  async note(step) {
    if (!this.#now) throw new Error('nothing was begun that this could be a step of')
    this.#now.steps.push(step)
    await saveState(this.#file, this.#now)
  }

  async move(from, to) {
    await this.note({ do: 'move', from, to })
    await move(from, to)
  }

  /** Something new comes where nothing is. @param {() => Promise<unknown>} work */
  async put(folder, work) {
    await this.note({ do: 'put', folder })
    return work()
  }

  async unlink(folder) {
    await this.note({ do: 'unlink', folder, target: await readlink(folder) })
    await unlink(folder)
  }

  /** What was new goes out of the way and is not deleted: somebody may have written into it since. */
  async #clear(folder) {
    if (isLink(folder)) await unlink(folder)
    else if (isThere(folder)) await move(folder, path.join(ownFolder(this.#home), 'replaced', `unfinished-${Date.now()}-${randomUUID().slice(0, 4)}`))
  }
}
