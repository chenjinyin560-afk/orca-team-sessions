/**
 * For tests of 知识 on a real team server with a real database: 安 is its administrator, 博 and 晨 are members. The program of the
 * agent is `fake-agent.mjs`, put where the server installs one, so that everything around it is as it is for real: how
 * it is started, what it is given, who watches it and what is left of it on this computer.
 */
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { entriesFor, lookUp } from '../../host/knowledge/look-up.mjs'
import { pass } from '../clock.mjs'
import { KINDS } from '../knowledge/agent/kinds.mjs'
import { until } from './team-server.mjs'

const run = promisify(execFile)
export const [SECOND, MINUTE, HOUR, DAY] = [1_000, 60_000, 3_600_000, 86_400_000]
export const KEY = 'sk-ant-api03-EXAMPLE0123456789abcdef'
export const OPENAI_KEY = 'sk-EXAMPLE0123456789abcdefghij'
const FAKE = fileURLToPath(new URL('fake-agent.mjs', import.meta.url))
const LIKE = new URL('../../test/real/like.mjs', import.meta.url).href
/** Does not end by itself, nor when it is asked to, and has a child of the same kind. */
const CHILD = `import { spawn } from 'node:child_process'
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {})
if (!process.argv[2]) spawn(process.execPath, [process.argv[1], 'child'], { stdio: 'ignore', windowsHide: true })
setInterval(() => {}, 1_000)
`

/**
 * Puts both agents into the server's own folder of programs.
 * @param {string} data the folder of the team server's data
 */
