/** Which repository the folders on this computer belong to: the only place that decides it. */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { git } from './files.mjs'
import { nameOfFolder, nameOfRemote } from './repository.mjs'

/** For so long a list goes by what was found out of a folder; and where that was nothing, as when git had no time, for so long. */
const [KNOWN_FOR, NONE_FOR] = [10 * 60_000, 60_000]

export class Folders {
  /** Folder -> its repository, as last seen; `older`: as a program from before saw it. Workspaces are deleted once their work is done; their sessions stay. */
  #seen
  #older
  #save
  /** Folder -> where its repository is checked out first of all, as last seen. */
  #homes
  #saveHomes
  /** What a list goes by, see `lately`. @type {Map<string, { repository: string | Promise<string> | undefined, until: number }>} */
  #last = new Map()
  /** Ends once those are looked at that a list did not wait for. */
  #behind = Promise.resolve()

  /**
   * @param {Record<string, string>} seen what was noted before, by a program that knows whether it is on a server
   * @param {(seen: Record<string, string>) => void} save called when there is something new to note
   * @param {Record<string, string>} [older] what a program from before noted. `team/web` can be on a server there, or a folder
   *   beside the one that was looked at, and once that is gone nobody can tell: it goes by its last word, as one in a folder
   *   does
   * @param {{ seen?: Record<string, string>, save?: (homes: Record<string, string>) => void }} [homes] the same of `homeOf`
   */
  constructor(seen, save, older = {}, homes = {}) {
    this.#seen = new Map(Object.entries(seen))
    this.#older = new Map(Object.entries(older))
    this.#save = save
    this.#homes = new Map(Object.entries(homes.seen ?? {}))
    this.#saveHomes = homes.save ?? (() => {})
  }

  /**
   * For a folder that is gone: what it was, or else the one that is around it.
   * @returns {Promise<string>} its name everywhere, such as `git.example.com/team/web`; empty outside one, or if nobody knows
   */
  async repositoryOf(folder) {
    let nearest = folder
    while (!existsSync(nearest)) {
      if (this.#seen.has(nearest)) return this.#seen.get(nearest)
      if (this.#older.has(nearest)) return nameOfFolder(this.#older.get(nearest))
      if (path.dirname(nearest) === nearest) return ''
      nearest = path.dirname(nearest)
    }
    await this.homeOf(nearest) // to be known once the folder is gone
    const repository = nameOfRemote(await addressOf(nearest))
    if (nearest === folder && repository && this.#seen.get(folder) !== repository) {
      this.#seen.set(folder, repository)
      this.#save(Object.fromEntries(this.#seen))
    }
    return repository
  }

  /**
   * The same for a list, which asks for every folder, every few seconds while agents are at work: to find it out takes a program or two of git's
   * each time, and twice as many on Windows. What was found out a while ago stands until there is something newer, and so does what was noted before
   * this program began: a list does not wait for that, and the folders have their turn one after the other.
   * @param {string} folder @returns {Promise<string>}
   */
  async lately(folder) {
    const before = this.#last.get(folder) ?? (this.#seen.has(folder) ? { repository: this.#seen.get(folder), until: 0 } : null)
    if (before && performance.now() < before.until) return before.repository
    const now = { repository: before?.repository, until: performance.now() + NONE_FOR }
    const look = async () => {
      now.repository = await this.repositoryOf(folder)
      if (now.repository) now.until = performance.now() + KNOWN_FOR
      return now.repository
    }
    this.#last.set(folder, now)
    if (before) {
      this.#behind = this.#behind.then(look).catch(() => {})
      return before.repository
    }
    now.repository = look()
    return now.repository
  }

  /**
   * Where the repository of a folder is checked out first of all on this computer: one for all of its worktrees, also where it has
   * no address. For a folder that is gone: as it was seen last, or the one that is around it.
   * @returns {Promise<string>} empty outside one, or if nobody knows
   */
  async homeOf(folder) {
    let nearest = folder
    while (!this.#homes.has(nearest)) {
      if (existsSync(nearest)) {
        const common = await git(nearest, 'rev-parse', '--git-common-dir')
        const at = common && path.resolve(nearest, common)
        this.#homes.set(nearest, path.basename(at) === '.git' ? path.dirname(at) : at)
        this.#saveHomes(Object.fromEntries(this.#homes))
      } else if (path.dirname(nearest) === nearest) return ''
      else nearest = path.dirname(nearest)
    }
    return this.#homes.get(nearest)
  }

  /**
   * Of these folders, the one in which a session goes on whose own is gone: a checkout of the same repository, first of all the one
   * that it was in, then the first one of that.
   * @param {string} folder @param {string[]} others
   * @returns {Promise<string | null>}
   */
  async likeOf(folder, others) {
    const [home, repository] = [await this.homeOf(folder), await this.repositoryOf(folder)]
    const same = []
    for (const one of others.filter((other) => existsSync(other))) if ((home && await this.homeOf(one) === home) || (repository && await this.repositoryOf(one) === repository)) same.push(one)
    return same.find((one) => isInside(folder, one)) ?? same.find((one) => path.resolve(one) === home) ?? same[0] ?? null
  }
}

function isInside(folder, outer) {
  const way = path.relative(outer, folder)
  return !path.isAbsolute(way) && way.split(path.sep)[0] !== '..'
}

/** The address under `origin`; where there is none, the only one, or the one that the current branch follows. */
async function addressOf(folder) {
  const origin = await git(folder, 'remote', 'get-url', 'origin')
  if (origin) return origin
  const names = (await git(folder, 'remote')).split('\n').filter(Boolean)
  const name = names.length > 1 ? await git(folder, 'config', `branch.${await git(folder, 'branch', '--show-current')}.remote`) : names[0]
  return names.includes(name) ? git(folder, 'remote', 'get-url', name) : ''
}
