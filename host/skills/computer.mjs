/**
 * What is done on one computer with the skills and MCP servers of the team: said what is there, put there, changed, taken
 * away. It is the same for every computer. The one that somebody's Orca runs on is asked by the plugin itself; one that is
 * reached over SSH or in WSL is asked through the team server, and does what is here in the program that runs there.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { entriesNamed, forget, orcaOf, ownOf, putAside, putBack } from '../mcp/aside.mjs'
import { cardFrom, cardOf, filledIn, lacking, lineOf, markOfCard, mayKeepKeys, startOf } from '../mcp/card.mjs'
import { agentsWithServers, forgetOnce, removeServer, serverForOnce, serverNamed, serverWays, writeServer } from '../mcp/install.mjs'
import { accountsWith } from '../mcp/orcas-accounts.mjs'
import { newLock } from '../mcp/sealed.mjs'
import { tryServer } from '../mcp/try.mjs'
import { mayBePut } from '../mcp/tried-words.mjs'
import { isInGit } from './git-exclude.mjs'
import { SkillInstaller } from './install.mjs'
import { SkillNotes } from './notes.mjs'
import { unpacked } from './package.mjs'
import { agentsHere } from './places.mjs'
import { WholeChanges } from './undo.mjs'

/** @typedef {import('./notes.mjs').How} How */
/** @typedef {import('./notes.mjs').InstalledServer} InstalledServer */
/** What the team server says of a skill or a server that is to be put here. @typedef {{ id: string, server: string, name: string, by: { id: string, name: string }, version: number, shared: string }} FromTeam */
/** What it says of each that is here: see `/api/skills/states`. @typedef {{ id: string, kind: 'skill' | 'mcp', name: string, about: string, state: 'shared' | 'stopped' | 'withdrawn', version: number, why: string, by: string }} Standing */

const DAY = 86_400_000

export class SkillsComputer {
  /** Used by whoever has all of the notes to read, as the plugin has on its own computer. */
  notes
  /** For what changes more than the notes: all of it is done, or nothing. */
  whole
  installer
  #fetch
  #locks = new Map()

