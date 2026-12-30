/** Codex sessions the whole way: from their files through the program and a real team server to a colleague. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import zlib from 'node:zlib'
import { refused, teamServer, until } from '../../server/test/team-server.mjs'
import { appendLines, codexFile, codexWriter, marksIn, sessionWithMarks, THREAD } from '../../test/codex-sessions.mjs'
import { handOffPrompt, promptInALine } from '../hand-off-prompt.mjs'
import { Host } from '../host.mjs'
import { ServerError, ServerLink } from '../link.mjs'

const SESSION = `codex:${THREAD}`
const TEAM = { visibility: 'team', role: 'view', grants: [] }
/** The computer looks every five seconds for sessions that changed. */
const A_LOOK_AROUND = 6_500
const environment = { ...process.env }
const team = teamServer()
let home
let codex
let cwd
let ann
let bob
let link
let host
let stop

/** The connection of ann's computer. While `isReleased`, the server answers it like the one that people have now. */
class Link extends ServerLink {
  isReleased = false
  uploads = []

  async call(method, where, body, options) {
    if (this.isReleased && where === '/api/features') throw new ServerError(404, 'no_route', '没有这个接口')
    if (/\/(items|state|share)$|^\/api\/sessions$/.test(where)) this.uploads.push(where)
    return super.call(method, where, body, options)
  }
}