export function installAgents(data) {
  const agents = Object.fromEntries(KINDS.map((def) => {
    const folder = path.join(data, 'agents', 'programs', 'node_modules', ...def.package.split('/'))
    const at = (name) => path.join(folder, name)
    mkdirSync(folder, { recursive: true })
    cpSync(FAKE, at('cli.mjs'))
    writeFileSync(at('child.mjs'), CHILD)
    writeFileSync(at('package.json'), JSON.stringify({ name: def.package, version: def.version, type: 'module', bin: { [def.program]: 'cli.mjs' } }))
    const agent = {
      /** What it does from its next start on: see `fake-agent.mjs`. */
      play: (what = {}) => writeFileSync(at('play.json'), JSON.stringify({ version: def.version, like: LIKE, ...what })),
      /** How it was started each time, the first time first. */
      starts: () => (existsSync(at('starts.jsonl')) ? readFileSync(at('starts.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []),
      /** All that it has read of sessions. */
      read: () => (existsSync(at('read.txt')) ? readFileSync(at('read.txt'), 'utf8') : ''),
      /** A file that it was given besides the sessions, as the one that puts all together had it last. */
      given: (name) => readFileSync(at(`given-${name}`), 'utf8'),
      forget: () => { for (const name of readdirSync(folder)) if (/^(?:at-|go-|starts|read)/.test(name)) rmSync(at(name)) },
      reached: (name) => until(() => existsSync(at(`at-${name}`)), 60_000),
      go: (name) => writeFileSync(at(`go-${name}`), '')
    }
    agent.play()
    return [def.kind, agent]
  }))
  return agents
}

// ----- what goes on on this computer -----

/** Every process of this computer, with the whole line that it was started by. @returns {Promise<{ pid: number, parent: number, line: string }[]>} */
async function processes() {
  if (process.platform === 'win32') {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)" }'], { maxBuffer: 64 * 1024 * 1024, windowsHide: true })
    return parsed(stdout)
  }
  return parsed((await run('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'stat=', '-o', 'args='], { maxBuffer: 64 * 1024 * 1024 })).stdout.split('\n').filter((line) => !/^\s*\d+\s+\d+\s+Z/.test(line)).map((line) => line.replace(/^(\s*\d+\s+\d+)\s+\S+/, '$1')).join('\n'))
}
const parsed = (text) => text.split(/\r?\n/).flatMap((line) => {
  const [, pid, parent, words] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? []
  return pid && Number(pid) !== process.pid ? [{ pid: Number(pid), parent: Number(parent), line: words }] : []
})

/** Those that were started from a folder of this test: the agents, and what they have started. */
export const startedFrom = async (folder) => (await processes()).filter(({ line }) => line.includes(folder))
/** The small programs that watch the agents of a team server. */
export const guardsOf = async (serverPid) => (await processes()).filter(({ parent, line }) => parent === serverPid && /guard-(?:elsewhere\.mjs|windows\.ps1)/.test(line))
export const isThere = async (pid) => (await processes()).some((one) => one.pid === pid)

// ----- the team -----

/** What was said in a session: `人 …`, `AI …`, `命令 …`, `结果 …`, `报错 …`, a line each. */
export function itemsFrom(lines, { id = 'i', at = Date.now() - HOUR } = {}) {
  const items = []
  for (const [nth, line] of lines.entries()) {
    const [, who, words] = /^(\S+) ([\s\S]*)$/.exec(line)
    const block = who === '命令' ? { t: 'use', id: `t${nth}`, name: 'Bash', input: { command: words } } : who === '结果' || who === '报错' ? { t: 'result', id: `t${nth - 1}`, text: words, error: who === '报错' } : { t: 'text', text: words }
    items.push({ id: `${id}${nth}`, kind: who === 'AI' || who === '命令' ? 'assistant' : 'user', at: new Date(at + nth * SECOND).toISOString(), blocks: [block] })
  }
  return items
}

let nth = 0
/** Somebody shares a session, and says nothing more in there. @returns {Promise<{ id: string, sourceId: string }>} */
export async function shares(person, lines, { title = `会话 ${nth}`, visibility = 'team', items, remote = 'git.example.com/shop/web' } = {}) {
  person.hostId ??= (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const sourceId = `source-${++nth}`
  const access = { visibility, role: 'view', ...(visibility === 'people' && { grants: [{ userId: person.somebody, role: 'view' }] }) }
  const { id } = await person.call('POST', '/api/sessions', { hostId: person.hostId, sourceId, title, project: 'web', remote, branch: 'main', commit: 'abc', version: '1', shared: true, access })
  await person.call('PUT', `/api/sessions/${id}/items`, { items: items ?? itemsFrom(lines, { id: `${sourceId}-` }), currentFrom: 0 })
  return { id, sourceId }
}
/** Not with the team any more: only with 丹, who says nothing in these tests. */
export const stopsSharing = (person, id) => person.call('PATCH', `/api/sessions/${id}`, { visibility: 'people', role: 'view', grants: [{ userId: person.somebody, role: 'view' }] })

/**
 * @param {ReturnType<typeof import('./team-server.mjs').teamServer>} team
 * @param {{ connected?: boolean, agent?: 'claude' | 'codex' }} [how] `connected`: the server has an agent that works
 */
export async function teamWithKnowledge(team, { connected = true, agent = 'claude' } = {}) {
  const agents = installAgents(team.folder)
  const ann = await team.join('安', 'setup')
  const invited = async (name) => team.join(name, (await ann.call('POST', '/api/invites')).code)
  const [bob, cat, dan] = [await invited('博'), await invited('晨'), await invited('丹')]
  for (const person of [ann, bob, cat]) person.somebody = dan.user.id
  const ask = (person, method, where, body) => person.call(method, `/api/knowledge${where}`, body)
  const page = (person = ann) => ask(person, 'GET', '')
  // It begins only when a test says so.
  await ask(ann, 'PATCH', '/night', { isOn: false })

  const on = {
    agents, ann, bob, cat, ask, page, invited,
    /** 安 gives the server an agent, and it has been tried. @returns why it was not taken; '' when it was */
    async connect(kind = agent, secret = KEY) {
      const way = kind === 'claude' ? { way: 'key', secret } : { way: 'key', secret: secret === KEY ? OPENAI_KEY : secret }
      await ask(ann, 'POST', '/agent/connect', { kind, ...way })
      return on.settled()
    },
    /** What was begun with the agent on the server is over. */
    async settled() {
      const { failed } = await until(async () => {
        const setup = await ask(ann, 'GET', '/agent')
        return setup.busy ? null : setup
      }, 90_000)
      return failed
    },
    /** 安 has all of it gone through now. @returns the number of the run */
    start: async () => (await ask(ann, 'POST', '/night/start')).id,
    /** @returns the run once it is over, as everybody sees it */
    async over(id, limit = 90_000) {
      const run = await until(async () => {
        const { now, last } = (await page()).night
        return !now && last?.id === id ? last : null
      }, limit)
      // All that was laid out for it is cleared away a moment later, and then the server is free for the next.
      const work = path.join(team.folder, 'agents', 'work')
      await until(() => !existsSync(work) || readdirSync(work).length === 0)
      return run
    },
    async night() {
      return on.over(await on.start())
    },
    /** What an agent of theirs finds, as `team know find` does it: in the copy that their computer was given, and then by the numbers. */
    async finds(person, words) {
      const { entries } = await ask(person, 'GET', '/handed')
      return (await ask(person, 'POST', '/fetch', { ids: lookUp(entriesFor(entries, ''), words).map(({ id }) => id) })).found
    },
    /**
     * These hold, by the one road that there is: they are found in a night, and 安 publishes them. Half an hour goes by with that.
     * @param {object[]} all what differs in each from `WHOLE` @returns {Promise<number[]>} their numbers
     */
    async holds(...all) {
      const [error, found] = ['Error: port 5433 already in use', all.map((fields) => ({ ...WHOLE, ...fields }))]
      agents[agent].play({ put: [{ do: 'puts', result: { changes: found.map((fields) => proposes(error, fields)) } }] })
      await on.quietly(bob, [`报错 ${error}`])
      const run = await on.night()
      if (run.state !== 'done') throw new Error(`The night came to nothing: ${run.why}`)
      await publishes(on, await looksAt(on, (await page()).proposals.filter(({ runId }) => runId === run.id).map(({ id }) => id)))
      const { entries } = await page()
      return found.map(({ when }) => entries.find((entry) => entry.when === when).id)
    }
  }
  // What was shared a moment ago is said in still.
  on.quietly = async (...given) => {
    const shared = await shares(...given)
    pass(31 * MINUTE)
    return shared
  }
  if (connected) {
    const why = await on.connect()
    if (why) throw new Error(`The agent was not taken: ${why}`)
    agents[agent].forget()
  }
  return on
}
export const WHOLE = { when: '看到 port 5433 already in use', do: 'make db-stop，再跑一遍', good: '同一条命令不再报这个错', repository: '', kind: '坑和解法' }
/** What an agent would propose, from something that was said. */
export const proposes = (quote, more = {}) => ({ what: 'new', ...WHOLE, sure: 'high', why: '碰到两次，都是这样好的。', places: [{ at: '?', quote }], ...more })

/** For one test: the environment of the server has these, and then again what it had. @param {import('node:test').TestContext} t */
export function withEnvironment(t, given) {
  const before = Object.fromEntries(Object.keys(given).map((name) => [name, process.env[name]]))
  Object.assign(process.env, given)
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })
}

/** What somebody has before them when they press, as the page asks for it. @param {number[]} ids those that are ticked */
export async function looksAt(on, ids, person = on.ann) {
  const { proposals } = await on.page(person)
  const { seal } = await on.ask(person, 'POST', '/proposals/preview', { ids })
  return { seen: Object.fromEntries(proposals.filter(({ id }) => ids.includes(id)).map((one) => [one.id, one.seal])), skill: seal }
}
export const publishes = (on, looked, person = on.ann) => on.ask(person, 'POST', '/proposals/publish', looked)
/** 都不要, of all that is on the page now. */
export async function wantsNone(on, person = on.ann) {
  const { proposals, skill } = await on.page(person)
  return on.ask(person, 'POST', '/proposals/leave', { seen: Object.fromEntries(proposals.filter(({ runId }) => runId !== null).map(({ id, seal }) => [id, seal])), draft: skill.draft })
}

// ----- what is written down -----

/** In which tables of the database these words stand, whatever in them they stand in. @param {string} data the folder of the server's data */
export function standsIn(data, words) {
  const db = new DatabaseSync(path.join(data, 'team-sessions.db'), { readOnly: true })
  try {
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'`).all().map(({ name }) => name)
    return tables.filter((table) => {
      const columns = db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table).map(({ name }) => name)
      return columns.some((column) => db.prepare(`SELECT 1 FROM "${table}" WHERE instr(CAST("${column}" AS TEXT), ?) LIMIT 1`).get(words) !== undefined)
    })
  } finally {
    db.close()
  }
}
