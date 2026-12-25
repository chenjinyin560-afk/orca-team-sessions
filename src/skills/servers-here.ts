/**
 * The MCP servers on this computer, those in Orca's own list and those in the files of the agents, and how each stands
 * towards the team. What is shared of one is a card without any key (host/mcp/card.mjs); a colleague's is put into Orca's
 * list, or into the files of the agents where Orca has none, or is given to its owner to paste.
 *
 * Nothing is started by looking, and nobody is asked anything over the network. A server is started once when somebody
 * installs it, or presses for it to be tried and has seen what that starts.
 */
import { markOfServer } from '../../host/mcp/agent-files.mjs'
import { type Card, cardFrom, cardOf, filledIn, isSecret, lacking, lineOf, markOfCard, mayKeepKeys, type McpServer, startOf, whyNotShared } from '../../host/mcp/card.mjs'
import { isUnfitHere } from '../../host/mcp/on-windows.mjs'
import { isVersion, packageOf, withVersion } from '../../host/mcp/package-of.mjs'
import { newestVersion, versionHere } from '../../host/mcp/pin.mjs'
import { seal } from '../../host/mcp/sealed.mjs'
import { findServers } from '../../host/mcp/servers.mjs'
import { tryServer } from '../../host/mcp/try.mjs'
import { alsoInAccounts, copiesLeft, type KeysGone } from '../../host/mcp/gone-words.mjs'
import { mayBePut, triedWords } from '../../host/mcp/tried-words.mjs'
import type { SkillsComputer } from '../../host/skills/computer.mjs'
import type { How as HowThere, InstalledServer, Notes } from '../../host/skills/notes.mjs'
import { agentOf } from '../agents'
import { mayBeDone } from '../team'
import type { InOrca, OrcaServers } from './orca-servers'
import type { Ended, How, InstalledNow, LocalServer, NameTaken, OnComputer, OwnCard, PutIn, Rest, ServerChanges, ShareServer, Suggestion, TeamServer, Tried } from './protocol'
import { chosen, linesOf, type Reach, requireSeen, type There, whereWords } from './reach'
import type { Project } from './skills-here'
import { asInTeam, endedOf, type ServerThere, type SharedSkills } from './shared'