beforeEach(async () => {
  home = mkdtempSync(path.join(tmpdir(), 'team-codex-library-'))
  codex = path.join(home, '.codex')
  cwd = path.join(home, 'shop')
  for (const name of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'ORCA_USER_DATA_PATH', 'XDG_CONFIG_HOME']) delete process.env[name]
  process.env.HOME = home
  execFileSync('git', ['init', '--quiet', '-b', 'main', cwd])
  execFileSync('git', ['-C', cwd, 'remote', 'add', 'origin', 'https://git.example.com/team/shop.git'])
  ann = await team.join('安', 'setup')
  bob = await team.join('博', (await ann.call('POST', '/api/invites')).code)
  link = new Link(ann)
  await start()
})
afterEach(async () => {
  await end()
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

async function start(chats) {
  stop = new AbortController()
  host = new Host({ link, statePath: path.join(home, '.orca-team-sessions', 'desktop.json'), place: 'local', log: () => {}, chats })
  host.ended = host.run(stop.signal)
  await until(async () => host.id && (await ann.call('GET', '/api/hosts')).some(({ online }) => online))
}
async function end() {
  await share({ sessionId: 'none' }).catch(() => {}) // it does one thing at a time: what came before is done
  stop.abort()
  await host.ended.catch(() => {})
}

const ask = async (method, params) => (await ann.call('POST', `/api/hosts/${host.id}/call`, { method, params })).value
const share = ({ sessionId = SESSION, access = TEAM, ...how } = {}) => ask('share', { sessionId, access, ...how })
/** As the panel on this computer has it: what goes through the server is without what was said. */
const list = () => host.answerHere('sessions.list', { everyAgent: true })
const items = (id, person = bob) => person.call('GET', `/api/sessions/${id}/items`)
const texts = async (id) => (await items(id)).map(({ blocks }) => blocks.map((block) => block.text ?? block.input?.command ?? block.input?.input ?? block.t).join('|'))
const seen = async (id) => (await bob.call('GET', '/api/sessions')).find((session) => session.id === id)
const found = async (words) => (await bob.call('GET', `/api/sessions?search=${encodeURIComponent(words)}`)).map(({ id }) => id)
const writer = (how) => codexWriter({ cwd, begun: Date.now() - 60_000, ...how })
/** ann asks Codex something, and gets an answer. */
function talk(words, { thread = THREAD, fields } = {}) {
  const w = writer({ thread })
  appendLines(codexFile(codex, thread), w.begins(fields), w.starts(), w.turn(), w.says('u1', words), w.replies('a1', `答：${words}`), w.ends())
  return w
}

/** The chat goes on in a new file, from after so many lines of the first one. */
const REWOUND = '01a00009-0000-7222-8333-444444444444'
function rewind({ lines, part = REWOUND }) {
  const kept = readFileSync(codexFile(codex), 'utf8').split('\n').slice(0, lines).map((line) => `${line}\n`).join('')
  const w = writer({ from: lines })
  appendLines(codexFile(codex, THREAD, part), w.begins({ history_base: { thread_id: THREAD, end_ordinal_exclusive: lines, end_byte_offset: Buffer.byteLength(kept) } }))
  return w
}

test('is listed with its project, shared like one of Claude’s, and followed by a colleague as it goes on', async () => {
  const w = talk('修登录')
  writeFileSync(path.join(cwd, 'new.js'), '')
  const { sessions: [row], others: { codex: about } } = await list()
  assert.deepEqual([row.id, row.title, row.project, row.branch, row.preview, row.model, row.state, row.sharedId], [SESSION, '修登录', 'shop', 'main', { from: 'agent', text: '答：修登录' }, 'gpt-6', 'unknown', null])
  assert.deepEqual(about, { kind: 'read', unreadable: 0 })
  assert.deepEqual(await ask('sessions.list'), [], 'a plugin from before is told of Claude’s alone')

  const { sharedId, changed } = await share()
  assert.equal(changed, 1, 'one file that is not committed')
  assert.deepEqual([await texts(sharedId), (await seen(sharedId)).agent.name, (await seen(sharedId)).state], [['修登录', '答：修登录'], 'Codex', 'unknown'])
  assert.equal((await list()).sessions[0].sharedId, sharedId)
  const { state, mode } = await ask('session.state', { sessionId: SESSION, withMode: true })
  assert.deepEqual([state, mode], ['unknown', ''], 'its files do not say whether it is open, nor whether Codex asks its owner first')

  appendLines(codexFile(codex), w.starts(), w.says('u2', '再跑一遍'), w.calls('c1', 'exec', 'both(tools)'))
  await until(async () => (await seen(sharedId)).state === 'working' && (await seen(sharedId)).doing)
  const { doing } = await seen(sharedId)
  assert.deepEqual([await texts(sharedId), doing.name, doing.about], [['修登录', '答：修登录', '再跑一遍', 'both(tools)'], 'exec', 'both(tools)'], 'its script, while it runs')
  assert.deepEqual(await found('both'), [sharedId])
  const count = (await seen(sharedId)).messages

  appendLines(codexFile(codex), w.ran('e1', 'npm test', '1 failed', 1), w.ran('e2', 'git status', 'clean'), w.gives('c1', 'cut…'))
  await until(async () => (await texts(sharedId)).at(-1) === '1 failed|clean')
  const [step, result] = (await items(sharedId)).slice(-2)
  assert.deepEqual([step.id, step.blocks.map(({ input }) => input.command), result.blocks.map(({ error }) => Boolean(error))], ['ctc_c1', ['npm test', 'git status'], [true, false]], 'its commands, once they are done')
  assert.equal((await seen(sharedId)).messages, count + 1, 'the step is still one, and its result came')
  assert.deepEqual([await found('npm test'), await found('both')], [[sharedId], []], 'it is found by what it is now')
  appendLines(codexFile(codex), w.replies('a2', '有一个没过'), w.ends())
  await until(async () => (await seen(sharedId)).state === 'unknown' && (await seen(sharedId)).preview.text === '有一个没过')
})

test('what Codex goes on with after another session goes by the title of that one, here and for others, and not by the prompt nor by its beginning, until it gets a name of its own (item 4)', async () => {
  const session = { owner: '小李', isMine: false, agent: 'Claude', title: '给退款接口补两条测试', project: 'shop', branch: '', commit: '' }
  const file = path.join(home, '.orca-team-sessions', 'hand-offs', 'shop-1a2b3c4d-5e6f.md')
  const inALine = '01a00008-0000-7222-8333-444444444444'
  talk(handOffPrompt({ file, record: { lines: 9, from: 1, summaryAt: null, list: null }, entries: [], session, warnings: [], isSameFolder: false }))
  talk(promptInALine(file), { thread: inALine })
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, '# 首页图片慢\n\n- 会话的主人：小王\n')
  const named = (name) => appendLines(path.join(codex, 'session_index.jsonl'), JSON.stringify({ id: THREAD, thread_name: name, updated_at: new Date().toISOString() }))
  named('Continue work from the prior Orca session using…') // as Orca calls the chat until it has a better name
  const titles = async () => Object.fromEntries((await list()).sessions.map(({ id, title }) => [id, title]))
  assert.deepEqual(await titles(), { [SESSION]: '接自 小李：给退款接口补两条测试', [`codex:${inALine}`]: '接自 小王：首页图片慢' })
  const { sharedId } = await share()
  assert.equal((await seen(sharedId)).title, '接自 小李：给退款接口补两条测试')
  named('退款接口的测试')
  await until(async () => (await seen(sharedId)).title === '退款接口的测试')
  assert.equal((await titles())[SESSION], '退款接口的测试')
})

test('taken over by Codex, it is a session of Codex’s own here with all that was said in it, and on no server; where Codex has no folder it is left as a record', async () => {
  talk('修登录')
  const { sharedId } = await share()
  const takeOver = () => ask('takeover', { sharedId, cwd: '?record', record: { asItIs: 'codex', folder: cwd, project: 'shop', agent: 'Codex', people: [], isMine: true } })
  const { sessionId, warnings, file } = await takeOver()
  assert.deepEqual([warnings, file], [[], undefined])
  const row = (await list()).sessions.find(({ id }) => id === `codex:${sessionId}`)
  assert.deepEqual([row.title, row.folder, row.sharedId, row.byProgram], ['接自 安：修登录', cwd, null, undefined])
  const own = (await host.answerHere('own.items', { sessionId: row.id, limit: 20 })).map(({ blocks }) => blocks[0].text)
  assert.deepEqual([own.slice(0, 2), own.length, own[2].startsWith('（这个会话接自 安。')], [['修登录', '答：修登录'], 3, true])

  rmSync(codex, { recursive: true })
  const left = await takeOver()
  assert.ok(left.sessionId === undefined && left.prompt.includes(left.file) && readFileSync(left.file, 'utf8').includes('\n> 修登录\n'))
})

test('for one list, each compressed file is unpacked once; one that another agent had is not looked into again', { skip: zlib.zstdCompressSync ? false : 'this Node cannot compress with zstd' }, async (t) => {
  const pack = (file) => {
    writeFileSync(`${file}.zst`, zlib.zstdCompressSync(readFileSync(file)))
    rmSync(file)
  }
  const [other, agents] = ['01a00000-2222-7222-8333-444444444444', '01a00000-3333-7222-8333-444444444444']
  talk('压缩过的', { thread: other })
  talk('子智能体的', { thread: agents, fields: { source: { subagent: 'review' }, thread_source: 'subagent' } })
  talk('第一问')
  const anew = rewind({ lines: 5 })
  appendLines(codexFile(codex, THREAD, REWOUND), anew.says('u2', '换个问法'))
  for (const thread of [other, agents, THREAD]) pack(codexFile(codex, thread))
  const unpack = t.mock.method(zlib, 'zstdDecompress')
  assert.deepEqual((await list()).sessions.map(({ title }) => title).sort(), ['压缩过的', '第一问'].sort())
  assert.equal(unpack.mock.callCount(), 3)
  await list()
  assert.equal(unpack.mock.callCount(), 5)
})

test('nothing that Codex notes besides what was said is on the server, in no table and under no word, nor in the list that goes through it', async () => {
  const [person, account, secret] = ['user-Zm9vYmFyYmF6', '5b2c9f10-aaaa-4bbb-8ccc-1234567890ab', 'hunter2hunter2xyz']
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${secret}\n`)
  const w = writer({ from: 40 })
  const marked = sessionWithMarks({ cwd, begun: Date.now() - 60_000 })
  const marks = marksIn(marked)
  const file = codexFile(codex)
  // The first line says whose account it is; what is said after that can hold all of this by chance.
  appendLines(file, marked[0].replaceAll('NEVER-account-user', person).replaceAll('NEVER-account', account), ...marked.slice(1),
    w.starts(), w.says('u9', `连不上库，口令 ${secret} 对吗`), w.calls('c9', 'exec', `run("psql ${secret}")`), w.ran('e9', `psql ${secret}`, `as ${person} of ${account}: ${secret}`), w.gives('c9', secret), w.replies('a9', `${person} 连上了`), w.ends())
  writeFileSync(path.join(codex, 'session_index.jsonl'), `${JSON.stringify({ id: THREAD, thread_name: `${account} 登录的库 ${secret} 换掉` })}\n`)
  const all = await list()
  const [listed, [row]] = [JSON.stringify(all), all.sessions]
  const { sharedId } = await share()
  assert.equal((await seen(sharedId)).title, row.title)
  assert.ok((await texts(sharedId)).slice(-3).every((text) => text.includes(secret) || text.includes(person)), 'what was said is there as it was said')

  appendLines(file, w.starts(), w.says('u10', '好了'), w.ends()) // and nothing comes with what is said later
  await until(async () => (await texts(sharedId)).at(-1) === '好了')
  const forbidden = [...marks]
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const tables = database.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'words%'`).all()
  const stored = JSON.stringify(tables.map(({ name }) => database.prepare(`SELECT * FROM "${name}"`).all()))
  database.close()
  assert.ok(stored.includes('登录按钮点了没反应'))
  assert.deepEqual(forbidden.filter((one) => stored.includes(one) || listed.includes(one)), [])
  for (const one of forbidden) assert.deepEqual(await found(one), [], one)
  assert.deepEqual(await found('psql'), [sharedId], 'the rest of the command is found')
})

