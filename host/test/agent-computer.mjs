/**
 * For tests with the files of any agent: a computer of 安's with a project in it, the program that runs there, a real team
 * server, and 博, who reads along. Orca's code asks once where the home folder is, when it is loaded, so there is one for
 * the whole file, and it is emptied after each test. To be called once, at the top of a test file.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, afterEach, beforeEach } from 'node:test'
import { teamServer, until } from '../../server/test/team-server.mjs'
import { ServerLink } from '../link.mjs'

export const TEAM = { visibility: 'team', role: 'view', grants: [] }
/** What stands in the project's `.env`. */
export const PASSWORD = 'hunter2hunter2xyz'
/** The computer looks every five seconds for sessions that changed. */
export const A_LOOK_AROUND = 6_500

/** The connection of a computer, and what went over it of sessions. */
class Link extends ServerLink {
  uploads = []

  async call(method, where, body, options) {
    if (/\/(items|state|share)$|^\/api\/sessions$/.test(where)) this.uploads.push({ method, where, body: JSON.stringify(body) })
    return super.call(method, where, body, options)
  }
}

export async function agentComputer() {
  const environment = { ...process.env }
  const home = mkdtempSync(path.join(tmpdir(), 'team-agent-computer-'))
  for (const name of Object.keys(process.env)) if (/^(?:XDG_|ORCA_|CLAUDE_|CODEX_|OPENCODE_|PI_)|_HOME$/.test(name)) delete process.env[name]
  process.env.HOME = home
  const { Host } = await import('../host.mjs')
  const team = teamServer()
  const it = { home, cwd: path.join(home, 'code', 'shop'), team, start, end, ask, share, read, items, seen, stored, ann: null, bob: null, link: null, host: null }
  let running = null

  after(() => {
    Object.assign(process.env, environment)
    rmSync(home, { recursive: true, force: true })
  })
  beforeEach(async () => {
    mkdirSync(it.cwd, { recursive: true })
    writeFileSync(path.join(it.cwd, '.env'), `DB_PASSWORD=${PASSWORD}\n`)
    execFileSync('git', ['init', '--quiet', '-b', 'main', it.cwd])
    execFileSync('git', ['-C', it.cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/shop.git'])
    it.ann = await team.join('安', 'setup')
    it.bob = await team.join('博', (await it.ann.call('POST', '/api/invites')).code)
    it.link = new Link(it.ann)
  })
  afterEach(async () => {
    await end()
    rmSync(home, { recursive: true, force: true })
    mkdirSync(home)
  })
  return it

  /** The program on 安's computer; once more: as after a restart. */
  async function start(more = {}) {
    await end()
    const stop = new AbortController()
    it.host = new Host({ link: it.link, statePath: path.join(home, '.orca-team-sessions', 'desktop.json'), place: 'local', log: () => {}, ...more })
    running = { stop, ended: it.host.run(stop.signal).catch(() => {}) }
    await until(async () => it.host.id && (await it.ann.call('GET', '/api/hosts')).some(({ online }) => online))
    return it.host
  }

  async function end() {
    running?.stop.abort()
    await running?.ended
    running = null
  }

  async function ask(method, params) {
    return (await it.ann.call('POST', `/api/hosts/${it.host.id}/call`, { method, params })).value
  }

  function share(sessionId, more) {
    return ask('share', { sessionId, access: TEAM, ...more })
  }

  function items(id) {
    return it.bob.call('GET', `/api/sessions/${id}/items?limit=1000`)
  }

  /** What 博 reads of what was said: `user: …`, `assistant: …`. */
  async function read(id) {
    return (await items(id)).flatMap(({ kind, blocks }) => blocks.filter(({ t }) => t === 'text').map(({ text }) => `${kind}: ${text}`))
  }

  async function seen(id) {
    return (await it.bob.call('GET', '/api/sessions')).find((session) => session.id === id)
  }

  /** All that the server has in its database, but for the words that it searches in, and for these tables. */
  function stored({ but = [] } = {}) {
    const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
    try {
      const tables = database.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'words%'`).all()
      return JSON.stringify(tables.filter(({ name }) => !but.includes(name)).map(({ name }) => database.prepare(`SELECT * FROM "${name}"`).all()))
    } finally {
      database.close()
    }
  }
}
