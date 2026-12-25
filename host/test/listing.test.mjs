import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { Host } from '../host.mjs'

const SECRET = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ'
const environment = { ...process.env }
let home
let repository
let gitCalls

before(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-listing-'))
  repository = path.join(home, 'code', 'checkout')
  mkdirSync(repository, { recursive: true })
  execFileSync('git', ['init', '--quiet', repository])
  execFileSync('git', ['-C', repository, 'remote', 'add', 'origin', 'https://ann:secret@git.example.com/team/web.git'])
  // A git that writes down what it is asked.
  gitCalls = path.join(home, 'git-calls')
  const bin = path.join(home, 'bin')
  mkdirSync(bin)
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\necho "$@" >> '${gitCalls}'\nexec '${real}' "$@"\n`)
  chmodSync(path.join(bin, 'git'), 0o755)
  Object.assign(process.env, { HOME: home, PATH: `${bin}:${process.env.PATH}` })
  delete process.env.CLAUDE_CONFIG_DIR
})

after(() => {
  Object.assign(process.env, environment)
  rmSync(home, { recursive: true, force: true })
})

const folderOf = (cwd, account = '.claude') => path.join(home, account, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))

/** Writes a session file from what is particular about each of its records. */
const session = (cwd, ...records) => write({ cwd }, ...records)
function write({ cwd, account, id = crypto.randomUUID() }, ...records) {
  const folder = folderOf(cwd, account)
  mkdirSync(folder, { recursive: true })
  let parentUuid = null
  const lines = records.map((record) => {
    const uuid = crypto.randomUUID()
    const line = JSON.stringify({ parentUuid, uuid, isSidechain: false, timestamp: '2026-12-22T08:00:00.000Z', cwd, sessionId: id, version: '1', ...record })
    parentUuid = uuid
    return `${line}\n`
  })
  writeFileSync(path.join(folder, `${id}.jsonl`), lines.join(''))
  return id
}
const says = (content, extra) => ({ type: 'user', message: { role: 'user', content }, ...extra })
const replies = (content, extra) => ({ type: 'assistant', message: { id: 'm', role: 'assistant', model: 'claude-opus', content: [content] }, ...extra })
const text = (words) => ({ type: 'text', text: words })

/** Asks the host program the way the panel on its computer does. */
async function list() {
  const stop = new AbortController()
  let answer
  const link = {
    server: 'http://team',
    callUntilReached: async () => ({ id: 'host' }),
    listen: async () => {
      answer = await host.answerHere('sessions.list', {})
      stop.abort()
    }
  }
  const host = new Host({ link, statePath: path.join(home, 'state.json'), place: 'local', log: () => {} })
  await host.run(stop.signal)
  return new Map(answer.map((one) => [one.id, one]))
}

test('lists a session with its project, its model and what was said last', async () => {
  const plain = path.join(home, 'notes')
  mkdirSync(plain)
  const result = { type: 'tool_result', tool_use_id: 't', content: '工具的结果' }
  const ids = {
    agent: session(repository,
      says('修登录'), replies(text('修好了。\n\n  在 a.ts 里')), replies({ type: 'tool_use', id: 't', name: 'Read', input: {} }),
      says([result]), says('程序加的', { isMeta: true }), says('子代理的', { isSidechain: true }),
      says('后台任务做完了', { origin: { kind: 'task-notification' } })),
    person: session(repository, replies(text('要改吗')), says(`改吧，key 是 ${SECRET}，${'长'.repeat(300)}`)),
    silent: session(plain, { type: 'ai-title', aiTitle: '还没说话' }),
    long: session(plain, says('开头'), replies(text('很早以前说的')), says([{ ...result, content: 'x'.repeat(600_000) }]), replies(text('最后说的'))),
    // The newest line alone is longer than what is read at first, as with a screenshot that the agent looked at.
    endsLong: session(plain, says('看下页面'), replies(text('我截个图')), says([{ ...result, content: 'x'.repeat(1_500_000) }]))
  }
  const listed = await list()
  const about = (name) => (({ project, model, preview }) => ({ project, model, preview }))(listed.get(ids[name]))
  assert.deepEqual(about('agent'), { project: 'web', model: 'claude-opus', preview: { from: 'agent', text: '修好了。 在 a.ts 里' } })
  assert.deepEqual(about('silent'), { project: 'notes', model: '', preview: null })
  assert.deepEqual(about('long').preview, { from: 'agent', text: '最后说的' })
  assert.deepEqual(about('endsLong'), { project: 'notes', model: 'claude-opus', preview: { from: 'agent', text: '我截个图' } })
  const { from, text: words } = about('person').preview
  assert.deepEqual([from, words.length], ['person', 200])
  assert.match(words, /^改吧，key 是 \[REDACTED/)
  assert.equal(JSON.stringify([...listed.values()]).includes(SECRET.slice(0, 20)), false)
})

test('a session that begins with a picture is listed under the words that came with it, or the first ones after it', async () => {
  const picture = (size) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'x'.repeat(size) } })
  const [first, second] = [path.join(home, 'pictures'), path.join(home, 'elsewhere')]
  const ids = [
    session(first, says([picture(100), text('按钮歪了')]), replies(text('好的'))),
    session(first, says([picture(1_500_000), text('这张很大')]), replies(text('好的')), says('去那边', { cwd: second })),
    session(first, says([picture(100)]), replies(text('这是登录页'))),
    session(first, says([text('<ide_opened_file>The user opened the file /a.ts in the IDE.</ide_opened_file>'), text('看看这个')]))
  ]
  const listed = await list()
  assert.deepEqual(ids.map((id) => listed.get(id)?.title), ['按钮歪了', '这张很大', '这是登录页', '看看这个'])
  assert.equal(listed.get(ids[1]).project, 'pictures', 'where it began')
})

test('lists a session under the title that it was given, as that is written, less the passwords in it', async () => {
  const folder = path.join(home, 'code', 'titles')
  mkdirSync(folder)
  writeFileSync(path.join(folder, '.env'), 'DB_PASSWORD="tulip  marble 42"\n')
  const given = [{ type: 'custom-title', customTitle: '<Select>' }, { type: 'ai-title', aiTitle: '延迟 <100ms，吞吐 >5k' }, { type: 'custom-title', customTitle: '用 tulip  marble 42' }, { type: 'custom-title', customTitle: '  ' }]
  const ids = given.map((title) => session(folder, says('第一句  <b>话</b>'), title))
  const listed = await list()
  assert.deepEqual(ids.map((id) => listed.get(id)?.title), ['<Select>', '延迟 <100ms，吞吐 >5k', '用 [REDACTED:env:DB_PASSWORD]', '第一句 话'])
})

test('says whether a session is open, and what Claude is at there', async () => {
  const id = session(repository, says('在做吗'))
  const file = path.join(home, '.claude', 'sessions', `${process.pid}.json`) // this very process stands in for Claude
  mkdirSync(path.dirname(file), { recursive: true })
  const states = []
  for (const status of ['busy', 'waiting', 'idle']) {
    writeFileSync(file, JSON.stringify({ pid: process.pid, sessionId: id, status }))
    states.push((await list()).get(id).state)
  }
  rmSync(file)
  states.push((await list()).get(id).state)
  assert.deepEqual(states, ['working', 'waiting', 'idle', 'closed'])
})

test('what was said last is still that after a compaction, and is the new question after a rewind', async () => {
  const boundary = { type: 'system', subtype: 'compact_boundary', parentUuid: null }
  const summary = { type: 'user', isCompactSummary: true, message: { role: 'user', content: '前面的摘要' } }
  const compacted = session(repository, says('很早的问题'), replies(text('压缩前说的')), boundary, summary)
  const rewound = session(repository, says('第一问', { uuid: 'first' }), replies(text('第一答'), { uuid: 'answer' }), says('第二问'), replies(text('不要的回答')), says('换个问法', { parentUuid: 'answer' }))
  const listed = await list()
  assert.deepEqual([compacted, rewound].map((id) => listed.get(id).preview), [{ from: 'agent', text: '压缩前说的' }, { from: 'person', text: '换个问法' }])
})

test('sessions of all accounts are listed, and one that several accounts have only once, as it is where it changed last', async () => {
  const second = path.join('.claude-accounts', 'second')
  const cwd = path.join(home, 'accounts')
  const only = [write({ cwd }, says('第一个账号的')), write({ cwd, account: second }, says('第二个账号的'))]
  const both = crypto.randomUUID()
  const copies = [['.claude', '旧的一份', 60], [second, '新的一份', 0]]
  for (const [account, words, age] of copies) {
    write({ cwd, account, id: both }, says(words))
    const at = new Date(Date.now() - age * 1_000)
    utimesSync(path.join(folderOf(cwd, account), `${both}.jsonl`), at, at)
  }
  const mine = [...(await list()).values()].filter(({ project }) => project === 'accounts')
  assert.deepEqual(mine.map(({ id, title }) => `${id} ${title}`).sort(), [`${only[0]} 第一个账号的`, `${only[1]} 第二个账号的`, `${both} 新的一份`].sort())
})

test('what cannot be read does not hide the other sessions', { skip: process.getuid?.() === 0 }, async () => {
  const cwd = path.join(home, 'readable')
  const good = session(cwd, says('好的'))
  const half = session(cwd, says('写到一半'), replies(text('说完了')))
  const fileOf = (id, where = cwd, account) => path.join(folderOf(where, account), `${id}.jsonl`)
  const line = Buffer.from(`${JSON.stringify(says('还没写完'))}`)
  appendFileSync(fileOf(half), line.subarray(0, line.length - 4)) // in the middle of a character
  const garbled = session(cwd, says('坏的'))
  writeFileSync(fileOf(garbled), Buffer.from([0xff, 0x00, 0x7b, 0x0a, 0x7b, 0x22, 0x0a]))
  const closedFile = session(cwd, says('不让读的文件'))
  const inClosedFolder = session(path.join(home, 'closed'), says('不让读的项目'))
  const third = path.join('.claude-accounts', 'third')
  const ofClosedAccount = write({ cwd, account: third }, says('不让读的账号'))
  const closed = [fileOf(closedFile), folderOf(path.join(home, 'closed')), path.join(home, third, 'projects')]
  const modes = [0o600, 0o700, 0o700]
  for (const one of closed) chmodSync(one, 0)
  try {
    const listed = await list()
    assert.deepEqual([listed.get(good)?.title, listed.get(half)?.preview.text], ['好的', '说完了'])
    assert.deepEqual([garbled, closedFile, inClosedFolder, ofClosedAccount].filter((id) => listed.has(id)), [])
    chmodSync(path.join(home, '.claude-accounts'), 0)
    assert.equal((await list()).get(good)?.title, '好的')
  } finally {
    chmodSync(path.join(home, '.claude-accounts'), 0o700)
    for (const [at, one] of closed.entries()) chmodSync(one, modes[at])
  }
})

test('leaves out what only this computer knows to be a secret, the account, and where folders are', async () => {
  const folder = path.join(home, 'code', 'shop')
  mkdirSync(folder)
  writeFileSync(path.join(folder, '.env'), 'DB_PASSWORD=Xk93mmPq\n')
  const account = { type: 'attachment', attachment: { type: 'session_context', context: { userEmail: 'The user is ann@home.example.' } } }
  const words = `连上了，用的是 Xk93mmPq，ann@home.example，在 ${folder}/a.ts 和 ${home}/notes`
  const id = session(folder, account, says(words), replies(text(words)))
  const { title, preview } = (await list()).get(id)
  assert.match(preview.text, /^连上了，用的是 \[REDACTED[^，]*，\[REDACTED:account-email\]，在 \.\/a\.ts 和 ~\/notes$/)
  assert.ok(preview.text.startsWith(title), title)
})

// One cleaner serves all sessions of a folder: it has to know the passwords of every project that any of them has been in.
test('of three sessions that began in one folder, the second went on in another project: its passwords are not in the list, whatever the other two know', async () => {
  const [folder, pay, docs] = ['desk', 'pay', 'docs'].map((name) => path.join(home, 'code', name))
  for (const one of [folder, pay, docs]) mkdirSync(one, { recursive: true })
  writeFileSync(path.join(pay, '.env'), 'PAY_PASSWORD=Tq71mmZr\n')
  const wentTo = (there, words) => session(folder, says('先看一下'), replies(text(words), { cwd: there }))
  const ids = [wentTo(docs, '写好了'), wentTo(pay, '连上了，用的是 Tq71mmZr'), wentTo(docs, '也写好了')]
  const rows = await list()
  assert.deepEqual(ids.map((id) => rows.get(id).preview.text), ['写好了', '连上了，用的是 [REDACTED:env:PAY_PASSWORD]', '也写好了'])
})

test('asks git once for each folder, however many sessions it has', async () => {
  for (let i = 0; i < 5; i++) session(repository, says(`第 ${i} 个`))
  if (existsSync(gitCalls)) rmSync(gitCalls)
  assert.ok((await list()).size >= 5)
  const asked = readFileSync(gitCalls, 'utf8').split('\n').filter((line) => line.includes(repository))
  assert.equal(asked.length, 1, asked.join('\n'))
})

test('lists the hundred sessions that were used last, and what programs ran does not count', async () => {
  const cwd = path.join(home, 'many')
  const used = (id, minutes) => {
    const at = new Date(Date.now() + minutes * 60_000) // newer than those of the other tests
    utimesSync(path.join(folderOf(cwd), `${id}.jsonl`), at, at)
    return id
  }
  const people = Array.from({ length: 101 }, (_, at) => used(session(cwd, says(`第 ${at} 个`)), at + 1))
  for (let at = 0; at < 5; at++) used(session(cwd, says('程序跑的', { entrypoint: 'sdk-cli' })), 200 + at)
  assert.deepEqual([...(await list()).keys()], people.slice(1).reverse())
})
