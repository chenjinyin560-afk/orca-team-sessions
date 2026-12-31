/**
 * Every skill on this computer, each once, however many agents have it and from however many places it is linked. It only
 * reads, and runs nothing. What it has read is kept as long as the files stay as they are, so that looking again costs no
 * more than asking the system for their times.
 */
import { createHash } from 'node:crypto'
import { open, lstat, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { headOf } from './front-matter.mjs'
import { fingerprintOf, PackageError, readPackage } from './package.mjs'
import { homePlaces, pluginPlaces, projectPlaces } from './places.mjs'
import { sourcesOn } from './sources.mjs'

/** How far below a place a skill is looked for, as Orca does (skill-discovery-depth.ts); what a plugin brings lies deeper. */
const BELOW = { home: 4, project: 4, builtin: 4, plugin: 9, account: 9 }
const HEAD_BYTES = 64 * 1024
/** Folders that a skill lies in at no time, and what Orca and Claude Code put aside while they change one. */
const PASSED_BY = new Set(['node_modules', '.git', '.trash', '.staging'])
const isPassedBy = (name) => PASSED_BY.has(name) || /^\..+\.orca-/.test(name)

/**
 * `folders`: where it lies, as one gets there; doubles and links together. `agents`: who has it, `all` for nearly every
 * one, `but-claude` for the same without Claude, which does not read the shared folder. `projects`: only of one that lies
 * in projects and nowhere else, which those are. `trouble`: why its files could not be read as a skill's.
 * @typedef {{ key: string, name: string, about: string, kind: import('./places.mjs').Place['kind'], folder: string, folders: string[], agents: 'all' | 'but-claude' | string[],
 *   fingerprint: string, scripts: string[], files: number, size: number, changedAt: number, license: string, needs: string,
 *   source: import('./sources.mjs').Source | null, projects?: string[], trouble?: { kind: string, message: string, file: string } }} FoundSkill
 */

const shortHash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)
const byAgents = (places) => {
  const agents = [...new Set(places.flatMap(({ agent }) => agent ?? []))]
  if (!places.some(({ agent }) => agent === null)) return agents
  return agents.includes('claude') ? 'all' : 'but-claude'
}

/** At most so many at once: a list of hundreds must not keep this program from its other files. */
async function inTurns(all, work, atOnce = 16) {
  const done = []
  let next = 0
  await Promise.all(Array.from({ length: Math.min(atOnce, all.length) }, async () => {
    for (let at = next++; at < all.length; at = next++) done[at] = await work(all[at])
  }))
  return done
}

export class SkillFinder {
  #env
  #home
  /** By the real way to a SKILL.md, and by that to a folder: what was read, and what the files looked like then. */
  #heads = new Map()
  #packages = new Map()

  /** @param {{ env?: NodeJS.ProcessEnv, home?: string }} [where] */
  constructor({ env = process.env, home = homedir() } = {}) {
    this.#env = env
    this.#home = home
  }

