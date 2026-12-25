/**
 * One person with several computers, for tests: a team server on a database file, and on each computer the real program,
 * in a process and a home folder of its own, as behind SSH, in WSL, or beside an Orca of its own. Only Claude and Orca
 * are stand-ins. What is on the server, and in any log, can be looked through for words that are not to be there.
 */
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'

const run = promisify(execFile)
/** A program looks this long after at the latest for sessions that changed. */
export const A_LOOK_AROUND = 6_500
/** The repositories below this address are the ones that a team has all sessions of. */
export const TEAM_REPOSITORIES = 'git.example.com/team'

export async function until(check, limit = 10_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(100)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen within ${limit} ms: ${check}`)
}

const moduleAt = (name) => JSON.stringify(new URL(`../host/${name}.mjs`, import.meta.url).href)

/** @returns {Promise<any>} call `close` at the end, whatever happened */
export async function severalComputers() {
  const root = await mkdtemp(path.join(tmpdir(), 'several-computers-'))
  const data = path.join(root, 'server', 'team-sessions.db')
  await mkdir(path.dirname(data))
  const logged = []
  const app = createApp({ store: new Store(data), setupCode: 'setup', log: (line) => logged.push(String(line)) })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const server = `http://127.0.0.1:${app.server.address().port}`
  const guest = new ServerLink({ server })
  const computers = []

  async function join(name, code) {
    const { token } = await guest.call('POST', '/api/join', { name, code })
    const link = new ServerLink({ server, token })
    return Object.assign(link, { user: await link.call('GET', '/api/me') })
  }
  const ann = await join('安', 'setup')
  const lab = { server, ann, join, invite, again, computer, collects, onServer, foundIn, close }
  return lab

  /** Somebody else in the team. */
  async function invite(name) {
    return join(name, (await ann.call('POST', '/api/invites', { self: false })).code)
  }

  /** The same person, in the Orca on another computer. */
  async function again(who) {
    return join('', (await who.call('POST', '/api/invites', { self: true })).code)
  }

  /** From now on the team has all sessions in its repositories by itself, and everybody may read them. `keepDays`: how long, 0 for good. */
  function collects(keepDays = 0) {
    return ann.call('PUT', '/api/rules', { repositories: [TEAM_REPOSITORIES], visibility: 'team', keepDays })
  }

  /** What the sessions of this person that the server has are called in their files. */
  async function onServer(who = ann) {
    return (await who.call('GET', `/api/sessions?limit=200&ownerId=${who.user.id}`)).map(({ sourceId }) => sourceId).sort()
  }

  /**
   * Where any of these words stands that should not: in which table of the server's database, anywhere in its files, though
   * it be deleted since, or in the log of the server or of a computer. Words of plain letters: those of any other script are
   * written in more than one way.
   */
  async function foundIn(...words) {
    const isIn = (text) => words.some((word) => text.includes(word))
    const places = []
    const reading = new DatabaseSync(data, { readOnly: true })
    try {
      const tables = reading.prepare('SELECT name FROM sqlite_master WHERE type = \'table\'').all().map(({ name }) => name)
      for (const table of tables) {
        const rows = reading.prepare(`SELECT * FROM "${table}"`).all()
        if (isIn(JSON.stringify(rows, (_, value) => (value instanceof Uint8Array ? Buffer.from(value).toString('utf8') : value)))) places.push(`the table ${table}`)
      }
    } finally {
      reading.close()
    }
    for (const file of [data, `${data}-wal`]) if (isIn((await readFile(file).catch(() => Buffer.alloc(0))).toString('latin1'))) places.push(`the file ${path.basename(file)}`)
    if (isIn(logged.join('\n'))) places.push('the log of the server')
    for (const one of computers) if (isIn(await one.log())) places.push(`the log of ${one.name}`)
    return places
  }

  /**
   * A computer of this person's, with the program running on it. `place`: `local` for one with an Orca of its own, whose
   * login is in `orca`; `ssh:…` or `wsl:…` for one that the Orca elsewhere reaches. `home`: that of somebody who had the
   * same system account before.
   */
  async function computer(name, place, { who = ann, home = path.join(root, name) } = {}) {
    const folder = path.join(home, '.orca-team-sessions')
    const [log, state] = [path.join(root, `${computers.length}-${name}.log`), path.join(folder, place === 'local' ? 'desktop.json' : 'host.json')]
    for (const one of ['projects', 'sessions']) await mkdir(path.join(home, '.claude', one), { recursive: true })
    const orca = place === 'local' ? await again(who) : null
    const { token } = orca ?? await guest.call('POST', '/api/host-login', { code: (await who.call('POST', '/api/host-codes')).code, name, place })
    const script = `import { appendFileSync } from 'node:fs'; import { Host } from ${moduleAt('host')}; import { ServerLink } from ${moduleAt('link')}
      const log = (line) => appendFileSync(${JSON.stringify(log)}, line + '\\n'); const stop = new AbortController(); process.on('SIGTERM', () => stop.abort())
      await new Host({ link: new ServerLink(${JSON.stringify({ server, token })}), statePath: ${JSON.stringify(state)}, place: ${JSON.stringify(place)}, log }).run(stop.signal).catch((error) => stop.signal.aborted || log(error.stack)); process.exit()`
    let program = null
    const lines = new Map()
    const one = {
      name, place, home, orca, hostId: '', start, stop, folderFor, repository, fileOf, say, write, textOf, splitOff, splitInChat, ask,
      log: () => readFile(log, 'utf8').catch(() => '')
    }
    computers.push(one)
    await start()
    return one

    async function start() {
      program = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { PATH: process.env.PATH, HOME: home }, stdio: ['ignore', 'ignore', 'inherit'] })
      one.hostId = await until(async () => {
        const { hostId } = JSON.parse(await readFile(state, 'utf8').catch(() => '{}'))
        return (await who.call('GET', '/api/hosts')).find(({ id, online }) => id === hostId && online)?.id
      })
    }
    async function stop() {
      if (!program || program.exitCode !== null || program.signalCode !== null) return
      program.kill()
      await once(program, 'exit')
      await until(async () => !(await who.call('GET', '/api/hosts').catch(() => [])).some(({ id, online }) => id === one.hostId && online))
    }

    /** A folder of nobody's project. */
    async function folderFor(name) {
      await mkdir(path.join(home, name), { recursive: true })
      return path.join(home, name)
    }
    /** A clone of a repository that the team has all sessions of, once it collects. */
    async function repository(name) {
      const cwd = await folderFor(name)
      await run('git', ['init', '--quiet', '-b', 'main', cwd])
      await run('git', ['-C', cwd, 'remote', 'add', 'origin', `https://${TEAM_REPOSITORIES}/${name}.git`])
      return cwd
    }

    function fileOf(sessionId, cwd) {
      return path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)
    }
    /** Claude writes down that somebody said this in a session. `at`: when. */
    async function say(sessionId, cwd, words, { at = new Date() } = {}) {
      const record = { type: 'user', uuid: crypto.randomUUID(), parentUuid: lines.get(sessionId) ?? null, isSidechain: false, timestamp: at.toISOString(), cwd, sessionId, version: '2.1.354', message: { role: 'user', content: words } }
      lines.set(sessionId, record.uuid)
      await write(sessionId, cwd, `${JSON.stringify(record)}\n`)
    }
    async function write(sessionId, cwd, text) {
      const file = fileOf(sessionId, cwd)
      await mkdir(path.dirname(file), { recursive: true })
      await appendFile(file, text)
    }
    function textOf(sessionId, cwd) {
      return readFile(fileOf(sessionId, cwd), 'utf8')
    }
    /** The records of a session under another name, each with what `more` adds to it. */
    function recordsAs(text, sessionId, more = (_record) => ({})) {
      return text.split('\n').filter((line) => line && !line.includes('"derived-from"')).map((line) => JSON.parse(line)).map((record) => ({ ...record, sessionId, ...more(record) }))
    }
    async function writeSplit(sessionId, cwd, records, words) {
      await write(sessionId, cwd, records.map((record) => `${JSON.stringify(record)}\n`).join(''))
      lines.set(sessionId, records.findLast(({ uuid }) => uuid)?.uuid)
      await say(sessionId, cwd, words)
      return sessionId
    }
    /** As `claude --resume <from> --fork-session` does it: one record says from which. `text`: what `from` had in it. @returns its name */
    async function splitOff(from, text, cwd, words) {
      const sessionId = crypto.randomUUID()
      const origin = { type: 'derived-from', v: 1, sessionId, sessions: [{ type: 'claude_code_session', id: from, via: 'fork' }] }
      return writeSplit(sessionId, cwd, [origin, ...recordsAs(text, sessionId)], words)
    }
    /** As Orca does it in a chat: every record says where it is from. @returns its name */
    async function splitInChat(from, text, cwd, words) {
      const sessionId = crypto.randomUUID()
      return writeSplit(sessionId, cwd, recordsAs(text, sessionId, ({ uuid }) => ({ forkedFrom: { sessionId: from, messageUuid: uuid } })), words)
    }

    /** What the panel in another Orca of theirs asks this computer, by way of the server. */
    async function ask(method, params = {}, by = who) {
      return (await by.call('POST', `/api/hosts/${one.hostId}/call`, { method, params })).value
    }
  }

  async function close() {
    for (const one of computers) await one.stop().catch(() => {})
    await app.stop()
    await rm(root, { recursive: true, force: true })
  }
}

/**
 * The Orca on one of these computers, as far as the server asks it for something. `does`: what it answers, by method.
 * @returns {Promise<{ asked: [method: string, params: any][], close: () => void }>}
 */
export async function listensAs(orca, does = {}) {
  const stop = new AbortController()
  const asked = []
  await new Promise((resolve) => {
    void orca.listen('/api/events', ({ type, data }) => {
      if (type === 'connected') return resolve(undefined)
      if (type !== 'call') return
      const { callId, method, params } = data
      if (method !== 'ping') asked.push([method, params])
      void Promise.resolve().then(() => does[method]?.(params)).then((value) => ({ value: value ?? null }), ({ code = 'failed', message }) => ({ error: { code, message } }))
        .then((answer) => orca.call('POST', `/api/calls/${callId}`, answer)).catch(() => {})
    }, stop.signal)
  })
  return { asked, close: () => stop.abort() }
}
