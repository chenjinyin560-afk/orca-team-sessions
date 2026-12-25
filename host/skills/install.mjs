/**
 * Puts a colleague's skill on this computer, for the agents and the projects that its owner here has chosen, and takes it
 * away again. The files lie in one place; other agents that do not look there get a link to that, or a copy (`placesFor` in
 * places.mjs says who gets what). How it goes, step by step, is as Orca does it (skill-install-transaction.ts).
 *
 * Every installation has a line in the notes with every place that it was put into, so that an update, a change of where
 * it is, and taking it away reach all of them. Nothing is ever deleted that is not here a second time: what is replaced or
 * taken away is moved into a folder of this program's own, from where it can be put back. And only what the notes say
 * was installed from the team is taken away, whatever the server asks for.
 */
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, lstat, mkdir, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isInGit, leaveOut, letIn } from './git-exclude.mjs'
import { ownFolder } from './notes.mjs'
import { fingerprintOf, isInside, isSkillName, readPackage } from './package.mjs'
import { placesFor } from './places.mjs'
import { isThere, move } from './undo.mjs'

/** @typedef {import('./notes.mjs').Installed} Installed */
/** @typedef {import('./notes.mjs').How} How */
/** @typedef {import('./package.mjs').PackageFile} PackageFile */
/**
 * What there is under a name already, where it is to go. `free`: nothing. `same`: just this. `ours`: an older version from
 * the team, as it was installed. `changed`: the same, but somebody has changed it here. `other`: something else of this
 * name. `blocked`: it cannot be put there, and `why`. `folders`: where the others lie. `mark` is another one as soon as any of that is.
 * @typedef {{ state: 'free' | 'same' | 'ours' | 'changed' | 'other' | 'blocked', folders: string[], why: string, mark: string, goes: string[] }} Clash
 */

/** The folder itself, whatever links lead there; '' where there is none. */
const realOf = (folder) => realpath(folder).catch(() => '')

/** @returns {Promise<{ folder: string, kind: 'none' | 'folder' | 'link' | 'file', mark: string, real: string }>} `mark`: the fingerprint of what one finds there; `real`: where that is, '' for a link that leads to nothing */
async function whatIsAt(folder) {
  const info = await lstat(folder).catch(() => null)
  if (!info) return { folder, kind: 'none', mark: '', real: '' }
  if (!info.isSymbolicLink() && !info.isDirectory()) return { folder, kind: 'file', mark: 'file', real: folder }
  const mark = await readPackage(folder).then(fingerprintOf, (error) => `unread ${error.kind ?? error.code}`)
  return { folder, kind: info.isSymbolicLink() ? 'link' : 'folder', mark, real: await realOf(folder) }
}

export class ClashError extends Error {
  /** @param {Clash} clash */
  constructor(clash, message) {
    super(message)
    this.clash = clash
    this.code = 'clash'
  }
}

/** The same skill under another name, for whoever keeps two: its folder is what agents call it by, and its head says the same. @param {PackageFile[]} files @returns {PackageFile[]} */
export function renamed(files, name) {
  return files.map((file) => {
    if (file.path !== 'SKILL.md') return file
    const text = file.data.toString('utf8')
    const [head = ''] = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---/.exec(text) ?? []
    const other = /^name:/m.test(head) ? head.replace(/^name:.*$/m, `name: ${name}`) : head.replace(/^(\uFEFF?---[ \t]*\r?\n)/, `$1name: ${name}\n`)
    return { ...file, data: Buffer.from(other + text.slice(head.length), 'utf8') }
  })
}

const isSameWhere = (one, other) => (one === 'everywhere' || other === 'everywhere' ? one === other : one.folder === other.folder)

export class SkillInstaller {
  #notes
  #env
  #home
  #platform
  #whole

  /** @param {{ notes: import('./notes.mjs').SkillNotes, whole: import('./undo.mjs').WholeChanges, env?: NodeJS.ProcessEnv, home?: string, platform?: NodeJS.Platform }} given `whole`: every change to folders goes by it, see undo.mjs */
  constructor({ notes, whole, env = process.env, home = homedir(), platform = process.platform }) {
    this.#notes = notes
    this.#whole = whole
    this.#env = env
    this.#home = home
    this.#platform = platform
  }