  /** @param {{ folder: string, log: (line: string) => void, fetch: (id: string, version: number) => Promise<{ files: unknown }> }} given `fetch`: gets the files of a skill from the team server */
  constructor({ folder, log, fetch }) {
    this.notes = new SkillNotes(path.join(folder, 'skills.json'), log)
    this.whole = new WholeChanges({ notes: this.notes })
    Object.assign(this.whole.ways, serverWays())
    this.installer = new SkillInstaller({ notes: this.notes, whole: this.whole })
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
   * @param {{ skill: FromTeam, card: unknown, name: string, how: How, values?: Record<string, string>, sealed?: { to: string, lock: string, words: string }, anyway?: boolean, replaces?: boolean, moves?: boolean }} what
   *   `values`: what was filled in, on the computer that this person sits at; `sealed`: the same for another one. `replaces`: what
   *   this person has of that name themselves is put by. `moves`: once it is there, it goes out of every other place here
   * @returns {Promise<{ tried: import('../mcp/try.mjs').Tried | null, written: string[], skipped: { agent: string, why: string }[], copies?: string[], inAccounts?: number }>} `copies`: of what it took the place of, those of our copies in which the key of before may be still;
   *   `inAccounts`: where it was put in the place of this person's own, how many of Orca's accounts of Claude have something of that name, which stays
   */
  async installServer({ skill, card: sent, name, how, values = {}, sealed, anyway = false, replaces = false, moves = false }) {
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
    if (!mayBePut(tried, anyway)) return { tried, written: [], skipped: [] }
    const { written, skipped, over, copies } = await this.whole.change(async (notes) => {
      const given = { note: (step) => this.whole.note(step) }
      const were = supersededBy({ id: skill.id, how, moves }, notes)
      const aside = replaces && were.length === 0 ? await putAside(name, how, given) : ''
      const done = await writeServer({ name, card, values: known, how, before: were.flatMap(({ files = [] }) => files) }, given)
      const isAnywhere = done.written.length > 0
      // Whoever does not have the new one keeps their own.
      const left = aside && done.skipped.length > 0 ? (await putBack(aside, { ...given, ...(isAnywhere && { agents: done.skipped.map(({ agent }) => agent) }) })).left : []
      // Where it was before it stays, until it is where it is to be.
      const { others, copies: kept } = isAnywhere ? await this.#takeOut(were.map((one) => ({ ...one, files: (one.files ?? []).filter((file) => one.name !== name || !done.written.some((now) => isSameEntry(file, now))) })), given) : { others: [], copies: [] }
      if (isAnywhere) this.noteServerIn(notes, { skill, card, name, how: done.how, files: done.written, way: 'files', aside, moves })
      return { ...done, copies: [...new Set([...done.copies, ...kept])], skipped: [...done.skipped, ...others.filter((agent) => !done.skipped.some((one) => one.agent === agent)).map((agent) => ({ agent, why: '原来那一条被改过，没有动它' }))], over: !isAnywhere && left.length === 0 ? aside : '' }
    })
    if (over) await forget(over)
    return { tried, written: written.map(({ agent }) => agent), skipped, copies, inAccounts: replaces ? await this.inAccounts(name) : 0 }
  }

  /**
   * The same is in Orca's list by now: it goes out of the files of the agents, as a part of that whole change.
   * @param {import('./notes.mjs').Notes} notes @param {{ id: string, how: How, moves?: boolean }} what
   */
  async leaveFiles(notes, what) {
    await this.#takeOut(supersededBy(what, notes), { note: (step) => this.whole.note(step) })
  }

  /** @param {{ skill: FromTeam, card: import('../mcp/card.mjs').Card, name: string, how: How, way: InstalledServer['way'], files?: InstalledServer['files'], inOrca?: string, inOrcaIs?: string, aside?: string, moves?: boolean }} what */
  noteServer(what) {
    return this.notes.change((notes) => this.noteServerIn(notes, what))
  }

  /** The same as a part of a whole change. @param {import('./notes.mjs').Notes} notes @param {Parameters<SkillsComputer['noteServer']>[0]} what */
  noteServerIn(notes, { skill: { shared, name: _, ...from }, card, name, how, way, files, inOrca, inOrcaIs, aside, moves }) {
    // One in Orca's list is not gone from there because it is in files now: it stands here until somebody has taken it out.
    const were = supersededBy({ id: from.id, how, moves }, notes).filter((one) => way !== 'files' || one.way !== 'orca')
    const before = were.find((one) => isSameWhere(one.how, how)) ?? were[0]
    const kept = aside || were.find((one) => one.aside)?.aside
    const one = { ...from, key: before?.key ?? randomUUID(), name, fingerprint: shared, start: startOf(card), at: Date.now(), keys: card.keys.map((key) => key.name), how, way, ...(files && { files }), ...(inOrca && { inOrca, inOrcaIs }), ...(kept && { aside: kept }) }
    notes.servers = [...notes.servers.filter((other) => !were.includes(other)), one]
    notes.taken = notes.taken.filter((other) => other.id !== from.id)
    return one
  }

  /**
   * How a newer version of a server compares with what is on this computer now, which can be another version than on any
   * other computer. `isSame`: it starts just the same, so that nothing has to be looked at. `kept`: the keys that need not
   * be filled in again; none where more than the version is another one (`isElsewhere`), as they could go somewhere else then.
   * @param {{ id: string, card: unknown }} what
   * @returns {Promise<{ before: string, isSame: boolean, isElsewhere: boolean, kept: string[] }[]>} one for each place that it was put into here
   */
  async compareServer({ id, card: sent }) {
    const card = cardFrom(sent)
    const all = (await this.notes.read()).servers.filter((one) => one.id === id && one.way === 'files')
    return Promise.all(all.map(async (one) => {
      const now = await serverNamed(one.name, one.files ?? [])
      return { before: now ? lineOf(cardOf(now).card) : '', isSame: now !== null && one.start === startOf(card), isElsewhere: !mayKeepKeys(one.start, card), kept: Object.keys(await this.keptFor(card, one)) }
    }))
  }

  /** Only the words of it are others: nothing is started, and no file is touched. @param {{ id: string, version: number, shared: string, start: string }} what `start`: what it is the same with */
  renoteServer({ id, version, shared, start }) {
    return this.notes.change((notes) => {
      for (const one of notes.servers) if (one.id === id && one.start === start) Object.assign(one, { version, fingerprint: shared })
    })
  }

  /** What was filled in before, where it stands in the files of the agents: for the same program or address alone, see `mayKeepKeys`. */
  async keptFor(card, { name, start, files = [] }) {
    const before = mayKeepKeys(start, card) && await serverNamed(name, files)
    if (!before) return {}
    const all = 'url' in before ? before.headers : before.env
    return Object.fromEntries(card.keys.flatMap(({ name: key, where, shape }) => ((where === 'env' || where === 'header') && all[key] ? [[key, shape ? all[key].replace(/^\w+\s+/, '') : all[key]]] : [])))
  }

  /** What this person had of that name themselves, out of the way of what goes into Orca's list: as a part of a whole change. `orca`: what stood in that. @param {string} name @param {How} how @param {import('../mcp/card.mjs').McpServer | null} [orca] */
  putServerAside(name, how, orca = null) {
    return putAside(name, how, { orca, note: (step) => this.whole.note(step) })
  }

  /** @param {string} name @returns {Promise<number>} how many of Orca's accounts of Claude have something of that name for all projects */
  async inAccounts(name) {
    return (await accountsWith(name, () => true)).length
  }

  /** What stood in Orca's list, as far as it is known: that is not put back from here. @param {string} aside where it lies */
  asideInOrca(aside) {
    return orcaOf(aside)
  }

  /** What this person had before is in the files of the agents again, and the one from the team that took its place is in none. @param {{ id: string, aside: string }} what `aside`: where it lies @returns {Promise<{ left: string[] }>} */
  async putServerBack({ id, aside }) {
    const { left } = await this.whole.change(async (notes) => {
      const given = { note: (step) => this.whole.note(step) }
      const those = notes.servers.filter((one) => one.id === id)
      await this.#takeOut(those, given)
      for (const one of those) await forgetOnce(one)
      notes.servers = notes.servers.filter((one) => one.id !== id)
      return putBack(aside, given)
    })
    // As long as one of them is not back, this is the only place where it still stands.
    if (left.length === 0) await forget(aside)
    return { left }
  }

  serverForOnce(name, card, values) {
    return serverForOnce(name, card, values)
  }

  /**
   * Out of the files that it was put into. What has its place there by now stays, and is told.
   * @param {{ id?: string, key?: string }} which @returns {Promise<{ was: InstalledServer[] } & TakenOut>}
   */
  async takeAwayServer(which) {
    const was = (await this.notes.read()).servers.filter((one) => (which.key === undefined ? one.id === which.id : one.key === which.key))
    const taken = await this.#takeOut(was)
    for (const one of was) taken.copies.push(...await forgetOnce(one))
    await this.notes.change((notes) => { notes.servers = notes.servers.filter((one) => !was.some(({ key }) => key === one.key)) })
    return { was, ...taken }
  }

  /** Which of these names are taken where an MCP server is to go, by something else than this one of the team. @param {{ id: string, names: string[], how: How }} what @returns {Promise<string[]>} */
  async namesTaken({ id, names, how }) {
    if ((await this.notes.read()).servers.some((one) => one.id === id && isSameWhere(one.how, how))) return []
    const found = await Promise.all(names.map(async (name) => ((await entriesNamed(name, how)).length > 0 ? [name] : [])))
    return found.flat()
  }

  /**
   * `others`: the agents in whose file something else has its name now. `copies`, `elsewhere`: see `removeServer` in host/mcp/install.mjs.
   * @typedef {{ others: string[], copies: string[], elsewhere: string[] }} TakenOut
   * @param {InstalledServer[]} servers @param {{ note?: import('../mcp/install.mjs').Note }} [given] @returns {Promise<TakenOut>}
   */
  async #takeOut(servers, given) {
    const all = { others: [], copies: [], elsewhere: [] }
    for (const one of servers.filter(({ way }) => way === 'files')) {
      const { left, ...taken } = await removeServer(one.name, one.files ?? [], one.how, { ...given, start: one.start, own: one.aside ? await ownOf(one.aside) : [] })
      if (left.length > 0) throw new Error(`有的配置文件里没能去掉：${left[0].why}`)
      for (const what of Object.keys(all)) all[what].push(...taken[what])
    }
    return all
  }

