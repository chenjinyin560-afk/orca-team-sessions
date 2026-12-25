/** 技能 at the worker: the skills and MCP servers on this computer, those that the team shares, and what goes from the one side to the other. What this describes, worker/pages.ts says. */
import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { quoted } from '../../host/connect-command.mjs'
import { SkillsComputer } from '../../host/skills/computer.mjs'
import type { Along, Goes, Handing } from '../hand-to-session'
import { askRuntime } from '../orca-runtime'
import { folderOf, placeOf, projectOf } from '../places'
import { changing, reading } from '../worker/answers'
import { done, type Parts } from '../worker/parts'
import type { Telling, WorkerPage } from '../worker/pages'
import { SkillsKeeper } from './keeper'
import { OrcaServers } from './orca-servers'
import { Needed } from './needed'
import type { Kind } from './protocol'
import { Reach } from './reach'
import { ServersHere } from './servers-here'
import { SEND_LIMIT, SharedSkills, type There } from './shared'
import { SkillsHere, type Project } from './skills-here'

/** Whatever has a name of its own here alone goes along under the first; what is for one session alone, under the second and what the team server calls it, with the fingerprint of what this person looked at behind that. Anything else is what the server calls it alone. */
const [HERE, ONCE] = ['local:', 'once:']

let keeper: SkillsKeeper | null = null
let marks: ((kind: Kind, id: string) => Promise<string>) | null = null

/**
 * For the parts that put a skill or an MCP server along with some words: what stands behind its name there. '': it is on
 * this computer. 会装上: it is put there when the words are sent. 要先安装: it has to be looked at first, so nothing is sent before that.
 */
export const markFor = (kind: Kind, id: string): Promise<string> => marks?.(kind, id) ?? Promise.resolve('')

/** Of each project of Orca's on this computer the folder that is no worktree, or the first one there is: the others have the same files. */
async function projectsHere(orca: OrcaWorkerApi): Promise<Project[]> {
  const { workspaces } = await orca.host.call('workspace.list')
  const folders = new Map<string, Project>()
  for (const one of workspaces.filter((each) => placeOf(each) === 'local')) {
    const [name, folder] = [projectOf(one), folderOf(one)]
    const isMain = await stat(path.join(folder, '.git')).then((info) => info.isDirectory(), () => false)
    if (isMain || !folders.has(name)) folders.set(name, { name, folder })
  }
  return [...folders.values()].filter(({ folder }) => folder !== homedir())
}

/** Shows where something lies, in the system's own window for files. A file is only pointed at and never opened: to open a script can be to run it. */
function showFolder(folder: string, file?: string): Promise<void> {
  const at = file ? path.join(folder, file) : folder
  const [program, words] = process.platform === 'win32' ? ['explorer.exe', file ? [`/select,${at}`] : [at]] : process.platform === 'darwin' ? ['open', file ? ['-R', at] : [at]] : ['xdg-open', [file ? path.dirname(at) : at]]
  return new Promise((resolve, reject) => {
    // Explorer ends with 1 also when all went well.
    execFile(program, words, { windowsHide: true }, (error) => (error && process.platform !== 'win32' ? reject(new Error(`没能打开文件夹。它在 ${at}`)) : resolve()))
  })
}

