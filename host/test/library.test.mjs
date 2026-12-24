/**
 * Sharing, asked for the way Orca asks, and keeping up to date what is shared: through a real team
 * server, by the program on a computer. What goes wrong does so between that program and the server.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, afterEach, before, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp } from '../../server/app.mjs'
import { Store } from '../../server/store.mjs'
import { startClaude, startProxy } from '../../test/stand-ins.mjs'
import { cleanTextAgain } from '../clean.mjs'
import { Host } from '../host.mjs'
import { ServerError, ServerLink } from '../link.mjs'

const SESSION = '11111111-2222-4333-8444-555555555555'
const TEAM = { visibility: 'team', role: 'view', grants: [] }
/** The requests that carry the content of a session. */
const isUpload = (method, where) => /^\/api\/(sessions\/[^/]+\/items|calls\/[^/]+\/share)$/.test(where)
/** The computer looks every five seconds for sessions that changed. */
const A_LOOK_AROUND = 6_500
const environment = { ...process.env }
let home
let cwd
let app
let store
let link
let ann
let bob
let host
let stop
let last
/** A server that never answers. */
let silent

/** The connection of ann's computer. `before` and `after` a request, a test can step in; what they throw is what the computer sees. */
class ShakyLink extends ServerLink {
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
async function startHost(chats) {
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

const fileOf = (sessionId = SESSION) => path.join(home, '.claude', 'projects', '-web', `${sessionId}.jsonl`)
/** Adds something that ann said to her session file. */
function say(words, sessionId = SESSION, more = {}) {
  mkdirSync(path.dirname(fileOf()), { recursive: true })
  appendFileSync(fileOf(sessionId), lineOf(words, sessionId, more))
}
function lineOf(words, sessionId = SESSION, more = {}) {
  const record = { type: 'user', uuid: words, parentUuid: sessionId === SESSION ? last : null, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId, version: '1', message: { role: 'user', content: words }, ...more }
  if (sessionId === SESSION) last = record.uuid
  return `${JSON.stringify(record)}\n`
}

/** Adds that Claude looked something up, and what it got. */
function sayResult(content) {
  say('看一下', SESSION, { type: 'assistant', message: { id: 'm1', model: 'm', role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'cat notes' } }] } })
  say('结果', SESSION, { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content }] } })
}
/** Adds a compaction: of results from before it, the beginning is kept. */
function compact() {
  say('边界', SESSION, { type: 'system', subtype: 'compact_boundary', parentUuid: null, message: undefined })
  say('摘要', SESSION, { isCompactSummary: true })
}
/** That result, as others read it. */
const resultIn = async (sharedId) => (await bob.call('GET', `/api/sessions/${sharedId}/items`)).flatMap(({ blocks }) => blocks).find(({ t }) => t === 'result')

/** On the server, that result is as an older program left it, and what was said since is the same. */
async function leaveResultAs(sharedId, text) {
  const stored = (await bob.call('GET', `/api/sessions/${sharedId}/items`)).map(({ seq, ...item }) => item)
  const asLeftThen = (block) => (block.t === 'result' ? { t: 'result', id: block.id, text } : block)
  store.replaceItems(sharedId, stored.map((item) => ({ ...item, blocks: item.blocks.map(asLeftThen) })), stored.findIndex(({ kind }) => kind === 'summary'))
}

/** Gives the session a title: `custom-title` is its owner's, `ai-title` the AI's. */
const name = (type, title) => appendFileSync(fileOf(), `${JSON.stringify({ type, [type === 'custom-title' ? 'customTitle' : 'aiTitle']: title, sessionId: SESSION })}\n`)

const share = async (access = TEAM, sessionId = SESSION) => (await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId, access } })).value
const seenBy = (person) => person.call('GET', '/api/sessions')
const texts = async (person, id) => (await person.call('GET', `/api/sessions/${id}/items`)).map(({ blocks }) => blocks[0].text).join()
const collect = () => ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })

async function until(check) {
  for (const end = Date.now() + 20_000; Date.now() < end; await sleep(50)) {
    const found = await check()
    if (found) return found
  }
  throw new Error(`Did not happen: ${check}`)
}

/** What can happen to the request with the content before the server has all of it. */
const FAILURES = {
  'the server refuses it': () => {
    throw new ServerError(413, 'too_large', '这个会话太大了')
  },
  'the connection breaks': () => {
    throw new ServerError(0, 'unreachable', '连不上服务器')
  },
  'it takes too long': () => ({ instead: silent })
}
test('when a session cannot be uploaded while it is shared, it is as if nobody had shared it', async () => {
  for (const [what, failure] of Object.entries(FAILURES)) {
    link.before = (...request) => (isUpload(...request) ? failure() : undefined)
    await assert.rejects(share(), /^Error: 没有共享成功/, what)
    assert.deepEqual(await seenBy(ann), [], `no title either when ${what}`)
  }
  link.before = () => {}
  say('二')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [])
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一,二', 'it can be shared after all')
})

test('sharing that fails does not bring back what its owner removed for good', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  await until(async () => await texts(ann, id) === '一')
  await ann.call('DELETE', `/api/sessions/${id}`)
  link.before = (...request) => (isUpload(...request) ? FAILURES['the connection breaks']() : undefined)
  await assert.rejects(share())
  link.before = () => {}
  say('二')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [])
})

test('a collected session that could not be shared stays its owner’s alone, and is kept up to date', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  await until(async () => await texts(ann, id) === '一')
  link.before = (...request) => (isUpload(...request) ? FAILURES['the connection breaks']() : undefined)
  await assert.rejects(share())
  link.before = () => {}
  say('二')
  await until(async () => await texts(ann, id) === '一,二')
  assert.deepEqual([(await seenBy(ann)).map(({ visibility }) => visibility), await seenBy(bob)], [['private'], []])
})

test('sessions are collected and kept up to date although another account’s folder cannot be read', { skip: process.getuid?.() === 0 }, async () => {
  const closed = path.join(home, '.claude-accounts', 'second', 'projects')
  mkdirSync(closed, { recursive: true })
  chmodSync(closed, 0)
  try {
    await collect()
    const { id } = await until(async () => (await seenBy(ann))[0])
    say('二')
    await until(async () => await texts(ann, id) === '一,二')
  } finally {
    chmodSync(closed, 0o700)
  }
})

