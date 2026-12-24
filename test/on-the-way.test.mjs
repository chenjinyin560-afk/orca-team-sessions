/**
 * Messages and sessions that are on their way while something goes wrong, with a real computer: it sleeps, the server
 * starts again, an answer is lost, or the owner changes their mind. The server's waiting times are short here.
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { connectCommand } from '../host/connect-command.mjs'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'
import { startClaude, startLine, startProxy } from './stand-ins.mjs'

const run = promisify(execFile)
const SOURCE = '11111111-2222-4333-8444-555555555555'
const TIMES = { ping: 300, pong: 700, call: 3_000, settle: 5_000 }
let root
let app
let server
/** Between ann's computer and the server: a line that can go dead, and behind it a proxy that can lose answers. */
let line
let proxy
let ann
let bob
let env
let claude
let id

async function startServer() {
  app = createApp({ store: new Store(path.join(root, 'team-sessions.db')), setupCode: 'setup', log: console.error, times: TIMES })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
}

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-on-the-way-'))
  await startServer()
  proxy = await startProxy(server)
  line = await startLine(proxy.server)
  const join = async (name, code) => (await new ServerLink({ server }).call('POST', '/api/join', { name, code })).token
  const tokens = [await join('ann', 'setup')]
  tokens.push(await join('bob', (await new ServerLink({ server, token: tokens[0] }).call('POST', '/api/invites')).code))
  ;[ann, bob] = tokens.map((token) => Object.fromEntries(['call', 'listen'].map((what) => [what, (...request) => new ServerLink({ server, token })[what](...request)])))

  const home = path.join(root, 'home')
  env = { HOME: home, PATH: process.env.PATH }
  await mkdir(path.join(home, '.claude', 'sessions'), { recursive: true })
  await mkdir(path.join(home, '.claude', 'projects', '-web'), { recursive: true })
  await write('一')
  const { code } = await ann.call('POST', '/api/host-codes')
  await run('sh', ['-c', connectCommand(line.server, code, 'ssh:box')], { env })
  claude = await startClaude({ root, home, sessionId: SOURCE, env: { ORCA_TERMINAL_HANDLE: 'term-1' } })
  await claude.become('busy')
  await write('二') // said since it was opened, where it asks nobody: only so does a Claude that is at work take what is typed
  const [{ id: hostId }] = await ann.call('GET', '/api/hosts')
  id = (await ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId: SOURCE, access: { visibility: 'team', role: 'edit' } } })).value.sharedId
})

after(async () => {
  await run(process.execPath, [path.join(env.HOME, '.orca-team-sessions', 'host', 'main.mjs'), '--stop'], { env }).catch(() => {})
  claude?.end()
  line.end()
  proxy.end()
  await app.stop()
  await rm(root, { recursive: true, force: true })
})

beforeEach(async () => {
  line.restore()
  proxy.treat = () => null
  await claude.become('busy')
  await isBack()
  await claude.commands()
})

let last = null
async function write(words) {
  const record = { parentUuid: last, isSidechain: false, type: 'user', permissionMode: 'bypassPermissions', message: { role: 'user', content: words }, uuid: words, timestamp: new Date().toISOString(), cwd: root, sessionId: SOURCE, version: '1' }
  last = words
  await appendFile(path.join(env.HOME, '.claude', 'projects', '-web', `${SOURCE}.jsonl`), `${JSON.stringify(record)}\n`)
}

async function until(check, limit = 10_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(50)) if (await check()) return
  throw new Error(`Did not happen within ${limit} ms: ${check}`)
}

const seen = async () => {
  const { state, lastState } = await bob.call('GET', `/api/sessions/${id}`)
  return lastState ? `last ${lastState}` : state
}
/** ann's computer is connected, and has said that Claude is at work. */
const isBack = () => until(async () => (await ann.call('GET', '/api/hosts')).every(({ online }) => online) && (await seen()) === 'working')
const say = (text, messageId) => bob.call('POST', `/api/sessions/${id}/messages`, { text, messageId })
/** What was typed into the session for teammates since the last time. */
const typed = async () => (await claude.commands()).filter((what) => what.includes('【')).map((what) => what.slice('send '.length))

