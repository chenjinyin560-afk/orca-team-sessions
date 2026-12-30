/** Which versions of the agents' programs this computer has, by what lies beside each: none of them is started for that. */
import { existsSync } from 'node:fs'
import { readdir, readFile, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isBefore } from '../claude-versions.mjs'

/** What each is called as a command, and as a package of npm's. */
const PACKAGES = { claude: '@anthropic-ai/claude-code', codex: '@openai/codex', gemini: '@google/gemini-cli' }
/** Its folder or file is called after it, as with Claude's own installer and Homebrew. */
const IN_NAME = /(?:^|[\\/])v?(\d+\.\d+\.\d+)(?=[\\/]|$)/
/** How far above the program its package can be. */
const UP = 5
/** It is there, and nothing beside it says which one it is. */
const NOBODY_KNOWS = '?'

/** The PATH first. An Orca that was not started from a terminal has a short one. */
function foldersIn(env, home) {
  const inPath = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)
  return [...new Set([...inPath, path.join(home, '.local', 'bin'), ...(process.platform === 'win32' ? [path.join(env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'npm')] : ['/opt/homebrew/bin', '/usr/local/bin'])])]
}

async function versionIn(folder, name) {
  try {
    const about = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8'))
    return about.name === name ? String(about.version).slice(0, 40) : null
  } catch {
    return null
  }
}

async function versionOf(command, name, folders, home) {
  const files = folders.flatMap((folder) => (process.platform === 'win32' ? [`${command}.exe`, `${command}.cmd`] : [command]).map((file) => path.join(folder, file)))
  const file = files.find((one) => existsSync(one))
  if (!file) return ''
  const itself = await realpath(file).catch(() => file)
  const inName = IN_NAME.exec(path.dirname(itself))?.[1] ?? IN_NAME.exec(itself)?.[1]
  if (inName) return inName
  // What npm puts there for Windows is a script, and the package lies beside it.
  const beside = await versionIn(path.join(path.dirname(file), 'node_modules', ...name.split('/')), name)
  if (beside) return beside
  for (let [folder, up] = [path.dirname(itself), 0]; up < UP; folder = path.dirname(folder), up++) {
    const version = await versionIn(folder, name)
    if (version) return version
  }
  // On Windows, Claude's own installer copies the newest of these to where the command is.
  const kept = command === 'claude' ? await readdir(path.join(home, '.local', 'share', 'claude', 'versions')).catch(() => []) : []
  return kept.map((one) => one.replace(/\.exe$/, '')).filter((one) => /^\d+\.\d+\.\d+$/.test(one)).sort((one, other) => (isBefore(one, other) ? 1 : -1))[0] ?? NOBODY_KNOWS
}

/** @param {Record<string, string | undefined>} [env] @param {string} [home] @returns {Promise<Record<string, string>>} by the command; '' for one that is not there */
export async function agentVersions(env = process.env, home = homedir()) {
  const folders = foldersIn(env, home)
  return Object.fromEntries(await Promise.all(Object.entries(PACKAGES).map(async ([command, name]) => [command, await versionOf(command, name, folders, home).catch(() => '')])))
}
