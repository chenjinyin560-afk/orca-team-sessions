/** Codex sessions the whole way: from their files through the program and a real team server to a colleague. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

  const { sharedId, removed, changed } = await share()
  assert.deepEqual([removed, changed], [0, 1], 'nothing left out, and one file that is not committed')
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

test('nothing of what must not leave the computer is on the server, in no table and under no word, nor in the list that goes through it', async () => {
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
  const nobody = '00000000-0000-0000-0000-000000000000'
  assert.deepEqual([row.title, row.preview.text], [`${nobody} 登录的库 [REDACTED:env:DB_P`, `${nobody} 连上了`], 'a list cleans before it cuts, too')
  const { sharedId, removed } = await share()
  assert.equal(removed, 6, 'one in what she said, one in the command, three in what it wrote and one in the answer; the script that the step was before does not count besides')
  assert.equal((await seen(sharedId)).title, row.title)
  assert.deepEqual((await texts(sharedId)).slice(-3).map((text) => /\[REDACTED:env:DB_PASSWORD\]/.test(text)), [true, true, false])

  appendLines(file, w.starts(), w.says('u10', '好了'), w.ends()) // and nothing comes with what is said later
  await until(async () => (await texts(sharedId)).at(-1) === '好了')
  await until(async () => (await seen(sharedId)).title.includes('REDACTED'))
  const forbidden = [...marks, person, account, secret, secret.slice(0, 10)]
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'), { readOnly: true })
  const tables = database.prepare(`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'words%'`).all()
  const stored = JSON.stringify(tables.map(({ name }) => database.prepare(`SELECT * FROM "${name}"`).all()))
  database.close()
  assert.ok(stored.includes('登录按钮点了没反应'))
  assert.deepEqual(forbidden.filter((one) => stored.includes(one) || listed.includes(one)), [])
  for (const one of forbidden) assert.deepEqual(await found(one), [], one)
  assert.deepEqual(await found('psql'), [sharedId], 'the rest of the command is found')
})

test('what Codex signs in with is not on the server, though a step showed it with nothing beside it: from each home that it can have, and also once that is another', async () => {
  const [chosen, orca] = [path.join(home, 'chosen'), path.join(home, 'orca')]
  Object.assign(process.env, { CODEX_HOME: chosen, ORCA_USER_DATA_PATH: orca })
  const homes = [codex, chosen, path.join(orca, 'codex-runtime-home', 'home'), path.join(orca, 'codex-accounts', 'a1', 'home')]
  const secretsOf = (at) => [`relay-key-of-ann-${at}`, `rt.${at}.q7Rt-of-ann-31337`, `7c1d9f10-aaaa-4bbb-8ccc-12345678900${at}`, `bearer-of-ann-${at}`, `mcp-access-of-ann-${at}`]
  homes.forEach((folder, at) => {
    const [relay, refresh, account, bearer, mcp] = secretsOf(at)
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', OPENAI_API_KEY: relay, tokens: { refresh_token: refresh, account_id: account }, last_refresh: '2026-12-20T08:11:22Z' }, null, 2))
    writeFileSync(path.join(folder, 'config.toml'), `model = "gpt-6"\n\n[model_providers.relay]\nbase_url = "https://relay.example.com/v1"\nexperimental_bearer_token = "${bearer}"\n`)
    writeFileSync(path.join(folder, '.credentials.json'), JSON.stringify({ 'docs|1': { server_url: 'https://docs.example.com', access_token: mcp } }))
  })
  const kept = 'ann-of-before-by-orca-1'
  writeFileSync(path.join(orca, 'codex-runtime-home', 'system-default-auth.json'), JSON.stringify({ OPENAI_API_KEY: kept }))
  const secrets = [...homes.flatMap((_, at) => secretsOf(at)), kept]
  const w = talk('看看配置')
  appendLines(codexFile(codex), w.starts(), w.says('u2', `是 ${secrets[0]} 吗`), w.calls('c1', 'exec', 'both(tools)'), w.ran('e1', 'jq -r .[] auth.json', secrets.join('\n')), w.gives('c1', secrets.join('\n')), w.replies('a2', `是 ${secrets.at(-1)}`), w.ends())
  const listed = JSON.stringify(await list())
  const { sharedId } = await share()
  const onServer = async () => JSON.stringify([await items(sharedId), await seen(sharedId)])
  const shared = await onServer()
  assert.ok(shared.includes('jq -r'))
  assert.deepEqual(secrets.filter((one) => listed.includes(one) || shared.includes(one)), [])

  const next = 'relay-key-of-ann-next'
  writeFileSync(path.join(codex, 'auth.json'), JSON.stringify({ OPENAI_API_KEY: next }))
  appendLines(codexFile(codex), w.starts(), w.says('u3', `换成 ${next} 了，以前是 ${secrets[0]}`), w.ends())
  await until(async () => (await texts(sharedId)).at(-1).startsWith('换成'))
  const after = await onServer()
  assert.deepEqual([next, ...secrets].filter((one) => after.includes(one)), [])
})

test('its owner is asked first while a file in which Codex keeps its account cannot be read', { skip: process.getuid?.() === 0 }, async () => {
  const auth = path.join(codex, 'auth.json')
  talk('用 relay-key-of-ann-1 连')
  writeFileSync(auth, JSON.stringify({ OPENAI_API_KEY: 'relay-key-of-ann-1' }))
  chmodSync(auth, 0)
  assert.deepEqual([await share({ askFirst: true }), await bob.call('GET', '/api/sessions')], [{ sharedId: null, removed: 0, changed: 0, accountUnread: true }, []])
  chmodSync(auth, 0o600)
  const { sharedId } = await share({ askFirst: true })
  assert.match((await texts(sharedId))[0], /^用 \[REDACTED:[^\]]+\] 连$/)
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

test('its owner is asked first when a project’s .env is gone; what a program ran is listed as that, and not shared', async () => {
  talk('程序跑的', { fields: { source: 'exec' } })
  const other = '01a00000-2222-7222-8333-444444444444'
  talk('文件夹没了', { thread: other, fields: { cwd: path.join(home, 'gone') } })
  const { sessions } = await list()
  assert.deepEqual(sessions.map(({ title, byProgram }) => [title, byProgram]).sort(), [['文件夹没了', undefined], ['程序跑的', true]])
  await assert.rejects(share(), /没有找到这个会话的文件/)
  assert.deepEqual([(await share({ sessionId: `codex:${other}`, askFirst: true })).sharedId, await bob.call('GET', '/api/sessions')], [null, []])
  assert.ok((await share({ sessionId: `codex:${other}` })).sharedId)
})

test('what was left out before stays out when the program starts anew without the .env, in a step that has become its commands as well', async () => {
  const secret = 'hunter2hunter2xyz'
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${secret}\n`)
  const w = talk('修登录')
  appendLines(codexFile(codex), w.starts(), w.calls('c1', 'exec', 'connect()'), w.ran('e1', `psql ${secret}`, `connected with ${secret}`), w.gives('c1', 'ok'), w.replies('a2', '连上了'), w.ends())
  const { sharedId } = await share()
  const before = await texts(sharedId)
  assert.ok(before.join().includes('psql [REDACTED:env:DB_PASSWORD]') && !before.join().includes(secret))
  const { title } = await seen(sharedId)
  await end()
  rmSync(path.join(cwd, '.env'))
  appendLines(codexFile(codex), w.starts(), w.says('u2', `又说了一遍 ${secret}`))
  await start()
  await until(async () => (await texts(sharedId)).at(-1).startsWith('又说了一遍'))
  assert.deepEqual(await texts(sharedId), [...before, '又说了一遍 [REDACTED:env:DB_PASSWORD]'])
  await sleep(1_500) // its title comes after that
  assert.equal((await seen(sharedId)).title, title)
})

test('a step that is on the server as its script becomes its commands after the program started anew, and what was left out of the script stays out of them', async () => {
  const secret = 'hunter2hunter2xyz'
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${secret}\n`)
  const w = talk('修登录')
  appendLines(codexFile(codex), w.starts(), w.calls('c1', 'exec', `run("psql ${secret} shop")`))
  const { sharedId } = await share()
  assert.equal((await texts(sharedId)).at(-1), 'run("psql [REDACTED:env:DB_PASSWORD] shop")')
  await end()
  rmSync(path.join(cwd, '.env'))
  appendLines(codexFile(codex), w.ran('e1', `psql ${secret} shop`, 'connected'), w.gives('c1', 'ok'))
  await start()
  await until(async () => (await texts(sharedId)).at(-1) === 'connected')
  assert.deepEqual((await texts(sharedId)).slice(2), ['psql [REDACTED:env:DB_PASSWORD] shop', 'connected'])
})

test('a password that was only said in what was taken back stays out when it is said again without the .env: from one file to the next, and after the program started anew', async () => {
  const secret = 'hunter2hunter2xyz'
  writeFileSync(path.join(cwd, '.env'), `DB_PASSWORD=${secret}\n`)
  const w = talk('第一问')
  appendLines(codexFile(codex), w.starts(), w.says('u2', `用 ${secret} 连`), w.ends())
  const { sharedId } = await share()
  assert.equal((await texts(sharedId)).at(-1), '用 [REDACTED:env:DB_PASSWORD] 连')
  rmSync(path.join(cwd, '.env'))
  const between = '01a00008-0000-7222-8333-444444444444'
  const once = rewind({ lines: 6, part: between })
  appendLines(codexFile(codex, THREAD, between), once.starts(), once.says('u3', `再用 ${secret} 连一次`), once.ends())
  await until(async () => (await texts(sharedId)).at(-1).startsWith('再用'), 15_000)
  assert.deepEqual(await texts(sharedId), ['第一问', '答：第一问', '再用 [REDACTED:env:DB_PASSWORD] 连一次'])

  await end()
  const twice = rewind({ lines: 6 }) // from the first file again: what was said in the one between is taken back, too
  appendLines(codexFile(codex, THREAD, REWOUND), twice.starts(), twice.says('u4', `${secret} 不要用了`))
  await start()
  await until(async () => (await texts(sharedId)).at(-1).endsWith('不要用了'))
  assert.deepEqual(await texts(sharedId), ['第一问', '答：第一问', '[REDACTED:env:DB_PASSWORD] 不要用了'])
})

/** Two passwords with nothing between them: once the `.env` is gone, nobody can tell where one ends and the other begins. */
const [ONE, OTHER] = ['tulip-4-maple-77', 'hunter2hunter2xyz']
/** ann shares a session whose last step is still its script, with both in it; then her program ends and the .env is deleted. */
async function shareStep(w, script) {
  writeFileSync(path.join(cwd, '.env'), `USER_PASSWORD=${ONE}\nDB_PASSWORD=${OTHER}\n`)
  appendLines(codexFile(codex), w.starts(), w.calls('c1', 'exec', script))
  const { sharedId } = await share()
  return sharedId
}
async function loseThem() {
  await end()
  rmSync(path.join(cwd, '.env'))
}