test('its owner hears that a session is shared although the answer to the computer was lost', async () => {
  let lost = 0
  link.after = (...request) => {
    if (!isUpload(...request) || lost++ > 0) return
    throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  const { sharedId } = await share()
  assert.deepEqual((await seenBy(bob)).map(({ id }) => id), [sharedId])
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
})

test('nothing of a session is on the server before it is shared', async () => {
  link.before = async (...request) => {
    if (isUpload(...request)) assert.deepEqual([await seenBy(ann), await seenBy(bob)], [[], []])
  }
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一')
})

test('what was said arrives letter for letter, whatever characters are in it, with the session and after it', async () => {
  const said = [
    '表情 👩‍💻🎉，分行符 \u2028 和 \u2029，零宽\u200b字符，生僻字 𠮷', 'مرحبا بالعالم، كيف الحال؟ עברית', '尖括号 <b>粗</b> <!-- 注释 --> & &amp; "引号" \'单引号\' 反斜杠 \\n \\u0041',
    '反引号 `npm test` 和\n```js\nconst a = `${1 + 1}`\n```', '制表符\t和 \r\n 回车换行，结尾有 % _ * 这些'
  ]
  for (const words of said.slice(0, 3)) say(words)
  const { sharedId } = await share()
  for (const words of said.slice(3)) say(words)
  const read = async () => (await bob.call('GET', `/api/sessions/${sharedId}/items`)).map(({ blocks }) => blocks[0].text)
  await until(async () => (await read()).length === said.length + 1)
  assert.deepEqual(await read(), ['一', ...said])
})

test('of a long result from before a compaction, the beginning is kept, and how much more there was', async () => {
  const long = '长'.repeat(30_000)
  sayResult(long)
  compact()
  say('接着问')
  const { sharedId } = await share()
  const result = await resultIn(sharedId)
  assert.deepEqual([result.text, result.more], [long.slice(0, 2_000), 28_000])
})

// A result of more than 200,000 characters is cut twice: to 200,000 when it is cleaned, and to 2,000 for the compaction.
test('of a result so long that it was cut before, from before a compaction, how much more there was counts all of it', async () => {
  const long = '长'.repeat(250_000)
  sayResult(long)
  compact()
  say('接着问')
  const { sharedId } = await share()
  const result = await resultIn(sharedId)
  assert.deepEqual([result.text, result.more], [long.slice(0, 2_000), 248_000])
})

test('a result says how much of it is not there from the first cut on, and still does when a compaction comes after it was shared and the server’s copy of it is kept', async () => {
  const secret = 'tulip-4-maple'
  env(`DB_PASSWORD=${secret}\n`)
  /** How long it is once the password is left out. */
  const all = HIDDEN.length + 1 + 250_000
  sayResult(`${secret} ${'长'.repeat(250_000)}`)
  const { sharedId } = await share()
  /** The beginning of the result as others read it, how much of it is there, and how long it says that it was. */
  const result = async () => {
    const { text, more } = await resultIn(sharedId)
    return [text.slice(0, HIDDEN.length + 2), text.length, text.length + more]
  }
  assert.deepEqual(await result(), [`${HIDDEN} 长`, 200_000, all])
  // The password is not in the `.env` any more: the item stays as the server has it, and is cut again for the compaction.
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    fromOlderProgram(known)
    rmSync(path.join(cwd, '.env'))
    compact()
  }))
  assert.deepEqual(await result(), [`${HIDDEN} 长`, 2_000, all])
})

test('what is said while a session is uploaded arrives as well, all of it once and in order, without sending everything again', async () => {
  let said = 0
  const go = (count) => {
    for (const end = said + count; said < end;) say(`第 ${said++} 句`)
  }
  /** Claude has written only a part of a line, up to the middle of a character. @returns what writes the rest of it */
  const begin = () => {
    const line = Buffer.from(lineOf(`第 ${said++} 句`))
    const cut = line.indexOf(Buffer.from('句')) + 1
    appendFileSync(fileOf(), line.subarray(0, cut))
    return () => appendFileSync(fileOf(), line.subarray(cut))
  }
  rmSync(fileOf())
  last = null
  go(300)
  let finish = begin() // so the file is read with half a line at its end: for the first lot, and twice for what is new
  const uploads = []
  link.before = (method, where) => {
    if (!isUpload(method, where)) return
    uploads.push(method)
    finish()
    go(20)
    finish = uploads.length < 3 ? begin() : () => {}
  }
  const { sharedId } = await share()
  await until(() => uploads.length === 4)
  link.before = (method, where) => void (isUpload(method, where) && uploads.push(method))
  go(5)
  const all = async () => {
    const found = await bob.call('GET', `/api/sessions/${sharedId}/items?limit=200`)
    for (let more = found; more.length === 200;) found.unshift(...more = await bob.call('GET', `/api/sessions/${sharedId}/items?limit=200&before=${found[0].seq}`))
    return found.map(({ blocks }) => blocks[0].text)
  }
  await until(async () => (await all()).at(-1) === `第 ${said - 1} 句`)
  assert.deepEqual(await all(), Array.from({ length: said }, (_, at) => `第 ${at} 句`))
  assert.deepEqual([...new Set(uploads)], ['POST'], 'the first one took everything in, the others brought what was new')
})

test('a session whose file has just been deleted cannot be shared, and others can', async () => {
  const other = crypto.randomUUID()
  say('别的', other)
  assert.ok((await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'sessions.list' })).value.some(({ id }) => id === SESSION))
  rmSync(fileOf())
  await assert.rejects(share(), /^Error: 没有共享成功：没有找到这个会话的文件$/)
  assert.deepEqual(await seenBy(ann), [])
  assert.equal(await texts(bob, (await share(TEAM, other)).sharedId), '别的')
})

test('a session in which nothing was said yet is not shared, and one that begins with a picture is', async () => {
  writeFileSync(fileOf(), `${JSON.stringify({ type: 'ai-title', aiTitle: '还没说话', cwd, sessionId: SESSION })}\n`)
  await assert.rejects(share(), /^Error: 没有共享成功：这个会话还没有内容$/)
  assert.deepEqual(await seenBy(ann), [])
  rmSync(fileOf())
  const picture = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'eA==' } }
  say('图', SESSION, { message: { role: 'user', content: [picture, { type: 'text', text: '按钮歪了' }] } })
  const { sharedId } = await share()
  assert.deepEqual((await seenBy(bob)).map(({ id, title }) => [id, title]), [[sharedId, '按钮歪了']])
})

test('a session that is removed while it is uploaded is not shared, and does not come back empty', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  await until(async () => await texts(ann, id) === '一')
  link.before = async (...request) => {
    if (isUpload(...request)) await ann.call('DELETE', `/api/sessions/${id}`)
  }
  say('二')
  await assert.rejects(share(), /^Error: 没有共享成功：上传时这个会话被删除了/)
  link.before = () => {}
  say('三')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await seenBy(ann), await seenBy(bob)], [[], []])
})

test('a session that is removed the moment the server has all of it does not come back empty', async () => {
  let id = null
  link.after = async (...request) => {
    if (!isUpload(...request) || id) return
    id = (await seenBy(ann))[0].id
    await ann.call('DELETE', `/api/sessions/${id}`)
  }
  const { sharedId } = await share()
  await until(() => id)
  assert.equal(sharedId, id, 'it was shared, and removed after that')
  say('二')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await seenBy(ann), await seenBy(bob)], [[], []])
})