  /** @param {How} how @param {string} name */
  #places(how, name) {
    if (!isSkillName(name)) throw new Error('这个技能的名字不能用作文件夹')
    return placesFor(how, name, existsSync, this.#env, this.#home)
  }

  #kept(why, name) {
    return path.join(ownFolder(this.#home), why, `${name}-${Date.now()}-${randomUUID().slice(0, 4)}`)
  }

  /** @param {string} name @param {string} fingerprint of what is to be put there @param {How} how @returns {Promise<Clash>} */
  async clash(name, fingerprint, how) {
    const noted = (await this.#notes.read()).installed.find((one) => one.name === name && isSameWhere(one.how.where, how.where))
    const places = this.#places(how, name)
    const seen = await Promise.all(places.map(({ folder }) => whatIsAt(folder)))
    const mark = createHash('sha256').update(JSON.stringify(seen)).digest('hex').slice(0, 24)
    const [main] = seen
    const goes = places.map(({ folder }) => folder)
    const blocked = (why) => ({ state: /** @type {const} */ ('blocked'), folders: [main.folder], why, mark, goes })
    const twin = (await readdir(path.dirname(main.folder)).catch(() => [])).find((other) => other !== name && other.toLowerCase() === name.toLowerCase())
    if (twin) return blocked(`已经有一个叫 ${twin} 的，只差大小写。先改掉那个的名字，再装`)
    const isOwn = (folder) => noted?.puts.some((put) => put.folder === folder)
    if (main.kind === 'link' && !isOwn(main.folder)) return blocked('那个位置上是别的工具放的链接，没有动它。先把它移走，再装')
    if (main.kind === 'file') return blocked('那个位置上有一个同名的文件，没有动它')
    // A link that leads to this place, or to nothing any more, is nobody's skill.
    const others = seen.filter(({ kind, mark: there, real }) => kind !== 'none' && there !== fingerprint && !(kind === 'link' && (real === '' || real === main.real)))
    if (others.length === 0) return { state: main.kind === 'none' ? 'free' : 'same', folders: [], why: '', mark, goes }
    const folders = others.map(({ folder }) => folder)
    if (!noted || !folders.every(isOwn)) return { state: 'other', folders, why: '', mark, goes }
    return { state: others.every((one) => one.mark === noted.fingerprint) ? 'ours' : 'changed', folders, why: '', mark, goes }
  }

  /**
   * @param {{ skill: Pick<Installed, 'id' | 'server' | 'by' | 'version' | 'shared'> & { name: string }, files: PackageFile[], how: How, as?: string, replaces?: boolean, seen?: string }} what
   *   `as`: under another name than it has in the team. `replaces`: this person has said that what they have of this name
   *   may go; `seen`: the mark of what they were shown of it
   * @returns {Promise<Installed>}
   */
  async install({ skill: { name: shared, ...skill }, files: given, how, as, replaces = false, seen }) {
    if (fingerprintOf(given) !== skill.shared) throw new Error('下载下来的和共享的不一样，没有装。再试一次')
    const name = as ?? shared
    const files = name === shared ? given : renamed(given, name)
    const fingerprint = fingerprintOf(files)
    const clash = await this.clash(name, fingerprint, how)
    if (clash.state === 'blocked') throw new ClashError(clash, clash.why)
    if (seen !== undefined && seen !== clash.mark && clash.state !== 'free' && clash.state !== 'same') throw new ClashError(clash, '你看的时候和现在不一样了，再看一眼')
    if (!replaces && (clash.state === 'changed' || clash.state === 'other')) throw new ClashError(clash, `你已经有一个叫 ${name} 的，内容不一样`)
    return this.#whole.change(async (notes) => {
      const was = notes.installed.find((one) => one.name === name && isSameWhere(one.how.where, how.where)) ?? null
      const moved = this.#moving(notes, name, was)
      const puts = await this.#putAll(this.#places(how, name), files, fingerprint, moved)
      // What the one before had besides, as it was for other agents, goes.
      if (was) await this.#clear(was.puts.filter(({ folder }) => !puts.some((put) => put.folder === folder)), was, moved)
      const installed = { ...skill, key: was?.key ?? randomUUID(), name, fingerprint, at: Date.now(), how: await this.#settledGit(how, puts), puts }
      notes.installed = [...notes.installed.filter((one) => one !== was), installed]
      return installed
    })
  }

  /** Whether Git is to see it. Where there is none, there is nothing to say. @param {How} how @returns {Promise<How>} */
  async #settledGit({ agents, where }, puts) {
    if (where === 'everywhere') return { agents, where }
    const folders = puts.map(({ folder }) => folder)
    const git = !await isInGit(where.folder) ? 'none' : where.git === 'code' ? 'code' : 'mine'
    if (git === 'mine') await leaveOut(where.folder, folders)
    if (git === 'code') await letIn(where.folder, folders)
    return { agents, where: { ...where, git } }
  }