test('a step stays as it is on the server when it becomes its commands and nobody can tell any more what was left out of its script', async () => {
  const w = talk('修登录')
  const sharedId = await shareStep(w, `login("${ONE}${OTHER}")`)
  const script = 'login("[REDACTED:env:USER_PASSWORD][REDACTED:env:DB_PASSWORD]")'
  assert.equal((await texts(sharedId)).at(-1), script)
  await loseThem()
  appendLines(codexFile(codex), w.says('u2', '等一下'))
  await start()
  await until(async () => (await texts(sharedId)).at(-1) === '等一下')
  appendLines(codexFile(codex), w.ran('e1', `login ${ONE} ${OTHER}`, 'connected'), w.gives('c1', 'ok')) // while the program goes on
  await until(async () => (await texts(sharedId)).includes('connected'))
  assert.deepEqual((await texts(sharedId)).slice(2), [script, '等一下', 'connected'])
  await end()
  appendLines(codexFile(codex), w.replies('a2', '连上了')) // and when it has all of that to read at once
  await start()
  await until(async () => (await texts(sharedId)).at(-1) === '连上了')
  assert.deepEqual((await texts(sharedId)).slice(2), [script, '等一下', 'connected', '连上了'])
})

test('a chat that is taken back into the middle of a step, once the .env is gone, does not show the script with what was left out of its commands', async () => {
  const w = talk('修登录')
  const sharedId = await shareStep(w, `run("psql ${ONE} shop")`)
  appendLines(codexFile(codex), w.ran('e1', `psql ${ONE} shop`, 'connected'), w.gives('c1', 'ok'), w.replies('a2', '连上了'), w.ends())
  const commands = 'psql [REDACTED:env:USER_PASSWORD] shop'
  await until(async () => (await texts(sharedId)).at(-1) === '连上了')
  assert.deepEqual((await texts(sharedId)).slice(2), [commands, 'connected', '连上了'])
  await loseThem()
  const anew = rewind({ lines: 8 }) // the last of them is the script
  appendLines(codexFile(codex, THREAD, REWOUND), anew.starts(), anew.says('u2', '换个办法'))
  await start()
  await until(async () => (await texts(sharedId)).at(-1) === '换个办法')
  assert.deepEqual((await texts(sharedId)).slice(2), [commands, '换个办法'])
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
