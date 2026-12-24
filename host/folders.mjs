/** Which repository the folders on this computer belong to: the only place that decides it. */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { git } from './files.mjs'
import { repositoryName } from './repository.mjs'

export class Folders {
  /** Folder -> its repository, as last seen. Workspaces are deleted once their work is done; their sessions stay. */
  #seen
  #save

  /**
   * @param {Record<string, string>} seen what was noted before
   * @param {(seen: Record<string, string>) => void} save called when there is something new to note
   */
  constructor(seen, save) {
    this.#seen = new Map(Object.entries(seen))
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
      if (path.dirname(nearest) === nearest) return ''
      nearest = path.dirname(nearest)
    }
    const repository = repositoryName(await addressOf(nearest))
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