test('a session that its owner stops sharing the moment a teammate’s computer comes for it is not copied there', async () => {
  // A session of bob's, from a computer of his that this test stands in for.
  const { id: bobs } = await bob.call('POST', '/api/hosts', { name: '博的电脑', place: 'ssh:b' })
  await new Promise((resolve) => void bob.listen(`/api/hosts/${bobs}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  const { id } = await bob.call('POST', '/api/sessions', { hostId: bobs, sourceId: crypto.randomUUID(), title: '博的会话', project: 'web', shared: true, access: TEAM })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId: bobs, items: [{ id: 'b1', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '博说的' }] }], currentFrom: 0 })
  const takeOver = () => ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'takeover', params: { sharedId: id, cwd } })
  const told = []
  void bob.listen('/api/events', (event) => told.push(event), stop.signal)
  link.before = async (method, where) => {
    if (where.endsWith('/takeover')) await bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  }
  await assert.rejects(takeOver(), /^Error: 没有找到，可能已经停止共享$/)
  assert.deepEqual(readdirSync(path.join(home, '.claude', 'projects')), ['-web'], 'no file of it is on her computer')
  assert.deepEqual(told.filter(({ type }) => type === 'notice'), [], 'and its owner does not hear that it was taken over')
})

test('a session that is shared again goes on as the same one', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  assert.equal((await share()).sharedId, id)
  say('二')
  await until(async () => await texts(bob, id) === '一,二')
  const { sharedId } = await share({ visibility: 'team', role: 'edit', grants: [] })
  assert.deepEqual((await seenBy(bob)).map((session) => [session.id, session.canEdit]), [[sharedId, true]])
  assert.equal(await texts(bob, id), '一,二')
})

test('a session that is shared again right after that was stopped is followed as before', async () => {
  const stopSharing = (id) => ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  const { sharedId: first } = await share()
  await stopSharing(first)
  const { sharedId } = await share()
  assert.deepEqual((await seenBy(bob)).map(({ id }) => id), [sharedId])
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')

  await collect() // from now on, its owner keeps it when they stop
  await stopSharing(sharedId)
  assert.deepEqual([(await seenBy(ann)).map(({ id }) => id), await seenBy(bob)], [[sharedId], []])
  assert.equal((await share()).sharedId, sharedId)
  assert.equal(await texts(bob, sharedId), '一,二')
  say('三')
  await until(async () => await texts(bob, sharedId) === '一,二,三')
})

test('a team server from before sessions were shared in one step still gets them', async () => {
  link.isOldServer = true
  const { sharedId } = await share()
  assert.deepEqual([(await seenBy(bob)).map(({ id }) => id), await texts(bob, sharedId)], [[sharedId], '一'])
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
})

test('when sharing in steps fails half-way, only its owner sees what an older server keeps of it, and it can be shared after all', async () => {
  link.isOldServer = true
  link.before = (...request) => (isUpload(...request) ? FAILURES['the connection breaks']() : undefined)
  await assert.rejects(share(), /^Error: 没有共享成功/)
  link.before = () => {}
  await until(async () => (await seenBy(ann)).length === 1)
  const [{ id, visibility }] = await seenBy(ann)
  assert.deepEqual([visibility, await seenBy(bob)], ['private', []])
  assert.equal((await share()).sharedId, id)
  assert.equal(await texts(bob, id), '一')
})

test('its owner is asked first about a project whose .env is gone, whatever the team server is', async () => {
  rmSync(cwd, { recursive: true })
  for (const isOld of [true, false]) {
    link.isOldServer = isOld
    const ask = (how) => ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId: SESSION, access: TEAM, ...how } })
    assert.equal((await ask({ askFirst: true })).value.sharedId, null)
    assert.deepEqual(await seenBy(ann), [])
    const { sharedId } = (await ask({ askFirst: false })).value
    assert.equal(await texts(bob, sharedId), '一')
    await until(async () => (await ann.call('GET', `/api/sessions/${sharedId}`)).envMissing)
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
  }
})

test('its owner is asked first, too, while the .env of a project is there and may not be read', { skip: process.getuid?.() === 0 }, async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  chmodSync(path.join(cwd, '.env'), 0)
  say(`用 ${PASSWORD} 连`)
  const ask = async () => (await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId: SESSION, access: TEAM, askFirst: true } })).value
  assert.equal((await ask()).sharedId, null)
  assert.deepEqual(await seenBy(ann), [], 'nothing is there before she has decided')
  chmodSync(path.join(cwd, '.env'), 0o600)
  const { sharedId } = await ask()
  assert.deepEqual([await texts(bob, sharedId), (await ann.call('GET', `/api/sessions/${sharedId}`)).envMissing], [`一,用 ${HIDDEN} 连`, false], 'once it can be read, there is nothing to ask')
})

// The `.env` is in a folder of the project that this program may not look into: the password in it is not known.
test('its owner is asked first, too, while a folder of the project is there and may not be looked into', { skip: process.getuid?.() === 0 }, async () => {
  const closed = path.join(cwd, 'deploy')
  mkdirSync(closed)
  writeFileSync(path.join(closed, '.env'), `DB_PASSWORD=${PASSWORD}\n`)
  chmodSync(closed, 0)
  say(`用 ${PASSWORD} 连`)
  try {
    const { sharedId } = (await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId: SESSION, access: TEAM, askFirst: true } })).value
    assert.deepEqual([sharedId, await seenBy(bob)], [null, []], 'nothing is there before she has decided')
  } finally {
    chmodSync(closed, 0o700) // or the folder cannot be removed after the test
  }
})

test('a session whose .env cannot be read is collected all the same, for its owner alone, who is told that passwords may be left in it', { skip: process.getuid?.() === 0 }, async () => {
  /** What its owner gets to know about the one session of hers that says this. */
  const stored = async (words) => {
    const sessions = await Promise.all((await seenBy(ann)).map(async ({ id }) => ({ ...await ann.call('GET', `/api/sessions/${id}`), said: await texts(ann, id) })))
    return sessions.find(({ said }) => said.endsWith(words))
  }
  env(`DB_PASSWORD=${PASSWORD}\n`)
  chmodSync(path.join(cwd, '.env'), 0)
  say(`用 ${PASSWORD} 连`)
  await collect()
  const { id, visibility } = await until(async () => (await stored(`用 ${PASSWORD} 连`))?.envMissing && stored(`用 ${PASSWORD} 连`))
  assert.deepEqual([visibility, await seenBy(bob)], ['private', []])
  chmodSync(path.join(cwd, '.env'), 0o600)
  await until(async () => (await ann.call('GET', `/api/sessions/${id}`)).envMissing === false)
  assert.equal(await texts(ann, id), `一,用 ${HIDDEN} 连`, 'once it can be read, what it says is left out, and she is not warned any more')

  // The computer has seen which repository the folder belongs to, so a session there is collected after the folder is gone.
  const later = '99999999-2222-4333-8444-555555555555'
  rmSync(cwd, { recursive: true })
  say(`还是 ${PASSWORD}`, later)
  const gone = await until(() => stored(`还是 ${PASSWORD}`))
  await until(async () => (await ann.call('GET', `/api/sessions/${gone.id}`)).envMissing)
  assert.deepEqual([gone.visibility, await seenBy(bob)], ['private', []])
})

/** Whether Claude has the session open. This very process stands in for Claude. */
function claude(status) {
  const file = path.join(home, '.claude', 'sessions', `${process.pid}.json`)
  mkdirSync(path.dirname(file), { recursive: true })
  if (status) writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId: SESSION, status }))
  else rmSync(file)
}
const isState = (id, state) => until(async () => (await bob.call('GET', `/api/sessions/${id}`)).state === state)

/** Notes when requests with content are made; `treat` can throw at one of them. */
function watchUploads(treat = () => {}) {
  const uploads = []
  link.before = (method, where, { sentAt } = {}) => {
    if (!isUpload(method, where)) return
    uploads.push({ method, where, at: Date.now(), sentAt })
    return treat(uploads.at(-1), uploads)
  }
  return uploads
}

test('when the server lacks some of a session, it gets all of it at once, and once', async () => {
  say('二')
  say('三')
  const { sharedId } = await share()
  await sleep(1_500)
  store.replaceItems(sharedId, store.currentItems(sharedId).slice(0, 1), 0) // as if from a backup
  const uploads = watchUploads()
  const said = Date.now()
  say('四')
  await until(async () => await texts(bob, sharedId) === '一,二,三,四')
  assert.ok(Date.now() - said < 5_000)
  await sleep(1_500)
  assert.deepEqual(uploads.map(({ method }) => method), ['POST', 'PUT'])
  say('五')
  await until(async () => await texts(bob, sharedId) === '一,二,三,四,五')
  assert.equal(uploads.length, 3, 'only what is new again')
  await share(TEAM)
  assert.match(uploads.at(-1).where, /share$/)
  assert.ok(uploads.every(({ at, sentAt }) => Math.abs(at - sentAt) < 1_000), 'and with each of them what the clock is at here')
})

test('one failure is made up for in a moment; when it goes on, the pauses get longer, and nobody else waits', async () => {
  const other = '99999999-2222-4333-8444-555555555555'
  say('别的', other)
  const [{ sharedId }, { sharedId: otherId }] = [await share(), await share(TEAM, other)]
  const fail = () => {
    throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  watchUploads((_, uploads) => uploads.length === 1 && fail())
  const said = Date.now()
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
  assert.ok(Date.now() - said < 6_000)

  const uploads = watchUploads(({ where }) => where.includes(sharedId) && fail())
  say('三')
  await until(() => uploads.length === 1)
  say('另一句', other)
  await until(async () => (await texts(bob, otherId)).endsWith('另一句'))
  assert.ok(Date.now() - uploads[0].at < 3_000)
  const failed = () => uploads.filter(({ where }) => where.includes(sharedId))
  await until(() => failed().length === 3)
  const [first, second] = [1, 2].map((at) => failed()[at].at - failed()[at - 1].at)
  assert.ok(first >= 3_000 && second >= 1.8 * first - 1_500, `${first} and then ${second}`)
  link.before = () => {}
  await until(async () => await texts(bob, sharedId) === '一,二,三')
})

test('while hundreds of older sessions are collected for the first time, a session that others follow stays up to date', async () => {
  claude('busy')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  for (let at = 0; at < 300; at++) {
    const [id, lastUsed] = [crypto.randomUUID(), new Date(Date.now() - (1 + at % 20) * 86_400_000)]
    say(`旧会话 ${at}`, id)
    utimesSync(fileOf(id), lastUsed, lastUsed)
  }
  const stored = async () => (await ann.call('GET', '/api/sessions?limit=1000')).length
  await collect()
  await until(async () => await stored() > 10) // it is at it
  const waits = []
  for (const words of ['二', '三', '四']) {
    const said = Date.now()
    say(words)
    await until(async () => (await texts(bob, sharedId)).endsWith(words))
    waits.push(Date.now() - said)
  }
  assert.ok(await stored() < 301, 'and still is')
  assert.ok(Math.max(...waits) < 5_000, `took ${waits} ms`)
})

test('however long the trouble lasts, it is tried again within an hour', async () => {
  const { sharedId } = await share()
  const uploads = watchUploads(() => FAILURES['the connection breaks']())
  const { now } = Date
  let ahead = 0
  Date.now = () => now() + ahead
  try {
    say('二')
    for (let failures = 1, delay = 3_000; failures <= 13; failures++) {
      await until(() => uploads.length === failures)
      await sleep(100) // until that is noted
      if (failures < 13) ahead += delay
      delay = Math.min(2 * delay, 3_600_000)
    }
    ahead += 3_500_000
    await sleep(3_000)
    assert.equal(uploads.length, 13)
    link.before = () => {}
    ahead += 100_000
    await until(async () => await texts(bob, sharedId) === '一,二')
  } finally {
    Date.now = now
  }
})

test('when the file of a session is gone, it is shown as closed, and what is there stays', async () => {
  claude('busy')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  const content = readFileSync(fileOf())
  const said = last
  rmSync(fileOf())
  const gone = Date.now()
  claude(null)
  await isState(sharedId, 'closed')
  assert.ok(Date.now() - gone < 4_000, 'without waiting for anything else')
  await sleep(A_LOOK_AROUND)
  const requests = []
  link.before = (method, where) => void requests.push(`${method} ${where}`)
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([requests, await texts(bob, sharedId)], [[], '一'], 'nothing is tried again')

  writeFileSync(fileOf(), content)
  last = said
  say('回来了')
  claude('idle')
  await until(async () => await texts(bob, sharedId) === '一,回来了')
  await isState(sharedId, 'idle')
})

test('when the file of a session is written anew and shorter, the others see what is in it now, and what is said after that', async () => {
  say('二')
  say('三')
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一,二,三')
  await sleep(1_500) // the computer has read all of it, and follows it
  last = null
  writeFileSync(fileOf(), lineOf('重新写的'))
  await until(async () => await texts(bob, sharedId) === '重新写的')
  say('接着说')
  await until(async () => await texts(bob, sharedId) === '重新写的,接着说')
  assert.deepEqual((await seenBy(bob)).map(({ id, messages }) => [id, messages]), [[sharedId, 2]])
})

test('a session without a file is closed for the others even if Claude still runs', async () => {
  claude('busy')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  renameSync(fileOf(), `${fileOf()}.away`)
  await isState(sharedId, 'closed')
  await sleep(A_LOOK_AROUND)
  assert.equal((await bob.call('GET', `/api/sessions/${sharedId}`)).state, 'closed')
  renameSync(`${fileOf()}.away`, fileOf())
  await isState(sharedId, 'working')
})

test('whether a session is open is told although its content cannot be uploaded, and the other way round', async () => {
  claude('busy')
  const { sharedId } = await share()
  await isState(sharedId, 'working')
  watchUploads(() => FAILURES['the server refuses it']())
  say('太大了')
  appendFileSync(fileOf(), `${JSON.stringify({ type: 'custom-title', customTitle: '新标题' })}\n`)
  await sleep(2_500)
  claude(null)
  const closed = Date.now()
  await isState(sharedId, 'closed')
  assert.ok(Date.now() - closed < 4_000)
  claude('idle')
  await isState(sharedId, 'idle')
  const { title } = await bob.call('GET', `/api/sessions/${sharedId}`)
  assert.equal(title, '新标题', 'it does not go back to an old title either')

  link.before = (method, where) => {
    if (where.endsWith('/state')) throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  claude('busy')
  await sleep(1_500)
  say('接着说')
  await until(async () => await texts(bob, sharedId) === '一,太大了,接着说')
  assert.equal((await bob.call('GET', `/api/sessions/${sharedId}`)).state, 'idle')
  link.before = () => {}
  await isState(sharedId, 'working')
})

test('a session that is closed just when its computer says that it is open is not open for the others for ever', async () => {
  const { sharedId } = await share()
  await isState(sharedId, 'closed')
  claude('busy')
  await isState(sharedId, 'working')
  await restartHost(() => {
    let isFirst = true
    link.before = (method, where) => {
      if (!isFirst || !where.endsWith('/state')) return
      isFirst = false
      claude(null)
    }
  })
  await until(async () => (await bob.call('GET', `/api/sessions/${sharedId}`)).state === 'working')
  await isState(sharedId, 'closed')
  assert.equal(await texts(bob, sharedId), '一')
})

test('a computer that is about to count for a session does not give up when its first upload fails', async () => {
  const { id: other } = await ann.call('POST', '/api/hosts', { name: '另一台', place: 'ssh:x' })
  await new Promise((resolve) => void ann.listen(`/api/hosts/${other}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  const { id } = await ann.call('POST', '/api/sessions', { hostId: other, sourceId: SESSION, title: '登录', project: 'web', shared: true, access: TEAM })
  await ann.call('PUT', `/api/sessions/${id}/items`, { hostId: other, items: [{ id: '旧', kind: 'user', at: '2026-01-01T00:00:00.000Z', blocks: [{ t: 'text', text: '旧' }] }], currentFrom: 0 })
  await sleep(6_000) // nothing about the file is new any more
  claude('idle')
  const uploads = watchUploads((_, uploads) => uploads.length === 1 && FAILURES['the connection breaks']())
  await collect()
  await until(async () => await texts(bob, id) === '一')
  assert.deepEqual(uploads.map(({ method }) => method), ['PUT', 'PUT'])
  assert.equal((await ann.call('GET', `/api/sessions/${id}`)).hostId, host.id)
  claude('busy')
  await isState(id, 'working')
})

test('an open session from an older program is followed again, also when its folder is gone', async () => {
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  const notes = path.join(home, '.orca-team-sessions', 'desktop.json')
  const noted = () => JSON.parse(readFileSync(notes, 'utf8'))
  await until(() => noted().known[SESSION])
  stop.abort()
  await host.ended
  const state = noted()
  delete state.known[SESSION].cleaned
  writeFileSync(notes, JSON.stringify(state))
  rmSync(cwd, { recursive: true })
  await startHost()
  claude('busy')
  await isState(sharedId, 'working')
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
})

const PASSWORD = 'hunter2hunter2xyz'
const HIDDEN = '[REDACTED:env:DB_PASSWORD]'
const env = (text) => writeFileSync(path.join(cwd, '.env'), text)
const notesFile = () => path.join(home, '.orca-team-sessions', 'desktop.json')

/** Starts the program once more; `change` happens while it does not run, and can change what it noted about the session. */
async function restartHost(change, chats) {
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.size > 0)
  stop.abort()
  await host.ended
  const notes = JSON.parse(readFileSync(notesFile(), 'utf8'))
  await change(notes.known[SESSION], notes)
  writeFileSync(notesFile(), JSON.stringify(notes))
  await startHost(chats)
}
const fromOlderProgram = (known) => delete known.cleaned
/** All that bob can see of it. Here, the words also are the ids of the items. */
const everything = async (id) => JSON.stringify([await seenBy(bob), await texts(bob, id)])

test('what was left out of a session once stays out, whatever became of the .env since', async () => {
  const other = path.join(home, 'pay')
  mkdirSync(other)
  writeFileSync(path.join(other, '.env'), 'PAY_PASSWORD=pay-indigo-23\n')
  const changes = {
    'the file is gone': () => rmSync(path.join(cwd, '.env')),
    'it has another password now': () => env('DB_PASSWORD=brand-new-88\n'),
    'the folder is gone': () => rmSync(cwd, { recursive: true })
  }
  env(`DB_PASSWORD=${PASSWORD}\n`)
  const first = `我用的是 ${PASSWORD} 这个`
  rmSync(fileOf())
  last = null
  say(first)
  say(`${PASSWORD}${PASSWORD}，还有 pay-indigo-23`)
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), `我用的是 ${HIDDEN} 这个,${HIDDEN}${HIDDEN}，还有 pay-indigo-23`)
  for (const [what, change] of Object.entries(changes)) {
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      change()
    }))
    assert.equal((await everything(sharedId)).includes(PASSWORD), false, what)
  }
  assert.equal((await seenBy(bob))[0].title, `我用的是 ${HIDDEN} 这个`)
  say(`还是 ${PASSWORD}`)
  await until(async () => (await texts(bob, sharedId)).endsWith(`还是 ${HIDDEN}`))
})

