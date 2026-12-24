/**
 * The computers that something can be installed on: the one that this Orca runs on, and those that are reached over SSH or
 * in WSL and connected to the team. The first does what it is asked for in this program, any other in the one that runs
 * there; what is asked is the same (`host/skills/computer.mjs`). Also what was chosen last of the three questions, and what
 * they mean on each computer.
 */
import { hostname } from 'node:os'
import type { OrcaWorkerApi } from 'orca/worker'
import type { SkillsComputer } from '../../host/skills/computer.mjs'
import type { How as HowThere, Installed, InstalledServer } from '../../host/skills/notes.mjs'
import { agentOf } from '../agents'
import type { askRuntime } from '../orca-runtime'
import { describePlace, folderOf, placeOf, projectOf } from '../places'
import { mayBeDone, type Team } from '../team'
import type { Choices, How, Line, OnComputer } from './protocol'

const HERE = 'local'
const LAST = 'skills.how'
/** To fetch a skill and to try a server takes a while; the server itself waits 50 s for a computer. */
const [LIMIT, ASK_LIMIT] = [55_000, 12_000]
const FRESH_FOR = 60_000
export const FIRST_HOW: How = { agents: 'all', where: 'everywhere', computers: [HERE] }

type About = Awaited<ReturnType<SkillsComputer['about']>>
type HostInfo = { id: string; name: string; place: string; online: boolean; outdated?: boolean }
type Reached = { place: string; name: string; hostId: string | null; isReady: boolean; why?: string }
type Workspace = { id: string; name: string; project: string; place: string; folder: string }
/** Something of the team on one computer, whether that is this one or not. */
export type There = { place: string; computer: string; installed: (Installed & { state: string })[]; servers: InstalledServer[] }

export class Reach {
  readonly #orca: OrcaWorkerApi
  readonly #team: Team
  readonly #local: SkillsComputer
  readonly #ask: typeof askRuntime
  /** What the other computers said last, by place. */
  readonly #said = new Map<string, { at: number; about: About | null }>()

  constructor(orca: OrcaWorkerApi, team: Team, local: SkillsComputer, ask: typeof askRuntime) {
    this.#orca = orca
    this.#team = team
    this.#local = local
    this.#ask = ask
  }

  /** Something was changed on them. */
  isOld(): void {
    this.#said.clear()
  }

  // ----- which there are -----

