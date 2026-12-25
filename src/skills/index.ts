/** 技能 at the worker: the skills and MCP servers on this computer, those that the team shares, and what goes from the one side to the other. What this describes, worker/pages.ts says. */
import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { quoted } from '../../host/connect-command.mjs'
import { wentWrong } from '../../host/reports/why.mjs'
import { SkillsComputer } from '../../host/skills/computer.mjs'
import type { Handing } from '../hand-to-session'
import { askRuntime } from '../orca-runtime'
import { folderOf, placeOf, projectOf } from '../places'
import { changing, reading } from '../worker/answers'
import { done, type Parts } from '../worker/parts'
import type { Telling, WorkerPage } from '../worker/pages'
import { SkillsKeeper } from './keeper'
import { OrcaServers } from './orca-servers'
import { OwnOfTeam } from './own-of-team'
import type { Kind } from './protocol'
import { Reach } from './reach'
import { ServersHere } from './servers-here'
import { SEND_LIMIT, SharedSkills } from './shared'
import { SkillsHere, type Project } from './skills-here'

let keeper: SkillsKeeper | null = null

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
  const here = new SkillsComputer({ folder: path.join(homedir(), '.orca-team-sessions'), log: orca.log, fetch: (id, version) => shared.call('GET', `/${id}/files?version=${version}`, undefined, SEND_LIMIT) })
  const reach = new Reach(orca, team, here, askRuntime)
  const projects = () => projectsHere(orca)
  const skills = new SkillsHere(shared, here, reach, projects)
  const inOrca = new OrcaServers(askRuntime)
  const servers = new ServersHere(shared, here, inOrca, reach, projects)
  // What was begun when Orca ended is not left half done. Now, as by now it is known how each part of it is taken back.
  void here.whole.recover().catch((error: Error) => wentWrong(orca.log, '技能：上次没装完的没能还原', error))
  const ofTeam = new OwnOfTeam({ shared, reach, skills, log: orca.log })
  keeper = new SkillsKeeper({ orca, team, shared, here, reach, skills, servers, ofTeam, tell: () => parts.tell() })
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
    const [lists, waits] = await Promise.all([skills.list(), waiting('skill')])
    return { ...lists, ...waits }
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
  orca.panels.handle('skills.stop', changes(({ ids, why }) => shared.stop(ids, why)))
  orca.panels.handle('skills.again', changes(({ ids }) => shared.again(ids)))

  orca.panels.handle('skills.choices', reading(async () => reach.choices(await inOrca.list() !== null)))
  orca.panels.handle('skills.isInGit', reading(async ({ workspaceId }) => {
    const [{ reached, there }] = await reach.targets({ agents: 'all', where: { workspaceId, git: 'mine' }, computers: [] })
    return there.where !== 'everywhere' && reach.isInGit(there.where.folder, reached)
  }))
  orca.panels.handle('skills.look', reading(({ id, how, as }) => skills.look(id, how, as)))
  orca.panels.handle('skills.install', changes(async ({ id, ...what }) => {
    const installed = await skills.install(id, what)
    await reach.keep(what.how)
    return installed
  }))
  orca.panels.handle('skills.update', changes(({ id, fingerprint, replaces = false }) => skills.update(id, fingerprint, replaces)))
  orca.panels.handle('skills.rearrange', changes(({ id, how }) => skills.rearrange(id, how)))
  orca.panels.handle('skills.remove', changes(({ id }) => skills.remove(id)))
  orca.panels.handle('skills.putBackOwn', changes(({ id }) => skills.putBackOwn(id)))
  orca.panels.handle('skills.putBack', changes(({ name, computers = ['local'] }) => skills.putBack(name, computers)))
  orca.panels.handle('skills.showFolder', reading(async ({ key, file }) => {
    const found = await skills.byKey(key).catch(() => null)
    const at = found?.folder ?? await servers.fileOf(key)
    return done(found ? showFolder(at, file) : showFolder(path.dirname(at), path.basename(at)))
  }))
  orca.panels.handle('skills.suggestion', reading(({ id }) => skills.suggestion(id)))
  orca.panels.handle('skills.decide', changes(async ({ id, ...what }) => decided(shared.call('POST', `/suggestions/${id}/${what.publish ? 'publish' : 'return'}`, what, SEND_LIMIT))))
  orca.panels.handle('skills.takeBackSuggestion', changes(({ id }) => done(decided(shared.call('DELETE', `/suggestions/${id}`)))))
  orca.panels.handle('skills.versions', reading(({ id }) => shared.call('GET', `/${id}/versions`)))
  orca.panels.handle('skills.versionChanges', reading(({ id, version }) => skills.versionChanges(id, version)))
  orca.panels.handle('skills.goBack', changes(({ id, version }) => decided(shared.call('POST', `/${id}/back`, { version }))))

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

  // ----- for one session alone -----

  // It is in the box with what they looked at then: another version since is not sent.
  parts.hands.prepares('skill', async ({ id }, goes) => {
    if (goes.to === 'place' && 'hostId' in goes.place && goes.place.hostId && goes.place.hostId !== team.hostId) throw new Error('这个会话在另一台电脑上，看不到这台电脑里的文件。先把技能装到那台电脑，再发')
    const [which, fingerprint] = id.split(' ')
    const { name, folder } = await skills.putAside(which, fingerprint)
    return { text: `这一次照技能 ${name} 做：先读 ${path.join(folder, 'SKILL.md')}，它用到的别的文件也在那个文件夹里。`, files: [path.join(folder, 'SKILL.md')] }
  })
  orca.panels.handle('skills.once', reading(async ({ id, fingerprint }): Promise<Handing> => {
    const { name } = await shared.find(id)
    return { about: `skill ${name}`, title: `用 ${name}`, words: `照附上的技能 ${name} 做。`, into: 'last', along: [{ kind: 'skill', id: `${id} ${fingerprint}`, name: `技能：${name}`, mark: '只这一次', stays: true }] }
  }))
}

export const skills: WorkerPage = {
  name: 'skills', answer,
  hear: (type) => {
    if (type === 'skills.changed') keeper?.changed()
  },
  back: () => keeper?.changed(),
  stop: () => keeper?.stop()
}