test('what was left out stays out, too, when an open session goes on after its .env changed', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`暗号 ${PASSWORD} 能用`)
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  await restartHost(() => {
    env('')
    say(`又说了 ${PASSWORD}`)
  })
  await until(async () => (await bob.call('GET', `/api/sessions/${sharedId}/items`)).length === 3)
  assert.equal((await everything(sharedId)).includes(PASSWORD), false)
  await share({ visibility: 'team', role: 'edit', grants: [] })
  assert.equal((await everything(sharedId)).includes(PASSWORD), false, 'nor when it is shared once more')
})

test('a password that is written into the .env after it was said is gone from the server seconds later, though nothing more is said', async () => {
  sayFirst(`暗号 ${PASSWORD} 能用`)
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), `暗号 ${PASSWORD} 能用`, 'nothing told yet that it is one')
  await sleep(1_500) // the computer has read all of it, and follows it
  const written = Date.now()
  env(`DB_PASSWORD=${PASSWORD}\n`)
  await until(async () => !(await everything(sharedId)).includes(PASSWORD))
  assert.ok(Date.now() - written < 2 * A_LOOK_AROUND, `took ${Date.now() - written} ms`)
  assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`暗号 ${HIDDEN} 能用`, `暗号 ${HIDDEN} 能用`])
  const uploads = watchUploads()
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(uploads, [], 'and it is not brought again and again')
})

