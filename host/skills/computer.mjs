/**
 * What is done on one computer with the skills and MCP servers of the team: said what is there, put there, changed, taken
 * away. It is the same for every computer. The one that somebody's Orca runs on is asked by the plugin itself; one that is
 * reached over SSH or in WSL is asked through the team server, and does what is here in the program that runs there.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { cardFrom, filledIn, lacking, markOfCard } from '../mcp/card.mjs'
import { agentsWithServers, removeServer, serverForOnce, serverNamed, writeServer } from '../mcp/install.mjs'
import { newLock } from '../mcp/sealed.mjs'
import { tryServer } from '../mcp/try.mjs'
import { isInGit } from './git-exclude.mjs'
import { SkillInstaller } from './install.mjs'
import { SkillNotes } from './notes.mjs'
import { unpacked } from './package.mjs'
import { agentsHere } from './places.mjs'

/** @typedef {import('./notes.mjs').How} How */
/** @typedef {import('./notes.mjs').InstalledServer} InstalledServer */
/** What the team server says of a skill or a server that is to be put here. @typedef {{ id: string, server: string, name: string, by: { id: string, name: string }, version: number, shared: string }} FromTeam */
/** What it says of each that is here: see `/api/skills/states`. @typedef {{ id: string, kind: 'skill' | 'mcp', name: string, about: string, state: 'shared' | 'stopped' | 'withdrawn', version: number, why: string, by: string }} Standing */

const DAY = 86_400_000

export class SkillsComputer {
  /** Used by whoever has all of the notes to read, as the plugin has on its own computer. */
  notes
  installer
  #fetch
  #locks = new Map()

  /** @param {{ folder: string, log: (line: string) => void, fetch: (id: string, version: number) => Promise<{ files: unknown }> }} given `fetch`: gets the files of a skill from the team server */
  constructor({ folder, log, fetch }) {
    this.notes = new SkillNotes(path.join(folder, 'skills.json'), log)
    this.installer = new SkillInstaller({ notes: this.notes })
    this.#fetch = fetch
  }

  /** What was installed here from the team, and for which agents something can be. Nothing of a key is in it. */
  async about() {
    const { installed, servers } = await this.notes.read()
    return {
      computer: await this.notes.computer(), agents: agentsHere(existsSync), withServers: (await agentsWithServers()).map(({ agent }) => agent),
      installed: await Promise.all(installed.map(async (one) => ({ ...one, state: await this.installer.stateOf(one) }))), servers
    }
  }

  /** @param {{ name: string, fingerprint: string, how: How }} what */
  clash({ name, fingerprint, how }) {
    return this.installer.clash(name, fingerprint, how)
  }

  /** @param {string} folder @returns {Promise<boolean>} whether Git would show what is put into it */
  asksForGit(folder) {
    return isInGit(folder)
  }

  /** @param {{ skill: FromTeam, how: How, as?: string, replaces?: boolean, seen?: string }} what */
  async install({ skill, ...how }) {
    const { files } = await this.#fetch(skill.id, skill.version)
    return this.installer.install({ skill, files: unpacked(files), ...how })
  }