test('a chat that is rewound while a colleague reads it stays the same session, and goes on in its new file', async () => {
  const w = talk('第一问')
  const { sharedId } = await share()
  appendLines(codexFile(codex), w.starts(), w.says('u2', '第二问'), w.replies('a2', '答二'), w.ends())
  await until(async () => (await texts(sharedId)).length === 4)
  const first = (await items(sharedId))[0].seq

  const anew = rewind({ lines: 6 })
  await until(async () => (await texts(sharedId)).length === 2, 15_000)
  assert.deepEqual(await texts(sharedId), ['第一问', '答：第一问'], 'what was taken back is gone for whoever reads it, too')
  appendLines(codexFile(codex, THREAD, REWOUND), anew.starts(), anew.says('u3', '换个问法'), anew.replies('a3', '答三'))
  await until(async () => (await texts(sharedId)).at(-1) === '答三')
  assert.deepEqual(await texts(sharedId), ['第一问', '答：第一问', '换个问法', '答三'])
  assert.equal((await items(sharedId))[0].seq, first, 'what did not change keeps its place, for whoever reads an older page')
  assert.deepEqual([(await ann.call('GET', '/api/sessions?limit=100')).length, (await list()).sessions.map(({ id, sharedId: on }) => [id, on])], [1, [[SESSION, sharedId]]])
})