/** Begins the session file anew. */
function sayFirst(words, more) {
  rmSync(fileOf())
  last = null
  say(words, SESSION, more)
}
/** Waits until the program that `work` starts has brought the session anew, and a moment longer: its title comes after that. */
async function untilBroughtAgain(id, work) {
  const broughtBy = []
  link.after = (method, where) => void (method !== 'GET' && where === `/api/sessions/${id}/items` && broughtBy.push(host))
  await work()
  await until(() => broughtBy.includes(host))
  await sleep(1_500)
}

test('what was left out of a session that was rewound stays out, however often it is brought again', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`, { uuid: 'new', forkedFrom: { sessionId: crypto.randomUUID(), messageUuid: 'old' } })
  const { sharedId } = await share()
  for (const change of [() => env(''), () => rmSync(cwd, { recursive: true })]) {
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      change()
    }))
    assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`暗号 ${HIDDEN} 能用`, `暗号 ${HIDDEN} 能用`])
  }
})

test('what was left out stays out where it is not certain any more what it was', async () => {
  const cases = [
    // The first password has in it what stands between the two.
    ['login correct horse 77 battery other-pass-99', 'DB_PASSWORD="correct horse 77 battery"\nPAY_PASSWORD=other-pass-99\n', `login ${HIDDEN} [REDACTED:env:PAY_PASSWORD]`],
    ['连 amqp://u@mq.example.com:5672/v1:tok-12345678 吧', 'MQ_TOKEN=amqp://u@mq.example.com:5672/v1\nDB_PASSWORD=tok-12345678\n', `连 [REDACTED:env:MQ_TOKEN]:${HIDDEN} 吧`]
  ]
  for (const [words, passwords, hidden] of cases) {
    mkdirSync(cwd, { recursive: true })
    env(passwords)
    sayFirst(words)
    appendFileSync(fileOf(), `${JSON.stringify({ type: 'ai-title', aiTitle: `关于 ${words}`, sessionId: SESSION })}\n`)
    const { sharedId } = await share()
    assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`关于 ${hidden}`.slice(0, 60), hidden])
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      rmSync(cwd, { recursive: true })
    }))
    assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [hidden, hidden], 'nor in a title of which nobody knows any more')
    appendFileSync(fileOf(), `${JSON.stringify({ type: 'custom-title', customTitle: '新名字', sessionId: SESSION })}\n`)
    await until(async () => (await seenBy(bob))[0].title === '新名字')
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
    await sleep(500)
  }
})

// Of a result from before a compaction, 2,000 characters are kept. Where that would end in the middle of the marker that stands
// for a password, all of the marker is kept: by it, the server tells that something was left out of the item.
test('a password in an old result stays out when the cut of that result goes through its marker and the .env is gone', async () => {
  const secret = 'tulip-4-maple'
  env(`DB_PASSWORD=${secret}\n`)
  const before = '长'.repeat(2_000 - 13) // of `[REDACTED:env:DB_PASSWORD]`, the first 13 characters are kept
  sayResult(`${before}${secret} 是数据库的，后面还有别的`)
  compact()
  say('接着问')
  const { sharedId } = await share()
  /** What others can read of the result from where the password stood. */
  const shown = async () => (await resultIn(sharedId)).text.slice(before.length)
  assert.equal((await shown()).includes('tulip'), false, 'it was left out when the session was shared')
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    fromOlderProgram(known)
    rmSync(path.join(cwd, '.env'))
  }))
  const again = await shown()
  assert.equal(again.includes('tulip'), false, `after the session was brought again, the result ends in “${again}”`)
})

// Programs up to the released one cut such a result after exactly 2,000 characters, also in the middle of the marker. Items like
// that are on servers: they are still items that something was left out of, and stay as they are. So they do when the server
// has cleaned them once more, by rules that the older program did not have, and they are shorter for that.
test('a password stays out of an old result that an older program left with half a marker, whatever the team server is', async () => {
  const secret = 'tulip-4-maple'
  const [plain, command] = ['长'.repeat(2_000 - 13), "sshpass -p 'two words and then some more of them' ssh a@b "]
  const cases = [false, true].flatMap((isOld) => [plain, command + plain.slice(command.length)].map((said) => ({ isOld, said })))
  for (const { isOld, said } of cases) {
    env(`DB_PASSWORD=${secret}\n`)
    sayFirst('一')
    sayResult(`${said}${secret} 是数据库的，后面还有别的`)
    compact()
    say('接着问')
    const { sharedId } = await share()
    const before = cleanTextAgain(said)
    await leaveResultAs(sharedId, `${before}[REDACTED:env`)
    link.isOldServer = isOld
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      rmSync(path.join(cwd, '.env'))
    }))
    const { text } = await resultIn(sharedId)
    assert.equal(text.slice(before.length), '[REDACTED:env', `with ${isOld ? 'an older' : 'this'} server, the result ends as it did, ${before.length} characters before that`)
    link.isOldServer = false
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
  }
})

// Once the `.env` is gone, the rules still know a password by the word before it, and leave it out there. Alone, as in a title, nobody knows it.
test('a title with a password in it is not shown again when an older program left half a marker after “API_TOKEN=” and the .env is gone', async () => {
  const secret = 'tulip-4-maple-77-window'
  for (const half of ['[', '[REDACTED:']) {
    const before = '\nAPI_TOKEN='.padStart(2_000 - half.length, 'x')
    env(`API_TOKEN=${secret}\n`)
    sayFirst('第一句话')
    sayResult(`${before}${secret}\nPORT=8080`)
    compact()
    say('接着问')
    name('custom-title', `用 ${secret} 调接口`)
    const { sharedId } = await share()
    const title = async () => (await seenBy(bob))[0].title
    assert.equal(await title(), '用 [REDACTED:env:API_TOKEN] 调接口')
    await leaveResultAs(sharedId, `${before}${half}`)
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      rmSync(path.join(cwd, '.env'))
    }))
    assert.deepEqual([await title(), (await everything(sharedId)).includes(secret)], ['第一句话', false], half)
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
  }
})

// The server gives back every item that could have had something left out of it, this one, too. Nothing was.
test('a session keeps the title that its owner gave it when the cut of an old result comes right after an ordinary “[”', async () => {
  sayResult(`${'x'.repeat(1_999)}[ 1, 2, 3 ]`)
  compact()
  say('接着问')
  name('custom-title', '我起的名字')
  const { sharedId } = await share()
  const title = async () => (await seenBy(bob))[0].title
  assert.equal(await title(), '我起的名字')
  await untilBroughtAgain(sharedId, () => restartHost(fromOlderProgram))
  assert.equal(await title(), '我起的名字')
})

// The first words are made into a title, every run of blanks into one space: only after the cleaner has seen them as they were said.
test('a password with two spaces in a row is left out of the title, too, of a session without a title of its own', async () => {
  const spaced = 'tulip  marble 42  window'
  env(`DB_PASSWORD="${spaced}"\n`)
  sayFirst(`连数据库用 ${spaced} 这个口令`)
  const { sharedId } = await share()
  const hidden = `连数据库用 ${HIDDEN} 这个口令`
  assert.deepEqual([await texts(bob, sharedId), (await seenBy(bob))[0].title], [hidden, hidden])
})

test('a session goes by the title that it was given as that is written, also where that is only a tag, and by its first words where that is blank', async () => {
  env('DB_PASSWORD="tulip  marble 42"\n')
  const cases = [
    ['custom-title', '<Select>', '<Select>'], ['ai-title', '<Select>', '<Select>'], ['custom-title', '延迟 <100ms，吞吐 >5k', '延迟 <100ms，吞吐 >5k'],
    ['custom-title', '改  <Select> 用 tulip  marble 42', `改  <Select> 用 ${HIDDEN}`], ['custom-title', '  ', '第一句 话']
  ]
  for (const [type, title, seen] of cases) {
    sayFirst('第一句  <b>话</b>')
    name(type, title)
    const { sharedId } = await share()
    assert.equal((await seenBy(bob))[0].title, seen, `${type} “${title}”`)
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
    await sleep(500)
  }
})

test('a session whose title is only a tag is collected under it', async () => {
  name('custom-title', '<Select>')
  await collect()
  await until(async () => (await seenBy(ann))[0]?.title === '<Select>')
})

test('a title waits until it is known what was left out of the session, and whether it is open does not', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`)
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  let failures = 0
  link.before = (_, where) => {
    if (!where.endsWith('/left-out') || failures++ > 1) return
    throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  await restartHost(() => {
    env('')
    claude('busy')
    say('接着说')
  })
  const titles = new Set()
  await until(async () => {
    const { title, state } = await bob.call('GET', `/api/sessions/${sharedId}`)
    titles.add(title)
    if (failures < 2) assert.ok(!(await texts(bob, sharedId)).includes('接着说'))
    else assert.equal(state, 'working')
    return (await texts(bob, sharedId)).endsWith('接着说')
  })
  await sleep(1_500)
  titles.add((await seenBy(bob))[0].title)
  assert.deepEqual([...titles], [`暗号 ${HIDDEN} 能用`])
})

