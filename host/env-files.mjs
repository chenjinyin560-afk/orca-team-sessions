/** The passwords in the `.env` files of every project that a session has been in. */
import { constants, existsSync } from 'node:fs'
import { access, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { collectEnvSecrets, isEnvFileName, parseEnvFile, selectSecrets } from './vendor/claude-handoff/envSecrets.js'

/** `postgres` as the value of a development password: everywhere else it is just a word. */
const PLAIN_WORD = /^[A-Za-z]+$/

export class EnvFiles {
  #projectRoot
  #home
  /** Every folder the session has been in, and those of them whose `.env` could be read. */
  #visited = new Set()
  #read = new Set()
  /** Whether one of the files was there and could not be read, the last time they were looked at. */
  #hasClosedFile = false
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

  /** Whether passwords may go unnoticed: the session has been in a folder that was gone before its `.env` could be read, or one is there that may not be read. */
  get isMissing() {
    return this.#read.size < this.#visited.size || this.#hasClosedFile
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
    const found = await Promise.all([...[...projects].map(secretsBelow), ...[...others].map(secretsBeside)])
    this.#hasClosedFile = found.some(({ hasClosedFile }) => hasClosedFile)
    return this.#add(found.flatMap(({ secrets }) => secrets))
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

/** Of a project, the files in it and a few folders below, and what this program's environment has. */
async function secretsBelow(folder) {
  const { secrets, files } = await collectEnvSecrets(folder)
  return { secrets, hasClosedFile: await isAnyClosed(files.map((file) => path.join(folder, file))) }
}

/** Of a folder that need not be a project, such as `/tmp`, only its own files: going through all below it could take minutes. */
async function secretsBeside(folder) {
  const files = (await readdir(folder).catch(() => [])).filter(isEnvFileName).map((name) => path.join(folder, name))
  const texts = await Promise.all(files.map((file) => readFile(file, 'utf8').catch(() => '')))
  return { secrets: selectSecrets(texts.flatMap(parseEnvFile)), hasClosedFile: await isAnyClosed(files) }
}

/** Whether one of these is there and may not be read. The borrowed code passes such a file by without a word. */
async function isAnyClosed(files) {
  const closed = await Promise.all(files.map((file) => access(file, constants.R_OK).then(() => false, (error) => error.code === 'EACCES')))
  return closed.includes(true)
}
