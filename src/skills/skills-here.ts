/**
 * The skills on this computer and how each stands towards the team: found, looked through, shared, installed and taken
 * away, here and on the other computers of this person. What leaves this computer is what they have pressed 共享 for,
 * and nothing before that press.
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { SkillsComputer } from '../../host/skills/computer.mjs'
import { checkSkillGently, notWords, tiesToProject, whatRuns } from '../../host/skills/check.mjs'
import { changesBetween } from '../../host/skills/diff.mjs'
import { type FoundSkill, SkillFinder } from '../../host/skills/find.mjs'
import { forAll } from '../../host/skills/for-all.mjs'
import type { Clash as ClashThere } from '../../host/skills/install.mjs'
import { fingerprintOf, packed, type PackageFile, readPackage, unpacked } from '../../host/skills/package.mjs'
import { WHO_WINS } from '../../host/skills/places.mjs'
import { agentOf } from '../agents'
import type { BeforeInstalling, Checked, Ended, FileChange, Finding, How, LocalSkill, OnComputer, PutIn, Rest, ShownFile, SuggestionInFull, TeamSkill } from './protocol'
import { chosen, linesOf, type Reach, requireSeen, type There, whereWords } from './reach'
import { asInTeam, endedOf, SEND_LIMIT, type SharedSkills, type SkillThere } from './shared'
import { moreOf, shownFiles } from './shown'

export type Project = { folder: string; name: string }
/** Of so many skills the files are kept that were fetched for somebody to look at, so that what is installed is what they saw. */
const MOST_FETCHED = 8

export class SkillsHere {
  readonly #shared: SharedSkills
  readonly #here: SkillsComputer
  readonly #reach: Reach
  readonly #projects: () => Promise<Project[]>
  readonly #finder = new SkillFinder()
  /** By fingerprint. */
  readonly #fetched = new Map<string, PackageFile[]>()
  #found: FoundSkill[] = []

  constructor(shared: SharedSkills, here: SkillsComputer, reach: Reach, projects: () => Promise<Project[]>) {
    this.#shared = shared
    this.#here = here
    this.#reach = reach
    this.#projects = projects
  }

  // ----- what there is -----