test('what was left out stays out when this computer did not know that the session is on the server', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`)
  const { sharedId } = await share()
  const aside = path.join(home, 'aside.jsonl')
  await restartHost((_, notes) => {
    env('')
    renameSync(fileOf(), aside)
    delete notes.known[SESSION]
  })
  await sleep(1_500)
  renameSync(aside, fileOf())
  say('接着说')
  assert.equal((await share()).sharedId, sharedId)
  assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`暗号 ${HIDDEN} 能用`, `暗号 ${HIDDEN} 能用,接着说`])

  const copy = crypto.randomUUID()
  say(`暗号 ${PASSWORD} 能用`, copy, { uuid: 'copied', forkedFrom: { sessionId: SESSION, messageUuid: `暗号 ${PASSWORD} 能用` } })
  const { sharedId: copyId } = await share(TEAM, copy)
  assert.equal(await texts(bob, copyId), `暗号 ${HIDDEN} 能用`, 'nor does a copy of it bring it back')
})

test('what was left out stays out with an older server, which cannot look for that', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`)
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  link.isOldServer = true
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    fromOlderProgram(known)
    env('')
    for (let at = 0; at < 250; at++) say(`第 ${at} 句`) // more than it gives at once
  }))
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    known.size = -1
    say(`又说了 ${PASSWORD}`)
  }))
  await share({ visibility: 'team', role: 'edit', grants: [] })
  const all = []
  for (let before = ''; before !== undefined; before = all.length < 252 ? all[0].seq : undefined) all.unshift(...await bob.call('GET', `/api/sessions/${sharedId}/items?limit=200&before=${before}`))
  assert.deepEqual([all.length, JSON.stringify([await seenBy(bob), all.map(({ blocks }) => blocks)]).includes(PASSWORD)], [252, false])
})

