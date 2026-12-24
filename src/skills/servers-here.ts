/**
 * The MCP servers on this computer, those in Orca's own list and those in the files of the agents, and how each stands
 * towards the team. What is shared of one is a card without any key (host/mcp/card.mjs); a colleague's is put into Orca's
 * list, or into the files of the agents where Orca has none, or is given to its owner to paste.
 *
 * Nothing is started by looking. A server is started once when somebody shares it, installs it, or has it checked.
 */
import { type Card, cardFrom, cardOf, filledIn, isSecret, lacking, lineOf, markOfCard, type McpServer, whyNotShared } from '../../host/mcp/card.mjs'
import { isVersion, packageOf, withVersion } from '../../host/mcp/package-of.mjs'
import { versionToShare } from '../../host/mcp/pin.mjs'
import { seal } from '../../host/mcp/sealed.mjs'
import { findServers } from '../../host/mcp/servers.mjs'
import { tryServer } from '../../host/mcp/try.mjs'
import type { SkillsComputer } from '../../host/skills/computer.mjs'
import type { How as HowThere, InstalledServer } from '../../host/skills/notes.mjs'
import { agentOf } from '../agents'
import { mayBeDone } from '../team'
import type { InOrca, OrcaServers } from './orca-servers'
import type { How, InstalledNow, Key, LocalServer, OnComputer, OwnCard, PutIn, Rest, ShareServer, Suggestion, TeamServer, Tried } from './protocol'
import { chosen, forAll, linesOf, type Reach, type There, whereWords } from './reach'
import type { Project } from './skills-here'
import type { ServerThere, SharedSkills } from './shared'

/** One on this computer with all that is known of it. It has keys in it, and does not leave the worker. */
type Known = { key: string; name: string; server: McpServer; agents: string[]; files: string[]; inOrca: InOrca | null; odd?: string; project?: string; folder?: string; isOff: boolean }
/** What the two have in common that makes them the same server, whatever is kept beside it: a version that is not fixed counts as the one that was shared. */
const sameAs = ({ type, command, args, url, keys }: Card) => JSON.stringify([type, command, args, url, keys.map(({ name }) => name).sort()])

export class ServersHere {
  readonly #shared: SharedSkills
  readonly #here: SkillsComputer
  readonly #orca: OrcaServers
  readonly #reach: Reach
  readonly #projects: () => Promise<Project[]>
  #known: Known[] = []
  /** What Orca says of each of its servers, as long as it says the same of it in its list. */
  readonly #details = new Map<string, { detail: string; server: McpServer }>()

  constructor(shared: SharedSkills, here: SkillsComputer, orca: OrcaServers, reach: Reach, projects: () => Promise<Project[]>) {
    this.#shared = shared
    this.#here = here
    this.#orca = orca
    this.#reach = reach
    this.#projects = projects
  }

  // ----- what there is -----

