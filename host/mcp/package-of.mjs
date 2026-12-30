/**
 * Which package a command starts, of which version, for the few programs that fetch one before they start it: from npm,
 * from PyPI, or as a container. Only such a command can be of use on another computer, and only with a fixed version is
 * it the same one there tomorrow.
 */
import path from 'node:path'

/** @typedef {{ command: string, args: string[] }} Command */
/**
 * `at`: which of the arguments names it, and `write` gives that argument for another version. `isFixed`: it names one
 * version, and not whichever is the newest.
 * @typedef {{ source: 'npm' | 'pypi' | 'docker', needs: string, name: string, version: string | null, isFixed: boolean, at: number, write: (version: string) => string }} Package
 */

const EXACT = /^v?\d+(?:\.\d+){1,3}(?:[-+.][\w.-]+)?$/
const NPM = /^((?:@[\w.~-]+\/)?[\w.~-]+)(?:@([^@]+))?$/
const PYPI = /^([A-Za-z0-9][\w.-]*(?:\[[\w,.\s-]+\])?)(?:(?:==|@)(.+))?$/
/** With a host in front or not; a tag, a digest, both or none behind. */
const IMAGE = /^((?:[\w.-]+(?::\d+)?\/)?(?:[\w.-]+\/)*[\w.-]+)(?::([\w][\w.-]*))?(?:@(sha256:[0-9a-f]{64}))?$/

/** What stands before the package takes the word after it along. */
const WITH_VALUE = {
  npm: new Set(['--registry', '--node-options', '--cache', '--userconfig', '-w', '--workspace', '--prefix']),
  pypi: new Set(['--with', '--python', '-p', '--index', '--default-index', '--index-url', '--extra-index-url', '--with-requirements', '--env-file', '--cache-dir']),
  docker: new Set(['-e', '--env', '-v', '--volume', '--mount', '--name', '--network', '--net', '-p', '--publish', '--env-file', '-w', '--workdir', '-u', '--user', '--entrypoint', '--platform',
    '--add-host', '--label', '-l', '--memory', '-m', '--cpus', '--gpus', '--pull', '--hostname', '-h', '--dns', '--cap-add', '--cap-drop', '--security-opt', '--device', '--tmpfs', '--ulimit'])
}

/** `C:\nodejs\npx.cmd` and `/usr/bin/npx` are both `npx`. */
export const programOf = (command) => path.win32.basename(path.posix.basename(command)).toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/, '')

/** On Windows people write `cmd /c npx …`, as nothing else starts `npx.cmd` there. That is the same command; whoever starts it there puts it back. @param {Command} said @returns {Command} */
export function withoutCmd({ command, args }) {
  if (programOf(command) !== 'cmd' || !/^\/c$/i.test(args[0] ?? '') || args.length < 2) return { command, args }
  const [first, ...rest] = args.slice(1)
  const words = rest.length === 0 ? first.split(/\s+/).filter(Boolean) : [first, ...rest]
  return { command: words[0], args: words.slice(1) }
}

/** Where the words of the program itself end, and those for what it starts begin. */
const LEADS = { npx: 0, bunx: 0, uvx: 0 }
/** @returns {{ source: 'npm' | 'pypi' | 'docker', from: number } | null} */
function runnerIn(program, args) {
  if (program === 'npx' || program === 'bunx') return { source: 'npm', from: LEADS[program] }
  if (program === 'uvx') return { source: 'pypi', from: 0 }
  const [first, second] = args
  if (['pnpm', 'yarn'].includes(program) && first === 'dlx') return { source: 'npm', from: 1 }
  if (program === 'npm' && ['exec', 'x'].includes(first)) return { source: 'npm', from: 1 }
  if (program === 'bun' && first === 'x') return { source: 'npm', from: 1 }
  if (program === 'uv' && first === 'tool' && second === 'run') return { source: 'pypi', from: 2 }
  if (program === 'pipx' && first === 'run') return { source: 'pypi', from: 1 }
  if (['docker', 'podman'].includes(program) && first === 'run') return { source: 'docker', from: 1 }
  return null
}

/** The argument that names the package: the one that an option says it is, or the first that is no option. */
function placeIn(source, args, from) {
  const names = { npm: ['-p', '--package'], pypi: ['--from', '--spec'], docker: [] }[source]
  let first = -1
  for (let at = from; at < args.length; at++) {
    const word = args[at]
    if (names.includes(word)) return { at: at + 1, before: '' }
    const option = names.find((name) => name.startsWith('--') && word.startsWith(`${name}=`))
    if (option) return { at, before: `${option}=` }
    if (word === '--') continue
    if (!word.startsWith('-')) {
      first = at
      break
    }
    if (WITH_VALUE[source].has(word)) at++
  }
  return first === -1 ? null : { at: first, before: '' }
}

/** @param {Command | { url: string }} said @returns {Package | null} null: it starts something else, such as a program of this computer, or nothing at all */
export function packageOf(said) {
  if (!('command' in said)) return null
  const { command, args } = withoutCmd(said)
  const runner = runnerIn(programOf(command), args)
  const place = runner && placeIn(runner.source, args, runner.from)
  if (!runner || !place || typeof args[place.at] !== 'string') return null
  const word = args[place.at].slice(place.before.length)
  const about = { needs: programOf(command), at: place.at }
  if (runner.source === 'docker') {
    const [, name, tag, digest] = IMAGE.exec(word) ?? []
    return name ? {
      ...about, source: 'docker', name, version: digest ?? tag ?? null, isFixed: Boolean(digest) || Boolean(tag && !/^(?:latest|main|master|edge|nightly|stable)$/i.test(tag)),
      write: (version) => (version.startsWith('sha256:') ? `${name}@${version}` : `${name}:${version}`)
    } : null
  }
  const isNpm = runner.source === 'npm'
  const [, name, version = null] = (isNpm ? NPM : PYPI).exec(word) ?? []
  // `./server`, `github:somebody/something` and `git+https://…` are none of a registry.
  if (!name || name === '.' || name === '..') return null
  return { ...about, source: runner.source, name, version, isFixed: EXACT.test(version ?? ''), write: (fixed) => `${place.before}${name}${isNpm ? '@' : '=='}${fixed}` }
}

/** The same command, with this version of its package. @param {Command} said @param {string} version @returns {Command} */
export function withVersion(said, version) {
  const { command, args } = withoutCmd(said)
  const found = packageOf(said)
  return found ? { command, args: args.map((word, at) => (at === found.at ? found.write(version) : word)) } : { command, args }
}

/** Whether somebody can have meant this as a version: it goes into a command. @param {'npm' | 'pypi' | 'docker'} source */
export const isVersion = (source, version) => (source === 'docker' ? /^(?:sha256:[0-9a-f]{64}|(?!latest$)\w[\w.-]{0,127})$/.test(version) : EXACT.test(version))

/** A command as people read it: every word that a shell would take apart is in quotes. @param {Command} said */
export const inOneLine = ({ command, args }) => [command, ...args].map((word) => (/^[\w@%+=:,./{}~^-]+$/.test(word) ? word : `"${word.replace(/(["\\])/g, '\\$1')}"`)).join(' ')