test('a message to a computer that sleeps is not brought once it wakes, when its author was told that it did not arrive', async () => {
  line.cut()
  const early = say('睡着时发的', 'm1')
  await assert.rejects(early, { code: 'not_started', message: '那台电脑断开了，这条没有送进去' })
  assert.equal(await seen(), 'last working')
  await assert.rejects(say('还是睡着', 'm2'), { code: 'offline' })
  line.restore()
  await isBack()
  await sleep(500)
  assert.deepEqual(await typed(), [])
  await say('睡着时发的', 'm1')
  assert.deepEqual(await typed(), ['【bob】睡着时发的'], 'sent again, it arrives once')
})

test('what is said while the computer has no network arrives once it is back, all of it and once', async () => {
  const texts = async () => (await bob.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text)
  const before = await texts()
  line.cut()
  const said = ['断网时说的', '还断着', '又说了一句']
  for (const words of said.slice(0, 2)) await write(words)
  await until(async () => (await seen()) === 'last working') // by now the server has given the computer up
  await write(said[2])
  assert.deepEqual(await texts(), before)
  line.restore()
  await isBack()
  await until(async () => (await texts()).at(-1) === said[2])
  await sleep(1_500)
  assert.deepEqual(await texts(), [...before, ...said])
})

test('what the owner decides counts until the message is typed', async () => {
  await claude.become(undefined) // Claude Code is starting: the computer has the message, and waits
  const waiting = assert.rejects(say('来得及收回'), { code: 'forbidden', message: '主人已经改成只能看，这条没有送进去' })
  await sleep(800)
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' })
  await claude.become('idle')
  await waiting
  assert.deepEqual(await typed(), [])
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'edit' })
  await say('现在可以了')
  assert.deepEqual(await typed(), ['【bob】现在可以了'])
})

test('a message whose answer was lost is not typed twice when it is sent again', async (t) => {
  const told = []
  const stop = new AbortController()
  t.after(() => stop.abort())
  await new Promise((resolve) => void ann.listen('/api/events', (event) => {
    if (event.type === 'connected') return resolve()
    // Like an Orca that runs she says that she is there: whoever does not is cut off, and hears nothing meanwhile. And before each
    // message goes in, her Orca is asked what waits in the chat of the session: without an answer, that is waited for.
    const answer = { ping: { value: null }, 'queue.follow': { value: { kind: 'terminal' } } }[event.data?.method]
    if (answer) return void ann.call('POST', `/api/calls/${event.data.callId}`, answer).catch(() => {})
    told.push(event)
  }, stop.signal))
  /** What the session's owner was told about messages, once this many times. */
  const notices = async (count) => {
    await until(() => told.filter(({ type }) => type === 'notice').length >= count)
    return told.filter(({ type }) => type === 'notice').map(({ data }) => data.text)
  }
  proxy.treat = (url) => (/\/api\/calls\/[^/]+$/.test(url) ? 502 : null)
  // Pings are not answered either, so the computer is cut off with the message.
  await assert.rejects(say('只要一遍', 'm3'), { code: 'timeout', message: /，不确定送到没有$/ })
  proxy.treat = () => null
  assert.deepEqual(await typed(), ['【bob】只要一遍'])
  await isBack()
  assert.deepEqual(await say('只要一遍', 'm3'), { repeated: true })
  assert.deepEqual(await typed(), [])
  assert.deepEqual(await notices(1), ['bob 在「一」里发了一条消息'], 'its owner hears of it once, when the server does')
  assert.deepEqual(await say('只要一遍', 'm4'), { repeated: false }, 'the same words can be another message')
  assert.deepEqual(await typed(), ['【bob】只要一遍'])
  assert.equal((await notices(2)).length, 2)
})

test('a claim that the server cannot be asked for is none', async () => {
  proxy.treat = (url) => (url.endsWith('/claim') ? 502 : null)
  await assert.rejects(say('没领到', 'm5'), { code: 'not_claimed', message: '那台电脑和服务器的连接断了，这条没有送进去' })
  proxy.treat = () => null
  assert.deepEqual(await typed(), [])
  await say('没领到', 'm5')
  assert.deepEqual(await typed(), ['【bob】没领到'])
})

