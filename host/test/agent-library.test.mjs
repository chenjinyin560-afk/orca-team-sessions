/**
 * Sessions of each agent that is read with Orca's code the whole way: from their files through the program and a real team
 * server to a colleague. All samples go through the same tests; what an agent does not write down is said in its sample.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, afterEach, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { refused, teamServer, until } from '../../server/test/team-server.mjs'
import { MARKS, never } from '../../test/agent-sample.mjs'
import { carriedOver, SAMPLES, switchedInOrca } from '../../test/agent-sessions.mjs'
import { agentOf, OTHERS, sourceOf } from '../agents.mjs'
import { ServerLink } from '../link.mjs'

const environment = { ...process.env }
// Orca's code asks once where the home folder is, when it is loaded.
const HOME = mkdtempSync(path.join(tmpdir(), 'team-agents-'))
for (const name of Object.keys(process.env)) if (/^(?:XDG_|ORCA_|CLAUDE_|CODEX_)|_HOME$/.test(name)) delete process.env[name]
process.env.HOME = HOME
const { Host } = await import('../host.mjs')
const { NOT_KEPT } = await import('../orca-conversation.mjs')
const { OTHERS_READ } = await import('../sessions.mjs')
after(() => {
  Object.assign(process.env, environment)
  rmSync(HOME, { recursive: true, force: true })
})

const TEAM = { visibility: 'team', role: 'view', grants: [] }
/** The computer looks every five seconds for sessions that changed. What it finds then is the same for all that are kept alike, so it is waited for once for each kind: lines, files that are written anew, and a database. */
const A_LOOK_AROUND = 6_500
const WAITED_FOR = ['gemini', 'grok', 'hermes']
const PASSWORD = 'hunter2hunter2xyz'
const team = teamServer()
let cwd
let ann
let bob
let link
let hosts

/** The connection of ann's computer, and what of her sessions went over it. */
class Link extends ServerLink {
  uploads = []

  async call(method, where, body, options) {
    if (/\/(items|state|share)$|^\/api\/sessions$/.test(where)) this.uploads.push(JSON.stringify(body))
    return super.call(method, where, body, options)
  }
}

beforeEach(async () => {
  cwd = path.join(HOME, 'code', 'shop')
  mkdirSync(cwd, { recursive: true })
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${PASSWORD}\n`)
  execFileSync('git', ['init', '--quiet', '-b', 'main', cwd])
  execFileSync('git', ['-C', cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/shop.git'])
  ann = await team.join('安', 'setup')
  bob = await team.join('博', (await ann.call('POST', '/api/invites')).code)
  link = new Link(ann)
  hosts = []
})
afterEach(async () => {
  for (const { stop, ended } of hosts) {
    stop.abort()
    await ended
  }
  rmSync(HOME, { recursive: true, force: true })
  mkdirSync(HOME)
})

/** The program on the computer of one of them. */
async function start(person, by = person, more = {}) {
  const stop = new AbortController()
  const host = new Host({ link: by, statePath: path.join(HOME, '.orca-team-sessions', `${person.user.name}.json`), place: 'local', log: () => {}, ...more })
  const ended = host.run(stop.signal).catch(() => {})
  hosts.push({ stop, ended })
  await until(async () => host.id && (await person.call('GET', '/api/hosts')).some(({ online }) => online))
  return Object.assign(host, { ask: async (method, params) => (await person.call('POST', `/api/hosts/${host.id}/call`, { method, params })).value })
}
async function end() {
  const { stop, ended } = hosts.pop()
  stop.abort()
  await ended
}

const items = (id) => bob.call('GET', `/api/sessions/${id}/items`)
/** What a colleague reads, as “who: what”, a step by its name and what it gave. */
const read = async (id) => (await items(id)).flatMap(({ kind, blocks }) => blocks.map((block) => (
  block.t === 'use' ? `step ${block.name}` : block.t === 'result' ? `gave ${block.text}${block.error ? ' (failed)' : ''}` : `${kind}: ${block.text ?? block.t}`
)))
const seen = async (id) => (await bob.call('GET', '/api/sessions')).find((session) => session.id === id)
const stored = () => {
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const tables = database.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'words%'`).all()
  const all = JSON.stringify(tables.map(({ name }) => database.prepare(`SELECT * FROM "${name}"`).all()))
  database.close()
  return all
}

test('every agent that has a name here is read, and has a sample', () => {
  assert.deepEqual([...OTHERS_READ].sort(), [...OTHERS].sort(), 'the panel offers to share those of each that has a name')
  assert.deepEqual([...new Set(Object.keys(SAMPLES).map((name) => name.split(',')[0])), 'codex'].sort(), [...OTHERS].sort())
})

