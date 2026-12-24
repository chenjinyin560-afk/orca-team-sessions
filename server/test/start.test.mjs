/** The team server as the program that an administrator starts and stops: what it prints, what it keeps, and what it does when its data or its port is not as it should be. */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { ServerLink } from '../../host/link.mjs'
import { Store } from '../store.mjs'

const MAIN = fileURLToPath(new URL('../main.mjs', import.meta.url))
const DATA_FILE = 'team-sessions.db'
const run = promisify(execFile)
/** Puts a disk of 4 MB where the data is, which only the program that is started after it sees. Linux lets anyone do that, unless it is told not to. */
const ON_SMALL_DISK = ['unshare', '--user', '--map-root-user', '--mount', 'sh', '-c', 'mount -t tmpfs -o size=4m tmpfs "$DATA" && exec "$@"', 'sh']
const hasSmallDisks = await run(ON_SMALL_DISK[0], [...ON_SMALL_DISK.slice(1), 'true'], { env: { PATH: process.env.PATH, DATA: tmpdir() } }).then(() => true, () => false)
/** The command that the README makes a backup with. */
const hasSqlite = await run('sqlite3', ['--version']).then(() => true, () => false)
let root
const running = new Set()
const stop = new AbortController()

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-start-'))
})

after(async () => {
  stop.abort()
  for (const program of running) program.kill('SIGKILL')
  await rm(root, { recursive: true, force: true })
})

