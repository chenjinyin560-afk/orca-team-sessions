/**
 * For tests of 技能 and MCP from one end to the other: 小李's Orca with the real worker in it, a real team server with an
 * administrator who sits somewhere else, and other computers of 小李's on which the real program runs, one behind SSH and
 * one in WSL. Stand-ins are Orca itself, with the list of MCP servers that it keeps, and what those servers are started
 * with, which notes how it was started.
 */
import { execFile } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mockHost, type MockHost } from 'orca/testing'
import { DOORS } from '../../host/cli/place.mjs'
import { CONNECTED } from '../../host/connect-titles.mjs'
import { ServerLink } from '../../host/link.mjs'
import type { SkillsComputer } from '../../host/skills/computer.mjs'
import { createApp } from '../../server/app.mjs'
import { providedIn } from '../../server/skills/index.mjs'
import { sharedFrom } from '../../server/skills/rules.mjs'
import { SkillStore } from '../../server/skills/store.mjs'
import { Store } from '../../server/store.mjs'
import { fakePrograms } from '../../test/fake-mcp.mjs'
import { orcaWithList } from '../../test/fake-orca-list.mjs'
import * as main from '../worker'
import { mountPlain, type PlainWorker } from '../worker/testing'
import type { How, TeamServer, TeamSkill } from './protocol'

export const EVERYWHERE: How = { agents: 'all', where: 'everywhere', computers: ['local'] }
const TEAM = fileURLToPath(new URL('../../host/cli/team.mjs', import.meta.url))
const USUAL = '/usr/bin:/bin'

/** One computer: its home folder, and what an MCP server is started with there. */
export type Computer = { home: string; programs: ReturnType<typeof fakePrograms>; read(...names: string[]): string; has(...names: string[]): boolean }
type Notes = Awaited<ReturnType<SkillsComputer['notes']['read']>>

export type Play = {
  worker: PlainWorker
  host: MockHost
  server: string
  /** 安, who put up the team and decides what is in it. */
  boss: ServerLink
  /** 小李's id. */
  me: string
  here: Computer
  /** The folder of 小李's project, which is a workspace in Orca. */
  web: string
  orca: Awaited<ReturnType<typeof orcaWithList>>
  /** What was said in Orca's log. */
  logs(): string
  /** Somebody else in the team. */
  colleague(name: string): Promise<ServerLink>
  /** Into the team by the administrator, at once. @returns its id */
  publish(body: object): Promise<string>
  /** What the team provides itself is brought out, as 团队知识 is with each piece of knowledge. */
  provides(name: string, text: string): void
  /** The same from a server that does not look at what is in it, as those up to 0.2.0-beta.5. */
  providesUnseen(body: object): Promise<void>
  inTeam(name: string): Promise<TeamSkill & TeamServer>
  notes(): Notes
  /** Everything that lies on this computer for the plugin, on the team server, or in what Orca keeps for it. */
  everythingKept(): string
  /** Orca is closed and opened again. */
  restart(): Promise<void>
  /** Connects another computer of 小李's as they do it: by Orca's terminal there, or by way of Windows. */
  connect(place: 'ssh:box' | 'wsl:Ubuntu'): Promise<Computer>
  /** What an agent of 小李's gets that runs `team …` here. */
  team(...words: string[]): Promise<{ text: string; code: number }>
  until<T>(check: () => T | Promise<T>, limit?: number): Promise<NonNullable<T>>
  end(): Promise<void>
}

