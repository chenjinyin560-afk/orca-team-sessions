/** The passwords in the `.env` files of every project that a session has been in. */
import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { isEnvFileName, parseEnvFile, selectSecrets } from './vendor/claude-handoff/envSecrets.js'

/** `postgres` as the value of a development password: everywhere else it is just a word. */
const PLAIN_WORD = /^[A-Za-z]+$/
/** How many folders below a project its `.env` files are looked for. */
const BELOW = 3
/** Folders that are passed by: what is in them was installed or built, nobody wrote it for the project. */
const PASSED_BY = new Set(['node_modules', '.git', '.claude-shared', '.claude-handoff', 'dist', 'build', 'out', 'target', 'vendor', '.venv', 'venv', '__pycache__', '.next', '.cache'])
/** What only sounds like a secret in this program's environment: these are folders. */
const NO_SECRETS = new Set(['PWD', 'OLDPWD'])
/** With these, the file system says that nothing is there: it is gone, there is a file where a folder was, or a link leads back to itself. */
export const NOT_THERE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP'])

export class EnvFiles {
  #projectRoot
  #home
  /** Every folder the session has been in, and those of them whose `.env` could be read. */
  #visited = new Set()
  #read = new Set()
  /** Whether something there was closed to this program, a folder or a `.env` file, the last time they were looked at. */
  #hasClosed = false
  /** Value -> where it is from. One that was a secret stays one, also when its file is changed or gone. */
  #secrets = new Map()

  /** @param {{ projectRoot: string, home: string }} places `projectRoot` is where the session began */
  constructor({ projectRoot, home }) {
    this.#projectRoot = projectRoot
    this.#home = home
    this.#visited.add(projectRoot)
  }

  get secrets() {
    return [...this.#secrets.values()]
  }

  /**
   * Whether passwords may go unnoticed: the session has been in a folder that was gone before its `.env` could be
   * read, or a `.env` is there that may not be read, or a folder that may not be looked into for one.
   */
  get isMissing() {
    return this.#read.size < this.#visited.size || this.#hasClosed
  }

  /**
   * Reads the files again: they can get new values at any time.
   * @param {string[]} folders where the session has been, too
   * @returns {Promise<boolean>} whether there are secrets that were not known until now
   */
  async refresh(folders = []) {
    for (const folder of folders) this.#visited.add(folder)
    const [projects, others] = [new Set([this.#projectRoot]), new Set()]
    for (const folder of this.#visited) {
      if (isGone(folder, this.#home)) continue
      this.#read.add(folder)
      others.add(folder)
      const repository = repositoryAround(folder, this.#home)
      if (repository) projects.add(repository)
    }
    // Of a project, the files in it and a few folders below. Of a folder that need not be one, such as `/tmp`, only its own: going through all below it could take minutes.
    const [first, ...rest] = await Promise.all([...[...projects].map((folder) => secretsIn(folder, BELOW)), ...[...others].map((folder) => secretsIn(folder, 0))])
    this.#hasClosed = [first, ...rest].some(({ hasClosed }) => hasClosed)
    return this.#add([first.secrets, ofEnvironment(), ...rest.map(({ secrets }) => secrets)].flat())
  }

  /**
   * What was in one of these files before, and cannot be read there any more.
   * @param {{ key: string, value: string }[]} found
   * @returns {boolean} as `refresh`
   */
  remember(found) {
    return this.#add(selectSecrets(found.filter(({ value }) => !value.includes('[REDACTED:'))))
  }

  #add(secrets) {
    const before = this.#secrets.size
    for (const secret of secrets) {
      if (!this.#secrets.has(secret.value) && !PLAIN_WORD.test(secret.value)) this.#secrets.set(secret.value, secret)
    }
    return this.#secrets.size > before
  }
}

/** A folder that is gone from a repository is still about that one, whose `.env` can be read. */
function isGone(folder, home) {
  return !existsSync(folder) && !repositoryAround(folder, home)
}

/** The top of the repository that a folder is in. Whoever keeps their whole home folder in Git has no project there. */
function repositoryAround(folder, home) {
  for (let at = folder; at !== path.dirname(at) && !isInside(home, at); at = path.dirname(at)) {
    if (existsSync(path.join(at, '.git'))) return at
  }
  return null
}

const isInside = (folder, outer) => !path.relative(outer, folder).startsWith('..') && !path.isAbsolute(path.relative(outer, folder))

/**
 * The passwords in the `.env` files of a folder and of those up to `depth` folders below it, and whether something
 * there is closed to this program, a folder or a file: what passwords are in that, nobody knows.
 */
async function secretsIn(folder, depth) {
  const closed = []
  const files = await envFilesIn(folder, depth, closed)
  const texts = await Promise.all(files.map((file) => readFile(file, 'utf8').catch(passedBy(closed, file, ''))))
  return { secrets: selectSecrets(texts.flatMap(parseEnvFile)), hasClosed: closed.length > 0 }
}

/**
 * The `.env` files in a folder and down to `depth` folders below it, by name. A link to a file counts, as a linked
 * `.env` is still the project's; a folder of such a name is a folder like any other.
 * One folder after the other: a project can have thousands of them, and this program reads other files meanwhile.
 * @param {string[]} closed gets the folders that may not be listed, and the names in them that may not be reached
 */
async function envFilesIn(folder, depth, closed) {
  const found = []
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(passedBy(closed, folder, []))) {
    const at = path.join(folder, entry.name)
    if (isEnvFileName(entry.name) && await stat(at).then((info) => info.isFile(), passedBy(closed, at, false))) found.push(at)
    else if (entry.isDirectory() && depth > 0 && !PASSED_BY.has(entry.name)) found.push(...await envFilesIn(at, depth - 1, closed))
  }
  return found.sort()
}

/**
 * What cannot be read counts as `nothing`. That is not the same as not being there: unless nothing is there, the place
 * is noted in `closed`. Which error says that something is, and may not be looked at, differs: EACCES on Linux, EPERM
 * on Windows and for what macOS protects, EBUSY for what another program keeps to itself. So all others count.
 */
const passedBy = (closed, place, nothing) => (error) => {
  if (!NOT_THERE.has(error.code)) closed.push(place)
  return nothing
}

/** What this program's own environment has under a name that says it is a secret. */
function ofEnvironment() {
  const named = Object.entries(process.env).flatMap(([key, value]) => (value && !NO_SECRETS.has(key) ? [{ key, value }] : []))
  return selectSecrets(named, { namedKeysOnly: true })
}