for (const [name, sample] of Object.entries(SAMPLES)) {
  const { hasSteps = false, hasResults = false, saysNoFailure = false, hasNoFolder = false, model } = sample
  const steps = (...all) => (hasSteps ? all.map((one) => (hasResults || !one.startsWith('gave') ? one.replace(saysNoFailure ? ' (failed)' : '', '') : `gave ${NOT_KEPT}`)) : [])

  test(`${name}: shared, read along by a colleague, gone on with, and not shared any more`, async () => {
    const { secret, whose } = sample.signIn({ home: HOME })
    const session = sample.begin({ home: HOME, cwd })
    session.person(`登录按钮点了没反应，库的口令 ${PASSWORD} 对吗`)
    session.thinks(never('thinking'))
    session.step('Shell', { command: 'cat login.js', working_directory: cwd }, `button.onclik = login // ${secret} of ${whose.join(' and ') || 'nobody'}`)
    session.agent(`找到了：onclik 少了一个 c。${secret} 和 ${whose.at(-1) ?? secret} 我没有动。`)
    const host = await start(ann, link)
    const { agent } = sourceOf(session.id)

    const { sessions: [row, ...rows], others } = await host.answerHere('sessions.list', { everyAgent: true })
    assert.deepEqual([rows, others], [[], { [agent.kind]: { kind: 'read', unreadable: 0 } }])
    assert.deepEqual([row.id, row.project, row.state, row.sharedId], [session.id, hasNoFolder ? '（不知道哪个文件夹）' : 'shop', 'unknown', null])
    assert.match(row.title, /^登录按钮点了没反应/)
    assert.equal(row.preview.from, 'agent')
    if (WAITED_FOR.includes(name)) await sleep(A_LOOK_AROUND)
    assert.deepEqual(link.uploads, [], 'nothing of it goes to the server before it is shared')

    const share = (more) => host.ask('share', { sessionId: session.id, access: TEAM, ...more })
    const { sharedId } = await share()
    const question = `user: 登录按钮点了没反应，库的口令 ${PASSWORD} 对吗`
    const said = [question, ...steps('step Shell', `gave button.onclik = login // ${secret} of ${whose.join(' and ') || 'nobody'}`), `assistant: 找到了：onclik 少了一个 c。${secret} 和 ${whose.at(-1) ?? secret} 我没有动。`]
    assert.deepEqual(await read(sharedId), said, 'as it was said, account and password and all')
    const shown = await seen(sharedId)
    assert.deepEqual([shown.agent, shown.state, shown.inChat], [agentOf(agent.kind), 'unknown', false])
    assert.equal(shown.title, row.title)
    if (model) assert.equal(shown.model, model)

    session.person('再跑一遍')
    session.step('Shell', { command: 'npm test' }, '1 failed', true)
    session.agent('有一个没过')
    const more = ['user: 再跑一遍', ...steps('step Shell', 'gave 1 failed (failed)'), 'assistant: 有一个没过']
    await until(async () => (await read(sharedId)).length === said.length + more.length)
    assert.deepEqual(await read(sharedId), [...said, ...more], 'each once, in its order')
    await sleep(1_500)
    assert.deepEqual(await read(sharedId), [...said, ...more], 'and nothing comes twice')

    const all = stored()
    assert.ok(all.includes('onclik 少了一个 c'))
    assert.deepEqual([...new Set(all.match(MARKS))], [], 'no thinking, nothing of the system')

    const there = await start(bob)
    const { file, prompt } = await there.ask('takeover', { sharedId, cwd: '?record', record: { folder: cwd, project: 'shop', agent: agent.name, isMine: false } })
    const record = readFileSync(file, 'utf8')
    assert.ok(prompt.includes(file) && prompt.includes(`Original agent: ${agent.name}`))
    const words = ['登录按钮点了没反应', '找到了：onclik 少了一个 c', '再跑一遍', '有一个没过']
    assert.deepEqual(words.map((one) => record.split(one).length - 1 - (one === words[0] ? 1 : 0)), [1, 1, 1, 1], 'each once; the first words are the title, too')
    assert.equal(record.includes('NEVER'), false)
    await end()

    await ann.call('PATCH', `/api/sessions/${sharedId}`, { visibility: 'private' })
    await assert.rejects(items(sharedId), refused('not_found'))
    await until(async () => (await host.ask('sessions.list', { everyAgent: true })).sessions[0].sharedId === null)
    link.uploads = []
    session.person('停了以后说的')
    if (WAITED_FOR.includes(name)) await sleep(A_LOOK_AROUND)
    assert.deepEqual([link.uploads, stored().includes('停了以后说的')], [[], false])
  })
}