function computerIn(home: string): Computer {
  for (const folder of ['.claude', '.codex', '.cursor']) mkdirSync(path.join(home, folder), { recursive: true })
  writeFileSync(path.join(home, '.claude.json'), '{\n  "theme": "dark"\n}\n')
  return { home, programs: fakePrograms(path.join(home, 'fake')), read: (...names) => readFileSync(path.join(home, ...names), 'utf8'), has: (...names) => existsSync(path.join(home, ...names)) }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** One that waits for ever would keep the whole run from ending, and nobody would see which it was. */
export const within = (run: () => Promise<void>, limit = 60_000) => async (): Promise<void> => {
  let timer: NodeJS.Timeout | undefined
  try {
    await Promise.race([run(), new Promise<void>((_, reject) => { timer = setTimeout(() => reject(new Error(`did not end within ${limit / 1_000} s`)), limit) })])
  } finally {
    clearTimeout(timer)
  }
}

/** @param given `list`: what is in Orca's own list of MCP servers from before; null: this Orca has no such list */
export async function skillsPlay({ list = [] }: { list?: Parameters<typeof orcaWithList>[1] | null } = {}): Promise<Play> {
  const root = mkdtempSync(path.join(tmpdir(), 'skills-play-'))
  const here = computerIn(path.join(root, 'li'))
  const web = path.join(here.home, 'web')
  mkdirSync(web)
  const [box, inWsl] = ['box', 'wsl'].map((name) => path.join(root, name))
  const node = path.dirname(process.execPath)
  const before = Object.fromEntries(['HOME', 'USERPROFILE', 'PATH', 'ORCA_APP_RESOURCES_PATH', 'ORCA_USER_DATA_PATH', 'CLAUDE_CONFIG_DIR'].map((name) => [name, process.env[name]]))
  delete process.env.CLAUDE_CONFIG_DIR
  Object.assign(process.env, { HOME: here.home, USERPROFILE: here.home, PATH: `${here.programs.path}:${node}:${USUAL}`, ORCA_APP_RESOURCES_PATH: path.join(root, 'none'), ORCA_USER_DATA_PATH: path.join(root, 'orca') })
  const orca = await orcaWithList(path.join(root, 'orca'), list ?? [])
  orca.hasList = list !== null

  const store = new Store(path.join(root, 'team.db'))
  const app = createApp({ store, setupCode: 'setup', times: { ping: 300, pong: 1_500 } })
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const server = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  const join = async (name: string, code: string) => new ServerLink({ server, token: (await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name, code })).token })
  const boss = await join('安', 'setup')
  const invite = async () => (await boss.call('POST', '/api/invites', { self: false })).code as string

  let title = ''
  const logged: string[] = []
  const host = mockHost({
    results: {
      'secrets.protection': { status: 'unavailable' }, 'agents.list': { agents: [] }, 'terminal.focus': { focused: true }, 'terminal.close': { closed: true }, 'notifications.show': { shown: true },
      'workspace.list': {
        truncated: false, workspaces: [
          { id: 'here', kind: 'worktree', name: 'main', project: 'web', projectId: 'p', path: web, branch: 'main', hostId: 'local' },
          { id: 'there', kind: 'worktree', name: 'fix', project: 'api', projectId: 'q', path: path.join(box, 'api'), branch: 'fix', hostId: 'ssh:box' }
        ]
      }
    }
  })
  const inComputer = (home: string) => ({ HOME: home, PATH: `${path.join(home, 'fake', 'bin')}:${node}:${USUAL}` })
  // What Orca types into a terminal there runs here, with that computer's files.
  host.respond('terminal.create', ({ command }: { command: string }) => {
    title = ''
    execFile('sh', ['-c', command], { env: inComputer(box) }, (error, _, errors) => { title = error ? `failed: ${errors}` : CONNECTED })
    return { terminalId: 'connecting' }
  })
  host.respond('terminal.list', () => ({ terminals: [{ id: 'connecting', title }] }))
  // Windows starts something in a WSL: `wsl.exe -d Ubuntu -- sh -s`. In a session of its own, as there: a shell that asks for the terminal stops every program that shares it.
  const env = Object.entries(inComputer(inWsl)).map(([name, value]) => `${name}='${value}'`).join(' ')
  writeFileSync(path.join(here.programs.path, 'wsl.exe'), `#!/bin/sh\nshift 3\nexec setsid -w env -i ${env} "$@"\n`)
  chmodSync(path.join(here.programs.path, 'wsl.exe'), 0o755)

  const play: Play = {
    worker: await mountPlain(main, { host }), host, server, boss, me: '', here, web, orca,
    logs: () => [...logged, ...play.worker.logs].join('\n'),
    colleague: async (name) => join(name, await invite()),
    publish: async (body) => (await boss.call('PUT', '/api/skills', body)).id,
    provides: (name, text) => providedIn(store)!.bringOut({ key: name, name, title: name, files: [{ path: 'SKILL.md', text }] }, null),
    async providesUnseen(body) {
      const content = await sharedFrom(body as Record<string, unknown>)
      new SkillStore(store).publish(content, { byId: null, publisherId: null, key: content.name })
    },
    inTeam: (name) => play.until(async () => {
      const [{ team }, servers] = await Promise.all([play.worker.request('skills.list'), play.worker.request('skills.servers')])
      return [...team, ...servers.team].find((one) => one.name === name) as (TeamSkill & TeamServer) | undefined
    }),
    notes: () => {
      const file = path.join(here.home, '.orca-team-sessions', 'skills.json')
      return { installed: [], servers: [], ...(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) }
    },
    everythingKept() {
      const all = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && !/node_modules/.test(one.parentPath)).map((one) => readFileSync(path.join(one.parentPath, one.name), 'latin1')) : [])
      return [...['', '-wal'].flatMap((end) => (existsSync(path.join(root, `team.db${end}`)) ? [readFileSync(path.join(root, `team.db${end}`), 'latin1')] : [])), ...all(path.join(here.home, '.orca-team-sessions')), ...all(DOORS), JSON.stringify(host.data()), play.logs()].join('\n')
    },
    async restart() {
      await play.worker.deactivate()
      logged.push(...play.worker.logs)
      play.worker = await mountPlain(main, { host })
      await isOnline()
    },
    async connect(place) {
      const home = place === 'ssh:box' ? box : inWsl
      const there = computerIn(home)
      mkdirSync(path.join(home, 'api'), { recursive: true })
      await play.worker.finish('connect', { place })
      await play.until(async () => (await play.worker.request('skills.choices')).computers.find((one) => one.place === place)?.isReady, 15_000)
      return there
    },
    async team(...words) {
      // The command finds Orca by a note in this person's home folder; the one of these tests was put where they began.
      const doors = path.join(here.home, '.orca-team-sessions', 'cli')
      const mine = await play.until(() => (existsSync(DOORS) ? readdirSync(DOORS).filter((name) => name.endsWith(`-${process.pid}.json`)) : []).at(0))
      mkdirSync(doors, { recursive: true, mode: 0o700 })
      if (path.join(DOORS, mine) !== path.join(doors, mine)) cpSync(path.join(DOORS, mine), path.join(doors, mine))
      return new Promise((resolve) => {
        execFile(process.execPath, [TEAM, ...words], { cwd: web, env: { HOME: here.home, PATH: process.env.PATH, CLAUDE_CODE_SESSION_ID: '11111111-2222-4333-8444-555555555555' } }, (error, output, errors) => resolve({ text: output + errors, code: Number(error?.code ?? 0) }))
      })
    },
    async until(check, limit = 10_000) {
      for (const end = Date.now() + limit; Date.now() < end; await wait(50)) {
        const found = await check()
        if (found) return found as never
      }
      throw new Error(`Did not happen: ${check}\nIn the log: ${play.logs().slice(-1_500)}`)
    },
    async end() {
      await play.worker.deactivate()
      // Those on the computers that were connected here, also when a test failed half-way.
      const signalled = (signal: string) => new Promise<boolean>((resolve) => execFile('pkill', [signal, '-f', `${root}/.*/host/main\\.mjs`], (none) => resolve(!none)))
      for (let tries = 0; await signalled(tries < 40 ? '-TERM' : '-KILL'); tries++) await wait(50)
      orca.end()
      await app.stop()
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    }
  }
  const isOnline = () => play.until(async () => (await play.worker.request('team.status')).online)
  if (homedir() !== here.home) throw new Error('The tests would touch the files of whoever runs them')
  play.me = (await play.worker.request('team.join', { server, name: '小李', code: await invite() })).me!.id
  await isOnline()
  return play
}
