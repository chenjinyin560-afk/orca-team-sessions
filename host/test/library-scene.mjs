/**
 * For tests of what a computer shares and keeps up to date: ann's computer, with one session in her files, a real team server that
 * bob is in as well, and between the two a connection that a test can step into. Each test has all of it anew.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, afterEach, before, beforeEach } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import { startProxy } from '../../test/stand-ins.mjs'
import { Host } from '../host.mjs'
import { ServerError, ServerLink } from '../link.mjs'

export const SESSION = '11111111-2222-4333-8444-555555555555'
export const TEAM = { visibility: 'team', role: 'view', grants: [] }
/** The requests that carry the content of a session. */
export const isUpload = (method, where) => /^\/api\/(sessions\/[^/]+\/items|calls\/[^/]+\/share)$/.test(where)
/** The computer looks every five seconds for sessions that changed. */
export const A_LOOK_AROUND = 6_500
const environment = { ...process.env }
export let home
export let cwd
let app
export let store
export let link
export let ann
export let bob
export let host
export let stop
export let last
/** A server that never answers. */
let silent

/** The connection of ann's computer. `before` and `after` a request, a test can step in; what they throw is what the computer sees. */
export class ShakyLink extends ServerLink {
  before = () => {}
  after = () => {}
  isOldServer = false

  async call(method, where, body, options = {}) {
    if (this.isOldServer && /\/(share|settle-share|left-out)$/.test(where)) throw new ServerError(404, 'no_route', '没有这个接口')
    const changed = await this.before(method, where, body)
    const answer = await (changed?.instead ? changed.instead.call(method, where, body, { timeout: 200 }) : super.call(method, where, body, options))
    await this.after(method, where)
    return answer
  }

  listen(where, onEvent, signal) {
    return super.listen(where, (event) => {
      if (this.isOldServer && event.type === 'call') delete event.data.params.atOnce
      onEvent(event)
    }, signal)
  }
}

before(async () => {
  delete process.env.CLAUDE_CONFIG_DIR
  const proxy = await startProxy('')
  proxy.treat = () => 'hang'
  silent = Object.assign(new ServerLink({ server: proxy.server }), { end: proxy.end })
})
after(() => {
  silent.end()
  Object.assign(process.env, environment)
})

beforeEach(async () => {
  home = mkdtempSync(path.join(tmpdir(), 'team-library-'))
  process.env.HOME = home
  cwd = path.join(home, 'web')
  execFileSync('git', ['init', '--quiet', '-b', 'main', cwd])
  execFileSync('git', ['-C', cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/web.git'])
  last = null
  say('一')
  store = new Store(':memory:')
  app = createApp({ store, setupCode: 'setup' })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const server = `http://127.0.0.1:${app.server.address().port}`
  const join = async (name, code) => new ServerLink({ server, token: (await new ServerLink({ server }).call('POST', '/api/join', { name, code })).token })
  ann = await join('安', 'setup')
  bob = await join('博', (await ann.call('POST', '/api/invites')).code)
  link = new ShakyLink(ann)
  await startHost()
})

/** `chats`: what can be asked for the chat of a session, as in the plugin. */
export async function startHost(chats) {
  stop = new AbortController()
  host = new Host({ link, statePath: path.join(home, '.orca-team-sessions', 'desktop.json'), place: 'local', log: () => {}, chats })
  host.ended = host.run(stop.signal)
  await until(async () => host.id && (await ann.call('GET', '/api/hosts')).some(({ online }) => online))
}

afterEach(async () => {
  // It does one thing at a time: once it has looked for this one, it has noted what it shared, and does not write to the folder later.
  await share(TEAM, crypto.randomUUID()).catch(() => {})
  stop.abort()
  await host.ended.catch(() => {})
  await app.stop()
  rmSync(home, { recursive: true, force: true })
})

export const fileOf = (sessionId = SESSION) => path.join(home, '.claude', 'projects', '-web', `${sessionId}.jsonl`)
/** What is said next comes after this one; after null, it is the first of a file. */
export const goesOnAfter = (id) => { last = id }
/** Adds something that ann said to her session file. */
export function say(words, sessionId = SESSION, more = {}) {
  mkdirSync(path.dirname(fileOf()), { recursive: true })
  appendFileSync(fileOf(sessionId), lineOf(words, sessionId, more))
}
export function lineOf(words, sessionId = SESSION, more = {}) {
  const record = { type: 'user', uuid: words, parentUuid: sessionId === SESSION ? last : null, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId, version: '1', message: { role: 'user', content: words }, ...more }
  if (sessionId === SESSION) last = record.uuid
  return `${JSON.stringify(record)}\n`
}

/** Adds that Claude looked something up, and what it got. */
export function sayResult(content) {
  say('看一下', SESSION, { type: 'assistant', message: { id: 'm1', model: 'm', role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'cat notes' } }] } })
  say('结果', SESSION, { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content }] } })
}
/** Adds a compaction: of results from before it, the beginning is kept. */
export function compact() {
  say('边界', SESSION, { type: 'system', subtype: 'compact_boundary', parentUuid: null, message: undefined })
  say('摘要', SESSION, { isCompactSummary: true })
}
/** That result, as others read it. */
export const resultIn = async (sharedId) => (await bob.call('GET', `/api/sessions/${sharedId}/items`)).flatMap(({ blocks }) => blocks).find(({ t }) => t === 'result')