/** What is taken back is everything after the first answer: Gemini notes that as it is done, by the first line that is gone; Pi with what is said next, by the last that stays. */
for (const [kind, to] of [['gemini', 3], ['pi', 'n4']]) {
  test(`${kind}: a chat that was rewound is without what was taken back, also for whoever read that already`, async () => {
    const session = SAMPLES[kind].begin({ home: HOME, cwd })
    session.person('第一问')
    session.agent('第一答')
    session.person('第二问')
    session.agent('第二答')
    const host = await start(ann, link)
    const { sharedId } = await host.ask('share', { sessionId: session.id, access: TEAM })
    assert.deepEqual(await read(sharedId), ['user: 第一问', 'assistant: 第一答', 'user: 第二问', 'assistant: 第二答'])
    session.backTo(to)
    if (kind === 'gemini') await until(async () => (await read(sharedId)).length === 2)
    session.person('换个问法')
    session.agent('换个答法')
    await until(async () => (await read(sharedId)).at(-1) === 'assistant: 换个答法')
    assert.deepEqual(await read(sharedId), ['user: 第一问', 'assistant: 第一答', 'user: 换个问法', 'assistant: 换个答法'])
    assert.equal(stored().includes('第二问'), false)
  })
}

for (const isSharedFirst of [true, false]) {
  test(`a chat that went on with another agent is one session, ${isSharedFirst ? 'which was shared before that' : 'also where only what came after was shared until now'}`, async () => {
    const [first, then] = [SAMPLES.gemini, SAMPLES.dsh].map((sample) => sample.begin({ home: HOME, cwd }))
    first.person('列一下方案')
    first.agent('一共七份')
    const host = await start(ann, link)
    const share = (session) => host.ask('share', { sessionId: session.id, access: TEAM })
    const goesOn = () => {
      then.person(carriedOver('你看得懂吗'))
      then.agent('能看懂大半')
    }
    if (!isSharedFirst) goesOn()
    const { sharedId } = await share(isSharedFirst ? first : then)
    if (isSharedFirst) goesOn()
    const [before, now] = [first, then].map(({ id }) => ({ agent: sourceOf(id).agent.kind, id: sourceOf(id).id }))
    switchedInOrca({ home: HOME, before, now })
    const all = ['user: 列一下方案', 'assistant: 一共七份', 'user: 你看得懂吗', 'assistant: 能看懂大半']
    await until(async () => (await read(sharedId)).length === all.length, 30_000)
    assert.deepEqual(await read(sharedId), all)
    then.person('那就改')
    await until(async () => (await read(sharedId)).length === all.length + 1)
    assert.deepEqual([(await read(sharedId)).at(-1), stored().includes('NEVER-carried-over')], ['user: 那就改', false])
    const { sessions } = await host.answerHere('sessions.list', { everyAgent: true })
    assert.deepEqual(sessions.map(({ id, title, sharedId: at, was }) => [id, title, at, was]), [[then.id, '列一下方案', sharedId, [first.id]]])
    assert.deepEqual((await bob.call('GET', '/api/sessions')).map(({ id, agent, title }) => [id, agent.kind, title]), [[sharedId, 'dsh', '列一下方案']])
  })
}

test('gemini: a file in which nothing can be read just then leaves all as it is for a colleague, also when Orca says that nothing is in the chat (item 7)', async () => {
  const session = SAMPLES.gemini.begin({ home: HOME, cwd })
  session.person('第一问')
  session.agent('第一答')
  const asked = await start(ann, link)
  const { sharedId } = await asked.ask('share', { sessionId: session.id, access: TEAM })
  await end()
  await start(ann, link, { chats: { find: async () => ({ id: 'chat-9' }), say: async () => {}, isEmpty: async () => true } })
  const file = path.join(HOME, '.gemini', 'tmp', 'shop', 'chats', 'session-2026-12-24T03-00-a1b2c3d4.jsonl')
  writeFileSync(file, `${readFileSync(file, 'utf8').split('\n').slice(0, 2).join('\n')}\n`)
  await sleep(2 * A_LOOK_AROUND)
  assert.deepEqual(await read(sharedId), ['user: 第一问', 'assistant: 第一答'])
})

for (const kind of ['antigravity', 'grok']) {
  test(`${kind}: a result stands under its own step, also after one that was broken off`, async () => {
    const session = SAMPLES[kind].begin({ home: HOME, cwd })
    session.person('等一下')
    session.step('Shell', { command: 'sleep 999' }, null)
    session.person('不等了，看看状态')
    session.step('Shell', { command: 'git status' }, 'clean')
    const host = await start(ann, link)
    const { sharedId } = await host.ask('share', { sessionId: session.id, access: TEAM })
    /** Each step with what is under it, as a reader sees it. */
    const under = async () => {
      const blocks = (await items(sharedId)).flatMap((item) => item.blocks)
      return blocks.filter(({ t }) => t === 'use').map(({ id, input }) => [input.command, ...blocks.filter((one) => one.t === 'result' && one.id === id).map(({ text, error }) => `${text}${error ? ' (failed)' : ''}`)])
    }
    assert.deepEqual(await under(), [['sleep 999'], ['git status', 'clean']])
    session.step('Shell', { command: 'npm test' }, '1 failed', true)
    await until(async () => (await under()).length === 3 && (await under())[2].length === 2)
    assert.deepEqual(await under(), [['sleep 999'], ['git status', 'clean'], ['npm test', '1 failed (failed)']])
  })
}

