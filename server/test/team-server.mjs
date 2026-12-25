/** A team server for each test of a file, on a database of its own, and what tests do with one again and again. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ServerLink } from '../../host/link.mjs'
import { PROGRAM_HEADER } from '../../host/release.mjs'
import { createApp } from '../app.mjs'
import { Store } from '../store.mjs'

export const refused = (code, words = /./) => (error) => error.code === code && words.test(error.message)

export async function until(check, limit = 10_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(20)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

async function freePort() {
  const listener = createServer()
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve))
  const { port } = listener.address()
  await new Promise((resolve) => listener.close(resolve))
  return port
}

/**
 * The server as it is started for real, from the code in the folder `code`, on the data in the folder `data`.
 * @returns {Promise<{ address: string, pid: number, end: (signal?: NodeJS.Signals) => Promise<void> }>} `end`: with SIGKILL, it has no time for anything more, as when the power fails
 */
export async function startProgram(code, data, settings = {}) {
  for (let times = 0; times < 5; times++) { // a port that was free can be somebody else's by the time the server gets to it
    const port = await freePort()
    const program = spawn(process.execPath, [path.join(code, 'server', 'main.mjs')], { env: { PATH: process.env.PATH, PORT: String(port), DATA: data, SETUP_CODE: 'setup', ...settings }, stdio: ['ignore', 'pipe', 'inherit'] })
    const isUp = await Promise.race([once(program.stdout, 'data').then(() => true), once(program, 'exit').then(() => false)])
    if (!isUp) continue
    const end = async (signal) => {
      if (program.exitCode !== null || program.signalCode !== null) return
      program.kill(signal)
      await once(program, 'exit')
    }
    return { address: `http://127.0.0.1:${port}`, pid: program.pid, end }
  }
  throw new Error('The team server does not start')
}

/**
 * Call it once, at the top of a test file. The first to join is the administrator, with the code `setup`.
 * @param {object} [options] what `createApp` gets besides the store
 * @param {{ started?: boolean }} [how] not `started`: a test begins with an empty folder, and starts the server when it likes
 */
export function teamServer(options = {}, { started = true } = {}) {
  let app = null
  let stop
  let people
  const team = { folder: '', address: '', store: null, start, end, join, guest, another, computer, listening, from }

  beforeEach(async () => {
    team.folder = mkdtempSync(path.join(tmpdir(), 'team-server-'))
    people = []
    if (started) await start()
  })
  afterEach(async () => {
    await end()
    rmSync(team.folder, { recursive: true })
  })
  return team

  /** On the database that is there; those who joined before ask the server that runs now. */
  async function start(how = options) {
    stop = new AbortController()
    team.store = new Store(path.join(team.folder, 'team-sessions.db'))
    app = createApp({ store: team.store, setupCode: 'setup', ...how })
    // On a busy disk, writing to the database keeps this process busy for seconds. After that, a request can go out on a connection that the server is just ending for want of use.
    app.server.keepAliveTimeout = 0
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
    team.address = `http://127.0.0.1:${app.server.address().port}`
    for (const person of people) person.server = team.address
  }

  async function end() {
    stop?.abort()
    await app?.stop()
    app = team.store = null
  }

  function guest() {
    return new ServerLink({ server: team.address })
  }

  async function join(name, code) {
    const { token } = await guest().call('POST', '/api/join', { name, code })
    const link = new ServerLink({ server: team.address, token })
    people.push(link)
    return Object.assign(link, { user: await link.call('GET', '/api/me') })
  }

  /** The same person in the Orca on another computer of theirs. */
  async function another(person) {
    return join('', (await person.call('POST', '/api/invites', { self: true })).code)
  }

  /** A computer of theirs that Orca reaches over SSH, with a login of its own. */
  async function computer(person, name) {
    const about = { name, place: `ssh:${name}` }
    const { token } = await guest().call('POST', '/api/host-login', { code: (await person.call('POST', '/api/host-codes')).code, ...about })
    const link = new ServerLink({ server: team.address, token })
    people.push(link)
    return Object.assign(link, { hostId: (await link.call('POST', '/api/hosts', about)).id })
  }

  /**
   * Listens on an event stream.
   * @param {{ present?: boolean }} [how] `present`: like a program that runs, it says that it is there whenever the server asks
   * @returns what was heard from then on, how often it said that it is there, and whether listening is over because the login is
   */
  async function listening(link, where, { present = false } = {}) {
    const stream = { heard: [], answered: 0, ended: false }
    await new Promise((resolve) => {
      void link.listen(where, (event) => {
        stream.heard.push(event)
        if (present && event.data.method === 'ping') void link.call('POST', `/api/calls/${event.data.callId}`, { value: null }).then(() => stream.answered++, () => {})
        if (event.type === 'connected') resolve()
      }, stop.signal).then(() => {
        stream.ended = !stop.signal.aborted
      })
    })
    return stream
  }

  /**
   * Asks as a program does that says `says` about itself, or nothing like those from before releases were counted,
   * through a reverse proxy that got the request from `address`.
   */
  async function from(address, link, where, says) {
    const response = await fetch(link.server + where, { headers: { authorization: `Bearer ${link.token}`, 'x-forwarded-for': address, ...(says && { [PROGRAM_HEADER]: says }) } })
    return response.json()
  }
}
