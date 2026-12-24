import path from 'node:path'
import { isClaude, sourceOf } from './agents.mjs'

/** The address of a repository in a folder of this computer, as Git takes it; and how such a one was noted by a program from before, which made `C/` of `C:`. */
const IN_A_FOLDER = /^(?:file:|[/~.\\]|[a-z][:/][\\/])/i

/** Repositories have one name everywhere, however they were cloned: `git.example.com/team/web`. Of one in a folder, that is the name of the folder: where it is on this computer is nobody's business. */
export function repositoryName(address) {
  if (IN_A_FOLDER.test(address.trim())) return nameOfFolder(address)
  return address.trim()
    .replace(/^[a-z+]+:\/\//, '')
    .replace(/^[^@/]*@/, '')
    .replace(/^([^/:]+):(\d+\/)?/, '$1/')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
}

/** What one in a folder of a computer goes by. */
export const nameOfFolder = (address) => address.trim().replace(/[\\/]+$/, '').split(/[\\/]/).at(-1).replace(/\.git$/, '')

/** On a server: with a protocol, or with a colon before the first slash. `C:` is none, and whatever else Git is given, it takes for a folder, wherever that leads from. */
const ON_A_SERVER = /^(?!file:)[a-z][a-z\d+.-]*:\/\/|^(?![a-z]:[\\/])[^\\/:]+:(?!:)/i

/** The name of the repository that Git has under this address: only here it is known whether that is in a folder, as `team/web` can be either. */
export const nameOfRemote = (address) => (ON_A_SERVER.test(address.trim()) ? repositoryName(address) : nameOfFolder(address))

/** What people call the project in a folder: its repository, or the folder itself outside Git. */
export function projectName(remote, cwd) {
  return path.posix.basename(remote) || path.basename(cwd) || cwd
}

/** Is this repository one of `repositories`, or in a group or on a server that is? */
export function isUnder(name, repositories) {
  const inside = `${name}/`.toLowerCase()
  return name !== '' && repositories.some((one) => inside.startsWith(`${one}/`.toLowerCase()))
}

/**
 * Whether the team stores a session by itself, shared or not: its repository is one of those that the team's rules name.
 * That is so for Claude's alone. Of any other agent, the server has only what its owner shares. Nor is it of a repository
 * in a folder, which goes by one word: two that have nothing to do with each other can be called the same.
 * @param {{ sourceId?: string, remote: string }} session `sourceId`: what it is called on the server
 */
export function isCollected({ sourceId = '', remote }, repositories) {
  return isClaude(sourceOf(sourceId).agent) && remote.includes('/') && isUnder(remote, repositories)
}
