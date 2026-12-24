/**
 * Which version of its package a server starts on this computer now, for one whose command names none: that one is shared,
 * and not whichever is the newest on the day when a colleague installs it. Where nobody can tell, the newest one there is;
 * and else its owner is asked.
 */
import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { isVersion, packageOf } from './package-of.mjs'

const run = promisify(execFile)
const LIMIT = 15_000

/** Where npm keeps what `npx` has fetched: a folder for each set of packages. */
function npxFolders(env, home) {
  const own = env.npm_config_cache ?? env.NPM_CONFIG_CACHE
  const usual = process.platform === 'win32' ? path.join(env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), 'npm-cache') : path.join(home, '.npm')
  return [own, usual].filter(Boolean).map((folder) => path.join(folder, '_npx'))
}

/** What was fetched last of a package: that is what runs. @returns {Promise<{ version: string, about: string } | null>} */
async function fetchedByNpx(name, env, home) {
  const found = []
  for (const folder of npxFolders(env, home)) {
    for (const one of await readdir(folder).catch(() => [])) {
      const file = path.join(folder, one, 'node_modules', ...name.split('/'), 'package.json')
      const info = await stat(file).catch(() => null)
      const said = info && await readFile(file, 'utf8').then(JSON.parse, () => null)
      if (typeof said?.version === 'string') found.push({ version: said.version, about: String(said.description ?? ''), at: info.mtimeMs })
    }
  }
  return found.sort((one, other) => other.at - one.at)[0] ?? null
}

/** Asks the registry that npm is set up to use here, which can be the company's own. The name is one word of letters and a few signs, whatever system reads the line. */
async function newestOnNpm(name) {
  const isWindows = process.platform === 'win32'
  const [program, words] = isWindows ? ['cmd.exe', ['/d', '/s', '/c', 'npm.cmd', 'view', name, 'version', 'description', '--json']] : ['npm', ['view', name, 'version', 'description', '--json']]
  const { stdout } = await run(program, words, { timeout: LIMIT, windowsHide: true, cwd: homedir() })
  const said = JSON.parse(stdout)
  return { version: String(said.version ?? ''), about: String(said.description ?? '') }
}

async function newestOnPypi(name) {
  const plain = name.replace(/\[.*$/, '')
  const response = await fetch(`https://pypi.org/pypi/${encodeURIComponent(plain)}/json`, { signal: AbortSignal.timeout(LIMIT) })
  if (!response.ok) return null
  const { info } = await response.json()
  return { version: String(info?.version ?? ''), about: String(info?.summary ?? '') }
}

/** A tag can lead to something else tomorrow; the digest of what lies here now cannot. */
async function imageHere(program, name, tag) {
  const { stdout } = await run(program, ['image', 'inspect', tag ? `${name}:${tag}` : name, '--format', '{{json .RepoDigests}}'], { timeout: LIMIT, windowsHide: true })
  const digest = JSON.parse(stdout).map((one) => String(one).split('@')[1]).find((one) => isVersion('docker', one ?? ''))
  return digest ? { version: digest, about: '' } : null
}

/**
 * @param {import('./package-of.mjs').Command} command
 * @returns {Promise<{ version: string, from: 'used' | 'newest' | 'fixed', about: string } | null>} `about`: what the package says of itself. null: nobody could tell, or it starts no package
 */
export async function versionToShare(command, { env = process.env, home = homedir() } = {}) {
  const found = packageOf(command)
  if (!found) return null
  const { source, name } = found
  const used = source === 'npm' ? await fetchedByNpx(name, env, home) : source === 'docker' ? await imageHere(found.needs, name, found.version).catch(() => null) : null
  if (found.isFixed) return { version: found.version ?? '', from: 'fixed', about: used?.version === found.version ? used?.about ?? '' : '' }
  if (used && isVersion(source, used.version)) return { ...used, from: 'used' }
  const newest = source === 'npm' ? await newestOnNpm(name).catch(() => null) : source === 'pypi' ? await newestOnPypi(name).catch(() => null) : null
  return newest && isVersion(source, newest.version) ? { ...newest, from: 'newest' } : null
}