/** One on this computer with all that is known of it. It has keys in it, and does not leave the worker. */
type Known = { key: string; name: string; server: McpServer; agents: string[]; files: string[]; inOrca: InOrca | null; odd?: string; project?: string; folder?: string; isOff: boolean }
/** Of so many servers it is kept how it went to try them. */
const MOST_TRIED = 100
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
    here.whole.ways[IN_ORCA] = { back: async () => {}, finish: (step: InOrcaStep, notes) => this.#finishInOrca(step, notes) }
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

  async list(): Promise<{ local: LocalServer[]; rest: Rest[]; team: TeamServer[]; ended: Ended[] }> {
    const [{ known, accounts, ofPlugins }, there, { own }, notes, everywhere, workspaces] = await Promise.all([this.#find(), this.#shared.servers(), this.#shared.read(), this.#here.notes.read(), this.#reach.everywhere(), this.#reach.workspaces()])
    // What cannot be handed on, and nobody can do anything about here, stands with the rest.
    const [found, odd] = [known.filter((one) => !one.odd || one.inOrca), known.filter((one) => one.odd && !one.inOrca)]
    const local = found.map((one) => ({ ...this.#standing(one, there, everywhere, own.filter(({ kind }) => kind === 'mcp')), last: notes.tried[one.key] }))
    const isListed = new Set(local.map(({ id }) => id))
    const elsewhere = there.filter(({ id, state }) => state !== 'withdrawn' && !isListed.has(id)).flatMap((one): LocalServer[] => {
      const lines = linesOf(one.id, everywhere)
      return lines.length === 0 ? [] : [{ ...none(one.name), ...ofShared(one), key: `away ${one.id}`, id: one.id, group: 'team', by: { id: one.ownerId, name: one.owner }, state: stateOf(one, everywhere), where: whereWords(lines), lines }]
    })
    const taken = notes.taken.filter(({ kind }) => kind === 'mcp').map(({ id, name, about, by, why }): LocalServer => ({ ...none(name), key: `taken ${id}`, id, about, state: 'taken', group: 'team', why, by: { id: '', name: by } }))
    const byId = new Map([...local, ...elsewhere].flatMap((one) => (one.id ? [[one.id, one]] : [])))
    return {
      local: [...[...local, ...elsewhere].map((one) => ({ ...one, how: one.id && one.group === 'team' ? chosen(one.id, everywhere, workspaces) : undefined, ...asInTeam(there.find(({ id }) => id === one.id)) })), ...taken],
      rest: [
        ...accounts.map((name): Rest => ({ name, about: 'claude.ai 上接的', why: '跟着你的 Claude 账号走，同事在自己的 Claude 账号里接' })),
        ...ofPlugins.map(({ name, plugin }): Rest => ({ name, about: '', why: `Orca 的插件“${plugin!.name}”带的，跟着插件走` })),
        ...odd.map(({ name, odd: why = '' }): Rest => ({ name, about: '', why }))
      ],
      team: there.filter(({ state }) => state === 'shared').map((one) => ({ ...one, line: lineOf(one.card), here: hereOf(byId.get(one.id)) })), ended: endedOf(there)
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
      return { ...one, ...(shared && ofShared(shared)), line: one.line, id: noted.id, hasOwn: Boolean(noted.aside), group: 'team', by: shared ? { id: shared.ownerId, name: shared.owner } : noted.by, state: shared ? stateOf(shared, everywhere) : 'stopped', where: whereWords(lines), lines }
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
    if (!found) throw new Error('没有找到这个 MCP，它可能刚刚被移走了')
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
    const told = version === undefined ? await versionHere(known.server) : { version, from: 'fixed' as const, about: '' }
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

  /**
   * Starts one of this person's own, or goes to its address: just as it is here, or, with `version`, as it is to be shared.
   * Orca keeps the keys of its own servers to itself, so such a one is checked by Orca.
   */
  async tryOwn(key: string, version?: string): Promise<Tried> {
    const { known, server } = version === undefined ? await this.#byKey(key).then((one) => ({ known: one, server: one.server })) : await this.#fixed(key, version)
    const tried: Tried = known.inOrca && known.files.length === 0 ? await this.#orca.check(known.inOrca.id) : await tryServer(server)
    const { text, isGood } = triedWords(tried)
    await this.#here.notes.change((notes) => { notes.tried = Object.fromEntries([[key, { at: Date.now(), text, isGood }], ...Object.entries(notes.tried).filter(([one]) => one !== key)].slice(0, MOST_TRIED)) })
    return tried
  }

  /** Asks where the package is from. */
  async newest(key: string): Promise<{ version: string; about: string } | null> {
    const { server } = await this.#byKey(key)
    return 'url' in server ? null : newestVersion(server)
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
    if (shared.kind !== 'mcp') throw new Error('这不是一个 MCP')
    const card = cardFrom(shared.card)
    if (markOfCard(card) !== shared.fingerprint || (fingerprint !== undefined && fingerprint !== shared.fingerprint)) throw new Error('你看的时候和现在不一样了，再看一眼')
    return { shared, card }
  }

  async #noted(id: string): Promise<InstalledServer | undefined> {
    return (await this.#allNoted(id))[0]
  }

  /** In every place that it was put into on this computer. */
  async #allNoted(id: string): Promise<InstalledServer[]> {
    return (await this.#here.notes.read()).servers.filter((one) => one.id === id && one.server === this.#shared.server)
  }

  /** What another version would change, on each computer against what is there now. `isSame`: nothing of what it does; `newKeys`: what has to be filled in, on one of them at least. */
  async changes(id: string): Promise<ServerChanges> {
    const { shared, card } = await this.#shown(id)
    const [having, there] = await Promise.all([this.#reach.having(id), this.#reach.everywhere()])
    if (having.length === 0) throw new Error('你的电脑上没有它，直接添加就行')
    const on = (await Promise.all(having.map(async (reached) => {
      const noted = there.find(({ place }) => place === reached.place)!.servers.filter((one) => one.id === id)
      const inFiles = await this.#reach.do(reached, 'compareServer', { id, card }, (computer) => computer.compareServer({ id, card }))
      const others = await Promise.all(noted.filter(({ way }) => way !== 'files').map((one) => this.#comparedInOrca(one, card)))
      return [...inFiles, ...others].map((one) => ({ ...one, computer: reached.name }))
    }))).flat()
    const from = Math.min(...there.flatMap(({ servers }) => servers.filter((one) => one.id === id).map(({ version }) => version)))
    const notes = await this.#shared.call('GET', `/${id}/notes?since=${from}`)
    return {
      from, line: lineOf(card), isSame: on.every(({ isSame }) => isSame) && from <= shared.version, newKeys: card.keys.filter(({ name }) => on.some(({ kept }) => !kept.includes(name))), isElsewhere: on.some((one) => one.isElsewhere),
      on: on.map(({ computer, before }) => ({ computer, before })), notes
    }
  }

  /** The same for one that is in Orca's list, or that this person pasted there: of that nobody knows what became of it. */
  async #comparedInOrca(noted: InstalledServer, card: Card): Promise<{ before: string; isSame: boolean; isElsewhere: boolean; kept: string[] }> {
    const now = await this.#inOrcaNow(noted)
    const isElsewhere = !mayKeepKeys(noted.start, card)
    if (!now) return { before: '', isSame: noted.way === 'paste' && noted.start === startOf(card), isElsewhere, kept: [] }
    return { before: lineOf(cardOf(now.server).card), isSame: now.isOurs && noted.start === startOf(card), isElsewhere, kept: now.isOurs ? this.#keptInOrca(noted, card) : [] }
  }

  /** `isOurs`: it is what was put there from the team, and nobody made another one of it since. null: it is not there any more. */
  async #inOrcaNow({ inOrca, inOrcaIs }: InstalledServer): Promise<{ server: McpServer; isOurs: boolean } | null> {
    if (inOrca === undefined) return null
    const listed = await this.#orca.list()
    if (listed === null) throw new Error('现在问不到 Orca 的 MCP 列表，过一会儿再试')
    if (!listed.some(({ id }) => id === inOrca)) return null
    const server = await this.#orca.about(inOrca)
    return { server, isOurs: markOfServer(server) === inOrcaIs }
  }

  /** What Orca keeps for it that may go to another version: only for the same program or address, see `mayKeepKeys`. */
  #keptInOrca(noted: InstalledServer, card: Card): string[] {
    return mayKeepKeys(noted.start, card) ? card.keys.filter(({ name, where }) => (where === 'env' || where === 'header') && noted.keys.includes(name)).map(({ name }) => name) : []
  }

  /** Another version that does just the same: it is noted, on every computer that has it. Nothing is started. */
  async renote(id: string): Promise<void> {
    const { shared, card } = await this.#shown(id)
    const what = { id, version: shared.version, shared: shared.fingerprint, start: startOf(card) }
    await this.#reach.onEach(await this.#reach.having(id), async (reached) => {
      await this.#reach.do(reached, 'renoteServer', what, (computer) => computer.renoteServer(what))
      await this.#shared.tellInstalled(id, shared.version, 'installed', await this.#reach.nameOf(reached.place)).catch(() => {})
    })
    this.#shared.isOld()
  }

  /** Whether something of this name is there already where it is to go, and what can be done about it. */
  async nameFor(id: string, how: How): Promise<NameTaken | null> {
    const { shared } = await this.#shown(id)
    const targets = await this.#reach.targets(how).catch(() => [])
    const isHere = targets.some(({ reached }) => reached.place === 'local') && !await this.#noted(id)
    const known = isHere ? (await this.#find()).known.filter(({ project }) => !project || how.where !== 'everywhere') : []
    const same = known.filter(({ name }) => name === shared.name)
    const names = [shared.name, ...Array.from({ length: 8 }, (_, nth) => `${shared.name}-${nth + 2}`)]
    const others = await Promise.all(targets.filter(({ reached }) => reached.place !== 'local').map(async ({ reached, there }) => {
      const what = { id, names, how: there }
      return { name: reached.name, taken: await this.#reach.do(reached, 'namesTaken', what, (computer) => computer.namesTaken(what)).catch((): string[] => []) }
    }))
    const away = others.filter(({ taken }) => taken.includes(shared.name))
    if (same.length + away.length === 0) return null
    const inOrca = same.find((one) => one.inOrca)
    const goesIntoOrca = how.where === 'everywhere' && how.agents === 'all' && await this.#orca.list() !== null
    // Orca hands its own to all agents: beside that, another one of the same name in a file of some of them would not count.
    const why = away.length > 0 ? `${away.map(({ name }) => name).join('、')} 上也有一个同名的，在这里看不到它是什么` : inOrca && !goesIntoOrca ? '你那个在 Orca 的列表里，所有 AI、所有项目都在用，只给一部分装就换不了它' : ''
    const kept = inOrca?.server
    return { taken: shared.name, free: freeName(shared.name, new Set([...known.map(({ name }) => name), ...others.flatMap(({ taken }) => taken)])), mayReplace: why === '', why, lost: kept && goesIntoOrca ? Object.keys('url' in kept ? kept.headers : kept.env) : [] }
  }

  /**
   * On each computer that this person was shown, for the agents and the place that they were: `needed` says whether that
   * was as one that everybody is to have. What was filled in is asked for once, and is kept on each. To another computer it goes
   * over the team server, which cannot read it (host/mcp/sealed.mjs). `moves`: it goes from everywhere else where it was, and
   * only once it is wherever it is to be; until then it stays there, and in use.
   */
  async install(id: string, { fingerprint, values, how, needed, as, anyway = false, moves = false, replaces = false }: { fingerprint: string; values: Record<string, string>; how: How; needed: boolean; as?: string; anyway?: boolean; moves?: boolean; replaces?: boolean }): Promise<InstalledNow[]> {
    const { shared, card } = await this.#shown(id, fingerprint)
    requireSeen(shared.needed, needed)
    const targets = await this.#reach.targets(how)
    const name = as ?? (await this.#noted(id))?.name ?? shared.name
    const done = await this.#putOn(targets.map((one) => ({ ...one, name })), { shared, card, values, anyway, replaces, moves })
    if (moves) return this.#leaveTheRest(shared, new Set(targets.map(({ reached }) => reached.place)), done)
    if (done.some(({ put }) => put) && !needed) await this.#reach.keep(how)
    return done
  }

  /** On the move, from the computers that it is not to be on any more. @returns how it went on the others, with a word about these */
  async #leaveTheRest({ id, mineOn }: ServerThere, places: Set<string>, done: InstalledNow[]): Promise<InstalledNow[]> {
    const rest = (await this.#reach.having(id)).filter(({ place }) => !places.has(place))
    const names = rest.map(({ name }) => name).join('、')
    if (done.some(({ put }) => !put)) return rest.length === 0 ? done : withNote(done, `没有全装上，所以${names}上原来的没有动，照样能用`)
    const left = (await this.#takeAway(id, rest)).filter(({ text }) => text !== null).map(({ name, text }) => `${name}上原来的没能拿掉：${text}`)
    return withNote(done, [...left, await this.#reach.notReached(mineOn)].filter(Boolean).join('。'))
  }

  /** The new version in the place of each older one, wherever that is. What was filled in there stays there, as long as it goes to the same program or address. */
  async update(id: string, { fingerprint, values, anyway = false }: { fingerprint: string; values: Record<string, string>; anyway?: boolean }): Promise<InstalledNow[]> {
    const { shared, card } = await this.#shown(id, fingerprint)
    const [having, there] = await Promise.all([this.#reach.having(id), this.#reach.everywhere()])
    const targets = having.flatMap((reached) => there.find(({ place }) => place === reached.place)!.servers.filter((one) => one.id === id && one.fingerprint !== shared.fingerprint).map(({ how, name }) => ({ reached, there: how, name })))
    const left = await this.#reach.notReached(shared.mineOn, true)
    if (targets.length === 0 && left) throw new Error(left)
    return withNote(await this.#putOn(targets, { shared, card, values, anyway }), left)
  }

  async #putOn(targets: { reached: Target; there: HowThere; name: string }[], { shared, card, values, anyway, replaces = false, moves = false }: { shared: ServerThere; card: Card; values: Record<string, string>; anyway: boolean; replaces?: boolean; moves?: boolean }): Promise<InstalledNow[]> {
    const { id } = shared
    const typed = Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim() !== ''))
    const from = { id, server: this.#shared.server, name: shared.name, by: { id: shared.ownerId, name: shared.owner }, version: shared.version, shared: shared.fingerprint }
    const done = await Promise.all(targets.map(async ({ reached, there, name }): Promise<InstalledNow> => {
      const about = { place: reached.place, computer: reached.name, name }
      try {
        const isHere = reached.place === 'local'
        const now = isHere && there.agents === 'all' && there.where === 'everywhere' && await this.#orca.list()
          ? await this.#intoOrca({ from, card, name, how: there, typed, anyway, replaces, moves })
          // What is in the way on another computer, this person has not seen.
          : await this.#intoFiles({ from, card, name, how: there, typed, anyway, replaces: replaces && isHere, moves }, isHere ? null : reached)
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
  async #intoOrca({ from, card, name, how, typed, anyway, replaces, moves }: Putting): Promise<Pick<InstalledNow, 'put' | 'tried'>> {
    const all = await this.#allNoted(from.id)
    const noted = all.find(({ way }) => way === 'orca')
    const now = noted ? await this.#inOrcaNow(noted) : null
    if (now && !now.isOurs) throw new Error(`Orca 列表里的 ${noted!.name} 和当初加的不一样了，没有动它。要换新版，先到 Orca 的“设置 → MCP 服务器”里移除它`)
    const kept = now ? this.#keptInOrca(noted!, card) : []
    const missing = lacking(card, typed).filter((one) => !kept.includes(one))
    if (missing.length > 0) throw new Error(`还没有填 ${missing.join('、')}`)
    const server = filledIn(card, typed)
    // Orca starts it on this computer as well, so that the same holds for what is written down there.
    const tried: Tried | null = isUnfitHere(server) ? { kind: 'unfit' } : missing.length === 0 && kept.length === 0 ? await tryServer(server) : null
    if (!mayBePut(tried, anyway)) return { put: null, tried }
    const inOrca = await this.#here.whole.change(async (notes) => {
      // What this person has of that name themselves goes out of the files of their agents, and in Orca's list the new one takes its place.
      const takesPlace = replaces && all.length === 0
      const own = takesPlace ? (await this.#orca.list())?.find((one) => one.name === name && !one.plugin) : undefined
      const ownServer = own && await this.#orca.about(own.id)
      const aside = takesPlace ? await this.#here.putServerAside(name, how, ownServer) : ''
      const before = now ? { id: noted!.inOrca!, is: noted!.inOrcaIs! } : own ? { id: own.id, is: markOfServer(ownServer!) } : null
      const about = { skill: from, card, name, how, way: 'orca' as const, aside, moves }
      // Orca will hand it to all of them: in their own files it would be there twice. Should Orca not take it, it is there again.
      await this.#here.leaveFiles(notes, { id: from.id, how, moves })
      await this.#here.whole.note({ do: IN_ORCA, before, name, is: markOfServer(withoutValues(server)), about } satisfies InOrcaStep)
      if (before) await this.#orca.replace(before.id, server)
      const id = before ? before.id : await this.#orca.add(name, server)
      this.#here.noteServerIn(notes, { ...about, inOrca: id, inOrcaIs: markOfServer(await this.#orca.about(id)) })
      return id
    })
    const inAccounts = replaces ? await this.#here.inAccounts(name) : 0
    return { ...(inAccounts > 0 && { note: alsoInAccounts(name, inAccounts) }), put: { way: 'orca' }, tried: tried ?? await this.#orca.check(inOrca).catch((error: Error): Tried => ({ kind: 'odd', said: error.message })) }
  }

  /**
   * Orca forgets the keys of what another one took the place of, so that this cannot be taken back. Where the new one is in
   * its list, whatever ended before that was noted, it is noted now; where it is not, there is nothing to take back there.
   */
  async #finishInOrca({ before, name, is, about }: InOrcaStep, notes: Notes): Promise<boolean> {
    const listed = await this.#orca.list()
    if (listed === null) throw new Error(`上次加 MCP ${name} 没有做完，现在问不到 Orca 的 MCP 列表，不知道加上没有。过一会儿再试`)
    const there = listed.find((one) => (before ? one.id === before.id : one.name === name && !one.plugin))
    if (!there) return false
    const now = markOfServer(await this.#orca.about(there.id))
    if (before ? now === before.is : now !== is) return false
    this.#here.noteServerIn(notes, { ...about, inOrca: there.id, inOrcaIs: now })
    return true
  }

  /** This person's own that one of the team took the place of is there again, and that one goes. */
  async putBack(id: string): Promise<{ lost: { line: string; keys: string[] } | null; left: string[] }> {
    if ((await this.#shared.find(id).catch(() => null))?.needed) throw new Error('这是团队定的，人人都要有。想改它，提给管理员')
    const noted = await this.#noted(id)
    if (!noted?.aside) throw new Error('没有存下来的那一份')
    const was = await this.#here.asideInOrca(noted.aside)
    const keys = was ? Object.keys('url' in was ? was.headers : was.env) : []
    // First what is in Orca's list. Should this end before the rest is done, it still says that there is one to put back, and it can be done once more.
    const now = await this.#inOrcaNow(noted)
    if (now?.isOurs && was && keys.length === 0) await this.#orca.replace(noted.inOrca!, was)
    else await this.outOfOrca(noted)
    const { left } = await this.#here.putServerBack({ id, aside: noted.aside })
    await this.#shared.tellInstalled(id, noted.version, 'removed', await this.#reach.nameOf('local')).catch(() => {})
    this.#shared.isOld()
    return { lost: was && keys.length > 0 ? { line: lineOf(cardOf(was).card), keys } : null, left: left.map((kind) => agentOf(kind).name) }
  }

  /** Into the files of the agents that were chosen; if there is none to write to, it is said what to paste. */
  async #intoFiles({ from, card, name, how, typed, anyway, replaces, moves }: Putting, reached: Target | null): Promise<Pick<InstalledNow, 'put' | 'tried' | 'note'>> {
    const what = { skill: from, card, name, how, anyway, replaces, moves }
    const inOrca = reached || (!moves && how.where !== 'everywhere') ? [] : (await this.#allNoted(from.id)).filter(({ way }) => way !== 'files')
    const values = reached ? { sealed: await this.#sealed(reached, typed) } : { values: typed }
    const { written, skipped, tried, copies = [], inAccounts = 0 } = await this.#reach.do(reached ?? HERE, 'installServer', { ...what, ...values }, (computer) => computer.installServer({ ...what, ...values }))
    if (!mayBePut(tried, anyway)) return { put: null, tried }
    if (written.length > 0) {
      const others = []
      for (const one of inOrca) {
        if (one.way === 'paste') others.push({ agent: 'Orca', why: '原来那一条是你自己粘贴的，请到 Orca 的“设置 → MCP 服务器”里移除它' })
        else if (!await this.#leaveOrca(one)) others.push({ agent: 'Orca', why: '原来那一条被改过，没有动它' })
      }
      const note = [copies.length > 0 && copiesLeft(copies), inAccounts > 0 && alsoInAccounts(name, inAccounts)].filter(Boolean).join('。')
      return { put: { way: 'files', agents: written.map((kind) => agentOf(kind).name), skipped: [...skipped.map(({ agent, why }) => ({ agent: agentOf(agent).name, why })), ...others] }, tried, ...(note && { note }) }
    }
    if (skipped.length > 0) throw new Error(`没有写进去。${skipped.map(({ agent, why }) => `${agentOf(agent).name}：${why}`).join('；')}`)
    if (moves) throw new Error('那里没有能写进去的 AI 配置，原来的没有动')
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
    if (!mayBePut(tried, true)) return { words: [], tried }
    return { words: ['claude', '--mcp-config', await this.#here.serverForOnce(shared.name, card, values)], tried }
  }

  /** From Orca's list on this computer. @returns false: somebody has made another one of it since, and it stays */
  async outOfOrca(noted: InstalledServer): Promise<boolean> {
    const now = await this.#inOrcaNow(noted)
    if (now?.isOurs) await this.#orca.remove(noted.inOrca!)
    return now === null || now.isOurs
  }

  /** It is in the files of the agents that it was meant for by now. */
  async #leaveOrca(noted: InstalledServer): Promise<boolean> {
    const isGone = await this.outOfOrca(noted)
    await this.#here.notes.change((notes) => { notes.servers = notes.servers.filter(({ key, way }) => key !== noted.key || way !== 'orca') })
    return isGone
  }

  async remove(id: string): Promise<OnComputer[]> {
    const shared = await this.#shared.find(id).catch(() => null)
    if (shared?.needed) throw new Error('这是团队定的，人人都要有。想改它，提给管理员')
    const left = await this.#reach.notReached(shared?.mineOn)
    const done = await this.#takeAway(id, await this.#reach.having(id))
    if (done.length === 0 && left) throw new Error(left)
    return left ? done.map((one, nth) => (nth === 0 ? { ...one, note: [one.note, left].filter(Boolean).join('。') } : one)) : done
  }

  async #takeAway(id: string, from: Target[]): Promise<OnComputer[]> {
    const there = await this.#reach.everywhere()
    const notes = new Map<string, string>()
    const keys = new Map<string, KeysGone>()
    const done = await this.#reach.onEach(from, async (reached) => {
      const [first] = there.find(({ place }) => place === reached.place)?.servers.filter((one) => one.id === id) ?? []
      // A program of before does not say what became of the copies.
      const { others, copies = null, elsewhere = [] } = await this.#reach.do(reached, 'takeAwayServer', { id }, async (computer): Promise<{ others: string[]; copies?: string[]; elsewhere?: string[] }> => {
        const inOrca = []
        for (const one of (await computer.notes.read()).servers.filter((each) => each.id === id)) if (!await this.outOfOrca(one)) inOrca.push('Orca')
        const taken = await computer.takeAwayServer({ id })
        return { ...taken, others: [...inOrca, ...taken.others] }
      })
      // Where something else has its name by now, nobody can say that no key is left there.
      if (first && (others.length === 0 || copies === null || copies.length > 0)) keys.set(reached.place, { from: first.way === 'orca' ? 'orca' : 'files', left: copies, elsewhere })
      if (others.length > 0) notes.set(reached.place, `${reached.place === 'local' ? '' : `${reached.name} 上，`}${stillThere(others)}`)
      await this.#shared.tellInstalled(id, first?.version ?? 1, 'removed', await this.#reach.nameOf(reached.place)).catch(() => {})
    })
    this.#shared.isOld()
    return done.map((one) => ({ ...one, ...(notes.has(one.place) && { note: notes.get(one.place) }), ...(one.text === null && keys.has(one.place) && { keys: keys.get(one.place) }) }))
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
    throw new Error(`MCP ${shared.name} 还没添加，它${shared.kind === 'mcp' && shared.card.type === 'command' ? '会在这台电脑上启动一个程序' : '要连到一个地址'}。先到“技能 → MCP → 团队”里看一眼、添加，再发`)
  }
}

type Command = Extract<McpServer, { command: string }>
/** A step of a whole change (host/skills/undo.mjs): a server goes into Orca's list, in the place of the one that is there as `before.id`, or as a new one. `is`: its mark there, where no key is told; `about`: what is noted of it once it is there. */
type InOrcaStep = { do: typeof IN_ORCA; before: { id: string; is: string } | null; name: string; is: string; about: Parameters<SkillsComputer['noteServer']>[0] }
const IN_ORCA = 'in-orca'
const withoutValues = (server: McpServer): McpServer => {
  const names = (all: Record<string, string>) => Object.fromEntries(Object.keys(all).map((name) => [name, '']))
  return 'url' in server ? { url: server.url, headers: names(server.headers) } : { command: server.command, args: server.args, env: names(server.env) }
}
type Target = Awaited<ReturnType<Reach['targets']>>[number]['reached']
const HERE: Target = { place: 'local', name: '这台电脑', hostId: null, isReady: true }
type Putting = { from: Parameters<SkillsComputer['installServer']>[0]['skill']; card: Card; name: string; how: HowThere; typed: Record<string, string>; anyway: boolean; replaces: boolean; moves: boolean }
const withNote = ([first, ...others]: InstalledNow[], note: string): InstalledNow[] => (first && note ? [{ ...first, note: [first.note, note].filter(Boolean).join('。') }, ...others] : [first, ...others].filter(Boolean))
const none = (name: string): LocalServer => ({ key: name, name, about: '', state: 'none', group: 'can', type: 'address', line: '', keys: [], agents: [], inOrca: false, hasOwn: false, login: false, tools: null, tokens: null, where: '', lines: [] })
const ofShared = ({ about, card }: ServerThere) => ({ about, type: card.type, line: lineOf(card), keys: card.keys.map(({ name }) => name), tools: card.tools, tokens: card.tokens, login: card.login })
/** `mine`: this person has it as their own, and not from the team. */
const hereOf = (local: LocalServer | undefined): TeamServer['here'] => (!local ? 'no' : local.group !== 'team' ? 'mine' : local.state === 'update' ? 'update' : 'installed')
/** What somebody put into the place of one from the team is theirs, and is told of. */
export const stillThere = (agents: string[]): string => `${agents.map((kind) => (kind === 'Orca' ? 'Orca 的列表' : `${agentOf(kind).name} 的配置`)).join('、')}里，那个名字下面的已经不是当初装的了，没有动。请自己看一眼`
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