test('on a Node that reads no databases it says of whom there are sessions that it cannot read, and the others are there', async (t) => {
  for (const kind of ['opencode', 'hermes', 'pi']) {
    const session = SAMPLES[kind].begin({ home: HOME, cwd })
    session.person('在吗')
    session.agent('在')
  }
  t.mock.method(process, 'getBuiltinModule', () => undefined)
  const host = await start(ann, link)
  const { sessions, others } = await host.ask('sessions.list', { everyAgent: true })
  assert.deepEqual([sessions.map(({ id }) => sourceOf(id).agent.kind), others.hermes, others.opencode, others.pi], [['pi'], { kind: 'no_database' }, { kind: 'no_database' }, { kind: 'read', unreadable: 0 }])
})

test('a session goes by its first words until it gets a name, and then by that', async () => {
  const session = SAMPLES.dsh.begin({ home: HOME, cwd })
  session.person('登录按钮点了没反应')
  session.agent('我看看')
  const host = await start(ann, link)
  const { sharedId } = await host.ask('share', { sessionId: session.id, access: TEAM })
  assert.equal((await seen(sharedId)).title, '登录按钮点了没反应')
  session.named('修登录按钮')
  await until(async () => (await seen(sharedId)).title === '修登录按钮')
  assert.equal((await host.ask('sessions.list', { everyAgent: true })).sessions[0].title, '修登录按钮')
})

// The agent itself cuts what was said first, wherever that is, and nobody knows half a password.
for (const kind of ['opencode', 'kimi']) {
}

test('what a session is at is known as long as Orca says so; words get into it while it is open in a chat, from whom its owner lets, and nobody can tell otherwise', async () => {
  // Guards: codex-beta3a 5 and 7 (words went into the chat that a session had before, while a terminal had it; and one of an agent of which its owner had read that it is not opened for anybody, was).
  const session = SAMPLES.cursor.begin({ home: HOME, cwd })
  session.person('修登录')
  session.agent('好了')
  const asked = []
  let isInChat = false
  const chats = {
    find: async (sessionId) => {
      asked.push(['find', sessionId])
      return isInChat ? { id: 'chat-1' } : null
    },
    say: async ({ id }, words) => void asked.push(['say', id, words])
  }
  const host = await start(ann, link, { chats })
  const { sharedId } = await host.ask('share', { sessionId: session.id, access: { ...TEAM, role: 'edit' } })
  const say = (text) => bob.call('POST', `/api/sessions/${sharedId}/messages`, { text })
  await assert.rejects(say('在吗'), refused('closed'), 'its owner’s Orca is to open it, and none is connected')
  isInChat = true // it had a chat before
  host.hearOrca([{ id: session.id, state: 'idle', isInChat: false }])
  await until(async () => (await seen(sharedId)).state === 'idle')
  await assert.rejects(say('在吗'), refused('not_in_chat', /^这个 Cursor 会话正开在它主人的一个终端里，话送不进终端里的 Cursor。等他关掉那个终端再发/), 'and no second one is begun beside it')
  assert.deepEqual(asked.filter(([what]) => what === 'say'), [])

  host.hearOrca([{ id: session.id, state: 'working', isInChat: true }])
  await until(async () => (await seen(sharedId)).inChat)
  assert.equal((await seen(sharedId)).state, 'working')
  assert.equal((await host.ask('sessions.list', { everyAgent: true })).sessions[0].state, 'working')
  await say('在吗')
  const [does, chat, text] = asked.at(-1)
  assert.deepEqual([asked.at(-2), does, chat], [['find', sourceOf(session.id).id], 'say', 'chat-1'])
  assert.ok(text.includes('博') && text.endsWith('在吗'), text)

  host.hearOrca([{ id: session.id, state: 'waiting', isInChat: true }])
  await until(async () => (await seen(sharedId)).state === 'waiting')
  const { queued } = await say('还在吗')
  assert.deepEqual([queued.waitsForOwner, asked.filter(([what]) => what === 'say').length], [true, 1])
  await bob.call('POST', `/api/sessions/${sharedId}/queue/acts`, { act: 'delete', id: queued.id })
  host.hearOrca([])
  await until(async () => (await seen(sharedId)).state === 'unknown')
  isInChat = false
  await assert.rejects(say('关了以后的'), refused('closed'))
})