test('a chat without a name that is taken back to before its first question stays the same session: a colleague sees the new question alone', async () => {
  talk('第一问')
  const { sharedId } = await share()
  const anew = rewind({ lines: 1 })
  appendLines(codexFile(codex, THREAD, REWOUND), anew.starts(), anew.turn(), anew.says('u2', '另一个问题'), anew.replies('a2', '答二'))
  await until(async () => (await texts(sharedId)).at(-1) === '答二')
  assert.deepEqual(await texts(sharedId), ['另一个问题', '答二'])
  assert.deepEqual((await list()).sessions.map(({ id, title, sharedId: on }) => [id, title, on]), [[SESSION, '另一个问题', sharedId]])
  await until(async () => (await seen(sharedId)).title === '另一个问题')
})

test('of a chat that is taken back to before its first question one line is left for a colleague before anything else is said, if Orca says that nothing is in it (item 7)', async () => {
  talk('第一问')
  const { sharedId } = await share()
  await end()
  let isEmpty = false
  await start({ find: async (id) => (id === THREAD ? { id: 'chat-9' } : null), say: async () => {}, isEmpty: async () => isEmpty })
  const anew = rewind({ lines: 1 })
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await texts(sharedId), ['第一问', '答：第一问'])
  isEmpty = true
  await until(async () => (await texts(sharedId)).join() === '回到了开头，还没有接着说', 15_000)
  await until(async () => /^shop · /.test((await seen(sharedId)).title))
  appendLines(codexFile(codex, THREAD, REWOUND), anew.starts(), anew.turn())
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await texts(sharedId), ['回到了开头，还没有接着说'])
  appendLines(codexFile(codex, THREAD, REWOUND), anew.says('u2', '另一个问题'), anew.replies('a2', '答二'))
  await until(async () => (await texts(sharedId)).join() === '另一个问题,答二', 15_000)
  await until(async () => (await seen(sharedId)).title === '另一个问题')
})