function answer(parts: Parts & Telling): void {
  const { orca, team } = parts
  const shared = new SharedSkills(team)
  const here = new SkillsComputer({ folder: path.join(homedir(), '.orca-team-sessions'), log: (line) => orca.log(line), fetch: (id, version) => shared.call('GET', `/${id}/files?version=${version}`, undefined, SEND_LIMIT) })
  const { notes } = here
  const reach = new Reach(orca, team, here, askRuntime)
  const projects = () => projectsHere(orca)
  const skills = new SkillsHere(shared, here, reach, projects)
  const inOrca = new OrcaServers(askRuntime)
  const servers = new ServersHere(shared, here, inOrca, reach, projects)
  // What was begun when Orca ended is not left half done. Now, as by now it is known how each part of it is taken back.
  void here.whole.recover().catch((error: Error) => orca.log(`技能：上次没装完的没能还原：${error.message}`))
  const needed = new Needed({ shared, here, reach, skills, servers, log: (line) => orca.log(line) })
  keeper = new SkillsKeeper({ orca, team, shared, here, reach, skills, servers, needed, tell: () => parts.tell() })
  /** What this person did is on screen at once, and not only when the server tells of it. */
  const changes = <I, O>(work: (input: I) => Promise<O>) => changing(async (input: I) => {
    const result = await work(input)
    parts.tell()
    return result
  })

  const waiting = async (kind: Kind) => {
    const { isAdmin, admins, waiting: all, own } = await shared.read()
    return { isAdmin, admins, waiting: all.filter((one) => one.kind === kind), own: own.filter((one) => one.kind === kind) }
  }
  /** What only the server decides about, for whoever may: this one only hands it on. */
  const decided = <T>(work: Promise<T>): Promise<T> => work.finally(() => shared.isOld())

  orca.panels.handle('skills.list', reading(async () => {
    keeper?.isInSight()
    const [lists, waits, { news }] = await Promise.all([skills.list(), waiting('skill'), notes.read()])
    return { ...lists, ...waits, wanted: needed.wanted, news }
  }))
  orca.panels.handle('skills.servers', reading(async () => {
    keeper?.isInSight()
    const [lists, waits] = await Promise.all([servers.list(), waiting('mcp')])
    return { ...lists, ...waits }
  }))
  orca.panels.handle('skills.files', reading((of) => ('key' in of ? skills.files(of.key) : skills.sharedFiles(of.id))))
  orca.panels.handle('skills.more', reading((of) => skills.more(of)))
  orca.panels.handle('skills.check', reading(({ keys }) => skills.check(keys)))
  orca.panels.handle('skills.share', changes(({ key, ...how }) => skills.share(key, how)))
  orca.panels.handle('skills.stop', changes(({ ids, ...how }) => shared.stop(ids, how)))
  orca.panels.handle('skills.again', changes(({ ids }) => shared.again(ids)))
  orca.panels.handle('skills.taken', reading(({ ids }) => shared.taken(ids)))

  orca.panels.handle('skills.choices', reading(async () => reach.choices(await inOrca.list() !== null)))
  orca.panels.handle('skills.isInGit', reading(async ({ workspaceId }) => {
    const [{ reached, there }] = await reach.targets({ agents: 'all', where: { workspaceId, git: 'mine' }, computers: [] })
    return there.where !== 'everywhere' && reach.isInGit(there.where.folder, reached)
  }))
  orca.panels.handle('skills.look', reading(({ id, how, as }) => skills.look(id, how, as)))
  orca.panels.handle('skills.install', changes(async ({ id, ...what }) => {
    const installed = await skills.install(id, what)
    if (!what.needed) await reach.keep(what.how) // that was not this person's choice
    return installed
  }))
  orca.panels.handle('skills.update', changes(({ id, fingerprint, replaces = false }) => skills.update(id, fingerprint, replaces)))
  orca.panels.handle('skills.rearrange', changes(({ id, how }) => skills.rearrange(id, how)))
  orca.panels.handle('skills.leave', changes(({ id, version }) => done(skills.leave(id, version))))
  orca.panels.handle('skills.remove', changes(({ id }) => skills.remove(id)))
  orca.panels.handle('skills.putBack', changes(({ name, computers = ['local'] }) => skills.putBack(name, computers)))
  orca.panels.handle('skills.known', changes(({ id }) => done(notes.change((all) => {
    all.taken = all.taken.filter((one) => one.id !== id)
    all.news = all.news.filter((one) => one.id !== id)
  }))))
  orca.panels.handle('skills.showFolder', reading(async ({ key, file }) => {
    const found = await skills.byKey(key).catch(() => null)
    const at = found?.folder ?? await servers.fileOf(key)
    return done(found ? showFolder(at, file) : showFolder(path.dirname(at), path.basename(at)))
  }))
  orca.panels.handle('skills.trouble', changing(({ id, words }) => done(shared.call('POST', `/${id}/troubles`, { words }))))
  orca.panels.handle('skills.troubleDone', changes(({ id }) => {
    shared.isOld()
    return done(shared.call('POST', `/troubles/${id}/done`))
  }))
  orca.panels.handle('skills.suggestion', reading(({ id }) => skills.suggestion(id)))
  orca.panels.handle('skills.decide', changes(async ({ id, ...what }) => decided(shared.call('POST', `/suggestions/${id}/${what.publish ? 'publish' : 'return'}`, what, SEND_LIMIT))))
  orca.panels.handle('skills.takeBackSuggestion', changes(({ id }) => done(decided(shared.call('DELETE', `/suggestions/${id}`)))))
  orca.panels.handle('skills.versions', reading(({ id }) => shared.call('GET', `/${id}/versions`)))
  orca.panels.handle('skills.versionChanges', reading(({ id, version }) => skills.versionChanges(id, version)))
  orca.panels.handle('skills.goBack', changes(({ id, version }) => decided(shared.call('POST', `/${id}/back`, { version }))))
  orca.panels.handle('skills.setNeeded', changes(({ id, needed: isNeeded }) => done(decided(shared.call('POST', `/${id}/needed`, { needed: isNeeded })))))
  orca.panels.handle('skills.agree', changes(async () => {
    await needed.agree()
    await keeper?.settle()
    return needed.wanted
  }))

  orca.panels.handle('skills.card', reading(({ key, version, address }) => servers.card(key, version, address)))
  orca.panels.handle('skills.tryOwn', changes(({ key, version }) => servers.tryOwn(key, version)))
  orca.panels.handle('skills.newest', changing(({ key }) => servers.newest(key)))
  orca.panels.handle('skills.shareServer', changes((what) => servers.share(what)))
  orca.panels.handle('skills.serverName', reading(({ id, how }) => servers.nameFor(id, how)))
  orca.panels.handle('skills.installServer', changes(async ({ id, ...what }) => {
    if (what.how.where !== 'once') return servers.install(id, what)
    const { words, tried } = await servers.forOnce(id, what.fingerprint, what.values)
    if (words.length === 0) return [{ place: 'local', computer: '这台电脑', put: null, tried, name: '' }]
    // Of the workspaces on this computer, the one in front: a session begins there that has the server, and no other has.
    const { workspaces } = await reach.choices(false)
    const workspace = workspaces.find(({ place }) => place === 'local')
    if (!workspace) throw new Error('Orca 里没有这台电脑上的工作区，先打开一个')
    const { terminalId } = await orca.host.call('terminal.create', { workspaceId: workspace.id, title: '带着 MCP 的 Claude', command: words.map((word) => (process.platform === 'win32' && !/^[\w-]+$/.test(word) ? `"${word}"` : quoted(word))).join(' ') })
    await orca.host.call('terminal.focus', { terminalId })
    return [{ place: 'local', computer: '这台电脑', put: { way: 'once' as const }, tried, name: '' }]
  }))
  orca.panels.handle('skills.updateServer', changes(({ id, ...what }) => servers.update(id, what)))
  orca.panels.handle('skills.serverChanges', reading(({ id }) => servers.changes(id)))
  orca.panels.handle('skills.signIn', changing(async ({ key }) => ({ address: await servers.signIn(key) })))
  orca.panels.handle('skills.removeServer', changes(({ id }) => servers.remove(id)))
  orca.panels.handle('skills.putBackServer', changes(({ id }) => servers.putBack(id)))

  // ----- going along with words into a session -----

  /** From the team, or as this person's own: the same as it is there. */
  const isHere = async ({ id, kind, name, fingerprint }: There): Promise<boolean> => {
    const { installed, servers: added } = await notes.read()
    return [...installed, ...added].some((one) => one.id === id) || (kind === 'skill' ? (await skills.named(name))?.fingerprint === fingerprint : (await servers.list()).team.some((one) => one.id === id && one.here !== 'no'))
  }
  /** @returns the name under which an agent knows it there; it is put here first where that needs nobody to look at it */
  const ready = async (kind: string, id: string, goes: Goes): Promise<string> => {
    if (id.startsWith(HERE)) return id.slice(HERE.length)
    if (kind === 'mcp') return servers.nameHere(id)
    const there = await shared.find(id)
    const hostId = goes.to === 'place' && 'hostId' in goes.place && goes.place.hostId !== team.hostId ? goes.place.hostId ?? null : null
    const known = (await reach.namesOf(id)).find((one) => one.hostId === hostId)
    return known?.name ?? (await isHere(there) ? there.name : skills.installByTheWay(id))
  }
  marks = async (kind, id) => {
    if (id.startsWith(HERE) || id.startsWith(ONCE)) return ''
    const there = await shared.find(id).catch(() => null)
    if (!there) return ''
    if (await isHere(there)) return ''
    return kind === 'mcp' || there.kind === 'mcp' || !there.isWords || await skills.named(there.name) ? '要先安装' : '会装上'
  }
  const prepare = (kind: Kind) => async ({ id }: Along, goes: Goes) => {
    if (id.startsWith(ONCE)) {
      if (goes.to === 'place' && 'hostId' in goes.place && goes.place.hostId && goes.place.hostId !== team.hostId) throw new Error('这个会话在另一台电脑上，看不到这台电脑里的文件。先把技能装到那台电脑，再发')
      const [which, fingerprint] = id.slice(ONCE.length).split(' ')
      const { name, folder } = await skills.putAside(which, fingerprint)
      return { text: `这一次照技能 ${name} 做：先读 ${path.join(folder, 'SKILL.md')}，它用到的别的文件也在那个文件夹里。`, files: [path.join(folder, 'SKILL.md')] }
    }
    const name = await ready(kind, id, goes)
    parts.tell()
    return { text: kind === 'mcp' ? `这次要用 MCP 服务器 ${name} 里的工具。` : `这次照技能 ${name} 做（在 Claude 里是 /${name}，在 Codex 里是 $${name}）。` }
  }
  parts.hands.prepares('skill', prepare('skill'))
  parts.hands.prepares('mcp', prepare('mcp'))
  orca.panels.handle('skills.mark', reading(({ kind, id }) => markFor(kind, id)))
  orca.panels.handle('skills.use', reading(async ({ kind, key, id, once }): Promise<Handing> => {
    const there = id === undefined ? null : await shared.find(id)
    const name = (there && ((await reach.namesOf(there.id))[0]?.name ?? there.name)) ?? (kind === 'mcp' ? (await servers.list()).local.find((one) => one.key === key)?.name : (await skills.byKey(key ?? '')).name) ?? ''
    const goes = id === undefined ? `${HERE}${name}` : once !== undefined ? `${ONCE}${id} ${once}` : id
    return {
      about: `${kind} ${name}`, title: `用 ${name}`, words: kind === 'mcp' ? `用 ${name} 查一下：` : once !== undefined ? `照附上的技能 ${name} 做。` : `/${name} `, into: 'last',
      along: [{ kind, id: goes, name: `${kind === 'mcp' ? 'MCP' : '技能'}：${name}`, mark: once !== undefined ? '只这一次' : await markFor(kind, goes) || undefined, stays: true }]
    }
  }))
}

export const skills: WorkerPage = {
  name: 'skills', answer,
  hear: (type) => {
    if (type === 'skills.changed') keeper?.changed()
  },
  stop: () => keeper?.stop()
}