  async #find(): Promise<{ known: Known[]; accounts: string[]; ofPlugins: InOrca[] }> {
    const [{ servers, accounts }, listed] = await Promise.all([findServers(await this.#projects()), this.#orca.list()])
    const known: Known[] = servers.map((one) => ({ ...one, inOrca: null }))
    const ofPlugins = (listed ?? []).filter(({ plugin }) => plugin)
    for (const inOrca of (listed ?? []).filter(({ plugin }) => !plugin)) {
      const server = await this.#aboutInOrca(inOrca)
      if (!server) continue
      const twin = known.find((one) => one.name === inOrca.name && !one.project && lineOf(cardOf(one.server).card) === lineOf(cardOf(server).card))
      if (twin) twin.inOrca = inOrca
      else known.push({ key: `orca ${inOrca.id}`, name: inOrca.name, server, agents: [], files: [], inOrca, isOff: false })
    }
    this.#known = known
    return { known, accounts, ofPlugins }
  }

  async #aboutInOrca({ id, detail }: InOrca): Promise<McpServer | null> {
    const before = this.#details.get(id)
    if (before?.detail === detail) return before.server
    const server = await this.#orca.about(id).catch(() => null)
    if (server) this.#details.set(id, { detail, server })
    return server
  }

  async list(): Promise<{ local: LocalServer[]; rest: Rest[]; team: TeamServer[] }> {
    const [{ known, accounts, ofPlugins }, there, { own }, notes, everywhere, workspaces] = await Promise.all([this.#find(), this.#shared.servers(), this.#shared.read(), this.#here.notes.read(), this.#reach.everywhere(), this.#reach.workspaces()])
    // What cannot be handed on, and nobody can do anything about here, stands with the rest.
    const [found, odd] = [known.filter((one) => !one.odd || one.inOrca), known.filter((one) => one.odd && !one.inOrca)]
    const local = found.map((one) => this.#standing(one, there, everywhere, own.filter(({ kind }) => kind === 'mcp')))
    const isListed = new Set(local.map(({ id }) => id))
    const elsewhere = there.filter(({ id, state }) => state !== 'withdrawn' && !isListed.has(id)).flatMap((one): LocalServer[] => {
      const lines = linesOf(one.id, everywhere)
      return lines.length === 0 ? [] : [{ ...none(one.name), ...ofShared(one), key: `away ${one.id}`, id: one.id, group: 'team', by: { id: one.ownerId, name: one.owner }, state: stateOf(one, everywhere), where: whereWords(lines), lines }]
    })
    const taken = notes.taken.filter(({ kind }) => kind === 'mcp').map(({ id, name, about, by, why }): LocalServer => ({ ...none(name), key: `taken ${id}`, id, about, state: 'taken', group: 'team', why, by: { id: '', name: by } }))
    const byId = new Map([...local, ...elsewhere].flatMap((one) => (one.id ? [[one.id, one]] : [])))
    return {
      local: [...[...local, ...elsewhere].map((one) => ({ ...one, how: one.id && one.group === 'team' ? chosen(one.id, everywhere, workspaces) : undefined, title: there.find(({ id }) => id === one.id)?.title })), ...taken],
      rest: [
        ...accounts.map((name): Rest => ({ name, about: 'claude.ai 上接的', why: '跟着你的 Claude 账号走，同事在自己的 Claude 账号里接' })),
        ...ofPlugins.map(({ name, plugin }): Rest => ({ name, about: '', why: `Orca 的插件“${plugin!.name}”带的，跟着插件走` })),
        ...odd.map(({ name, odd: why = '' }): Rest => ({ name, about: '', why }))
      ],
      team: there.filter(({ state }) => state === 'shared').map((one) => ({ ...one, line: lineOf(one.card), here: hereOf(byId.get(one.id)) }))
    }
  }

  #standing(known: Known, there: ServerThere[], everywhere: There[], own: Suggestion[]): LocalServer {
    const { key, name, server, agents, inOrca, project, files } = known
    const { card } = cardOf(server)
    const names = [...(inOrca ? ['Orca 里的全部 AI'] : []), ...agents.map((kind) => agentOf(kind).name)]
    const one: LocalServer = {
      ...none(name), key, type: card.type, line: lineOf(card), keys: card.keys.map((each) => each.name), agents, inOrca: inOrca !== null, login: Boolean(inOrca?.signIn),
      ...(project && { projects: [project] }), where: `${names.join('、')} · ${project ? `只在 ${project}` : '所有项目'}`
    }
    const noted = everywhere.find(({ place }) => place === 'local')?.servers.find((each) => each.server === this.#shared.server && (each.inOrca ? each.inOrca === inOrca?.id : each.name === name && (each.way === 'paste' || each.files?.some(({ file }) => files.includes(file)))))
    if (noted) {
      const shared = there.find(({ id }) => id === noted.id)
      const lines = linesOf(noted.id, everywhere)
      return { ...one, ...(shared && ofShared(shared)), line: one.line, id: noted.id, group: 'team', by: shared ? { id: shared.ownerId, name: shared.owner } : noted.by, state: shared ? stateOf(shared, everywhere) : 'stopped', where: whereWords(lines), lines }
    }
    const lacks = whyNotShared(server)
    if (lacks) return { ...one, state: 'lacks', ...lacks, fix: card.type === 'address' ? 'address' : 'package' }
    // Where its owner has not fixed a version, what they shared is the same with the one that was fixed for that.
    const isFixed = card.type === 'address' || packageOf(server)?.isFixed
    const isAs = (other: Card) => {
      const fixed = packageOf(other)?.version
      return sameAs(isFixed || !fixed ? card : cardOf({ ...withVersion(server as Command, fixed), env: (server as Command).env }).card) === sameAs(other)
    }
    const twin = there.find((shared) => shared.name === name && shared.state === 'shared')
    if (twin && isAs(twin.card)) return { ...one, ...ofShared(twin), line: one.line, id: twin.id, state: 'shared', group: 'shared' }
    const waiting = own.find((other) => other.name === name && isAs(other.card!))
    const now: LocalServer = twin?.mine ? { ...one, ...ofShared(twin), line: one.line, id: twin.id, state: 'changed', group: 'shared' } : { ...one, state: 'none', group: 'can' }
    return waiting ? { ...now, state: waiting.state === 'open' ? 'suggested' : 'returned', suggestion: waiting.id, ...(waiting.state === 'returned' && { why: `${waiting.decider ?? '管理员'}：${waiting.said}` }) } : now
  }

  async #byKey(key: string): Promise<Known> {
    const found = this.#known.find((one) => one.key === key) ?? (await this.#find()).known.find((one) => one.key === key)
    if (!found) throw new Error('没有找到这个外部工具，它可能刚刚被移走了')
    return found
  }

  async lookAgain(): Promise<string> {
    return JSON.stringify((await this.#find()).known.map(({ key, name, agents, inOrca }) => [key, name, agents, inOrca?.id]))
  }

  /** The file that it is written in, to be shown to this person. */
  async fileOf(key: string): Promise<string> {
    const [file] = (await this.#byKey(key)).files
    if (!file) throw new Error('它在 Orca 自己的列表里：Orca 的“设置 → MCP 服务器”')
    return file
  }

  // ----- sharing -----

  /** With the version fixed that is shared: the one that was said, or the one that it starts here now. `address`: the one at which others reach it, in the place of one that only this computer has. */
  async #fixed(key: string, version?: string, address?: string) {
    const known = await this.#byKey(key)
    if ('url' in known.server) return { known, server: address === undefined ? known.server : { ...known.server, url: address.trim() }, version: null, about: '' }
    const found = packageOf(known.server)
    if (version !== undefined && found && !isVersion(found.source, version)) throw new Error('这不像一个版本号，例如 1.4.2')
    const told = version === undefined ? await versionToShare(known.server) : { version, from: 'fixed' as const, about: '' }
    const server = told ? { ...withVersion(known.server, told.version), env: known.server.env } : known.server
    return { known, server, version: told && { version: told.version, from: told.from }, about: told?.about ?? '' }
  }

  async card(key: string, version?: string, address?: string): Promise<OwnCard> {
    const { known, server, version: told, about } = await this.#fixed(key, version, address)
    const { card, open } = cardOf(server)
    const mine = (await this.#shared.servers()).find((one) => one.name === known.name)
    // What was written on it before is there again: only what is new has to be said.
    const keys = card.keys.map((one) => ({ ...one, how: mine?.card.keys.find(({ name }) => name === one.name)?.how ?? '' }))
    return { card: { ...card, keys }, line: lineOf(card), about: mine?.about || about, open, version: told, needsVersion: card.type === 'command' && !packageOf(server)?.isFixed, isWritten: known.files.length > 0 }
  }

  /** Orca keeps the keys of its own servers to itself, so such a one is checked by Orca. */
  async tryOwn(key: string, version?: string, address?: string): Promise<Tried> {
    const { known, server } = await this.#fixed(key, version, address)
    return known.inOrca && known.files.length === 0 ? this.#orca.check(known.inOrca.id) : tryServer(server)
  }

  async share({ key, version, address, hows, open, about, tried, login, note = '', why = '' }: ShareServer): Promise<PutIn> {
    const { known, server } = await this.#fixed(key, version, address)
    const { card, open: mayBeOpen } = cardOf(server)
    const given = Object.fromEntries(open.flatMap((name) => (mayBeOpen[name] !== undefined && !isSecret(name, mayBeOpen[name]) ? [[name, mayBeOpen[name]]] : [])))
    const keys = card.keys.filter(({ name }) => given[name] === undefined).map((one) => ({ ...one, how: (hows[one.name] ?? '').trim() }))
    const said = cardFrom({ ...card, keys, given, login, tools: tried?.tools ?? null, tokens: tried?.tokens ?? null, toolNames: tried?.toolNames ?? [] })
    const shared: PutIn = await this.#shared.call('PUT', '', { kind: 'mcp', name: known.name, card: said, about, note, why })
    this.#shared.isOld()
    return shared
  }

  // ----- a colleague's -----

  /** As it was shared, and looked at once more: it came over the server, and names what is started here. */
  async #shown(id: string, fingerprint?: string): Promise<{ shared: ServerThere; card: Card }> {
    const shared = await this.#shared.find(id)
    if (shared.kind !== 'mcp') throw new Error('这不是一个外部工具')
    const card = cardFrom(shared.card)
    if (markOfCard(card) !== shared.fingerprint || (fingerprint !== undefined && fingerprint !== shared.fingerprint)) throw new Error('你看的时候和现在不一样了，再看一眼')
    return { shared, card }
  }

  async #noted(id: string): Promise<InstalledServer | undefined> {
    return (await this.#here.notes.read()).servers.find((one) => one.id === id && one.server === this.#shared.server)
  }

  async changes(id: string): Promise<{ before: string; line: string; from: number; newKeys: Key[]; notes: { version: number; note: string }[] }> {
    const { card } = await this.#shown(id)
    const noted = await this.#noted(id) ?? (await this.#reach.everywhere()).flatMap((one) => one.servers).find((one) => one.id === id)
    if (!noted) throw new Error('你的电脑上没有它，直接添加就行')
    const here = (await this.#find()).known.find((one) => one.name === noted.name)
    const notes = await this.#shared.call('GET', `/${id}/notes?since=${noted.version}`)
    return { before: here ? lineOf(cardOf(here.server).card) : '', line: lineOf(card), from: noted.version, newKeys: card.keys.filter((key) => !isKept(key, noted)), notes }
  }

  /** Whether something of this name is there already where it is to go, and a name that is free: as in Orca, the one that is there stays. */
  async nameFor(id: string, how: How): Promise<{ taken: string; free: string } | null> {
    const { shared } = await this.#shown(id)
    if (await this.#noted(id) || how.where === 'once') return null
    const names = new Set((await this.#find()).known.filter(({ project }) => !project || how.where !== 'everywhere').map(({ name }) => name))
    return names.has(shared.name) ? { taken: shared.name, free: freeName(shared.name, names) } : null
  }

  /**
   * On each computer that was chosen. What was filled in is asked for once, and is kept on each. To another computer it goes
   * over the team server, which cannot read it (host/mcp/sealed.mjs).
   */
  async install(id: string, { fingerprint, values, how, as, anyway = false, moves = false }: { fingerprint: string; values: Record<string, string>; how: How; as?: string; anyway?: boolean; moves?: boolean }): Promise<InstalledNow[]> {
    const { shared, card } = await this.#shown(id, fingerprint)
    const targets = await this.#reach.targets(shared.needed ? forAll(how) : how)
    if (moves) {
      // It is tried before it goes from where it is now, and only then written where it is to be.
      const isWhole = lacking(card, values).length === 0
      const tried: Tried | null = isWhole ? await tryServer(filledIn(card, values)) : null
      if (tried && !isGood(tried) && !(anyway && tried.kind !== 'key')) return [{ place: 'local', computer: '这台电脑', put: null, tried, name: shared.name }]
      await this.#takeAway(id)
    }
    const name = as ?? (await this.#noted(id))?.name ?? shared.name
    const done = await this.#putOn(targets.map((one) => ({ ...one, name })), { shared, card, values, anyway: anyway || moves })
    if (done.some(({ put }) => put) && !moves) await this.#reach.keep(how)
    return done
  }

  /** The new version in the place of the older one, wherever that is. */
  async update(id: string, { fingerprint, values, anyway = false }: { fingerprint: string; values: Record<string, string>; anyway?: boolean }): Promise<InstalledNow[]> {
    const { shared, card } = await this.#shown(id, fingerprint)
    const [having, there] = await Promise.all([this.#reach.having(id), this.#reach.everywhere()])
    const targets = having.flatMap((reached) => there.find(({ place }) => place === reached.place)!.servers.filter((one) => one.id === id).map(({ how, name }) => ({ reached, there: how, name })))
    return this.#putOn(targets, { shared, card, values, anyway })
  }

  async #putOn(targets: { reached: Target; there: HowThere; name: string }[], { shared, card, values, anyway }: { shared: ServerThere; card: Card; values: Record<string, string>; anyway: boolean }): Promise<InstalledNow[]> {
    const { id } = shared
    const typed = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim() !== ''))
    const from = { id, server: this.#shared.server, name: shared.name, by: { id: shared.ownerId, name: shared.owner }, version: shared.version, shared: shared.fingerprint }
    const done = await Promise.all(targets.map(async ({ reached, there, name }): Promise<InstalledNow> => {
      const about = { place: reached.place, computer: reached.name, name }
      try {
        const isHere = reached.place === 'local'
        const now = isHere && there.agents === 'all' && there.where === 'everywhere' && await this.#orca.list()
          ? await this.#intoOrca({ from, card, name, how: there, typed, anyway })
          : await this.#intoFiles({ from, card, name, how: there, typed, anyway }, isHere ? null : reached)
        if (now.put) await this.#shared.tellInstalled(id, shared.version, 'installed', await this.#reach.nameOf(reached.place)).catch(() => {})
        return { ...about, ...now }
      } catch (error) {
        return { ...about, put: null, tried: null, text: `${(error as Error).message}${mayBeDone(error) ? '。没有回音，不知道加上没有' : ''}` }
      }
    }))
    this.#shared.isOld()
    return done
  }

  /** Orca keeps the keys itself, and hands the server to every agent that it starts. */
  async #intoOrca({ from, card, name, how, typed, anyway }: Putting): Promise<Pick<InstalledNow, 'put' | 'tried'>> {
    const noted = await this.#noted(from.id)
    const isThere = noted?.inOrca !== undefined && (await this.#orca.list())?.some(({ id }) => id === noted.inOrca)
    const missing = lacking(card, typed).filter((one) => !(isThere && card.keys.some((key) => key.name === one && isKept(key, noted!))))
    if (missing.length > 0) throw new Error(`还没有填 ${missing.join('、')}`)
    const server = filledIn(card, typed)
    const tried = lacking(card, typed).length === 0 ? await tryServer(server) : null
    if (tried && !isGood(tried) && !(anyway && tried.kind !== 'key')) return { put: null, tried }
    if (isThere) await this.#orca.replace(noted!.inOrca!, server)
    const inOrca = isThere ? noted!.inOrca! : await this.#orca.add(name, server)
    await this.#here.noteServer({ skill: from, card, name, how, way: 'orca', inOrca })
    return { put: { way: 'orca' }, tried: tried ?? await this.#orca.check(inOrca).catch((error: Error): Tried => ({ kind: 'odd', said: error.message })) }
  }

  /** Into the files of the agents that were chosen; if there is none to write to, it is said what to paste. */
  async #intoFiles({ from, card, name, how, typed, anyway }: Putting, reached: Target | null): Promise<Pick<InstalledNow, 'put' | 'tried'>> {
    const what = { skill: from, card, name, how, anyway }
    const values = reached ? { sealed: await this.#sealed(reached, typed) } : { values: typed }
    const { written, skipped, tried } = await this.#reach.do(reached ?? HERE, 'installServer', { ...what, ...values }, (computer) => computer.installServer({ ...what, ...values }))
    if (tried && !isGood(tried) && !(anyway && tried.kind !== 'key')) return { put: null, tried }
    if (written.length > 0) return { put: { way: 'files', agents: written.map((kind) => agentOf(kind).name), skipped: skipped.map(({ agent, why }) => ({ agent: agentOf(agent).name, why })) }, tried }
    if (skipped.length > 0) throw new Error(`没有写进去。${skipped.map(({ agent, why }) => `${agentOf(agent).name}：${why}`).join('；')}`)
    if (!reached) await this.#here.noteServer({ skill: from, card, name, how, way: 'paste' })
    return { put: { way: 'paste', text: toPaste(name, card) }, tried }
  }

  async #sealed(reached: Target, values: Record<string, string>) {
    const { lock }: { lock: string } = await this.#reach.do(reached, 'lock', {}, async (computer) => computer.lock())
    return { to: lock, ...seal(lock, values) }
  }

  /** For one start of Claude Code in a terminal: nothing is added anywhere, and the file with it is gone after some days. @returns what to type there */
  async forOnce(id: string, fingerprint: string, values: Record<string, string>): Promise<{ words: string[]; tried: Tried }> {
    const { shared, card } = await this.#shown(id, fingerprint)
    if (lacking(card, values).length > 0) throw new Error(`还没有填 ${lacking(card, values).join('、')}`)
    const tried: Tried = await tryServer(filledIn(card, values))
    if (tried.kind === 'key') return { words: [], tried }
    return { words: ['claude', '--mcp-config', await this.#here.serverForOnce(shared.name, card, values)], tried }
  }

  /** From Orca's list on this computer. */
  async outOfOrca({ inOrca }: InstalledServer): Promise<void> {
    if (inOrca) await this.#orca.remove(inOrca)
  }

  async remove(id: string): Promise<OnComputer[]> {
    if ((await this.#shared.find(id).catch(() => null))?.needed) throw new Error('这是团队定的，人人都要有。想改它，提给管理员')
    return this.#takeAway(id)
  }

  async #takeAway(id: string): Promise<OnComputer[]> {
    const there = await this.#reach.everywhere()
    const done = await this.#reach.onEach(await this.#reach.having(id), async (reached) => {
      const [first] = there.find(({ place }) => place === reached.place)?.servers.filter((one) => one.id === id) ?? []
      await this.#reach.do(reached, 'takeAwayServer', { id }, async (computer) => {
        for (const one of (await computer.notes.read()).servers.filter((each) => each.id === id)) await this.outOfOrca(one)
        await computer.takeAwayServer({ id })
      })
      await this.#shared.tellInstalled(id, first?.version ?? 1, 'removed', await this.#reach.nameOf(reached.place)).catch(() => {})
    })
    this.#shared.isOld()
    return done
  }

  async signIn(key: string): Promise<string> {
    const { inOrca } = await this.#byKey(key)
    if (!inOrca) throw new Error('它不在 Orca 的列表里。在那种 AI 工具里登录，比如在 Claude 里用 /mcp')
    return this.#orca.signIn(inOrca.id)
  }

  /** Whether it can go along with some words as it is. @throws an error that says where to look at it, for one that is not here */
  async nameHere(id: string): Promise<string> {
    const noted = await this.#noted(id)
    if (noted) return noted.name
    const shared = await this.#shared.find(id)
    if ((await this.#find()).known.some(({ name }) => name === shared.name)) return shared.name
    throw new Error(`外部工具 ${shared.name} 还没添加，它${shared.kind === 'mcp' && shared.card.type === 'command' ? '会在这台电脑上启动一个程序' : '要连到一个地址'}。先到“技能 → 外部工具 → 团队”里看一眼、添加，再发`)
  }
}

type Command = Extract<McpServer, { command: string }>
type Target = Awaited<ReturnType<Reach['targets']>>[number]['reached']
const HERE: Target = { place: 'local', name: '这台电脑', hostId: null, isReady: true }
type Putting = { from: Parameters<SkillsComputer['installServer']>[0]['skill']; card: Card; name: string; how: HowThere; typed: Record<string, string>; anyway: boolean }
const none = (name: string): LocalServer => ({ key: name, name, about: '', state: 'none', group: 'can', type: 'address', line: '', keys: [], agents: [], inOrca: false, login: false, tools: null, tokens: null, where: '', lines: [] })
const ofShared = ({ about, card }: ServerThere) => ({ about, type: card.type, line: lineOf(card), keys: card.keys.map(({ name }) => name), tools: card.tools, tokens: card.tokens, login: card.login })
/** `mine`: this person has it as their own, and not from the team. */
const hereOf = (local: LocalServer | undefined): TeamServer['here'] => (!local ? 'no' : local.group !== 'team' ? 'mine' : local.state === 'update' ? 'update' : 'installed')
const isGood = ({ kind }: Tried) => kind === 'works' || kind === 'login'
/** What was filled in once stays where it is kept. What stood between the arguments is kept nowhere by its name. */
const isKept = ({ name, where }: Key, noted: InstalledServer) => noted.way !== 'paste' && (where === 'env' || where === 'header') && noted.keys.includes(name)
const stateOf = ({ id, state, version }: ServerThere, there: There[]): LocalServer['state'] => {
  const oldest = Math.min(...there.flatMap(({ servers }) => servers.filter((one) => one.id === id).map((one) => Math.max(one.version, one.leftAt ?? 0))))
  return state !== 'shared' ? 'stopped' : oldest < version ? 'update' : 'installed'
}

/** `log-search-2`, as Orca does it: the one that is there under this name already stays. */
function freeName(wanted: string, taken: Set<string>): string {
  if (!taken.has(wanted)) return wanted
  for (let nth = 2; ; nth++) if (!taken.has(`${wanted}-${nth}`)) return `${wanted}-${nth}`
}

/** For Orca's settings, which take what stands in the documents of most servers. In the place of each key stands what to put there. */
function toPaste(name: string, card: Card): string {
  const server = filledIn(card, Object.fromEntries(card.keys.map((key) => [key.name, `<这里填 ${key.name}>`])))
  return JSON.stringify({ mcpServers: { [name]: 'url' in server ? { type: 'http', ...server } : server } }, null, 2)
}
