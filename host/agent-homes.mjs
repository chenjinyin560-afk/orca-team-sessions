/** Where Orca and the agents keep what is their own on this computer. */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { childFolders, claudeDirs } from './files.mjs'

/**
 * Where Orca keeps its own things: it tells its plugins since 1.4.280; before, the usual places. The last one is for
 * computers that it reaches over SSH or in WSL.
 */
export function orcaFolders() {
  const { ORCA_USER_DATA_PATH: told, APPDATA, XDG_CONFIG_HOME } = process.env
  const home = homedir()
  const there = path.join(home, '.local', 'share', 'orca')
  if (told) return [told, there]
  const usual = [APPDATA || path.join(home, 'AppData', 'Roaming'), path.join(home, 'Library', 'Application Support'), XDG_CONFIG_HOME || path.join(home, '.config')]
  return [...usual.map((folder) => path.join(folder, 'orca')), path.join(home, '.orca'), there]
}

/** Whether this lies in a folder of Orca's own. What is in there is read, and never written, renamed or deleted. @param {string} at */
export const isOrcasPlace = (at) => [...orcaFolders(), path.join(homedir(), '.orca')].some((folder) => {
  const rest = path.relative(folder, at)
  return !rest.startsWith('..') && !path.isAbsolute(rest)
})

/** Where a session of Claude's may be written. An account that Orca keeps finds it all the same: Orca leads its folder to the sessions of the usual one. */
export const claudeDirsToWrite = () => claudeDirs().filter((folder) => !isOrcasPlace(folder))

/** Orca gives each account that it knows for one of these agents a place of its own, with all that the agent keeps in there. */
export const orcasAccounts = (kind) => orcaFolders().flatMap((folder) => childFolders(path.join(folder, 'managed-data-accounts', kind))).map((account) => path.join(account, 'data', kind))

/** Every folder in which Codex keeps what is its own: this person's, and those that Orca gives to its own Codex and to each account. */
export function codexHomes() {
  const { CODEX_HOME: chosen } = process.env
  return [
    ...(chosen ? [chosen] : []), path.join(homedir(), '.codex'),
    ...orcaFolders().flatMap((orca) => [path.join(orca, 'codex-runtime-home', 'home'), ...childFolders(path.join(orca, 'codex-accounts')).map((account) => path.join(account, 'home'))])
  ]
}

/**
 * Where a session of Codex's may be written: this person's own home of it. Orca finds it there, whichever account it goes on
 * with, and brings it to that one's folder. Where Codex has only run in a home of Orca's, this one is not there yet.
 * @returns {string | undefined} undefined where Codex never ran
 */
export function codexHomeToWrite() {
  const homes = codexHomes()
  return homes.some((home) => existsSync(home)) ? homes.find((home) => !isOrcasPlace(home)) : undefined
}