  /**
   * The new version in every place where the skill is here. What its owner has changed is left alone, unless they have
   * said that it may go.
   * @param {{ skill: FromTeam, replaces?: boolean }} what
   */
  async update({ skill, replaces = false }) {
    const files = unpacked((await this.#fetch(skill.id, skill.version)).files)
    for (const { how, name } of await this.installer.installations({ id: skill.id })) await this.installer.install({ skill, files, how, ...(name !== skill.name && { as: name }), replaces })
  }

  /** @param {{ id?: string, key?: string }} which */
  async takeAway(which) {
    const { was } = await this.installer.takeAway(which, 'removed')
    return { names: was.map(({ name }) => name), isLeft: which.key !== undefined && was.length > 0 && (await this.installer.installations({ id: was[0].id })).length > 0 }
  }

  async leave({ id, version }) {
    await this.notes.change((notes) => {
      for (const one of [...notes.installed, ...notes.servers]) if (one.id === id) one.leftAt = version
    })
  }

  // ----- MCP servers -----

  /** Something that a key can be sent here with, for one time. */
  lock() {
    const { lock, open } = newLock()
    this.#locks.set(lock, open)
    setTimeout(() => this.#locks.delete(lock), 5 * 60_000).unref()
    return { lock }
  }

  /**
   * Into the files of the agents here. It is tried first: what does not work is put nowhere, unless its owner says so.
   * @param {{ skill: FromTeam, card: unknown, name: string, how: How, values?: Record<string, string>, sealed?: { to: string, lock: string, words: string }, anyway?: boolean }} what
   *   `values`: what was filled in, on the computer that this person sits at; `sealed`: the same for another one
   * @returns {Promise<{ tried: import('../mcp/try.mjs').Tried | null, written: string[], skipped: { agent: string, why: string }[] }>}
   */
  async installServer({ skill, card: sent, name, how, values = {}, sealed, anyway = false }) {
    const card = cardFrom(sent)
    if (markOfCard(card) !== skill.shared) throw new Error('你看的时候和现在不一样了，再看一眼')
    const open = sealed && this.#locks.get(sealed.to)
    if (sealed && !open) throw new Error('填的密钥送晚了，再点一次')
    if (sealed) this.#locks.delete(sealed.to)
    const before = (await this.notes.read()).servers.find((one) => one.id === skill.id && isSameWhere(one.how, how))
    const known = { ...before && await this.keptFor(card, before), ...(open ? open(sealed) : values) }
    const onlyNames = how.where !== 'everywhere' && how.where.git === 'code'
    if (!onlyNames && lacking(card, known).length > 0) throw new Error(`还没有填 ${lacking(card, known).join('、')}`)
    const tried = lacking(card, known).length > 0 ? null : await tryServer(filledIn(card, known))
    if (tried && !['works', 'login'].includes(tried.kind) && !(anyway && tried.kind !== 'key')) return { tried, written: [], skipped: [] }
    const { how: settled, written, skipped } = await writeServer({ name, card, values: known, how, before: before?.files })
    if (written.length > 0) await this.noteServer({ skill, card, name, how: settled, files: written, way: 'files' })
    return { tried, written: written.map(({ agent }) => agent), skipped }
  }

  /** @param {{ skill: FromTeam, card: import('../mcp/card.mjs').Card, name: string, how: How, way: InstalledServer['way'], files?: InstalledServer['files'], inOrca?: string }} what */
  noteServer({ skill: { shared, name: _, ...from }, card, name, how, way, files, inOrca }) {
    return this.notes.change((notes) => {
      const before = notes.servers.find((one) => one.id === from.id && isSameWhere(one.how, how))
      const one = { ...from, key: before?.key ?? randomUUID(), name, fingerprint: shared, at: Date.now(), keys: card.keys.map((key) => key.name), how, way, ...(files && { files }), ...(inOrca && { inOrca }) }
      notes.servers = [...notes.servers.filter((other) => other !== before), one]
      notes.taken = notes.taken.filter((other) => other.id !== from.id)
      return one
    })
  }

  /** What was filled in before, where it stands in the files of the agents. */
  async keptFor(card, { name, files = [] }) {
    const before = await serverNamed(name, files)
    if (!before) return {}
    const all = 'url' in before ? before.headers : before.env
    return Object.fromEntries(card.keys.flatMap(({ name: key, where, shape }) => ((where === 'env' || where === 'header') && all[key] ? [[key, shape ? all[key].replace(/^\w+\s+/, '') : all[key]]] : [])))
  }

  serverForOnce(name, card, values) {
    return serverForOnce(name, card, values)
  }

  /** Out of the files that it was put into. @param {{ id?: string, key?: string }} which @returns {Promise<InstalledServer[]>} */
  async takeAwayServer(which) {
    const was = (await this.notes.read()).servers.filter((one) => (which.key === undefined ? one.id === which.id : one.key === which.key))
    for (const one of was.filter(({ way }) => way === 'files')) {
      const { left } = await removeServer(one.name, one.files ?? [], one.how)
      if (left.length > 0) throw new Error(`有的配置文件里没能去掉：${left[0].why}`)
    }
    await this.notes.change((notes) => { notes.servers = notes.servers.filter((one) => !was.some(({ key }) => key === one.key)) })
    return was
  }

  // ----- what goes on by itself -----

  /**
   * Takes away what was taken back, and forgets what its owner has deleted by hand.
   * @param {(ids: string[]) => Promise<Standing[]>} ask what the team server says of these
   * @param {(id: string, version: number, state: 'installed' | 'removed' | 'withdrawn') => Promise<unknown>} tell
   * @param {(taken: { standing: Standing, to: string, was: InstalledServer[] }) => Promise<unknown>} [told] once something was taken away
   * @param {(was: InstalledServer) => Promise<unknown>} [fromOrca] takes one out of Orca's list, where this computer has one
   */
  async settle(server, ask, tell, told = async () => {}, fromOrca = async () => {}) {
    const notes = await this.notes.read()
    const [installed, servers] = [notes.installed, notes.servers].map((all) => all.filter((one) => one.server === server))
    const ids = [...new Set([...installed, ...servers].map(({ id }) => id))]
    if (ids.length === 0) return
    const standing = new Map((await ask(ids)).map((one) => [one.id, one]))
    for (const id of ids) {
      const now = standing.get(id)
      const version = Math.min(...[...installed, ...servers].filter((one) => one.id === id).map((one) => one.version))
      if (now?.state === 'withdrawn') {
        const { to } = await this.installer.takeAway({ id }, 'withdrawn')
        for (const one of servers.filter((each) => each.id === id && each.way === 'orca')) await fromOrca(one)
        const was = await this.takeAwayServer({ id })
        await told({ standing: now, to, was })
        await tell(id, version, 'withdrawn')
        continue
      }
      for (const one of installed.filter((each) => each.id === id)) {
        if (await this.installer.stateOf(one) === 'gone') await this.notes.change((all) => { all.installed = all.installed.filter(({ key }) => key !== one.key) })
      }
      const isStill = (await this.installer.installations({ id })).length > 0 || servers.some((one) => one.id === id)
      await tell(id, version, isStill ? 'installed' : 'removed')
    }
    await this.installer.tidyAside(7 * DAY)
  }
}

const isSameWhere = ({ where: one }, { where: other }) => (one === 'everywhere' || other === 'everywhere' ? one === other : one.folder === other.folder)
