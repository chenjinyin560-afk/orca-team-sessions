/**
 * Where a skill on this computer is from, as far as that is written down: by `npx skills` and `gh skill`, which keep a list
 * beside the shared folder, by Git, or because it is one of those that Orca brings along. Nothing written down means that it
 * is most likely somebody's own.
 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { git } from '../files.mjs'
import { repositoryName } from '../repository.mjs'

/** `from`: in the words that people know the place by, as `github.com/acme/skills`. @typedef {{ kind: 'orca' | 'list' | 'git', from: string }} Source */

/** The folders in `skills/` of Orca's source, with the names that some of them had before (bundled-skill-renames.json there). Orca updates these itself. */
const OF_ORCA = new Set([
  'orca-cli', 'orchestration', 'orca-computer-use', 'computer-use', 'orca-emulator', 'orca-emulator-android', 'orca-per-workspace-env', 'orca-plugin-authoring',
  'orca-linear', 'linear-tickets', 'orca-jira', 'jira-tickets'
])

/** Without who signs in with it: such an address can have a token in front of its name. */
export const placeName = (address) => repositoryName(address).replace(/[?#].*$/, '')

/** @returns {Promise<{ of(skill: { name: string, folder: string, real: string, root: string }): Promise<Source | null> }>} `root`: the place that it was found in */
export async function sourcesOn(home) {
  const listed = await readFile(path.join(home, '.agents', '.skill-lock.json'), 'utf8').then((text) => Object(JSON.parse(text).skills), () => ({}))
  const inGit = new Map()
  const repositoryOf = (folder) => {
    if (!inGit.has(folder)) inGit.set(folder, git(folder, 'remote', 'get-url', 'origin').then((address) => (address ? placeName(address) : '')))
    return inGit.get(folder)
  }
  return {
    async of({ name, folder, real, root }) {
      const one = Object.hasOwn(listed, name) ? Object(listed[name]) : null
      const address = one && String(one.sourceUrl || one.source || '')
      const from = address && (one.sourceType === 'github' && /^[\w.-]+\/[\w.-]+$/.test(one.source ?? '') ? `github.com/${one.source}` : placeName(address))
      if (OF_ORCA.has(name) && (!from || /(?:^|\/)orca$/.test(from))) return { kind: 'orca', from: 'Orca' }
      if (from) return { kind: 'list', from }
      // A collection that was cloned into the place, with this one in it. What a link leads to outside of it is somebody's own folder.
      const inside = path.relative(root, folder).split(path.sep)
      const cloned = inside.map((_, nth) => path.join(root, ...inside.slice(0, nth + 1))).find((at) => existsSync(path.join(at, '.git'))) ?? (existsSync(path.join(real, '.git')) ? real : null)
      const repository = cloned && await repositoryOf(cloned)
      return repository ? { kind: 'git', from: repository } : null
    }
  }
}