test('a message for a chat is not brought when Claude begins to wait for its owner the moment the message is claimed', async (t) => {
  const sessionId = crypto.randomUUID()
  const record = { parentUuid: null, isSidechain: false, type: 'user', message: { role: 'user', content: '聊天里的会话' }, uuid: 'q1', timestamp: new Date().toISOString(), cwd: root, sessionId, version: '1' }
  await writeFile(path.join(env.HOME, '.claude', 'projects', '-web', `${sessionId}.jsonl`), `${JSON.stringify(record)}\n`)
  const chat = await startClaude({ root: await mkdtemp(path.join(root, 'chat-')), home: env.HOME, sessionId, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-1' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  const [{ id: hostId }] = await ann.call('GET', '/api/hosts')
  const { value: { sharedId } } = await ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId, access: { visibility: 'team', role: 'edit' } } })
  t.after(() => ann.call('DELETE', `/api/sessions/${sharedId}`).catch(() => {})) // other tests look at all there is
  // The computer hears a moment after its owner that the session is shared, and takes messages for it from then on.
  const listed = async () => (await ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'sessions.list', params: {} })).value.find((session) => session.id === sessionId)
  await until(async () => (await listed()).sharedId === sharedId)
  const write = (text) => bob.call('POST', `/api/sessions/${sharedId}/messages`, { text })
  let claims = 0
  proxy.treat = (url) => {
    if (!url.endsWith('/claim')) return null
    claims++
    void chat.become('waiting') // Claude asks its owner something just now
    return null
  }
  await assert.rejects(write('好的，同意'), { code: 'busy', message: /等它的主人确认/ }, 'the owner’s answer is theirs')
  assert.deepEqual([claims, await chat.commands()], [1, []], 'it was claimed, and nothing of it reached Orca')
  proxy.treat = () => null
  await chat.become('idle')
  await write('现在可以了')
  assert.equal((await chat.heard())[5], '【bob】现在可以了')
})

/** Everyone loses their connections, and it takes a moment. */
async function restartServer() {
  await app.stop()
  await sleep(300)
  await startServer()
  proxy.target = server
}

test('nobody’s message is typed twice, and nothing said is lost, when the server starts again', async () => {
  await claude.become(undefined)
  const waiting = assert.rejects(say('重启前发的', 'm6'), { code: 'unreachable' })
  await sleep(500)
  await restartServer()
  await waiting
  assert.notEqual(await seen(), 'closed', 'it is not known to be')
  await write('重启时说的')
  await claude.become('busy')
  await isBack()
  await until(async () => (await bob.call('GET', `/api/sessions/${id}/items`)).at(-1).id === '重启时说的')
  assert.deepEqual(await typed(), [], 'the new server knows nothing of it')
  await say('重启前发的', 'm6')
  assert.deepEqual(await typed(), ['【bob】重启前发的'])

  proxy.treat = (url) => (/\/api\/calls\/[^/]+$/.test(url) ? 'hang' : null)
  const lost = assert.rejects(say('已经送进去的', 'm7'), { code: 'unreachable' })
  const commands = []
  await until(async () => commands.push(...await claude.commands()) > 0 && commands.includes('send ⏎')) // before that it is not in: see the next test
  await restartServer()
  await lost
  proxy.treat = () => null
  await isBack()
  assert.deepEqual(await say('已经送进去的', 'm7'), { repeated: true })
  assert.deepEqual([...commands.filter((what) => what.includes('【')), ...await typed()], ['send 【bob】已经送进去的'])
})

test('the server starts again when the words stand in the box and Enter has not come: they are taken out, and sent once more they are in there once', async () => {
  let claims = 0
  // It is asked a second time right before Enter; the one that answers knows nothing of this message.
  proxy.treat = (url) => (url.endsWith('/claim') && ++claims === 2 ? restartServer().then(() => null) : null)
  await assert.rejects(say('正要按回车的', 'm8'), { code: 'unreachable' })
  const steps = []
  await until(async () => steps.push(...await claude.commands()) > 0 && steps.includes('send \x15'))
  assert.deepEqual(steps.filter((what) => what.includes('⏎')), [])
  proxy.treat = () => null
  await isBack()
  assert.deepEqual(await say('正要按回车的', 'm8'), { repeated: false })
  assert.deepEqual((await claude.commands()).filter((what) => /【|⏎/.test(what)), ['send 【bob】正要按回车的', 'send ⏎'])
})

test('a computer that has much to bring once it is back says first which sessions are open', async () => {
  const main = path.join(env.HOME, '.orca-team-sessions', 'host', 'main.mjs')
  await run(process.execPath, [main, '--stop'], { env })
  await until(async () => (await seen()) === 'last working')
  let arrives
  const slow = new Promise((resolve) => {
    arrives = () => resolve(null)
  })
  proxy.treat = (url) => (url.endsWith('/items') ? slow : null)
  spawn(process.execPath, [main, '--background'], { env, stdio: 'ignore' })
  try {
    await until(async () => (await ann.call('GET', '/api/hosts')).every(({ online }) => online))
    await until(async () => (await seen()) === 'working', TIMES.settle - 1_000)
    for (const end = Date.now() + TIMES.settle; Date.now() < end; await sleep(100)) assert.equal(await seen(), 'working', 'it never seems to be closed')
  } finally {
    arrives()
  }
  await write('传完以后说的')
  await until(async () => (await bob.call('GET', `/api/sessions/${id}/items`)).at(-1).id === '传完以后说的')
})