async function until(check, limit = 20_000) {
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
 * Starts the real program on the data in this folder, and waits until it says where it listens, or has ended.
 * @param {{ port?: number, env?: object, through?: string[] }} how `port`: this one, taken or not; otherwise one that is
 *   free. `through`: the command that starts it, if not directly
 * @returns {Promise<{ address: string, pid: number, printed: () => string, complained: () => string, isRunning: () => boolean,
 *   ended: Promise<number | string>, stop: (signal?: string) => Promise<number | string> }>} `ended`: its exit code, or the
 *   signal that ended it, once everything it printed is here
 */
async function startServer(data, { port, env = {}, through = [] } = {}) {
  for (let tries = 0; ; tries++) {
    const at = port ?? await freePort()
    const [command, ...args] = [...through, process.execPath, MAIN]
    const program = spawn(command, args, { env: { PATH: process.env.PATH, PORT: at, DATA: data, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    running.add(program)
    const output = { out: '', err: '' }
    program.stdout.on('data', (text) => (output.out += text))
    program.stderr.on('data', (text) => (output.err += text))
    const listens = new Promise((resolve) => program.stdout.on('data', () => output.out.includes('团队会话服务器：') && resolve()))
    const ended = once(program, 'close').then(([code, signal]) => {
      running.delete(program)
      return code ?? signal
    })
    const one = {
      address: `http://127.0.0.1:${at}`, pid: program.pid, ended,
      printed: () => output.out, complained: () => output.err, isRunning: () => running.has(program),
      stop: (signal = 'SIGTERM') => {
        program.kill(signal)
        return ended
      }
    }
    await Promise.race([ended, listens])
    // Between finding a free port and using it, another program can take it.
    const wasTaken = port === undefined && !one.isRunning() && output.err.includes('EADDRINUSE')
    if (!wasTaken || tries === 4) return one
  }
}

async function join(address, name, code) {
  const { token } = await new ServerLink({ server: address }).call('POST', '/api/join', { name, code })
  const link = new ServerLink({ server: address, token })
  return Object.assign(link, { user: await link.call('GET', '/api/me') })
}

const said = (id, text) => ({ id, kind: 'user', at: '2026-12-22T08:00:00.000Z', blocks: [{ t: 'text', text }] })

/** A session of theirs with these sentences in it, for the whole team unless `access` says otherwise. @returns its id */
async function share(person, title, sentences, access = { visibility: 'team', role: 'view' }) {
  person.hostId ??= (await person.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id
  const about = { hostId: person.hostId, sourceId: `source ${title}`, title, project: 'web', remote: '', branch: 'main', commit: '', version: '1' }
  const { id } = await person.call('POST', '/api/sessions', { ...about, shared: true, access })
  await person.call('PUT', `/api/sessions/${id}/items`, { items: sentences.map((text, at) => said(`${title} ${at}`, text)), currentFrom: 0 })
  return id
}

/** Its exit code. Whatever should have ended it and did not is no reason to wait for ever. */
const endOf = (server) => Promise.race([server.ended, sleep(20_000, 'it still runs', { ref: false })])
const texts = async (person, id) => (await person.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text)
const refused = (code) => (error) => error.code === code

test('the first start prints the code that makes the first person the administrator; once someone is in, a start prints none, and all is still there', async () => {
  const data = path.join(root, 'first', 'data')
  const first = await startServer(data)
  const codeIn = async (server) => (await until(() => /^第一个加入的人是管理员，邀请码：([0-9a-f]{20})$/m.exec(server.printed())))[1]
  const unused = await codeIn(first)
  assert.match(first.printed(), new RegExp(`^团队会话服务器：${first.address}，数据在 ${data}\n`))
  assert.equal((await stat(data)).mode & 0o777, 0o700, 'nobody else on that machine reads the sessions')
  assert.equal(await first.stop(), 0)

  const second = await startServer(data)
  const code = await codeIn(second)
  assert.notEqual(code, unused, 'nobody had joined')
  await assert.rejects(join(second.address, '安', unused), refused('bad_code'))
  const ann = await join(second.address, '安', code)
  assert.equal(ann.user.isAdmin, true)
  await assert.rejects(join(second.address, '博', code), refused('bad_code'), 'it works once')
  const bob = await join(second.address, '博', (await ann.call('POST', '/api/invites')).code)
  assert.equal(bob.user.isAdmin, false)
  const id = await share(ann, '修登录', ['一', '二'])
  assert.equal(await second.stop(), 0)

  const third = await startServer(data)
  for (const person of [ann, bob]) person.server = third.address
  assert.deepEqual([await ann.call('GET', '/api/me'), await texts(bob, id)], [ann.user, ['一', '二']])
  await assert.rejects(join(third.address, '晨', code), refused('bad_code'))
  assert.equal(await third.stop(), 0)
  assert.equal(third.printed(), `团队会话服务器：${third.address}，数据在 ${data}\n`, 'no code: there is an administrator')
})

test('stopping it the usual way ends it at once and without an error, whoever still waits for an answer, and all that it took is in the one data file', async () => {
  let data = path.join(root, 'stopped')
  let server = await startServer(data, { env: { SETUP_CODE: 'setup' } })
  const ann = await join(server.address, '安', 'setup')
  const ids = []
  for (const signal of ['SIGTERM', 'SIGINT']) {
    const leaving = new AbortController()
    const listening = Promise.all(['/api/events', `/api/hosts/${ann.hostId ??= (await ann.call('POST', '/api/hosts', { name: '电脑', place: 'local' })).id}/events`].map((where) => (
      new Promise((resolve) => void ann.listen(where, ({ type }) => type === 'connected' && resolve(), AbortSignal.any([stop.signal, leaving.signal])))
    )))
    await listening
    // The computer never answers this: the server would wait for 50 seconds.
    const waiting = ann.call('POST', `/api/hosts/${ann.hostId}/call`, { method: 'sessions.list' }).catch((error) => error.code)
    ids.push(await share(ann, `停在 ${signal} 之前`, ['刚写完']))
    const askedAt = Date.now()
    assert.equal(await server.stop(signal), 0, signal)
    assert.ok(Date.now() - askedAt < 20_000, `${signal} took ${Date.now() - askedAt} ms: for the call it would wait 50 seconds`)
    assert.equal(await waiting, 'unreachable', 'nobody is kept waiting for an answer that does not come')
    leaving.abort()
    assert.equal(server.complained(), '')

    // The one file is all there is to keep.
    assert.deepEqual(await readdir(data), [DATA_FILE])
    const copy = path.join(root, `copy after ${signal}`)
    await mkdir(copy)
    await copyFile(path.join(data, DATA_FILE), path.join(copy, DATA_FILE))
    data = copy
    server = await startServer(data)
    ann.server = server.address
    for (const id of ids) assert.deepEqual(await texts(ann, id), ['刚写完'], signal)
  }
  await server.stop()
})

test('a backup made as the README says, while the server runs, has all there was: what was said, who may read it, what a search finds, and the logins', { skip: !hasSqlite && 'there is no sqlite3 command here' }, async () => {
  const data = path.join(root, 'backed up')
  const server = await startServer(data, { env: { SETUP_CODE: 'setup' } })
  const ann = await join(server.address, '安', 'setup')
  const invited = async (name) => join(server.address, name, (await ann.call('POST', '/api/invites')).code)
  const [bob, cat] = [await invited('博'), await invited('晨')]
  const rules = await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 90 })
  const forBob = await share(ann, '给博的', ['退款的回调还没有接'], { visibility: 'people', grants: [{ userId: bob.user.id, role: 'edit' }] })
  const own = await share(ann, '自己留着的', ['回调的密钥放哪'], { visibility: 'private' })
  await texts(bob, forBob)
  /** What the server at `address` has, as each of the three sees it. */
  const allOf = async (address) => {
    for (const person of [ann, bob, cat]) person.server = address
    const found = async (person) => (await person.call('GET', `/api/sessions?search=${encodeURIComponent('回调')}`)).map(({ title, excerpt, canEdit }) => `${title}：${excerpt}${canEdit ? '，能发消息' : ''}`).sort()
    const seen = await ann.call('GET', `/api/sessions/${forBob}`)
    return {
      people: [await ann.call('GET', '/api/me'), await bob.call('GET', '/api/me'), await cat.call('GET', '/api/me')],
      said: [await texts(ann, forBob), await texts(bob, forBob), await texts(ann, own), await texts(cat, forBob).catch(({ code }) => code), await texts(bob, own).catch(({ code }) => code)],
      found: [await found(ann), await found(bob), await found(cat)],
      sharedWith: [seen.grants.map(({ name, role }) => `${name} ${role}`), seen.visits.map(({ name, kind }) => `${name} ${kind}`)],
      rules: await ann.call('GET', '/api/rules'),
      log: (await ann.call('GET', '/api/log')).map(({ name, text }) => name + text)
    }
  }
  const before = await allOf(server.address)
  assert.deepEqual([before.people.map(({ name }) => name), before.said, before.found, before.sharedWith, before.rules], [
    ['安', '博', '晨'],
    [['退款的回调还没有接'], ['退款的回调还没有接'], ['回调的密钥放哪'], 'not_found', 'not_found'],
    [['给博的：退款的回调还没有接，能发消息', '自己留着的：回调的密钥放哪，能发消息'].sort(), ['给博的：退款的回调还没有接，能发消息'], []],
    [['博 edit'], ['博 view']],
    rules
  ])

  await run('sqlite3', [DATA_FILE, '.backup 备份.db'], { cwd: data })
  const later = await share(ann, '备份以后的', ['回调接好了'])
  assert.deepEqual(await texts(cat, later), ['回调接好了'], 'the server goes on meanwhile')

  const restored = path.join(root, 'restored')
  await mkdir(restored)
  await copyFile(path.join(data, '备份.db'), path.join(restored, DATA_FILE))
  const second = await startServer(restored)
  assert.deepEqual(await allOf(second.address), before)
  await assert.rejects(texts(cat, later), refused('not_found'), 'what came after it is not in it')
  assert.equal(second.printed().includes('邀请码'), false)
  assert.deepEqual([await second.stop(), await server.stop()], [0, 0])
})

test('with its port taken it ends with an error that names the port; so it does when it may not write where its data is', async (t) => {
  const taken = createServer()
  await new Promise((resolve) => taken.listen(0, '127.0.0.1', resolve))
  try {
    const server = await startServer(path.join(root, 'no port'), { port: taken.address().port })
    assert.equal(await endOf(server), 1)
    assert.match(server.complained(), new RegExp(`address already in use 127\\.0\\.0\\.1:${taken.address().port}`))
    assert.equal(server.printed(), '', 'it never said that it runs')
  } finally {
    taken.close()
  }

  if (process.getuid() === 0) return t.diagnostic('as root, every folder can be written: that half is not tested')
  const locked = path.join(root, 'locked')
  await mkdir(locked)
  await chmod(locked, 0o500)
  try {
    for (const data of [locked, path.join(locked, 'inside')]) {
      const server = await startServer(data)
      assert.equal(await endOf(server), 1)
      assert.match(server.complained(), new RegExp(`^团队会话服务器没有启动：数据文件 ${path.join(data, DATA_FILE)} 打不开（.+）。请检查 DATA 指的文件夹对不对、运行服务器的账号能不能读写它`))
      assert.equal(server.printed(), '')
    }
  } finally {
    await chmod(locked, 0o700)
  }
})

test('a data file that is empty, or is no database, is left as it is: the server does not start, and begins no new team in its place', async () => {
  const files = {
    'an empty one': [Buffer.alloc(0), /^团队会话服务器没有启动：数据文件 (.+) 是空的。这里本来有数据的话，请换成备份；确实是第一次启动的话，删掉这个空文件再启动\n$/],
    'some text': [Buffer.from('这不是数据库\n'), /^团队会话服务器没有启动：数据文件 (.+) 打不开（file is not a database）。.*文件坏了的话，把它挪到别处，换成备份再启动\n$/],
    'what a broken disk leaves': [Buffer.from(Array.from({ length: 8_192 }, (_, at) => (at * 31 + 7) % 256)), /^团队会话服务器没有启动：数据文件 (.+) 打不开（file is not a database）。/]
  }
  for (const [name, [content, words]] of Object.entries(files)) {
    const data = path.join(root, name)
    const file = path.join(data, DATA_FILE)
    await mkdir(data)
    await writeFile(file, content)
    const server = await startServer(data)
    assert.equal(await endOf(server), 1, name)
    assert.equal(words.exec(server.complained())?.[1], file, `${name}: ${server.complained()}`)
    assert.equal(server.printed(), '', `${name}: no code for a first administrator`)
    assert.deepEqual([await readdir(data), (await readFile(file)).equals(content)], [[DATA_FILE], true], name)
  }
})

test('a database with 500 sessions and 50,000 things said in them is opened in a moment, also when all that an older server knew nothing of has to be added', async () => {
  const [SESSIONS, EACH, LIMIT] = [500, 100, 10_000]
  const folder = path.join(root, 'large')
  await mkdir(folder)
  const file = path.join(folder, DATA_FILE)
  const made = new Store(file)
  const owner = made.addUser('安', true)
  const hostId = made.saveHost({ id: null, userId: owner, name: '电脑', place: 'local' })
  const answer = (id, text) => ({ ...said(id, text), kind: 'assistant', model: 'claude-opus-5-6' })
  for (let n = 0; n < SESSIONS; n++) {
    const items = Array.from({ length: EACH }, (_, at) => (at % 2 ? answer(`${n} ${at}`, `第 ${n} 个会话的第 ${at} 句，是回答`) : said(`${n} ${at}`, `第 ${n} 个会话的第 ${at} 句`)))
    const about = { hostId, sourceId: `source ${n}`, title: `会话 ${n}`, project: 'web', remote: '', branch: 'main', commit: '', version: '1', state: 'closed' }
    made.shareSession(owner, about, { content: { items, currentFrom: 0 }, access: { visibility: 'team', role: 'view', grants: [] } })
  }
  made.close()

  /** How long opening takes, and what is there then. */
  const opened = () => {
    const startedAt = performance.now()
    const store = new Store(file)
    const took = performance.now() - startedAt
    const sessions = store.listSessions({ me: owner, limit: SESSIONS + 1 })
    const shown = sessions.map(({ title, messages, model, preview }) => `${title}：${messages} 句，${model}，${preview.text}`).sort()
    const found = store.listSessions({ me: owner, search: '第 499 个会话的第 99 句', limit: SESSIONS }).map(({ title }) => title)
    const last = store.readItems(sessions.find(({ title }) => title === '会话 250').id, { limit: 2 }).map(({ blocks }) => blocks[0].text)
    store.close()
    return { took, shown, found, last }
  }
  const asItIs = opened()
  assert.ok(asItIs.took < LIMIT, `opening took ${asItIs.took} ms`)
  assert.deepEqual([asItIs.shown.length, asItIs.shown[0], asItIs.found, asItIs.last], [SESSIONS, '会话 0：100 句，claude-opus-5-6，第 0 个会话的第 99 句，是回答', ['会话 499'], ['第 250 个会话的第 98 句', '第 250 个会话的第 99 句，是回答']])

  const older = new DatabaseSync(file)
  older.exec('DROP INDEX sessions_by_keeper')
  for (const column of ['gist', 'lost', 'env_missing', 'keeper_id', 'lost_at', 'mode']) older.exec(`ALTER TABLE sessions DROP COLUMN ${column}`)
  older.close()
  const upgraded = opened()
  assert.ok(upgraded.took < LIMIT, `opening what an older server left took ${upgraded.took} ms`)
  assert.deepEqual([upgraded.shown, upgraded.found, upgraded.last], [asItIs.shown, asItIs.found, asItIs.last])
})

test('with its disk full the server stays, shows what it has, and says why it takes nothing new; with room again it goes on by itself', { skip: !hasSmallDisks && 'this system does not let a test make a small disk' }, async () => {
  const data = path.join(root, 'small disk')
  await mkdir(data)
  const server = await startServer(data, { env: { SETUP_CODE: 'setup' }, through: ON_SMALL_DISK })
  /** The disk as the server sees it. */
  const disk = path.join('/proc', String(server.pid), 'root', data)
  const ann = await join(server.address, '安', 'setup')
  const bob = await join(server.address, '博', (await ann.call('POST', '/api/invites')).code)
  const id = await share(ann, '修登录', ['一'])
  const leaving = new AbortController()
  await new Promise((resolve) => void ann.listen(`/api/hosts/${ann.hostId}/events`, ({ type }) => type === 'connected' && resolve(), AbortSignal.any([stop.signal, leaving.signal])))
  const report = (state) => ann.call('PUT', `/api/sessions/${id}/state`, { hostId: ann.hostId, state, title: '修登录', branch: 'main', commit: '' })
  const seen = async () => {
    const { state, lastState } = await bob.call('GET', `/api/sessions/${id}`)
    return `${state}${lastState ? `, last ${lastState}` : ''}`
  }
  await report('working')
  assert.deepEqual([await texts(bob, id), await seen()], [['一'], 'working'])

  await assert.rejects(writeFile(path.join(disk, 'something large'), Buffer.alloc(8 * 1024 * 1024)), { code: 'ENOSPC' })
  const full = { status: 500, code: 'error', message: '团队服务器的磁盘满了，现在存不了新内容。请联系管理员腾出空间，之后再试一次' }
  await assert.rejects(share(ann, '新的', ['二']), full)
  await assert.rejects(ann.call('PUT', `/api/sessions/${id}/items`, { items: [said('修登录 0', '一'), said('more', '三'.repeat(50_000))], currentFrom: 0 }), full)
  await assert.rejects(report('idle'), full)
  assert.deepEqual([await texts(bob, id), await seen()], [['一'], 'working'], 'what is there can be read, and nothing is there by half')

  // Nobody waits for an answer when a computer goes away: an error then used to end the server for everyone.
  leaving.abort()
  await until(async () => !(await ann.call('GET', '/api/hosts'))[0].online)
  await until(() => /^Error: database or disk is full$/m.test(server.complained()))
  assert.deepEqual([server.isRunning(), await seen()], [true, 'working'])

  await rm(path.join(disk, 'something large'))
  const later = await share(ann, '后来的', ['四'])
  assert.deepEqual([await texts(bob, later), (await bob.call('GET', '/api/sessions')).map(({ title }) => title).sort()], [['四'], ['修登录', '后来的'].sort()])
  await until(async () => (await seen()) === 'closed, last working', 40_000) // it tries every ten seconds
  assert.equal(await server.stop(), 0)
})