/** On the server, that result is as an older program left it, and what was said since is the same. */
export async function leaveResultAs(sharedId, text) {
  const stored = (await bob.call('GET', `/api/sessions/${sharedId}/items`)).map(({ seq, ...item }) => item)
  const asLeftThen = (block) => (block.t === 'result' ? { t: 'result', id: block.id, text } : block)
  store.replaceItems(sharedId, stored.map((item) => ({ ...item, blocks: item.blocks.map(asLeftThen) })), stored.findIndex(({ kind }) => kind === 'summary'))
}

/** Gives the session a title: `custom-title` is its owner's, `ai-title` the AI's. */
export const name = (type, title) => appendFileSync(fileOf(), `${JSON.stringify({ type, [type === 'custom-title' ? 'customTitle' : 'aiTitle']: title, sessionId: SESSION })}\n`)

export const share = async (access = TEAM, sessionId = SESSION) => (await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId, access } })).value
export const seenBy = (person) => person.call('GET', '/api/sessions')
export const texts = async (person, id) => (await person.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text).join()
export const collect = () => ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })

export async function until(check) {
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

/** What can happen to the request with the content before the server has all of it. */
export const FAILURES = {
  'the server refuses it': () => {
    throw new ServerError(413, 'too_large', '这个会话太大了')
  },
  'the connection breaks': () => {
    throw new ServerError(0, 'unreachable', '连不上服务器')
  },
  'it takes too long': () => ({ instead: silent })
}
/** Whether Claude has the session open. This very process stands in for Claude. */
export function claude(status) {
  const file = path.join(home, '.claude', 'sessions', `${process.pid}.json`)
  mkdirSync(path.dirname(file), { recursive: true })
  if (status) writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId: SESSION, status }))
  else rmSync(file)
}
export const isState = (id, state) => until(async () => (await bob.call('GET', `/api/sessions/${id}`)).state === state)

/** Notes when requests with content are made; `treat` can throw at one of them. */
export function watchUploads(treat = () => {}) {
  const uploads = []
  link.before = (method, where, { sentAt } = {}) => {
    if (!isUpload(method, where)) return
    uploads.push({ method, where, at: Date.now(), sentAt })
    return treat(uploads.at(-1), uploads)
  }
  return uploads
}

export const PASSWORD = 'hunter2hunter2xyz'
export const HIDDEN = '[REDACTED:env:DB_PASSWORD]'
export const env = (text) => writeFileSync(path.join(cwd, '.env'), text)
export const notesFile = () => path.join(home, '.orca-team-sessions', 'desktop.json')

/** Starts the program once more; `change` happens while it does not run, and can change what it noted about the session. */
export async function restartHost(change, chats) {
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.size > 0)
  stop.abort()
  await host.ended
  const notes = JSON.parse(readFileSync(notesFile(), 'utf8'))
  await change(notes.known[SESSION], notes)
  writeFileSync(notesFile(), JSON.stringify(notes))
  await startHost(chats)
}
export const fromOlderProgram = (known) => delete known.cleaned
/** All that bob can see of it. Here, the words also are the ids of the items. */
export const everything = async (id) => JSON.stringify([await seenBy(bob), await texts(bob, id)])

/** Begins the session file anew. */
export function sayFirst(words, more) {
  rmSync(fileOf())
  last = null
  say(words, SESSION, more)
}
/** Waits until the program that `work` starts has brought the session anew, and a moment longer: its title comes after that. */
export async function untilBroughtAgain(id, work) {
  const broughtBy = []
  link.after = (method, where) => void (method !== 'GET' && where === `/api/sessions/${id}/items` && broughtBy.push(host))
  await work()
  await until(() => broughtBy.includes(host))
  await sleep(1_500)
}
