/**
 * Computers keep the program they got when they were connected, and people update their plugin when they like: what
 * is released has to work with what comes next, and the other way round. All with real programs, on real data.
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFile, copyFile, mkdir, mkdtemp, readdir, readFile, readlink, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { RELEASE } from '../host/release.mjs'
import { appendLines, codexFile, codexWriter, THREAD } from './codex-sessions.mjs'
import { needsOlder as options, needsReleased, OLDER, RELEASED, releasedInto } from './released.mjs'
import { startClaude, startLine } from './stand-ins.mjs'

const run = promisify(execFile)
const HERE = fileURLToPath(new URL('..', import.meta.url))
let root
/** The older release that people still have, unless a test says that it is about the newest as well. */
let released
let newest
const ends = []

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-versions-'))
  released = path.join(root, 'released')
  await releasedInto(released, OLDER)
  newest = path.join(root, 'newest')
  await releasedInto(newest)
})

after(async () => {
  for (const end of ends.reverse()) await end()
  await rm(root, { recursive: true, force: true })
})

async function until(check, limit = 20_000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(50)) {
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
 * A team server with data of its own; `run` starts the program in `code` on it, which hands out the one in `gives`.
 * Its address stays the same: a port of its own could be somebody else's by the time a program gets to it.
 */
async function teamServer(name) {
  const line = await startLine('')
  const data = path.join(root, name)
  let program = null
  const stop = async () => {
    if (!program || program.exitCode !== null) return
    program.kill()
    await new Promise((resolve) => program.on('exit', resolve))
  }
  /** @returns {Promise<boolean>} whether it got its port */
  const start = async ({ code, gives }) => {
    const port = await freePort()
    program = spawn(process.execPath, [path.join(code, 'server', 'main.mjs')], { env: { PATH: process.env.PATH, PORT: port, DATA: data, SETUP_CODE: 'setup', HOST_FILES: path.join(gives, 'host') }, stdio: ['ignore', 'pipe', 'inherit'] })
    line.target = `http://127.0.0.1:${port}`
    return Promise.race([once(program.stdout, 'data').then(() => true), once(program, 'exit').then(() => false)])
  }
  ends.push(line.end, stop)
  return {
    address: line.server, stop,
    run: async (how) => {
      await stop()
      for (let times = 0; times < 5; times++) if (await start(how)) return
      throw new Error('The team server does not start')
    }
  }
}

const hostPart = (code, name) => import(pathToFileURL(path.join(code, 'host', name)).href)

/** Someone with the plugin from `code`, and a computer that it reaches over SSH. */
async function person(server, code, name, invitation, extraEnv = {}) {
  const { ServerLink } = await hostPart(code, 'link.mjs')
  const { token } = await new ServerLink({ server: server.address }).call('POST', '/api/join', { name, code: invitation })
  const link = new ServerLink({ server: server.address, token })
  const home = await mkdtemp(path.join(root, `${name}-`))
  const env = { PATH: process.env.PATH, HOME: home, ...extraEnv }
  const cwd = path.join(home, 'web')
  await mkdir(path.join(home, '.claude', 'sessions'), { recursive: true })
  await mkdir(path.join(home, '.claude', 'projects'))
  await run('git', ['init', '--quiet', cwd], { env })
  await writeFile(path.join(cwd, 'notes.md'), '新的，还没有加进 Git\n')
  const one = {
    link, home, cwd,
    hosts: () => link.call('GET', '/api/hosts'),
    connect: async (as = one, plugin = code) => {
      const { connectCommand } = await hostPart(plugin, 'connect-command.mjs')
      const { code: connecting } = await as.link.call('POST', '/api/host-codes')
      return run('sh', ['-c', connectCommand(server.address, connecting, `ssh:${name}`)], { env })
    },
    isOnline: async () => (await one.hosts()).some(({ online }) => online),
    ask: async (method, params) => (await link.call('POST', `/api/hosts/${(await until(async () => (await one.hosts()).find(({ online }) => online))).id}/call`, { method, params })).value,
    say: (id, words, parentUuid = null, content = words) => appendFile(path.join(home, '.claude', 'projects', '-web', `${id}.jsonl`), `${JSON.stringify({
      parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content }, uuid: words, timestamp: new Date().toISOString(), cwd, sessionId: id, version: '1'
    })}\n`)
  }
  await mkdir(path.join(home, '.claude', 'projects', '-web'))
  ends.push(() => run(process.execPath, [path.join(home, '.orca-team-sessions', 'host', 'main.mjs'), '--stop'], { env }).catch(() => {}))
  return one
}

const texts = async ({ link }, id) => (await link.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text).join()
const seen = async ({ link }, id) => (await link.call('GET', '/api/sessions')).find((session) => session.id === id)

/** What people do all day: share, follow, write into it, copy it. @returns the shared session */
async function wholeWay(ann, bob) {
  await Promise.all([ann.connect(), bob.connect()])
  const id = crypto.randomUUID()
  await ann.say(id, '一')
  assert.equal((await ann.ask('sessions.list')).find((session) => session.id === id).sharedId, null)
  const { sharedId, ...counted } = await ann.ask('share', { sessionId: id, access: { visibility: 'team', role: 'edit', grants: [] } })
  assert.equal(await texts(bob, sharedId), '一')
  await ann.say(id, '二', '一')
  await until(async () => await texts(bob, sharedId) === '一,二')

  const claude = await startClaude({ root: ann.home, home: ann.home, sessionId: id, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat' }, startedByOrca: true })
  try {
    await claude.become('idle')
    await until(async () => (await seen(bob, sharedId)).state === 'idle')
    await bob.link.call('POST', `/api/sessions/${sharedId}/messages`, { text: '在吗' })
    assert.equal((await claude.heard())[5], '【bob】在吗')
  } finally {
    claude.end()
  }
  await until(async () => (await seen(bob, sharedId)).state === 'closed')

  const inTerminal = await startClaude({ root: ann.home, home: ann.home, sessionId: id, env: { ORCA_TERMINAL_HANDLE: 'term' } })
  try {
    await inTerminal.become('idle')
    await until(async () => (await seen(bob, sharedId)).state === 'idle')
    await bob.link.call('POST', `/api/sessions/${sharedId}/messages`, { text: '还在吗' })
    assert.deepEqual((await inTerminal.heard()).slice(1), ['terminal', 'send', '--terminal', 'term', '--text', '【bob】还在吗', '--enter', '--json'])
  } finally {
    inTerminal.end()
  }
  await until(async () => (await seen(bob, sharedId)).state === 'closed')

  const { sessionId } = await bob.ask('takeover', { sharedId, cwd: bob.cwd })
  const folder = path.join(bob.home, '.claude', 'projects', bob.cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  assert.deepEqual(await readdir(folder), [`${sessionId}.jsonl`])
  const copied = (await readFile(path.join(folder, `${sessionId}.jsonl`), 'utf8')).trim().split('\n').map(JSON.parse).filter(({ type }) => type === 'user')
  const said = copied.map(({ message }) => message.content[0].text)
  assert.deepEqual(said.slice(0, -1), ['一', '二'], 'with all that was said')
  assert.match(said.at(-1), /^（这个会话接自 ann。/)
  assert.ok(copied.every((record) => record.sessionId === sessionId && record.cwd === bob.cwd))
  return { id, sharedId, counted }
}

test('the released plugin and program work with this server, which says that they are old, and are updated by connecting again', options, async () => {
  const server = await teamServer('released-computers')
  await server.run({ code: HERE, gives: released })
  const ann = await person(server, released, 'ann', 'setup')
  const bob = await person(server, released, 'bob', (await ann.link.call('POST', '/api/invites')).code)
  const { id, sharedId, counted } = await wholeWay(ann, bob)
  assert.deepEqual(counted, { removed: 0, changed: 0 }, 'the released program counts no new files and no commits, and says nothing of what it does not count')
  const state = async () => (await ann.hosts()).map(({ online, outdated }) => [online, outdated])
  assert.deepEqual(await state(), [[true, true]])
  const releases = async () => (await ann.link.call('GET', '/api/logins')).map(({ kind, release }) => [kind, release]).sort()
  assert.deepEqual(await releases(), [['app', null], ['host', null]], 'what is released does not say which release it is')

  const files = () => readdir(path.join(bob.home, '.claude', 'projects', bob.cwd.replace(/[^a-zA-Z0-9]/g, '-')))
  const copies = await files()
  await assert.rejects(bob.ask('takeover', { sharedId, cwd: '?record', record: { folder: bob.cwd, gets: 'latest', project: 'web', agent: 'Claude', isMine: false } }), /没有文件夹 \?record$/, 'by which this plugin knows a program that cannot leave a session as a file')
  assert.deepEqual(await files(), copies, 'and which did nothing else in the place of that')

  await assert.rejects(ann.connect(bob), /正由 ann 使用/, 'the released program cannot push her aside either')
  assert.equal((await bob.hosts()).length, 1)
  await ann.say(id, '三', '二')
  await until(async () => await texts(bob, sharedId) === '一,二,三')

  await server.run({ code: HERE, gives: HERE })
  await until(ann.isOnline)
  assert.deepEqual(await state(), [[true, true]], 'the server is new, her program still is not')
  await ann.connect(ann, HERE)
  assert.deepEqual(await state(), [[true, false]])
  await ann.say(id, '四', '三')
  await until(async () => await texts(bob, sharedId) === '一,二,三,四')
  assert.deepEqual(await releases(), [['app', null], ['host', RELEASE]], 'the program that her computer got now does, with all that it asks')
})

for (const [release, needed, folder] of [[OLDER, options, () => released], [RELEASED, needsReleased, () => newest]]) test(`this plugin and program work with the released server (${release}), and what it stored is shown right once that is updated`, needed, async () => {
  const server = await teamServer(`released-server-${release}`)
  await server.run({ code: HERE, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup')
  const bob = await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code)
  await ann.connect()
  const before = crypto.randomUUID()
  await ann.say(before, '甲')
  const { sharedId: beforeId } = await ann.ask('share', { sessionId: before, access: { visibility: 'team', role: 'view', grants: [] } })
  assert.deepEqual((await ann.hosts()).map(({ online, outdated }) => [online, outdated]), [[true, false]])

  await server.run({ code: folder(), gives: HERE }) // the update is taken back
  await until(ann.isOnline)
  const { sharedId, counted } = await wholeWay(ann, bob)
  assert.deepEqual(counted, { removed: 0, changed: 1, unpushed: 0, pushed: 'nowhere' }, 'the released server passes on all that this program counted in the folder')
  const { file, prompt } = await bob.ask('takeover', { sharedId, cwd: '?record', record: { folder: bob.cwd, gets: 'latest', project: 'web', agent: 'Claude', isMine: false } })
  assert.ok(prompt.includes(file) && (await readFile(file, 'utf8')).includes('\n> 二\n'), 'this program leaves a session as a file with the released server, too')
  await ann.say(before, '乙', '甲')
  await until(async () => await texts(bob, beforeId) === '甲,乙')

  await server.run({ code: HERE, gives: HERE })
  const shown = async (one) => {
    const { preview, messages } = await seen(bob, one)
    return [preview?.text, messages]
  }
  assert.deepEqual([await shown(beforeId), await shown(sharedId)], [['乙', 2], ['二', 2]])
  const found = async (words) => (await bob.link.call('GET', `/api/sessions?search=${encodeURIComponent(words)}`)).map(({ id }) => id)
  assert.deepEqual([await found('乙'), await found('二')], [[beforeId], [sharedId]], 'and it is found by what was said meanwhile')
})

test('the released plugin is not told of a Codex session and its program is refused a copy, and the released server is given nothing of one, also when an update is taken back while it is shared', options, async () => {
  const server = await teamServer('released-codex')
  await server.run({ code: HERE, gives: released })
  const ann = await person(server, HERE, 'ann', 'setup')
  const old = await person(server, released, 'old', (await ann.link.call('POST', '/api/invites')).code)
  const bob = await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code)
  await bob.connect(bob, released) // the program that the server gave out before it was updated
  await server.run({ code: HERE, gives: HERE })
  await ann.connect()
  const w = codexWriter({ cwd: ann.cwd, begun: Date.now() - 60_000 })
  const file = codexFile(path.join(ann.home, '.codex'))
  appendLines(file, w.begins(), w.starts(), w.says('u1', '甲'), w.replies('a1', '乙'), w.ends())
  const share = () => ann.ask('share', { sessionId: `codex:${THREAD}`, access: { visibility: 'team', role: 'view', grants: [] } })
  const { sharedId } = await share()
  assert.equal(await texts(ann, sharedId), '甲,乙')
  await assert.rejects(texts(old, sharedId), { code: 'not_found' }, 'it would show it as one of Claude’s')
  assert.deepEqual([await seen(old, sharedId), (await seen(bob, sharedId)).agent.name], [undefined, 'Codex'])
  await assert.rejects(bob.ask('takeover', { sharedId, cwd: bob.cwd }), /这是 Codex 的会话，请先更新插件/)
  const leave = () => bob.ask('takeover', { sharedId, cwd: '?record', record: { folder: bob.cwd, gets: 'latest', project: 'web', agent: 'Codex', isMine: false } })
  await assert.rejects(leave(), /没有文件夹 \?record$/, 'by which this plugin knows a program that cannot leave a session as a file')
  assert.deepEqual(await readdir(path.join(bob.home, '.claude', 'projects')), ['-web'], 'nothing of it was written')
  await bob.connect(bob, HERE)
  await until(bob.isOnline)
  assert.ok((await readFile((await leave()).file, 'utf8')).includes('\n> 甲\n'), 'and once his program is this one, it goes on in a session of any agent')

  await server.run({ code: released, gives: HERE })
  await until(ann.isOnline)
  appendLines(file, w.starts(), w.says('u2', '丙'), w.ends())
  await sleep(6_500) // it looks around every five seconds
  assert.equal(await texts(ann, sharedId), '甲,乙')
  assert.deepEqual(await ann.ask('sessions.list', { everyAgent: true }), { sessions: [], agents: ['claude'], others: { codex: { kind: 'old_server' } }, codex: { kind: 'old_server' }, alsoHere: [] })
  await assert.rejects(share(), /团队服务器更新以后才能共享 Codex 的会话/)

  await server.run({ code: HERE, gives: HERE })
  await until(async () => await texts(ann, sharedId) === '甲,乙,丙')
})

test('the newest released server says what it can do, and knows no other agent: when an update is taken back to it, it is given nothing of Codex either', needsReleased, async () => {
  const server = await teamServer('live-codex')
  await server.run({ code: HERE, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup')
  await ann.connect()
  const w = codexWriter({ cwd: ann.cwd, begun: Date.now() - 60_000 })
  const file = codexFile(path.join(ann.home, '.codex'))
  appendLines(file, w.begins(), w.starts(), w.says('u1', '甲'), w.replies('a1', '乙'), w.ends())
  const share = () => ann.ask('share', { sessionId: `codex:${THREAD}`, access: { visibility: 'team', role: 'view', grants: [] } })
  const { sharedId } = await share()

  await server.run({ code: newest, gives: HERE }) // and nobody ran step-back.mjs
  await until(ann.isOnline)
  assert.deepEqual((await ann.link.call('GET', '/api/features')).features, ['safety'])
  appendLines(file, w.starts(), w.says('u2', '丙'), w.ends())
  await sleep(6_500) // it looks around every five seconds
  assert.equal(await texts(ann, sharedId), '甲,乙')
  assert.deepEqual(await ann.ask('sessions.list', { everyAgent: true }), { sessions: [], agents: ['claude'], others: { codex: { kind: 'old_server' } }, codex: { kind: 'old_server' }, alsoHere: [] })
  await assert.rejects(share(), /团队服务器更新以后才能共享 Codex 的会话/)

  await server.run({ code: HERE, gives: HERE })
  await until(async () => await texts(ann, sharedId) === '甲,乙,丙')
})

test('with the released server, an older copy of a session on another computer of its owner does not take the place of what is there', options, async () => {
  const server = await teamServer('released-two-computers')
  await server.run({ code: released, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup')
  const bob = await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code)
  // Another computer of ann's, with a home folder of its own, where the session is as it was at first.
  const laptop = await person(server, HERE, 'laptop', (await ann.link.call('POST', '/api/invites', { self: true })).code)
  const id = crypto.randomUUID()
  await laptop.say(id, '一')
  await ann.connect()
  await ann.say(id, '一')
  await ann.say(id, '二', '一')
  await ann.say(id, '三', '二')
  const { sharedId } = await ann.ask('share', { sessionId: id, access: { visibility: 'team', role: 'view', grants: [] } })
  assert.equal(await texts(bob, sharedId), '一,二,三')
  await laptop.connect()
  await until(async () => (await ann.hosts()).filter(({ online }) => online).length === 2)
  await sleep(8_000) // a computer looks every five seconds for sessions that it has, and brings what it finds
  assert.equal(await texts(bob, sharedId), '一,二,三', 'bob still reads what ann said last, on her first computer')
})

test('a database that only the released server ever wrote is brought up to date: who is in the team, who may open what, what a search finds, and what was taken off for good', options, async () => {
  const server = await teamServer('released-database')
  await server.run({ code: released, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup')
  const invited = async (name) => person(server, HERE, name, (await ann.link.call('POST', '/api/invites')).code)
  const [bob, cat, dan] = [await invited('bob'), await invited('cat'), await invited('dan')]
  const ids = new Map((await ann.link.call('GET', '/api/users')).map(({ name, id }) => [name, id]))
  await run('git', ['-C', ann.cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/web.git'])
  await Promise.all([ann.connect(), dan.connect()])
  /** Someone says this in a new session and shares it. */
  const share = async (who, words, access) => {
    const id = crypto.randomUUID()
    await who.say(id, words)
    return { id, sharedId: (await who.ask('share', { sessionId: id, access: { visibility: 'team', role: 'view', grants: [], ...access } })).sharedId }
  }
  const forTeam = await share(ann, '团队都能看 独角兽')
  const forBob = await share(ann, '只给 bob 独角兽', { visibility: 'people', grants: [{ userId: ids.get('bob'), role: 'edit' }] })
  const stopped = await share(ann, '后来不共享了')
  await ann.link.call('PATCH', `/api/sessions/${stopped.sharedId}`, { visibility: 'private' })
  await share(dan, 'dan 留下的', { visibility: 'people', grants: [{ userId: ids.get('ann'), role: 'view' }] })
  await ann.link.call('POST', `/api/users/${ids.get('bob')}/promote`)
  await ann.link.call('POST', `/api/users/${ids.get('dan')}/remove`, { successorId: ids.get('cat') })

  await server.run({ code: HERE, gives: HERE })
  await until(ann.isOnline)
  const members = (await ann.link.call('GET', '/api/overview')).map(({ name, isAdmin, leftAt, sessions, kept, keeper }) => [name, isAdmin, leftAt !== null, sessions, kept, keeper])
  assert.deepEqual(members.sort(), [['ann', true, false, 2, 0, null], ['bob', true, false, 0, 0, null], ['cat', false, false, 0, 1, null], ['dan', false, true, 1, 0, 'cat']])
  const opens = async ({ link }) => (await link.call('GET', '/api/sessions')).filter(({ canOpen }) => canOpen).map(({ title, canEdit }) => `${title}${canEdit ? '，能写' : ''}`).sort()
  assert.deepEqual([await opens(bob), await opens(cat)], [['只给 bob 独角兽，能写', '团队都能看 独角兽'], ['dan 留下的', '团队都能看 独角兽']])
  assert.equal(await texts(bob, forBob.sharedId), '只给 bob 独角兽')
  await assert.rejects(texts(cat, forBob.sharedId), { code: 'not_found' })
  const found = async ({ link }) => (await link.call('GET', `/api/sessions?search=${encodeURIComponent('独角兽')}`)).map(({ title, excerpt }) => `${title}：${excerpt}`).sort()
  assert.deepEqual([await found(bob), await found(cat)], [['只给 bob 独角兽：只给 bob 独角兽', '团队都能看 独角兽：团队都能看 独角兽'], ['团队都能看 独角兽：团队都能看 独角兽']])
  const { preview, messages } = await seen(bob, forTeam.sharedId)
  assert.deepEqual([preview, messages], [{ from: 'person', text: '团队都能看 独角兽' }, 1], 'what the released server never noted about a session is there')

  // The released server took a session off for good when its owner stopped sharing it. That holds once sessions are collected.
  await ann.link.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })
  await ann.say(crypto.randomUUID(), '从没共享过')
  await ann.say(stopped.id, '又用了', '后来不共享了')
  const titles = async () => (await ann.link.call('GET', '/api/sessions')).filter(({ mine }) => mine).map(({ title }) => title).sort()
  await until(async () => (await titles()).includes('从没共享过'))
  await sleep(6_500) // it looks around every five seconds
  assert.deepEqual(await titles(), ['从没共享过', '只给 bob 独角兽', '团队都能看 独角兽'])
  await ann.ask('share', { sessionId: stopped.id, access: { visibility: 'team', role: 'view', grants: [] } })
  assert.ok((await opens(bob)).includes('后来不共享了'), 'its owner can share it again')
})

test('what was left out of a session stays out while the server is still the released one', options, async () => {
  const server = await teamServer('released-left-out')
  await server.run({ code: released, gives: released })
  const ann = await person(server, HERE, 'ann', 'setup')
  const bob = await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code)
  // The program that Orca runs itself: it is updated with the plugin, and has the login of the Orca.
  const main = `const { Host } = await import(${JSON.stringify(pathToFileURL(path.join(HERE, 'host', 'host.mjs')).href)})
    const { ServerLink } = await import(${JSON.stringify(pathToFileURL(path.join(HERE, 'host', 'link.mjs')).href)})
    await new Host({ link: new ServerLink(${JSON.stringify({ server: server.address, token: ann.link.token })}), statePath: ${JSON.stringify(path.join(ann.home, '.orca-team-sessions', 'desktop.json'))}, place: 'local', log: () => {} }).run(new AbortController().signal)`
  let program
  const stop = async () => {
    if (!program || program.exitCode !== null || program.signalCode !== null) return
    program.kill()
    await once(program, 'exit')
  }
  ends.push(stop)
  const start = async () => {
    program = spawn(process.execPath, ['--input-type=module', '-e', main], { env: { PATH: process.env.PATH, HOME: ann.home }, stdio: 'ignore' })
    await until(ann.isOnline)
  }
  const [password, id] = ['hunter2hunter2xyz', crypto.randomUUID()]
  await writeFile(path.join(ann.cwd, '.env'), `DB_PASSWORD=${password}\n`)
  await start()
  await ann.say(id, `暗号 ${password} 能用`)
  const { sharedId } = await ann.ask('share', { sessionId: id, access: { visibility: 'team', role: 'view', grants: [] } })
  const shown = '暗号 [REDACTED:env:DB_PASSWORD] 能用'
  await until(async () => (await seen(bob, sharedId)).title === shown)
  await stop()
  await until(async () => !(await ann.isOnline()))
  await rm(path.join(ann.cwd, '.env'))
  await ann.say(id, '接着说', `暗号 ${password} 能用`)
  await start()
  await until(async () => await texts(bob, sharedId) === `${shown},接着说`)
  await sleep(1_500) // its title comes after that
  assert.equal((await seen(bob, sharedId)).title, shown)
})

// Only this program asks the server what was left out of a session before it brings all of it again. From the released one,
// which does not ask, the server keeps the items that something was left out of as it has them.
test('another computer of hers that still has the released program does not bring back a password that this program left out', options, async () => {
  const server = await teamServer('released-second-computer')
  await server.run({ code: HERE, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup')
  const invite = async () => (await ann.link.call('POST', '/api/invites')).code
  const bob = await person(server, HERE, 'bob', await invite())
  /** Of this one, only the home folder is used: it is that of another computer of ann's. */
  const other = await person(server, HERE, 'other', await invite())
  const [password, id] = ['hunter2hunter2xyz', crypto.randomUUID()]
  await writeFile(path.join(ann.cwd, '.env'), `DB_PASSWORD=${password}\n`)
  await ann.connect()
  await ann.say(id, `暗号 ${password} 能用`)
  const { sharedId } = await ann.ask('share', { sessionId: id, access: { visibility: 'team', role: 'view', grants: [] } })
  const shown = '暗号 [REDACTED:env:DB_PASSWORD] 能用'
  assert.equal(await texts(bob, sharedId), shown)

  // The other computer has a copy of the session file, and what is in the .env it cannot know. Both are on this computer: the file goes.
  const fileIn = ({ home }) => path.join(home, '.claude', 'projects', '-web', `${id}.jsonl`)
  await copyFile(fileIn(ann), fileIn(other))
  await rm(path.join(ann.cwd, '.env'))
  await other.say(id, '接着说', `暗号 ${password} 能用`)
  await server.run({ code: HERE, gives: released }) // it gets the program that computers got before the update
  await other.connect(ann, released)
  await until(async () => (await texts(bob, sharedId)).endsWith('接着说'))
  assert.equal(await texts(bob, sharedId), `${shown},接着说`)
  await sleep(1_500) // its title comes after that
  assert.equal((await seen(bob, sharedId)).title, shown, 'nor in the title, which is what was said first')
})

test('a password stays out of a message that the released program stored together with the words of an editor plugin, when the .env is gone by the time of the update', options, async () => {
  const server = await teamServer('released-editor')
  await server.run({ code: HERE, gives: released })
  const ann = await person(server, HERE, 'ann', 'setup')
  const bob = await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code)
  const [password, id] = ['hunter2hunter2xyz', crypto.randomUUID()]
  await writeFile(path.join(ann.cwd, '.env'), `DB_PASSWORD=${password}\n`)
  await ann.connect(ann, released)
  const [editor, words] = ['<ide_opened_file>The user opened the file web/a.js in the IDE.</ide_opened_file>', `暗号 ${password} 能用`]
  await ann.say(id, '一') // of a session that begins with an editor's words, the released program makes no title, and does not share it
  await ann.say(id, words, '一', [editor, words].map((text) => ({ type: 'text', text })))
  const { sharedId } = await ann.ask('share', { sessionId: id, access: { visibility: 'team', role: 'view', grants: [] } })
  const [, { blocks: stored }] = await bob.link.call('GET', `/api/sessions/${sharedId}/items`)
  assert.deepEqual(stored.map(({ text }) => text), [editor, '暗号 [REDACTED:env:DB_PASSWORD] 能用'], 'this program does not take the first of them')

  await rm(path.join(ann.cwd, '.env'))
  await ann.say(id, '接着说', words)
  await server.run({ code: HERE, gives: HERE })
  await ann.connect()
  await until(async () => (await texts(bob, sharedId)).endsWith('接着说'))
  await sleep(1_500) // its title comes after that
  // The words are also the ids of the items here.
  const everything = JSON.stringify([await seen(bob, sharedId), (await bob.link.call('GET', `/api/sessions/${sharedId}/items`)).map(({ blocks }) => blocks)])
  assert.equal(everything.includes(password), false, everything)
})

test('this program works with the oldest Node that connecting accepts', async () => {
  // Newer than 18.17, which a computer that is only reached over SSH may have for years. Node itself needs some of it to load `fetch`, and more to run it.
  const old = path.join(root, 'old-node.mjs')
  await writeFile(old, `
    await fetch('http://127.0.0.1:1').catch(() => {})
    for (const name of ['toReversed', 'toSorted', 'toSpliced', 'with']) delete Array.prototype[name]
    for (const [owner, name] of [[Object, 'groupBy'], [Map, 'groupBy'], [Array, 'fromAsync'], [Promise, 'withResolvers'], [Promise, 'try'], [globalThis, 'crypto']]) delete owner[name]
  `)
  const env = { NODE_OPTIONS: `--import=${pathToFileURL(old)}` }
  const server = await teamServer('old-node')
  await server.run({ code: HERE, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup', env)
  const bob = await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code, env)
  await wholeWay(ann, bob)
})

/** The folder of a real `node` of version 18, for whoever has one: `OLD_NODE=/…/node-v18.17.0-linux-x64/bin npm test`. */
test('a session that goes on from a record is its owner’s alone, whichever of the program and the server is the released one', options, async () => {
  const server = await teamServer('goes-on')
  await server.run({ code: released, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup')
  const [bob, cat] = [await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code), await person(server, HERE, 'cat', (await ann.link.call('POST', '/api/invites')).code)]
  await run('git', ['-C', bob.cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/web.git'])
  await ann.link.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'team', keepDays: 0 })
  await Promise.all([ann.connect(), bob.connect()])
  const source = crypto.randomUUID()
  await ann.say(source, '月底要换掉支付宝，先别说')
  const grants = [{ userId: (await bob.link.call('GET', '/api/me')).id, role: 'view' }]
  const { sharedId } = await ann.ask('share', { sessionId: source, access: { visibility: 'people', role: 'view', grants } })
  const { prompt } = await bob.ask('takeover', { sharedId, cwd: '?record', record: { folder: bob.cwd, gets: 'latest', project: 'web', agent: 'Claude', isMine: false } })
  /** A session of bob's in which this is said, once the server has it. The words are never the same twice: it would be known for a copy by those. */
  let times = 0
  const bobSays = async (words) => {
    const id = crypto.randomUUID()
    await bob.say(id, `${words}\n${++times}`)
    // The released server lists a session before what is said in it has come; updated in that moment, the new one shows it to nobody yet.
    return until(async () => {
      const there = (await bob.link.call('GET', '/api/sessions')).find((session) => session.sourceId === id)?.id
      return there && await texts(bob, there) && there
    })
  }
  const seesIt = async (id) => Boolean(await seen(cat, id))
  const [told, usual] = [await bobSays(prompt), await bobSays('别的活')]
  assert.deepEqual([await seesIt(told), await seesIt(usual)], [false, true], 'the released server knows it from what this program says')

  await server.run({ code: released, gives: released })
  await until(bob.isOnline)
  await bob.connect(bob, released)
  const missed = await bobSays(prompt)
  assert.equal(await seesIt(missed), true, 'neither of the released ones knows of records')
  await server.run({ code: HERE, gives: released })
  await until(bob.isOnline)
  assert.deepEqual([await seesIt(missed), await seesIt(usual), Boolean(await seen(bob, missed))], [false, true, true], 'and it is hidden once the server is updated')
  assert.equal(await seesIt(await bobSays(prompt)), false, 'this server knows it by itself')
})

const { OLD_NODE } = process.env

test('this program works with a real Node 18, where the tests are given one', { skip: OLD_NODE ? false : 'OLD_NODE is not set' }, async () => {
  const env = { PATH: `${OLD_NODE}:${process.env.PATH}` }
  const server = await teamServer('real-old-node')
  await server.run({ code: HERE, gives: HERE })
  const ann = await person(server, HERE, 'ann', 'setup', env)
  const bob = await person(server, HERE, 'bob', (await ann.link.call('POST', '/api/invites')).code, env)
  await wholeWay(ann, bob)
  for (const { home } of [ann, bob]) {
    const pid = (await readFile(path.join(home, '.orca-team-sessions', 'host.pid'), 'utf8')).trim()
    assert.match((await run(await readlink(`/proc/${pid}/exe`), ['--version'])).stdout, /^v18\./, 'that is what runs the program')
  }
})

test('after the released program was disconnected, its owner gets what they did meanwhile, and somebody else does not', options, async () => {
  const server = await teamServer('released-notes')
  await server.run({ code: HERE, gives: released })
  const ann = await person(server, released, 'ann', 'setup')
  const bob = await person(server, released, 'bob', (await ann.link.call('POST', '/api/invites')).code)
  await run('git', ['-C', ann.cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/web.git'])
  await ann.link.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })
  const titles = async ({ link }) => (await link.call('GET', '/api/sessions')).map(({ title }) => title).sort()
  const disconnect = async () => {
    await ann.link.call('DELETE', `/api/hosts/${(await ann.hosts())[0].id}`)
    await sleep(2_000) // the program there hears of it, and notes nothing any more
  }
  await ann.connect()
  await ann.say(crypto.randomUUID(), '断开前')
  const notes = path.join(ann.home, '.orca-team-sessions', 'host.json')
  await until(async () => (await readFile(notes, 'utf8').catch(() => '')).includes('sharedId')) // once the server has all of it
  await disconnect()
  await ann.say(crypto.randomUUID(), '断开时')

  await server.run({ code: HERE, gives: HERE })
  const old = await readFile(notes, 'utf8')
  assert.equal(JSON.parse(old).userId, undefined, 'the released program does not say whom it ran for')
  await ann.connect(bob, HERE)
  await sleep(6_500)
  assert.deepEqual(await titles(bob), [])
  await bob.link.call('DELETE', `/api/hosts/${(await bob.hosts())[0].id}`)
  await sleep(2_000)
  await writeFile(notes, old) // as if bob had never been there
  await ann.connect(ann, HERE)
  await until(async () => (await titles(ann)).includes('断开时'))
})