test('an older server that does not let this login read a session keeps what it has until it can say what was left out', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`暗号 ${PASSWORD} 能用`)
  const { sharedId } = await share()
  link.isOldServer = true
  const uploads = watchUploads()
  const { before } = link
  link.before = (method, where) => {
    if (method === 'GET' && where.includes('/items')) throw new ServerError(403, 'forbidden', '这个登录只能给电脑用')
    return before(method, where)
  }
  await restartHost((known) => {
    fromOlderProgram(known)
    env('')
  })
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([uploads.length, (await everything(sharedId)).includes(PASSWORD)], [0, false])
  link.isOldServer = false
  await restartHost(() => {})
  await until(() => uploads.length === 1)
  await sleep(1_500)
  assert.equal((await everything(sharedId)).includes(PASSWORD), false)
})

test('a rewound chat stays the same session when its new file is there before Claude notes that it has it open', async (t) => {
  await collect()
  const { sharedId } = await share()
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await isState(sharedId, 'idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place)
  const copy = (id, words) => {
    const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: id, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
    writeFileSync(fileOf(id), record('一二', null, { forkedFrom: { sessionId: SESSION, messageUuid: '一' } }) + record(words, '一二'))
  }
  const [aside, next] = [crypto.randomUUID(), crypto.randomUUID()]
  copy(next, '改问这个')
  await sleep(A_LOOK_AROUND)
  assert.equal(await texts(bob, sharedId), '一')
  await chat.become('idle', undefined, next)
  await until(async () => await texts(bob, sharedId) === '一二,改问这个')
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')

  copy(aside, '另开一个') // which nobody has open, as after `claude --resume … --fork-session` in a terminal
  await until(async () => (await seenBy(ann)).length === 2)
  assert.equal(await texts(bob, sharedId), '一二,改问这个')
})

test('where a process does not show which chat it is of, as on Windows, Orca is asked, and a rewound chat stays the same session', async (t) => {
  const { sharedId } = await share()
  const next = crypto.randomUUID()
  await restartHost(() => {}, { find: async (id) => ([SESSION, next].includes(id) ? { id: 'chat-9' } : null), say: async () => {} })
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { TMUX: 'so that it shows no terminal either', CLAUDE_CODE_ENTRYPOINT: 'orca' } })
  t.after(chat.end)
  await chat.become('idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place?.chat === 'chat-9')
  const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
  writeFileSync(fileOf(next), record('一二', null, { forkedFrom: { sessionId: SESSION, messageUuid: '一' } }) + record('改问这个', '一二'))
  await chat.become('idle', undefined, next)
  await until(async () => await texts(bob, sharedId) === '一二,改问这个')
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')
})

