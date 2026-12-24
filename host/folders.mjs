/** Which repository the folders on this computer belong to: the only place that decides it. */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { git } from './files.mjs'
import { nameOfFolder, nameOfRemote } from './repository.mjs'

export class Folders {
  /** Folder -> its repository, as last seen; `older`: as a program from before saw it. Workspaces are deleted once their work is done; their sessions stay. */
  #seen
  #older
  #save

  /**
   * @param {Record<string, string>} seen what was noted before, by a program that knows whether it is on a server
   * @param {(seen: Record<string, string>) => void} save called when there is something new to note
   * @param {Record<string, string>} [older] what a program from before noted. `team/web` can be on a server there, or a folder
   *   beside the one that was looked at, and once that is gone nobody can tell: it goes by its last word, as one in a folder
   *   does, and so is none that the team collects
   */
  constructor(seen, save, older = {}) {
    this.#seen = new Map(Object.entries(seen))
    this.#older = new Map(Object.entries(older))
    this.#save = save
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
    const repository = nameOfRemote(await addressOf(nearest))
    if (nearest === folder && repository && this.#seen.get(folder) !== repository) {
      this.#seen.set(folder, repository)
      this.#save(Object.fromEntries(this.#seen))
    }
    return repository
  }
}

/** The address under `origin`; where there is none, the only one, or the one that the current branch follows. */
async function addressOf(folder) {
  const origin = await git(folder, 'remote', 'get-url', 'origin')
  if (origin) return origin
  const names = (await git(folder, 'remote')).split('\n').filter(Boolean)
  const name = names.length > 1 ? await git(folder, 'config', `branch.${await git(folder, 'branch', '--show-current')}.remote`) : names[0]
  return names.includes(name) ? git(folder, 'remote', 'get-url', name) : ''
}