test('a session that is collected is there for nobody until its content is, however long that takes', async () => {
  const folder = path.join(root, 'collected')
  await run('git', ['init', '--quiet', folder])
  await run('git', ['-C', folder, 'remote', 'add', 'origin', 'https://git.example.com/team/web.git'])
  let fails = 0
  proxy.treat = (url) => (url.endsWith('/items') && !url.includes(id) ? (fails++, 502) : null)
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'team', keepDays: 0 })
  const record = { parentUuid: null, isSidechain: false, type: 'user', message: { role: 'user', content: '自动存的' }, uuid: 'c1', timestamp: new Date().toISOString(), cwd: folder, sessionId: crypto.randomUUID(), version: '1' }
  await writeFile(path.join(env.HOME, '.claude', 'projects', '-web', `${record.sessionId}.jsonl`), `${JSON.stringify(record)}\n`)
  const others = async (person, query = '') => (await person.call('GET', `/api/sessions${query}`)).filter((session) => session.id !== id).map(({ title, messages }) => `${title} ${messages}`)
  const everywhere = async () => {
    const [{ sessions }] = (await ann.call('GET', '/api/overview')).filter(({ name }) => name === 'ann')
    return [await others(bob), await others(ann), await others(ann, '?everyones=1'), (await bob.call('GET', '/api/projects')).length, sessions]
  }
  const nothing = [[], [], [], 1, 1]
  while (fails < 2) { // the second time three seconds after the first
    assert.deepEqual(await everywhere(), nothing)
    await sleep(50)
  }
  const [{ id: hostId }] = await ann.call('GET', '/api/hosts')
  line.cut()
  await until(async () => (await ann.call('GET', '/api/hosts')).every(({ online }) => !online))
  line.restore()
  await isBack() // the computer hears what the server has of it
  assert.deepEqual(await everywhere(), nothing)
  const listed = (await ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'sessions.list', params: {} })).value.find((session) => session.id === record.sessionId)
  assert.equal(listed.sharedId, null, 'its owner can still share it, all at once')
  proxy.treat = () => null
  await until(async () => (await others(bob)).length > 0)
  const there = ['自动存的 1']
  assert.deepEqual(await everywhere(), [there, there, there, 2, 2])
})

test('its owner can share a session before what is collected of it got through', async () => {
  const folder = path.join(root, 'shared meanwhile')
  await run('git', ['init', '--quiet', folder])
  await run('git', ['-C', folder, 'remote', 'add', 'origin', 'https://git.example.com/team/api.git'])
  let fails = 0
  proxy.treat = (url) => (url.endsWith('/items') && !url.includes(id) ? (fails++, 502) : null)
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })
  const sessionId = crypto.randomUUID()
  const file = path.join(env.HOME, '.claude', 'projects', '-web', `${sessionId}.jsonl`)
  const record = (words, parentUuid = null) => `${JSON.stringify({ parentUuid, isSidechain: false, type: 'user', permissionMode: 'bypassPermissions', message: { role: 'user', content: words }, uuid: words, timestamp: new Date().toISOString(), cwd: folder, sessionId, version: '1' })}\n`
  await writeFile(file, record('等不及了'))
  await until(() => fails > 0)
  const [{ id: hostId }] = await ann.call('GET', '/api/hosts')
  const { value: { sharedId } } = await ann.call('POST', `/api/hosts/${hostId}/call`, { method: 'share', params: { sessionId, access: { visibility: 'team', role: 'view' } } })
  const texts = async () => (await bob.call('GET', `/api/sessions/${sharedId}/items`)).map(({ blocks }) => blocks[0].text)
  assert.deepEqual(await texts(), ['等不及了'])
  assert.equal((await bob.call('GET', '/api/sessions')).filter((session) => session.id === sharedId).length, 1)
  proxy.treat = () => null
  await appendFile(file, record('接着说', '等不及了'))
  await until(async () => (await texts()).length === 2)
  assert.equal((await ann.call('GET', '/api/sessions?limit=1000')).filter(({ title }) => title === '等不及了').length, 1, 'not collected as another one')
})