  async list(): Promise<{ local: LocalSkill[]; rest: Rest[]; team: TeamSkill[]; ended: Ended[] }> {
    const [all, there, { own }, notes, everywhere, workspaces] = await Promise.all([this.#find(), this.#shared.skills(), this.#shared.read(), this.#here.notes.read(), this.#reach.everywhere(), this.#reach.workspaces()])
    const found = all.filter(isSomebodys)
    const local = found.map((one) => withSuggestion(this.#standing(one, there, everywhere), own.find(({ kind, name, fingerprint }) => kind === 'skill' && name === one.name && fingerprint === one.fingerprint)))
    const taken = notes.taken.filter(({ kind }) => kind === 'skill').map(({ id, name, about, by, why }): LocalSkill => ({ ...nothing(name), key: `taken ${id}`, id, about, state: 'taken', why, by: { id: '', name: by } }))
    // Of what is only on another computer there is nothing here to be found.
    const isListed = new Set(local.map(({ id }) => id))
    const elsewhere = there.filter(({ id, state }) => state !== 'withdrawn' && !isListed.has(id)).flatMap((one): LocalSkill[] => {
      const lines = linesOf(one.id, everywhere)
      return lines.length === 0 ? [] : [{ ...nothing(one.name), key: `away ${one.id}`, id: one.id, about: one.about, scripts: one.scripts, by: { id: one.ownerId, name: one.owner }, state: stateOf(one, versionsOf(one.id, everywhere)), where: whereWords(lines), lines }]
    })
    const byId = new Map([...local, ...elsewhere].flatMap((one) => (one.id ? [[one.id, one]] : [])))
    const withHow = (one: LocalSkill): LocalSkill => ({ ...one, how: one.id && one.group === 'team' ? chosen(one.id, everywhere, workspaces) : undefined, ...asInTeam(there.find(({ id }) => id === one.id)) })
    return { local: [...[...local, ...elsewhere].map(withHow), ...taken], rest: all.filter((one) => !isSomebodys(one)).map(restOf), team: there.filter(({ state }) => state === 'shared').map((one) => ({ ...one, here: hereOf(byId.get(one.id)) })), ended: endedOf(there) }
  }

  async #find(): Promise<FoundSkill[]> {
    const projects = await this.#projects()
    // What was put into one workspace of a project is found there, also where the project itself lies elsewhere.
    const own = (await this.#here.notes.read()).installed.flatMap(({ how }) => (how.where === 'everywhere' ? [] : [{ folder: how.where.folder, name: how.where.name }]))
    const known = new Set(projects.map(({ folder }) => folder))
    return (this.#found = await this.#finder.list([...projects, ...own.filter(({ folder }, at) => !known.has(folder) && own.findIndex((one) => one.folder === folder) === at)]))
  }

  /** What there is now, in so few words that two looks can be told apart by them. */
  async lookAgain(): Promise<string> {
    return JSON.stringify((await this.#find()).map(({ key, name, about, fingerprint, folders, agents }) => [key, name, about, fingerprint, folders.length, agents]))
  }

  #standing(found: FoundSkill, there: SkillThere[], everywhere: There[]): LocalSkill {
    const { key, name, about, folders, agents, scripts, size, changedAt, license, needs, source, fingerprint, projects } = found
    const one = { ...nothing(name), key, about, folders, agents, scripts, size, changedAt, license, needs, source: source?.from ?? '', ...(projects && { projects }), where: ownWords(found) }
    const mineHere = everywhere.find(({ place }) => place === 'local')?.installed ?? []
    const noted = mineHere.find((each) => each.server === this.#shared.server && each.puts.some(({ folder }) => folders.includes(folder)))
    if (noted) {
      const shared = there.find(({ id }) => id === noted.id)
      const lines = linesOf(noted.id, everywhere)
      const from = { ...one, group: 'team' as const, id: noted.id, by: shared ? { id: shared.ownerId, name: shared.owner } : noted.by, where: whereWords(lines), lines }
      const state = shared ? stateOf(shared, versionsOf(noted.id, everywhere)) : 'stopped'
      // Their own changes can be what the team has by now: then it is the newest, and not another one.
      if (shared?.state === 'shared' && shared.fingerprint === fingerprint) return { ...from, state: 'installed' }
      const isEdited = mineHere.some((each) => each.id === noted.id && each.state === 'changed')
      return { ...from, state: state === 'installed' && isEdited ? 'edited' : state, ...(isEdited && { isEdited }) }
    }
    const twin = there.find((shared) => shared.name === name && shared.state === 'shared')
    if (twin && (twin.fingerprint === fingerprint || twin.mine)) return { ...one, id: twin.id, state: twin.fingerprint === fingerprint ? 'shared' : 'changed', group: 'shared' }
    return { ...one, state: 'none', group: projects ? 'can' : source ? 'source' : 'own', ...(source && { why: source.from }) }
  }

  async byKey(key: string): Promise<FoundSkill> {
    const found = this.#found.find((one) => one.key === key) ?? (await this.#find()).find((one) => one.key === key)
    if (!found) throw new Error('没有找到这个技能，它可能刚刚被移走了')
    return found
  }

  async named(name: string): Promise<FoundSkill | undefined> {
    return (await this.#find()).find((one) => one.name === name && isSomebodys(one))
  }

  async files(key: string): Promise<ShownFile[]> {
    return key.startsWith('away ') ? this.sharedFiles(key.slice('away '.length)) : shownFiles(await readPackage((await this.byKey(key)).folder))
  }

  // ----- sharing -----

  /** Of each what was found in it. What its owner has settled before is not asked again, as long as the line stays as it is. */
  async check(keys: string[]): Promise<Checked[]> {
    const [there, { settled }] = await Promise.all([this.#shared.skills(), this.#here.notes.read()])
    const checked = []
    for (const key of keys) {
      const { name, folder, source, projects } = await this.byKey(key)
      const findings = await readPackage(folder).then((files) => this.#lookThrough(files, name, projects), (error: Error & { file?: string }): Finding[] => [{ kind: 'stop' as const, what: 'files', text: `${error.message}，不能共享`, file: error.file }])
      const isHere = (other: string) => this.#found.some((one) => one.name === other && isSomebodys(one)) && !there.some((one) => one.name === other && one.state === 'shared')
      checked.push({ key, name, from: source?.from ?? '', findings: findings.filter(({ kind, mark, other }) => (kind === 'ask' ? !settled.includes(mark ?? '') : kind !== 'with' || isHere(other ?? ''))) })
    }
    return checked
  }

  /** Of one that lies in a project, also what ties it to that; and that whoever has the code has the skill already. */
  async #lookThrough(files: PackageFile[], name: string, projects: string[] = []): Promise<Finding[]> {
    const found = await checkSkillGently(files, { name }) as Finding[]
    const [first] = projects
    if (first === undefined) return found
    const project = (await this.#projects()).find((one) => one.name === first)
    return [...found, { kind: 'note', what: 'project', text: `拉了 ${projects.join('、')} 代码的同事已经有了，别人也能装` }, ...(project ? tiesToProject(files, project, existsSync) : [])]
  }

  /** `findings`: what whoever gets it should know, though it was in the way of nothing. */
  async share(key: string, { settled = [], note = '', why = '' }: { settled?: string[]; note?: string; why?: string }): Promise<PutIn & { findings: Finding[] }> {
    const { name, folder, folders, source, projects } = await this.byKey(key)
    const files = await readPackage(folder)
    if (settled.length > 0) await this.#here.notes.change((notes) => { notes.settled = [...new Set([...notes.settled, ...settled])] })
    const notes = await this.#here.notes.read()
    const findings = await this.#lookThrough(files, name, projects)
    const inTheWay = findings.find(({ kind, mark }) => kind === 'stop' || (kind === 'ask' && !notes.settled.includes(mark ?? '')))
    if (inTheWay) throw new Error(`${inTheWay.file ? `${inTheWay.file}：` : ''}${inTheWay.text}`)
    // What was changed in one of the team is a newer version of that, and from nowhere else.
    const isOfTeam = notes.installed.some((one) => one.server === this.#shared.server && one.puts.some((put) => folders.includes(put.folder)))
    const from = isOfTeam ? '' : projects ? `${projects[0]} 项目` : source?.from ?? ''
    const said: PutIn = await this.#shared.call('PUT', '', { kind: 'skill', name, files: packed(files), accepted: findings.flatMap(({ mark }) => mark ?? []), source: from, note, why }, SEND_LIMIT)
    this.#shared.isOld()
    return { ...said, findings: findings.filter(({ kind }) => kind === 'note') }
  }

  // ----- what waits for an administrator, and what was -----

  async suggestion(id: string): Promise<SuggestionInFull> {
    const { files: sent, before, ...one } = await this.#shared.call('GET', `/suggestions/${id}`, undefined, SEND_LIMIT)
    const files = one.kind === 'skill' ? unpacked(sent) : []
    if (one.kind === 'skill' && fingerprintOf(files) !== one.fingerprint) throw new Error('下载下来的和提上来的不一样。再试一次')
    const keys = before?.card?.keys.map(({ name }: { name: string }) => name)
    return { ...one, files: shownFiles(files), changes: before?.files ? changesBetween(unpacked(before.files), files) : [], before: before && { version: before.version, owner: before.owner, ...(before.line && { line: before.line, keys }) } }
  }

  async versionChanges(id: string, version: number): Promise<FileChange[]> {
    const [now, before] = await Promise.all([version, version - 1].map((one) => (one < 1 ? [] : this.#ofVersion(id, one))))
    return changesBetween(before, now)
  }

  async #ofVersion(id: string, version: number): Promise<PackageFile[]> {
    return unpacked((await this.#shared.call('GET', `/${id}/files?version=${version}`, undefined, SEND_LIMIT)).files)
  }

  /** What a list of files has not shown of one of them, from that letter on. */
  async more({ path: name, from, ...of }: { path: string; from: number } & ({ key: string } | { id: string } | { suggestion: string })): Promise<{ text: string; isEnd: boolean }> {
    const files = 'key' in of ? await readPackage((await this.byKey(of.key)).folder) : 'id' in of ? (await this.#fetch(of.id)).files : unpacked((await this.#shared.call('GET', `/suggestions/${of.suggestion}`, undefined, SEND_LIMIT)).files)
    return moreOf(files, name, from)
  }

  // ----- one of the team -----

  async #fetch(id: string): Promise<{ shared: SkillThere; files: PackageFile[] }> {
    const shared = await this.#shared.find(id)
    if (shared.kind !== 'skill') throw new Error('这不是一个技能')
    const known = this.#fetched.get(shared.fingerprint)
    if (known) return { shared, files: known }
    const { files: sent } = await this.#shared.call('GET', `/${id}/files?version=${shared.version}`, undefined, SEND_LIMIT)
    const files = unpacked(sent)
    if (fingerprintOf(files) !== shared.fingerprint) throw new Error('下载下来的和团队里的不一样。再试一次')
    this.#fetched.set(shared.fingerprint, files)
    for (const [old] of [...this.#fetched].slice(0, -MOST_FETCHED)) this.#fetched.delete(old)
    return { shared, files }
  }

  async sharedFiles(id: string): Promise<ShownFile[]> {
    return shownFiles((await this.#fetch(id)).files)
  }

  /** All that there is to see before it is put anywhere: what runs, what has its name already, and what is different from that. */
  async look(id: string, how: How, as?: string): Promise<BeforeInstalling> {
    const { shared, files } = await this.#fetch(id)
    const name = as ?? shared.name
    const targets = await this.#reach.targets(how)
    const clashes = await Promise.all(targets.map(async ({ reached, there }) => {
      const what = { name, fingerprint: shared.fingerprint, how: there }
      const clash = await this.#reach.do(reached, 'clash', what, (computer) => computer.clash(what)).catch((error: Error): ClashThere => ({ state: 'blocked', folders: [], why: error.message, mark: '', goes: [] }))
      return { place: reached.place, name: reached.name, clash }
    }))
    const noted = (await this.#here.installer.installations({ id }))[0]
    const here = clashes.find(({ place }) => place === 'local')?.clash.folders[0] ?? noted?.puts[0].folder
    const installed = (await this.#reach.everywhere()).flatMap((one) => one.installed.filter((each) => each.id === id))
    // Where only another computer has it, it is laid beside what the team had in that version.
    const from = noted?.version ?? (installed.length > 0 ? Math.min(...installed.map(({ version }) => version)) : null)
    const before = here ? await readPackage(here).catch(() => []) : from === null ? [] : await this.#ofVersion(id, from).catch(() => [])
    const notes = from === null ? [] : await this.#shared.call('GET', `/${id}/notes?since=${from}`)
    const others = (await this.#find()).filter((one) => one.name === name && isSomebodys(one) && !one.folders.some((folder) => clashes.some(({ clash }) => clash.folders.includes(folder))) && !noted?.puts.some(({ folder }) => one.folders.includes(folder)))
    const changes = before.length > 0 ? changesBetween(before, files) : null
    // One that is here goes on where it is: what else has its name elsewhere is in nobody's way.
    const inTheWay = installed.length > 0 ? (installed.some(({ state }) => state === 'changed') ? '自己那份改过，和团队的不一样了' : '') : whatIsInTheWay(name, clashes.map(({ clash }) => clash))
    const isSame = clashes.length > 0 && clashes.every(({ clash }) => clash.state === 'same')
    const runs = isSame ? '' : whatRunsAnew(files, from === null ? [] : before)
    return { toSee: [inTheWay, runs].filter(Boolean).join('；'), runs, clashes, others: others.map((one) => ({ text: whoWins(one, how) })), files: shownFiles(files), changes, from, notes }
  }

  #fromTeam({ id, name, ownerId, owner, version, fingerprint }: SkillThere) {
    return { id, server: this.#shared.server, name, by: { id: ownerId, name: owner }, version, shared: fingerprint }
  }

  async #seen(id: string, fingerprint: string): Promise<{ shared: SkillThere; files: PackageFile[] }> {
    const fetched = await this.#fetch(id)
    if (fetched.shared.fingerprint !== fingerprint) throw new Error('你看的时候和现在不一样了，再看一眼')
    return fetched
  }

  /** Just there, and just this one, as this person was shown: `needed` says whether that was as one that everybody is to have. */
  async install(id: string, { fingerprint, how, needed, as, replaces, seen = {} }: { fingerprint: string; how: How; needed: boolean; as?: string; replaces?: boolean; seen?: Record<string, string> }): Promise<OnComputer[]> {
    const { shared, files } = await this.#seen(id, fingerprint)
    requireSeen(shared.needed, needed)
    const skill = this.#fromTeam(shared)
    const targets = await this.#reach.targets(how)
    const done = await this.#reach.onEach(targets.map(({ reached }) => reached), async (reached) => {
      const { there } = targets.find((one) => one.reached === reached)!
      const what = { skill, how: there, as, replaces, seen: seen[reached.place] }
      // This program has the files already, and those are the ones that were looked at.
      await this.#reach.do(reached, 'install', what, (computer) => computer.installer.install({ ...what, files }))
      await this.#tell(id, shared.version, 'installed', reached.place)
    })
    this.#shared.isOld()
    return done
  }

  /** In every place on every computer that has it. */
  async update(id: string, fingerprint: string, replaces: boolean): Promise<OnComputer[]> {
    const { shared, files } = await this.#seen(id, fingerprint)
    const skill = this.#fromTeam(shared)
    const left = await this.#reach.notReached(shared.mineOn, true)
    const done = await this.#reach.onEach(await this.#reach.having(id), async (reached) => {
      await this.#reach.do(reached, 'update', { skill, replaces }, async ({ installer }) => {
        for (const { how, name } of await installer.installations({ id })) await installer.install({ skill, files, how, ...(name !== skill.name && { as: name }), replaces })
      })
      await this.#tell(id, shared.version, 'installed', reached.place)
    })
    this.#shared.isOld()
    if (done.length === 0 && left) throw new Error(left)
    return withNote(done, left)
  }

  /** 改装法: where it is already it stays as it is there; where it is to be as well it is installed; from anywhere else it goes. */
  async rearrange(id: string, how: How): Promise<OnComputer[]> {
    const shared = await this.#shared.find(id)
    if (shared.needed) throw new Error(NEEDED)
    const [targets, there, having] = await Promise.all([this.#reach.targets(how), this.#reach.everywhere(), this.#reach.having(id)])
    const all = [...targets.map(({ reached }) => reached), ...having.filter(({ place }) => !targets.some(({ reached }) => reached.place === place))]
    const done = await this.#reach.onEach(all, async (reached) => {
      const wanted = targets.find((one) => one.reached.place === reached.place)?.there
      const [first, ...others] = there.find(({ place }) => place === reached.place)?.installed.filter((one) => one.id === id) ?? []
      const takeAway = (which: { id?: string; key?: string }) => this.#reach.do(reached, 'takeAway', which, async (computer) => void await computer.takeAway(which))
      if (!wanted) {
        await takeAway({ id })
        return this.#tell(id, first?.version ?? shared.version, 'removed', reached.place)
      }
      for (const { key } of others) await takeAway({ key })
      if (first) return this.#reach.do(reached, 'rearrange', { key: first.key, how: wanted }, async ({ installer }) => void await installer.rearrange(first.key, wanted))
      const { shared: now, files } = await this.#fetch(id)
      // Another version than the one that is here was not looked at by anybody.
      if (there.some(({ installed }) => installed.some((one) => one.id === id && one.version !== now.version))) throw new Error('它有新版了。先更新，再改装法')
      const what = { skill: this.#fromTeam(now), how: wanted }
      await this.#reach.do(reached, 'install', what, async ({ installer }) => void await installer.install({ ...what, files }))
      return this.#tell(id, shared.version, 'installed', reached.place)
    })
    this.#shared.isOld()
    return done
  }

  async leave(id: string, version: number): Promise<void> {
    await this.#reach.onEach(await this.#reach.having(id), (reached) => this.#reach.do(reached, 'leave', { id, version }, (computer) => computer.leave({ id, version })))
  }

  async remove(id: string): Promise<OnComputer[]> {
    const shared = await this.#shared.find(id).catch(() => null)
    if (shared?.needed) throw new Error(NEEDED)
    const having = await this.#reach.having(id)
    const left = await this.#reach.notReached(shared?.mineOn)
    if (having.length === 0 && left) throw new Error(left)
    const versions = versionsOf(id, await this.#reach.everywhere())
    const done = await this.#reach.onEach(having, async (reached) => {
      await this.#reach.do(reached, 'takeAway', { id }, async (computer) => void await computer.takeAway({ id }))
      await this.#tell(id, versions[0] ?? 1, 'removed', reached.place)
    })
    this.#shared.isOld()
    return withNote(done, left)
  }

  /** On each of these computers: what was replaced or taken away there last. */
  async putBack(name: string, computers: string[]): Promise<OnComputer[]> {
    const targets = await this.#reach.targets({ agents: 'all', where: 'everywhere', computers })
    const done = await this.#reach.onEach(targets.map(({ reached }) => reached), async (reached) => {
      const was = await this.#reach.do(reached, 'putBack', { name }, (computer) => computer.installer.putBack(name))
      if (was) await this.#tell(was.id, was.version, 'installed', reached.place)
    })
    this.#shared.isOld()
    return done
  }

  /** The server hears of it now, or, if it cannot be reached, the next time that anything is looked at. */
  async #tell(id: string, version: number, state: 'installed' | 'removed', place: string): Promise<void> {
    await this.#shared.tellInstalled(id, version, state, await this.#reach.nameOf(place)).catch(() => {})
  }

  // ----- along with some words -----

  /** Without anybody looking at it first: only one of words alone, in the place of nothing. @throws an error that says where to look at it, for any other */
  async installByTheWay(id: string): Promise<string> {
    const { name, fingerprint, needed } = await this.#shared.find(id)
    const last = { ...await this.#reach.last(), computers: ['local'] }
    const how = needed ? forAll(last) : last
    const { toSee } = await this.look(id, how)
    if (toSee) throw new Error(`技能 ${name} 还没装：${toSee}。先到“技能 → 团队”里看一眼、装上，再发`)
    const [{ text }] = await this.install(id, { fingerprint, how, needed })
    if (text) throw new Error(text)
    return name
  }

  /** For one session alone: nothing is installed, and the agent is told where the files are. Whoever chose that has seen what is in them. */
  async putAside(id: string, fingerprint: string): Promise<{ name: string; folder: string }> {
    const { shared, files } = await this.#fetch(id)
    if (shared.fingerprint !== fingerprint || shared.state !== 'shared') throw new Error(`技能 ${shared.name} 在你看过以后变了。到“技能 → 团队”里再看一眼、再点一次“用这一次”`)
    return { name: shared.name, folder: await this.#here.installer.putAside(shared.name, files) }
  }
}

const withNote = ([first, ...others]: OnComputer[], note: string): OnComputer[] => (first && note ? [{ ...first, note }, ...others] : [first, ...others].filter(Boolean))
const NEEDED = '这是团队定的，人人都要有，装在所有电脑上。想改它，提给管理员'

/** It waits for an administrator, or came back from one, as it is now; changed since, it is another one. */
const withSuggestion = (one: LocalSkill, found: { id: string; state: 'open' | 'returned'; said: string; decider: string | null } | undefined): LocalSkill => (
  !found || one.state === 'shared' || one.state === 'installed' ? one : { ...one, state: found.state === 'open' ? 'suggested' : 'returned', suggestion: found.id, ...(found.state === 'returned' && { why: `${found.decider ?? '管理员'}：${found.said}` }) }
)

const nothing = (name: string): LocalSkill => ({ key: name, name, about: '', state: 'none', group: 'team', folders: [], agents: [], scripts: [], size: 0, changedAt: 0, license: '', needs: '', source: '', where: '', lines: [] })

const versionsOf = (id: string, there: There[]) => there.flatMap(({ installed }) => installed.filter((one) => one.id === id).map(({ version, leftAt }) => Math.max(version, leftAt ?? 0))).sort((one, other) => one - other)
/** These and what follows are words that are true for whoever reads them, this person or an agent. */
function whatIsInTheWay(name: string, clashes: ClashThere[]): string {
  const blocked = clashes.find(({ state }) => state === 'blocked')
  if (blocked) return blocked.why
  return clashes.some(({ state }) => state === 'other' || state === 'changed') ? `已经有一个叫 ${name} 的，内容不一样` : ''
}

/** What is more than words in it, and was not seen by this person. `before`: it is here in an older version, which they have seen; then that is only what is different. */
function whatRunsAnew(files: PackageFile[], before: PackageFile[]): string {
  const anew = notWords(files, before)
  const [programs, others] = (['program', 'file'] as const).map((what) => anew.filter((one) => one.what === what).map(({ path: name }) => name))
  const { asksNothingFor } = whatRuns(files)
  const isHeadNew = anew.some(({ what }) => what === 'head')
  return [
    programs.length > 0 && (before.length > 0 ? `改了 ${programs.length} 个会运行的脚本` : `会在电脑上运行 ${programs.length} 个脚本`),
    anew.some(({ what }) => what === 'body') && 'SKILL.md 里有一打开就执行的命令',
    isHeadNew && (asksNothingFor ? `用 ${asksNothingFor} 时不会再问` : 'SKILL.md 的开头有不认识的写法'),
    others.length > 0 && `有不只是文字的文件：${others.slice(0, 3).join('、')}${others.length > 3 ? ` 等 ${others.length} 个` : ''}`
  ].filter(Boolean).join('；')
}

/** Behind as soon as it is that in one of its places. */
const stateOf = ({ state, version }: SkillThere, versions: number[]): LocalSkill['state'] => (state !== 'shared' ? 'stopped' : versions[0] !== undefined && versions[0] < version ? 'update' : 'installed')

/** Where one of the team stands here, for its list. `mine`: this person has it as their own, and not from there. */
function hereOf(local: LocalSkill | undefined): TeamSkill['here'] {
  if (!local) return 'no'
  if (local.group !== 'team') return 'mine'
  return local.state === 'update' ? 'update' : local.state === 'edited' ? 'edited' : 'installed'
}

/** Not what Orca, an agent, a plugin or an account brings along: everybody has that, and it is brought up to date by itself. */
const isSomebodys = ({ kind }: FoundSkill) => kind === 'home' || kind === 'project'

function restOf({ name, about, kind, agents, source }: FoundSkill): Rest {
  const agent = agentOf((Array.isArray(agents) ? agents[0] : undefined) ?? 'codex').name
  const why = kind === 'builtin' ? `${source?.kind === 'orca' ? 'Orca' : agent} 自带的，它自己会更新` : kind === 'plugin' ? `${agent} 的插件带的，跟着插件走` : '跟着你的 Claude 账号走'
  return { name, about, why }
}

/** For one that was not installed from the team: what can be told from where it lies. */
function ownWords({ agents, projects }: FoundSkill): string {
  const forWhom = agents === 'all' ? '全部 AI' : agents === 'but-claude' ? 'Codex 等，Claude 看不到' : agents.map((kind) => agentOf(kind).name).join('、')
  return `${forWhom} · ${projects ? `只在 ${projects.slice(0, 2).join('、')}${projects.length > 2 ? ` 等 ${projects.length} 个项目` : ''}` : '所有项目'}`
}

/** Another one of the same name lies somewhere else: that is in nobody's way, but which of the two an agent takes is good to know. */
function whoWins({ projects, folder }: FoundSkill, how: How): string {
  const where = projects ? `${projects[0]} 项目里` : '你自己的（所有项目）'
  const isOneScope = Boolean(projects) === (how.where !== 'everywhere')
  const wins = isOneScope ? [] : Object.entries(WHO_WINS).filter(([agent]) => how.agents === 'all' || how.agents.includes(agent)).map(([agent, words]) => `${agentOf(agent).name}：${words}`)
  return `${where}已经有一个同名的，在 ${folder.replace(homedir(), '~').split(path.sep).join('/')}${wins.length > 0 ? `。${wins.join('；')}` : ''}`
}