  /**
   * @param {{ folder: string, name: string }[]} projects the folders of Orca's projects on this computer: of one that has
   *   several workspaces, only the first counts, as the others have the same
   * @returns {Promise<FoundSkill[]>}
   */
  async list(projects) {
    const places = [...homePlaces(this.#env, this.#home), ...projectPlaces(projects), ...await pluginPlaces(this.#home)]
    const sources = await sourcesOn(this.#home)
    const there = (await inTurns(places, async (place) => (await skillsBelow(place.folder, BELOW[place.kind])).map((folder) => ({ folder, place })))).flat()
    /** @type {Map<string, { real: string, lies: { folder: string, place: import('./places.mjs').Place }[] }>} */
    const byReal = new Map()
    for (const one of await inTurns(there, async (one) => ({ ...one, real: await realpath(one.folder).catch(() => one.folder) }))) {
      const known = byReal.get(one.real) ?? { real: one.real, lies: [] }
      known.lies.push(one)
      byReal.set(one.real, known)
    }
    const found = (await inTurns([...byReal.values()], (one) => this.#describe(one, sources))).filter((one) => one !== null)
    return doublesAsOne(found)
  }

  async #describe({ real, lies }, sources) {
    const head = await this.#headIn(real)
    if (!head) return null
    // What somebody has at home counts before what a project or a plugin has of the same folder.
    const order = ['home', 'builtin', 'project', 'plugin', 'account']
    const [{ folder, place }] = [...lies].sort((one, other) => order.indexOf(one.place.kind) - order.indexOf(other.place.kind))
    const name = path.basename(folder)
    const isSystem = place.kind === 'home' && path.relative(place.folder, folder).split(path.sep)[0] === '.system'
    const source = place.kind === 'home' ? await sources.of({ name, folder, real, root: place.folder }) : null
    const kind = isSystem || source?.kind === 'orca' ? 'builtin' : place.kind
    const places = lies.map(({ place: one }) => one)
    return {
      key: shortHash(real), name, about: head.about, kind, folder, folders: lies.map((one) => one.folder), agents: byAgents(places), source,
      license: head.license, needs: head.needs, changedAt: head.changedAt, headMark: head.mark, ...(place.project && { projects: [place.project] }),
      // What an agent or a plugin brings along is the same for everybody: of that, only the names are of interest.
      ...(kind === 'home' || kind === 'project' ? await this.packageIn(real) : { fingerprint: '', scripts: [], files: 0, size: 0 })
    }
  }

  async #headIn(folder) {
    const file = path.join(folder, 'SKILL.md')
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) return null
    const known = this.#heads.get(file)
    if (known?.mtimeMs === info.mtimeMs && known.size === info.size) return known.head
    const text = await beginningOf(file, info.size).catch(() => null)
    if (text === null) return null
    const { name, about, license, needs } = headOf(text)
    const head = { name, about, license, needs, changedAt: info.mtimeMs, mark: shortHash(text) }
    this.#heads.set(file, { mtimeMs: info.mtimeMs, size: info.size, head })
    return head
  }

  /** All of what is known of the files in a folder without showing them. */
  async packageIn(folder) {
    const stamp = await stampOf(folder)
    const known = this.#packages.get(folder)
    if (known?.stamp === stamp.text) return known.about
    const about = await readPackage(folder).then(
      (files) => ({
        fingerprint: fingerprintOf(files), scripts: files.filter(({ runs }) => runs).map((file) => file.path), files: files.length,
        size: files.reduce((sum, { data }) => sum + data.length, 0), changedAt: stamp.changedAt
      }),
      (error) => ({ fingerprint: '', scripts: [], files: 0, size: 0, changedAt: stamp.changedAt, trouble: { kind: error instanceof PackageError ? error.kind : 'closed', message: error instanceof PackageError ? error.message : '有的文件读不了', file: error.file ?? '' } })
    )
    this.#packages.set(folder, { stamp: stamp.text, about })
    return about
  }
}

/** Those with the same name and the same in them are one, which lies in several places. What somebody has at home and in a project as well is their own. */
function doublesAsOne(found) {
  const byContent = new Map()
  for (const { headMark, ...one } of [...found.filter(({ kind }) => kind !== 'project'), ...found.filter(({ kind }) => kind === 'project')]) {
    const key = [one.kind === 'project' ? 'home' : one.kind, one.name, one.fingerprint || headMark].join('\n')
    const known = byContent.get(key)
    if (!known) byContent.set(key, one)
    else {
      known.folders.push(...one.folders)
      known.agents = bothOf(known.agents, one.agents)
      known.source ??= one.source
      known.changedAt = Math.max(known.changedAt, one.changedAt)
      if (known.projects) known.projects = [...new Set([...known.projects, ...one.projects ?? []])]
    }
  }
  return [...byContent.values()]
}

function bothOf(one, other) {
  if (one === 'all' || other === 'all') return 'all'
  const [shared, agents] = [one === 'but-claude' || other === 'but-claude', [one, other].flatMap((agents) => (Array.isArray(agents) ? agents : []))]
  return shared ? (agents.includes('claude') ? 'all' : 'but-claude') : [...new Set(agents)]
}

async function beginningOf(file, size) {
  const handle = await open(file)
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(Math.min(size, HEAD_BYTES)), 0, Math.min(size, HEAD_BYTES), 0)
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

/** The folders with a SKILL.md in a place, links followed. What lies inside a skill is part of it, and not looked through. */
async function skillsBelow(root, depth) {
  const seen = new Set()
  const visit = async (folder, left) => {
    const real = await realpath(folder).catch(() => null)
    if (real === null || seen.has(real)) return []
    seen.add(real)
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    if (folder !== root && entries.some(({ name }) => name === 'SKILL.md')) return [folder]
    if (left === 0) return []
    const inside = []
    for (const entry of entries) {
      if (isPassedBy(entry.name) || !(entry.isDirectory() || entry.isSymbolicLink())) continue
      const at = path.join(folder, entry.name)
      if (entry.isDirectory() || await stat(at).then((info) => info.isDirectory(), () => false)) inside.push(...await visit(at, left - 1))
    }
    return inside
  }
  return visit(root, depth)
}

/** What the files in a folder look like from outside: another text as soon as one of them is another. */
async function stampOf(folder) {
  const said = []
  let changedAt = 0
  const visit = async (inside, left) => {
    for (const entry of await readdir(path.join(folder, inside), { withFileTypes: true }).catch(() => [])) {
      if (entry.name === '.git' || said.length > 4_096) continue
      const at = path.join(inside, entry.name)
      if (entry.isDirectory() && left > 0) await visit(at, left - 1)
      else {
        const info = await lstat(path.join(folder, at)).catch(() => null)
        if (!info) continue
        said.push(`${at} ${info.size} ${info.mtimeMs}`)
        changedAt = Math.max(changedAt, info.mtimeMs)
      }
    }
  }
  await visit('', 16)
  return { text: shortHash(said.sort().join('\n')), changedAt }
}