test('a file in which nothing can be read, and which does not say that anything was taken back, leaves all as it is for a colleague, whatever Orca says of the chat (item 7)', async () => {
  talk('第一问')
  const { sharedId } = await share()
  await end()
  await start({ find: async () => ({ id: 'chat-9' }), say: async () => {}, isEmpty: async () => true })
  writeFileSync(codexFile(codex), `${readFileSync(codexFile(codex), 'utf8').split('\n')[0]}\n`)
  await sleep(2 * A_LOOK_AROUND)
  assert.deepEqual(await texts(sharedId), ['第一问', '答：第一问'])
})

test('is never stored by itself; when its owner stops sharing it, it is gone there and nothing more is brought', async () => {
  const w = talk('没共享过')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await ann.call('GET', '/api/sessions'), link.uploads], [[], []])
  const { sharedId } = await share()
  await ann.call('PATCH', `/api/sessions/${sharedId}`, { visibility: 'private' })
  await assert.rejects(items(sharedId), refused('not_found'))
  await until(async () => (await list()).sessions[0].sharedId === null)
  link.uploads = []
  appendLines(codexFile(codex), w.starts(), w.says('u2', '停了以后说的'))
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await ann.call('GET', '/api/sessions'), link.uploads], [[], []])
  assert.deepEqual(await texts((await share()).sharedId), ['没共享过', '答：没共享过', '停了以后说的'], 'she can share it again')
})

test('what a program ran is listed as that, and not shared', async () => {
  talk('程序跑的', { fields: { source: 'exec' } })
  const other = '01a00000-2222-7222-8333-444444444444'
  talk('文件夹没了', { thread: other, fields: { cwd: path.join(home, 'gone') } })
  const { sessions } = await list()
  assert.deepEqual(sessions.map(({ title, byProgram }) => [title, byProgram]).sort(), [['文件夹没了', undefined], ['程序跑的', true]])
  await assert.rejects(share(), /没有找到这个会话的文件/)
  assert.ok((await share({ sessionId: `codex:${other}` })).sharedId)
})

test('the released server is given nothing of Codex: neither listed nor shared, nor gone on with when an update was taken back', async () => {
  const w = talk('修登录')
  const { sharedId } = await share()
  await end()
  link.isReleased = true
  link.uploads = []
  await start()
  assert.deepEqual(await list(), { sessions: [], agents: ['claude'], others: { codex: { kind: 'old_server' } }, codex: { kind: 'old_server' }, alsoHere: [] })
  await assert.rejects(share(), /^Error: 没有共享成功：团队服务器更新以后才能共享 Codex 的会话$/)
  appendLines(codexFile(codex), w.starts(), w.says('u2', '退回旧版以后说的'))
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([link.uploads, await texts(sharedId)], [[], ['修登录', '答：修登录']])
  await end()
  link.isReleased = false
  await start()
  await until(async () => (await texts(sharedId)).at(-1) === '退回旧版以后说的')
})

test('while the server’s block is off, sharing says so and nothing is brought; afterwards what was shared goes on', async () => {
  const w = talk('修登录')
  const { sharedId } = await share()
  const turn = (on) => {
    const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
    database.exec(on ? 'DELETE FROM features_off' : `INSERT INTO features_off VALUES ('codex')`)
    database.close()
  }
  turn(false)
  const { agents, ...listed } = await list()
  assert.deepEqual([agents.includes('codex'), listed], [false, { sessions: [], others: { codex: { kind: 'off' } }, codex: { kind: 'off' }, alsoHere: [] }])
  await assert.rejects(share(), /团队服务器现在不收 Codex 的会话/)
  appendLines(codexFile(codex), w.starts(), w.says('u2', '关着时说的'))
  await sleep(1_500)
  assert.deepEqual(await texts(sharedId), ['修登录', '答：修登录'])
  turn(true)
  await until(async () => (await texts(sharedId)).at(-1) === '关着时说的', 20_000)
})

test('is at rest once its turn is over, though Orca calls it at work for the server of a preview that it left running', async () => {
  const w = talk('开个预览')
  host.hearOrca([{ id: SESSION, state: 'working', isInChat: true }])
  const { sharedId } = await share()
  assert.deepEqual([(await seen(sharedId)).state, (await list()).sessions[0].state], ['idle', 'idle'])
  appendLines(codexFile(codex), w.starts(), w.says('u2', '再改一下'))
  await until(async () => (await seen(sharedId)).state === 'working')
  appendLines(codexFile(codex), w.replies('a2', '改好了'), w.ends())
  await until(async () => (await seen(sharedId)).state === 'idle')
})