  /** Puts away what is in the way, all of one moment together, so that it can be put back together. */
  #moving(notes, name, was, why = 'replaced') {
    let one = null
    return async (from) => {
      const to = this.#kept(why, name)
      await this.#whole.move(from, to)
      if (!one) notes.moved = [...notes.moved, one = { at: Date.now(), name, was, parts: [] }].slice(-200)
      one.parts.push({ from, to })
      return to
    }
  }

  /** @returns {Promise<import('./notes.mjs').Put[]>} */
  async #putAll(places, files, fingerprint, putAway) {
    const [main, ...others] = places
    if ((await whatIsAt(main.folder)).mark !== fingerprint) await this.#put(main.folder, files, fingerprint, putAway)
    const puts = [{ folder: main.folder, way: /** @type {const} */ ('original'), agent: main.agent }]
    for (const { folder, agent, isCopy } of others) puts.push({ folder, agent, way: await this.#putBeside(main.folder, folder, isCopy, { files, fingerprint, putAway }) })
    return puts
  }

  /** All of it is written beside its place first, and looked at once more: half a skill is never there. `isNoted`: it can be taken back. */
  async #put(folder, files, fingerprint, putAway, isNoted = true) {
    const beside = path.join(path.dirname(folder), `.${path.basename(folder)}.orca-team-${randomUUID().slice(0, 8)}`)
    const comes = (at, work) => (isNoted ? this.#whole.put(at, work) : work())
    await comes(beside, async () => {})
    try {
      for (const { path: name, data, mayRun } of files) {
        const at = path.join(beside, ...name.split('/'))
        if (!isInside(name) || path.relative(beside, at).startsWith('..')) throw new Error(`文件名不对：${name}`)
        await mkdir(path.dirname(at), { recursive: true })
        await writeFile(at, data, { flag: 'wx' })
        if (mayRun && this.#platform !== 'win32') await chmod(at, 0o755)
      }
      if (fingerprintOf(await readPackage(beside)) !== fingerprint) throw new Error('写到电脑上的和共享的不一样，没有装。看看磁盘有没有满')
      if ((await whatIsAt(folder)).kind !== 'none') await putAway(folder)
      await comes(folder, () => move(beside, folder))
    } finally {
      await rm(beside, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** On Windows, links between folders have their own ways, and not every agent goes them: there it is always a copy. @returns {Promise<'link' | 'copy'>} */
  async #putBeside(main, folder, isCopy, { files, fingerprint, putAway }) {
    const there = await whatIsAt(folder)
    const canLink = !isCopy && this.#platform !== 'win32'
    if (there.kind === 'link' && there.real === await realOf(main) && canLink) return 'link'
    if (there.kind === 'folder' && there.mark === fingerprint) return 'copy'
    if (there.kind === 'link' && (there.real === '' || there.real === await realOf(main))) await this.#whole.unlink(folder)
    else if (there.kind !== 'none') await putAway(folder)
    await mkdir(path.dirname(folder), { recursive: true })
    const isLinked = canLink && await this.#whole.put(folder, async () => symlink(path.relative(await realpath(path.dirname(folder)), main), folder, 'dir')).then(() => true, () => false)
    if (isLinked) return 'link'
    await this.#put(folder, files, fingerprint, putAway)
    return 'copy'
  }

  /** Empties these places of an installation: a link goes, what is there as files is put away. A copy that is as it was installed is there a second time, and goes as well. */
  async #clear(puts, { fingerprint }, putAway) {
    for (const { folder, way } of [...puts].sort((one, other) => Number(one.way === 'original') - Number(other.way === 'original'))) {
      const there = await whatIsAt(folder)
      if (there.kind === 'none' || there.kind === 'file') continue
      if (there.kind === 'link') await this.#whole.unlink(folder)
      else if (way === 'copy' && there.mark === fingerprint) await this.#whole.move(folder, this.#kept('dropped', path.basename(folder)))
      else await putAway(folder)
    }
  }

  /** Whether somebody has changed what was installed, in any of its places; `gone`: it is in none of them any more. @param {Installed} installed */
  async stateOf({ fingerprint, puts }) {
    const seen = (await Promise.all(puts.map(({ folder }) => whatIsAt(folder)))).filter(({ kind, real }) => kind !== 'none' && real !== '')
    if (seen.length === 0) return 'gone'
    return seen.every(({ mark }) => mark === fingerprint) ? 'as-installed' : 'changed'
  }

  /** Every installation of a skill on this computer, or that one alone which `key` says. @param {{ id?: string, key?: string }} which */
  async installations({ id, key }) {
    return (await this.#notes.read()).installed.filter((one) => (key === undefined ? one.id === id : one.key === key))
  }

  /**
   * Takes away what was installed from the team, as it is now, changed or not, from every place that it was put into.
   * @param {{ id?: string, key?: string }} which
   */
  takeAway(which) {
    return this.#whole.change(async (notes) => {
      const was = notes.installed.filter((one) => (which.key === undefined ? one.id === which.id : one.key === which.key))
      for (const one of was) {
        await this.#clear(one.puts, one, this.#moving(notes, one.name, one, 'removed'))
        if (one.how.where !== 'everywhere' && one.how.where.git === 'mine') await letIn(one.how.where.folder, one.puts.map(({ folder }) => folder))
        notes.installed = notes.installed.filter((other) => other !== one)
      }
    })
  }

  /** For other agents, or in another place, without fetching it anew: it stays as it is here, with what its owner has changed in it. @param {string} key @param {How} how @returns {Promise<Installed>} */
  async rearrange(key, how) {
    const [was] = await this.installations({ key })
    if (!was) throw new Error('它已经不在这台电脑上了')
    const main = was.puts.find(({ way }) => way === 'original') ?? was.puts[0]
    const files = await readPackage(main.folder)
    const fingerprint = fingerprintOf(files)
    const wanted = this.#places(how, was.name)
    const other = await Promise.all(wanted.filter(({ folder }) => !was.puts.some((put) => put.folder === folder)).map(({ folder }) => whatIsAt(folder)))
    const inTheWay = other.find(({ kind, mark }) => kind !== 'none' && mark !== fingerprint)
    if (inTheWay) throw new Error(`${inTheWay.folder} 那里已经有一个同名的，没有动`)
    return this.#whole.change(async (notes) => {
      const moved = this.#moving(notes, was.name, was)
      const puts = await this.#putAll(wanted, files, fingerprint, moved)
      const left = was.puts.filter(({ folder }) => !puts.some((put) => put.folder === folder))
      await this.#clear(left.map((one) => ({ ...one, way: /** @type {const} */ ('copy') })), { ...was, fingerprint }, moved)
      if (was.how.where !== 'everywhere' && was.how.where.git === 'mine') await letIn(was.how.where.folder, left.map(({ folder }) => folder))
      const next = { ...was, how: await this.#settledGit(how, puts), puts }
      notes.installed = notes.installed.map((one) => (one.key === key ? next : one))
      return next
    })
  }

  /** What was this person's own under a name, and is put by: the last of it. Of what came from the team that is what they had changed in it. @param {import('./notes.mjs').Notes} notes */
  async #ownOf(name, notes) {
    for (const one of notes.moved.filter((each) => each.name === name).reverse()) {
      // Where there are no links, each agent has a copy, and any of them can be the one that they have changed.
      for (const { to } of one.parts.filter((part) => isThere(part.to))) {
        if (!one.was || await readPackage(to).then((files) => fingerprintOf(files) !== one.was?.fingerprint, () => false)) return one
      }
    }
    return undefined
  }

  /** Whether there is something of their own to be put back in the place of what the team has under this name. */
  async hasOwn(name) {
    return await this.#ownOf(name, await this.#notes.read()) !== undefined
  }

  /**
   * Puts back what was replaced or taken away last under this name. What has its place by now is put away in turn.
   * @param {string} name @param {{ isOwn?: boolean }} [which] `isOwn`: what was this person's own, whatever came after it
   * @returns {Promise<Installed | null>} what it is of the team; null: it is theirs alone, and nothing from the team is there under this name
   */
  putBack(name, { isOwn = false } = {}) {
    return this.#whole.change(async (notes) => {
      const last = isOwn ? await this.#ownOf(name, notes) : notes.moved.filter((one) => one.name === name && one.parts.some(({ to }) => isThere(to))).at(-1)
      if (!last) throw new Error('没有找到原来那一份')
      for (const { from, to } of last.parts.filter((part) => isThere(part.to))) {
        if (isThere(from)) await this.#whole.move(from, this.#kept('replaced', name))
        await this.#whole.move(to, from)
      }
      notes.moved = notes.moved.filter((one) => one !== last)
      const { was } = last
      if (!was) {
        // What the team's had besides, as a link for another agent, goes with it.
        const back = last.parts.map(({ from }) => from)
        for (const one of notes.installed.filter((each) => each.name === name && each.puts.some(({ folder }) => back.includes(folder)))) {
          await this.#clear(one.puts.filter(({ folder }) => !back.includes(folder)), one, this.#moving(notes, name, one))
          notes.installed = notes.installed.filter((other) => other !== one)
        }
        return null
      }
      const main = was.puts.find(({ way }) => way === 'original')?.folder ?? was.puts[0].folder
      const files = await readPackage(main)
      for (const { folder, way } of was.puts) if (folder !== main && !isThere(folder)) await this.#putBeside(main, folder, way === 'copy', { files, fingerprint: fingerprintOf(files), putAway: async () => {} })
      if (was.how.where !== 'everywhere' && was.how.where.git === 'mine') await leaveOut(was.how.where.folder, was.puts.map(({ folder }) => folder))
      notes.installed = [...notes.installed.filter(({ key }) => key !== was.key), was]
      return was
    })
  }

  /** For one session alone: the files in a folder of this program's own, where no agent looks by itself. @param {PackageFile[]} files @returns {Promise<string>} */
  async putAside(name, files) {
    if (!isSkillName(name)) throw new Error('这个技能的名字不能用作文件夹')
    const folder = path.join(ownFolder(this.#home), 'once', randomUUID().slice(0, 8), name)
    await mkdir(path.dirname(folder), { recursive: true, mode: 0o700 })
    await this.#put(folder, files, fingerprintOf(files), async () => {}, false)
    return folder
  }

  /** What was put aside for one session is gone after some days: long after that session has read it. So is what was dropped, as it is here a second time. */
  async tidyAside(keptFor) {
    for (const root of ['once', 'dropped'].map((name) => path.join(ownFolder(this.#home), name))) {
      for (const name of await readdir(root).catch(() => [])) {
        const at = path.join(root, name)
        const info = await lstat(at).catch(() => null)
        if (info?.isDirectory() && Date.now() - info.mtimeMs > keptFor) await rm(at, { recursive: true, force: true }).catch(() => {})
      }
    }
  }
}