  async #others(): Promise<Reached[]> {
    const hosts: HostInfo[] = await this.#team.link.call('GET', '/api/hosts').catch(() => [])
    const byPlace = new Map<string, HostInfo>()
    for (const host of hosts) if (/^(?:ssh|wsl):/.test(host.place) && (host.online || !byPlace.has(host.place))) byPlace.set(host.place, host)
    return [...byPlace.values()].map(({ id, name, place, online, outdated }) => ({
      place, name: name || describePlace(place, []), hostId: id, isReady: online && !outdated,
      ...(!online ? { why: '没连上' } : outdated && { why: '那里的程序是旧版，先到“设置和成员 → 我的电脑”里点“更新”' })
    }))
  }

  async #all(): Promise<Reached[]> {
    return [{ place: HERE, name: '这台电脑', hostId: null, isReady: true }, ...await this.#others()]
  }

  async workspaces(): Promise<Workspace[]> {
    const { workspaces } = await this.#orca.host.call('workspace.list')
    return workspaces.map((one) => ({ id: one.id, name: one.name, project: projectOf(one), place: placeOf(one), folder: folderOf(one) }))
  }

  async #inFront(): Promise<string | null> {
    type Windows = { windows: { view?: { activeWorkspace?: { workspaceKey?: string } | null } | null }[] }
    const all = await this.#ask<Windows>('window.list', undefined, 3_000).catch(() => null)
    return all?.windows.map(({ view }) => view?.activeWorkspace?.workspaceKey).find(Boolean) ?? null
  }

  async #about({ place, hostId, isReady }: Reached): Promise<About | null> {
    if (place === HERE) return this.#local.about()
    const known = this.#said.get(place)
    if (known && Date.now() - known.at < FRESH_FOR) return known.about
    const about: About | null = isReady ? await this.#team.ask(hostId!, 'skills.about', {}, ASK_LIMIT).catch(() => null) : null
    this.#said.set(place, { at: Date.now(), about })
    return about
  }

  async last(): Promise<How> {
    const kept = await this.#orca.storage.get(LAST).catch(() => null) as How | null
    return kept && Array.isArray(kept.computers) && kept.computers.length > 0 ? kept : FIRST_HOW
  }

  /** What was chosen once is there again the next time; a project and one session are for that one time alone. */
  async keep(how: How): Promise<void> {
    if (how.where === 'everywhere') await this.#orca.storage.set(LAST, how).catch(() => {})
  }

  async choices(hasOrcaList: boolean): Promise<Choices> {
    const [all, workspaces, front, last] = await Promise.all([this.#all(), this.workspaces(), this.#inFront(), this.last()])
    const computers = await Promise.all(all.map(async (one) => {
      const about = await this.#about(one)
      const agents = (about?.agents ?? []).map(({ agent, reads }) => ({ ...agentOf(agent), reads }))
      return { place: one.place, name: one.name, isReady: about !== null, ...(about === null && { why: one.why ?? '没有回应' }), agents, withServers: about?.withServers ?? [] }
    }))
    const known = new Set(computers.filter(({ isReady }) => isReady).map(({ place }) => place))
    const ordered = workspaces.filter(({ place }) => known.has(place)).toSorted((one, other) => Number(other.id === front) - Number(one.id === front))
    return { last: { ...last, computers: last.computers.filter((place) => known.has(place)) }, computers, workspaces: ordered, hasOrcaList }
  }

  // ----- what is asked of them -----

  /** On which computers that is, and what it means there. A workspace is on one of them, whatever else was chosen. */
  async targets(how: How): Promise<{ reached: Reached; there: HowThere }[]> {
    const all = await this.#all()
    if (how.where === 'once') return []
    if (how.where !== 'everywhere') {
      const { workspaceId, git } = how.where
      const workspace = (await this.workspaces()).find(({ id }) => id === workspaceId)
      if (!workspace) throw new Error('没有找到这个工作区')
      const reached = all.find(({ place }) => place === workspace.place)
      if (!reached) throw new Error('这个工作区所在的电脑还没有连接，先到“设置和成员 → 我的电脑”里点“连接”')
      return [{ reached, there: { agents: how.agents, where: { folder: workspace.folder, name: workspace.project, git } } }]
    }
    const chosen = all.filter(({ place }) => how.computers.includes(place))
    return (chosen.length > 0 ? chosen : [all[0]]).map((reached) => ({ reached, there: { agents: how.agents, where: 'everywhere' } }))
  }

  /** Has a computer do something. `here`: how this one does it, without the way over the server. */
  async do<T>(reached: Reached, method: string, params: object, here: (computer: SkillsComputer) => Promise<T>): Promise<T> {
    if (reached.place === HERE) return here(this.#local)
    if (!reached.isReady) throw new Error(`${reached.name}：${reached.why ?? '没连上'}`)
    this.#said.delete(reached.place)
    return this.#team.ask(reached.hostId!, `skills.${method}`, params, LIMIT)
  }

  /** The same on several, each by itself: what went wrong on one does not keep the others from it. */
  async onEach(targets: Reached[], work: (reached: Reached) => Promise<unknown>): Promise<OnComputer[]> {
    return Promise.all(targets.map(async (reached) => {
      const text = await work(reached).then(() => null, (error: Error) => (mayBeDone(error) ? `没有回音，不知道装上没有：${error.message}` : error.message))
      return { place: reached.place, name: reached.name, text }
    }))
  }

  /** What is there of the team on every computer that can be asked. */
  async everywhere(): Promise<There[]> {
    const all = await Promise.all((await this.#all()).map(async (one) => ({ one, about: await this.#about(one) })))
    return all.flatMap(({ one, about }) => (about ? [{ place: one.place, computer: one.name, installed: about.installed, servers: about.servers }] : []))
  }

  /** The computers that have something of the team, and with it those that cannot be asked now. */
  async having(id: string): Promise<Reached[]> {
    const [all, there] = await Promise.all([this.#all(), this.everywhere()])
    const has = new Set(there.filter(({ installed, servers }) => [...installed, ...servers].some((one) => one.id === id)).map(({ place }) => place))
    return all.filter(({ place }) => has.has(place))
  }

  isInGit(folder: string, reached: Reached): Promise<boolean> {
    return this.do(reached, 'asksForGit', { folder }, (computer) => computer.asksForGit(folder))
  }

  /** What each computer calls itself, for the server that keeps on which something is. */
  async nameOf(place: string): Promise<{ computer: string; name: string }> {
    const reached = (await this.#all()).find((one) => one.place === place)
    const about = reached && await this.#about(reached)
    return { computer: about?.computer ?? place, name: place === HERE ? hostname() : reached?.name ?? place }
  }
}

/** What everybody is to have, all agents have, and in all projects, whatever was chosen for others. */
export const forAll = ({ where, computers }: How): How => ({ agents: 'all', where: 'everywhere', computers: where === 'everywhere' ? computers : [HERE] })

/** What stands in the notes of the computers as the three questions say it. Of several installations it is the first. */
export function chosen(id: string, there: There[], workspaces: { id: string; place: string; folder: string }[]): How | undefined {
  const all = there.flatMap(({ place, installed, servers }) => [...installed, ...servers].filter((one) => one.id === id).map(({ how }) => ({ place, how })))
  const [first] = all
  if (!first) return undefined
  const { how: { agents, where }, place } = first
  if (where === 'everywhere') return { agents, where, computers: [...new Set(all.map((one) => one.place))] }
  const workspace = workspaces.find((one) => one.place === place && one.folder === where.folder)
  return workspace ? { agents, where: { workspaceId: workspace.id, git: where.git === 'code' ? 'code' : 'mine' }, computers: [place] } : { agents, where: 'everywhere', computers: [place] }
}

/** In few words: for which agents, and where. */
export function wordsOf({ agents, where }: HowThere): string {
  const forWhom = agents === 'all' ? '全部 AI' : agents.map((kind) => agentOf(kind).name).join('、')
  return `${forWhom} · ${where === 'everywhere' ? '所有项目' : `只在 ${where.name}`}`
}

export const linesOf = (id: string, there: There[]): Line[] => there.flatMap(({ place, computer, installed, servers }) => (
  [...installed, ...servers].filter((one) => one.id === id).map(({ how }) => ({ place, computer, words: wordsOf(how) }))
))

/** Of several places what is said in a row: the one here, and that there are others. */
export function whereWords(lines: Line[]): string {
  const here = [...new Set(lines.filter(({ place }) => place === HERE).map(({ words }) => words))]
  const others = [...new Set(lines.filter(({ place }) => place !== HERE).map(({ computer }) => computer))]
  if (here.length === 0) return others.length > 0 ? `只在 ${others.join('、')}` : ''
  return [here.join('；'), others.length > 0 && `${others.join('、')} 也有`].filter(Boolean).join(' · ')
}