test('a chat that was compacted and is rewound after that stays the same session, and starts from the summary as before', async (t) => {
  const boundary = { type: 'system', subtype: 'compact_boundary', parentUuid: null, message: undefined }
  say('边界', SESSION, boundary)
  say('摘要', SESSION, { isCompactSummary: true })
  say('压缩后问的')
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一,摘要,压缩后问的')
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await isState(sharedId, 'idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place)

  // The new file has all that the chat had up to where it was rewound to, the compaction too, under new ids.
  const next = crypto.randomUUID()
  const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
  const from = (messageUuid) => ({ forkedFrom: { sessionId: SESSION, messageUuid } })
  writeFileSync(fileOf(next), record('一′', null, from('一')) + record('边界′', null, { ...boundary, ...from('边界') }) + record('摘要′', '边界′', { isCompactSummary: true, ...from('摘要') }) + record('改问这个', '摘要′'))
  await chat.become('idle', undefined, next)
  await until(async () => await texts(bob, sharedId) === '一′,摘要′,改问这个')
  assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')
  assert.deepEqual(store.currentItems(sharedId).map(({ kind, blocks }) => `${kind} ${blocks[0].text}`), ['summary 摘要′', 'user 改问这个'], 'which is what a teammate who copies it goes on from')
})

test('a chat whose session its owner removed for good is not collected again when it is rewound, until they share it', async (t) => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await until(async () => (await ann.call('GET', `/api/sessions/${id}`)).state === 'idle')
  await until(() => JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION]?.place)
  await ann.call('DELETE', `/api/sessions/${id}`)
  await until(() => !JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION])

  /** The chat goes on in a new file, from what was said first in the one before. */
  const rewind = async (from, first, words) => {
    const next = crypto.randomUUID()
    const record = (uuid, parentUuid, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: uuid }, ...extra })}\n`
    writeFileSync(fileOf(next), record(`${first}，${words}`, null, { forkedFrom: { sessionId: from, messageUuid: first } }) + record(words, `${first}，${words}`))
    await chat.become('idle', undefined, next)
    return next
  }
  const once = await rewind(SESSION, '一', '改问这个')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [])
  const twice = await rewind(once, '一，改问这个', '再改一次')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [], 'nor when it is rewound once more')

  const { sharedId } = await share(TEAM, twice)
  assert.equal(await texts(bob, sharedId), '一，改问这个，再改一次,再改一次')
  stop.abort() // after which the program asks the server whether it wants the session
  await host.ended
  await startHost()
  say('接着说', twice, { parentUuid: '再改一次' })
  await until(async () => (await texts(bob, sharedId)).endsWith('接着说'))
})

test('what was split off in a terminal stays away with a session that was removed for good, and is its owner\'s alone with a private one', async () => {
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'team', keepDays: 0 })
  const { id } = await until(async () => (await seenBy(bob))[0])
  /** As `claude --resume … --fork-session` does it: the same records, and one that says where they are from. */
  const splitOff = (from, ...words) => {
    const next = crypto.randomUUID()
    const said = readFileSync(fileOf(from), 'utf8').split('\n').filter((line) => line && !line.includes('derived-from')).map((line) => JSON.stringify({ ...JSON.parse(line), sessionId: next }))
    const origin = { type: 'derived-from', v: 1, sessionId: next, sessions: [{ type: 'claude_code_session', id: from, via: 'fork' }] }
    writeFileSync(fileOf(next), `${[JSON.stringify(origin), ...said].join('\n')}\n`)
    for (const one of words) say(one, next)
    return next
  }
  splitOff(SESSION) // word for word the same, as long as nothing is said in it
  await until(async () => (await seenBy(ann)).length === 2)
  assert.deepEqual((await seenBy(bob)).map((session) => session.id), [id])

  await ann.call('DELETE', `/api/sessions/${id}`)
  await until(() => !JSON.parse(readFileSync(notesFile(), 'utf8')).known[SESSION])
  const once = splitOff(SESSION, '换个做法')
  await sleep(A_LOOK_AROUND)
  splitOff(once, '再换一个')
  await sleep(A_LOOK_AROUND)
  assert.equal((await seenBy(ann)).length, 1, 'only the one from before')
  assert.deepEqual(await seenBy(bob), [])
})

test('a chat that is rewound stays the same session, whichever program on its computer sees that first', async (t) => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`用 ${PASSWORD}`)
  await collect()
  const { sharedId } = await share()
  mkdirSync(path.join(home, '.claude', 'sessions'), { recursive: true })
  const chat = await startClaude({ root: home, home, sessionId: SESSION, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await isState(sharedId, 'idle')

  // The one that another Orca of hers started over SSH: it knows of the session, and leaves it to the first one.
  const { code } = await ann.call('POST', '/api/host-codes')
  const other = new ShakyLink({ server: link.server, token: (await new ServerLink({ server: link.server }).call('POST', '/api/host-login', { code, name: 'x', place: 'ssh:x' })).token })
  const second = new Host({ link: other, statePath: path.join(home, '.orca-team-sessions', 'host.json'), place: 'ssh:x', log: () => {} })
  const leaving = new AbortController()
  const ended = second.run(leaving.signal)
  t.after(async () => {
    leaving.abort()
    await ended.catch(() => {})
  })
  await until(() => second.online)
  await sleep(A_LOOK_AROUND)
  assert.equal((await ann.call('GET', `/api/sessions/${sharedId}`)).hostId, host.id)
  rmSync(path.join(cwd, '.env'))

  let [current, said] = [SESSION, `用 ${PASSWORD}`]
  for (const [round, [early, late]] of [[other, link], [link, other]].entries()) {
    const isOffer = (method, where) => method === 'POST' && where === '/api/sessions'
    let hasOffered = false
    early.after = (...request) => void (hasOffered ||= isOffer(...request))
    late.before = (...request) => (isOffer(...request) ? until(() => hasOffered) : undefined)
    const [next, first, then] = [crypto.randomUUID(), `用 ${PASSWORD} 之${round}`, `丙${round}`]
    const record = (uuid, parentUuid, words, extra) => `${JSON.stringify({ type: 'user', uuid, parentUuid, isSidechain: false, timestamp: new Date().toISOString(), cwd, sessionId: next, version: '1', message: { role: 'user', content: words }, ...extra })}\n`
    writeFileSync(fileOf(next), record(first, null, `用 ${PASSWORD}`, { forkedFrom: { sessionId: current, messageUuid: said } }) + record(then, first, then))
    await chat.become('idle', undefined, next)
    await until(async () => await texts(bob, sharedId) === `用 ${HIDDEN},${then}`).catch(async () => assert.fail(`${round}: ${await texts(bob, sharedId)}`))
    assert.deepEqual((await seenBy(ann)).map(({ id }) => id), [sharedId], 'and no other one')
    ;[current, said] = [next, first]
    await sleep(A_LOOK_AROUND)
  }
})