  // ----- what goes on by itself -----

  /**
   * Takes away what was taken back, and forgets what its owner has deleted by hand.
   * @param {(ids: string[]) => Promise<Standing[]>} ask what the team server says of these
   * @param {(id: string, version: number, state: 'installed' | 'removed' | 'withdrawn') => Promise<unknown>} tell
   * @param {(taken: { standing: Standing, to: string, was: InstalledServer[], others: string[], copies: string[] }) => Promise<unknown>} [told] once something was taken away; `others`: where something else has its name by now, and was left; `copies`: see `TakenOut`
   * @param {(was: InstalledServer) => Promise<boolean>} [fromOrca] takes one out of Orca's list, where this computer has one; false when it is another one by now
   */
  async settle(server, ask, tell, told = async () => {}, fromOrca = async () => true) {
    // One that this server says it never gave is no reason to leave the others as they are.
    const say = (...what) => tell(...what).catch((error) => { if (error.code !== 'not_handed') throw error })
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
        const others = []
        for (const one of servers.filter((each) => each.id === id && each.way === 'orca')) if (!await fromOrca(one)) others.push('Orca')
        const taken = await this.takeAwayServer({ id })
        await told({ standing: now, to, was: taken.was, others: [...others, ...taken.others], copies: taken.copies })
        await say(id, version, 'withdrawn')
        continue
      }
      for (const one of installed.filter((each) => each.id === id)) {
        if (await this.installer.stateOf(one) !== 'gone') continue
        // While it is being replaced, it is not there for a moment: only when nothing goes on is it known to be gone.
        await this.notes.change(async (all) => {
          const now = all.installed.find(({ key }) => key === one.key)
          if (now && await this.installer.stateOf(now) === 'gone') all.installed = all.installed.filter((other) => other !== now)
        })
      }
      const isStill = (await this.installer.installations({ id })).length > 0 || servers.some((one) => one.id === id)
      await say(id, version, isStill ? 'installed' : 'removed')
    }
    await this.installer.tidyAside(7 * DAY)
  }
}

/** Which of those that are noted the new one takes the place of: the one for the same projects, and on the move all of them. @param {{ id: string, how: How, moves?: boolean }} what @param {import('./notes.mjs').Notes} notes */
const supersededBy = ({ id, how, moves = false }, notes) => notes.servers.filter((one) => one.id === id && (moves || isSameWhere(one.how, how)))
const isSameEntry = (one, other) => one.file === other.file && String(one.under) === String(other.under)
const isSameWhere = ({ where: one }, { where: other }) => (one === 'everywhere' || other === 'everywhere' ? one === other : one.folder === other.folder)
