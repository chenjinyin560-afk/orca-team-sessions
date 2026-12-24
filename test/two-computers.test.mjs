/**
 * The whole way, with real programs: two people, each with a home folder of their own standing in
 * for a computer, connected with the same script a real computer uses.
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { appendFile, chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { localize } from '../host/clean.mjs'
import { connectCommand } from '../host/connect-command.mjs'
import { ConversationReader } from '../host/conversation.mjs'
import { ServerLink } from '../host/link.mjs'
import { createApp } from '../server/app.mjs'
import { Store } from '../server/store.mjs'
import { startClaude } from './stand-ins.mjs'

const run = promisify(execFile)
const SOURCE = '11111111-2222-4333-8444-555555555555'
const SECRET = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ'
/** What ann is signed in to Claude with. */
const ACCOUNT = 'ann.private@mail.example'

const store = new Store(':memory:')
const app = createApp({ store, setupCode: 'setup', log: console.error })
const processes = []
let root
let server
let ann
let bob

/** A person with a home folder, two Claude accounts, one more in Orca that keeps its sessions with the first, and a clone of the repository. */
async function person(name, code) {
  const { token } = await new ServerLink({ server }).call('POST', '/api/join', { name, code })
  const link = new ServerLink({ server, token })
  const home = path.join(root, `home-${name}`)
  const cwd = path.join(home, 'code', 'web')
  const env = { PATH: process.env.PATH, HOME: home }
  await mkdir(path.join(home, '.claude', 'projects'), { recursive: true })
  await mkdir(path.join(home, '.claude', 'sessions'), { recursive: true })
  await mkdir(path.join(home, '.claude-accounts', 'second', 'projects'), { recursive: true })
  const inOrca = path.join(home, '.orca', 'claude-profiles', 'p1', 'home')
  await mkdir(inOrca, { recursive: true })
  await symlink(path.join(home, '.claude', 'projects'), path.join(inOrca, 'projects'))
  await run('git', ['clone', '--quiet', path.join(root, 'origin.git'), cwd], { env })
  await run('git', ['-C', cwd, 'remote', 'set-url', 'origin', `https://${name}:secret@git.example.com/team/web.git`], { env })
  return { name, link, home, cwd, env }
}

async function connect(who) {
  const { code } = await who.link.call('POST', '/api/host-codes')
  await run('sh', ['-c', connectCommand(server, code, `ssh:${who.name}`)], { env: who.env })
  who.hostId = await until(async () => (await who.link.call('GET', '/api/hosts')).find(({ online }) => online)?.id)
}

const program = (who, ...args) => run(process.execPath, [path.join(who.home, '.orca-team-sessions', 'host', 'main.mjs'), ...args], { env: who.env })
const ask = async (who, method, params) => (await who.link.call('POST', `/api/hosts/${who.hostId}/call`, { method, params })).value
const texts = async (who, id) => (await who.link.call('GET', `/api/sessions/${id}/items`)).flatMap(({ blocks }) => blocks.map((block) => block.text ?? block.name))
const folderOf = (who, account = '.claude') => path.join(who.home, account, 'projects', who.cwd.replace(/[^a-zA-Z0-9]/g, '-'))

async function until(check, limit = 8_000) {
  const end = Date.now() + limit
  while (Date.now() < end) {
    const found = await check()
    if (found) return found
    await sleep(100)
  }
  throw new Error(`Did not happen within ${limit} ms: ${check}`)
}

let last = null
function line(type, message, extra = {}) {
  const uuid = crypto.randomUUID()
  const record = { parentUuid: last, isSidechain: false, type, message, uuid, timestamp: new Date().toISOString(), cwd: ann.cwd, sessionId: SOURCE, version: '2.1.354', gitBranch: 'main', ...extra }
  last = uuid
  return `${JSON.stringify(record)}\n`
}
const says = (text) => line('user', { role: 'user', content: text })
const replies = (id, ...content) => line('assistant', { id, type: 'message', role: 'assistant', model: 'claude', content })
const write = (...lines) => appendFile(path.join(folderOf(ann), `${SOURCE}.jsonl`), lines.join(''))

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'team-sessions-'))
  const seed = path.join(root, 'seed')
  await run('git', ['init', '--quiet', '-b', 'main', seed])
  await writeFile(path.join(seed, 'README.md'), 'web')
  await run('git', ['-C', seed, 'add', '.'])
  await run('git', ['-C', seed, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '-m', 'first'])
  await run('git', ['clone', '--quiet', '--bare', seed, path.join(root, 'origin.git')])
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  server = `http://127.0.0.1:${app.server.address().port}`
  ann = await person('ann', 'setup')
  bob = await person('bob', (await ann.link.call('POST', '/api/invites')).code)
  await mkdir(folderOf(ann), { recursive: true })
  await writeFile(path.join(ann.cwd, '.env'), 'PAYMENT_PASSWORD=correct-horse-battery\n')
  await write(
    says(`登录接口报 500，帮我看看，key 是 ${SECRET}，密码是 correct-horse-battery，有结果发到 ${ACCOUNT}`),
    // What tells the account comes after the first thing said here: that must not keep the address either.
    line('attachment', undefined, { attachment: { type: 'session_context', context: { userEmail: `The user's email address is ${ACCOUNT}.` } } }),
    replies('m1', { type: 'thinking', thinking: '先看代码', signature: 'signed' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: path.join(ann.cwd, 'src', 'login.ts') } }),
    line('user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: `key=${SECRET}\npassword is correct-horse-battery\nowner: ${ACCOUNT}` }] }),
    replies('m2', { type: 'text', text: `是空指针，在 ${ann.cwd}。` })
  )
  await Promise.all([connect(ann), connect(bob)])
})

after(async () => {
  await Promise.allSettled([ann, bob].filter(Boolean).map((who) => program(who, '--stop')))
  for (const claude of processes) claude.end()
  again?.kill()
  await app.stop()
  await rm(root, { recursive: true, force: true })
})

let shared
/** ann's host program, started once more */
let again

test('the owner sees their sessions and shares one, without secrets, account or local folders', async () => {
  const [session] = await ask(ann, 'sessions.list')
  assert.deepEqual([session.id, session.state, session.sharedId], [SOURCE, 'closed', null])
  assert.ok(!session.title.includes(SECRET.slice(0, 20)))
  assert.equal('preview' in session, false, 'what was said last does not go through the server before she opens it')
  shared = await ask(ann, 'share', { sessionId: SOURCE, access: { visibility: 'team', role: 'edit' } })
  assert.ok(shared.removed >= 2, `removed ${shared.removed}`)
  assert.equal((await ask(ann, 'sessions.list'))[0].preview.text, '是空指针，在 .。', 'her own list has no folder of hers in it either')
  const [seen] = await bob.link.call('GET', '/api/sessions')
  assert.deepEqual([seen.id, seen.owner, seen.remote, seen.branch, seen.canEdit], [shared.sharedId, 'ann', 'git.example.com/team/web', 'main', true])
  const everything = JSON.stringify([seen, await bob.link.call('GET', `/api/sessions/${shared.sharedId}/items`)])
  for (const hidden of [SECRET.slice(0, 20), 'correct-horse', ann.home, '先看代码', 'signed', ACCOUNT]) assert.equal(everything.includes(hidden), false, `leaked: ${hidden}`)
  assert.match(everything, /\{\{PROJECT_ROOT\}\}\/src\/login\.ts/)
  assert.match(everything, /有结果发到 \[REDACTED:account-email\]/)
})

test('a teammate follows along while the owner keeps working', async (t) => {
  const stop = new AbortController()
  t.after(() => stop.abort()) // also when it fails: what goes on listening keeps the whole run from ending
  const events = []
  await new Promise((resolve) => {
    void bob.link.listen('/api/events', (event) => (event.type === 'connected' ? resolve() : events.push(event)), stop.signal)
  })
  await write(says('修掉它'), replies('m3', { type: 'text', text: '修好了。' }))
  await until(() => events.some(({ type, data }) => type === 'items' && data.sessionId === shared.sharedId))
  stop.abort()
  assert.deepEqual((await texts(bob, shared.sharedId)).slice(-2), ['修掉它', '修好了。'])
})

async function runningClaude(env, startedByOrca) {
  const claude = await startClaude({ root, home: ann.home, sessionId: SOURCE, env, startedByOrca })
  processes.push(claude)
  return {
    ...claude,
    close: async () => {
      claude.end()
      await until(async () => (await sharedSession()).state === 'closed')
    }
  }
}
const sharedSession = async () => (await bob.link.call('GET', '/api/sessions'))[0]
const sendAsBob = (text) => bob.link.call('POST', `/api/sessions/${shared.sharedId}/messages`, { text })

test('a teammate’s message reaches the owner’s Orca chat, and wakes it when it is closed', async () => {
  const inChat = { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-7' }
  const nested = await runningClaude(inChat)
  await nested.become('idle')
  await until(async () => (await sharedSession()).state === 'idle')
  await assert.rejects(sendAsBob('你好'), { code: 'not_in_orca' }, 'something that a chat started is not that chat')
  await nested.close()
  const claude = await runningClaude(inChat, true)
  await claude.become('busy')
  await until(async () => (await sharedSession()).state === 'working')
  await sendAsBob('顺便加个测试')
  assert.deepEqual(await claude.heard(), ['chat-7', 'agent', 'send', 'orca_session_id:chat-7', '--text', '【bob】顺便加个测试', '--json'])
  await claude.become('waiting')
  await claude.commands()
  await assert.rejects(sendAsBob('好的，同意'), { code: 'busy', message: /等它的主人确认/ }, 'the owner’s answer is theirs')
  assert.deepEqual(await claude.commands(), [], 'nothing of it reaches Orca')
  await claude.become('idle')
  await sendAsBob('那先跑测试')
  assert.equal((await claude.heard())[5], '【bob】那先跑测试')
  for (const text of ['/clear', '!rm -rf .', '看这个\n/clear\n!ls']) {
    await sendAsBob(text)
    // The stand-in writes every line of the message on a line of its own.
    assert.deepEqual(await claude.heard(), ['chat-7', 'agent', 'send', 'orca_session_id:chat-7', '--text', ...`【bob】${text}`.split('\n'), '--json'], 'said after who says it, so it is no command')
  }

  await claude.refuse('agent send', 'Error: no session chat-7\n    at send (/opt/Orca/resources/cli.js:1:1)')
  await assert.rejects(sendAsBob('在吗'), ({ code, message }) => {
    assert.deepEqual([code, message], ['failed', '那台电脑上的 Orca 没有接受这条消息，稍后再发一次'], 'what Orca said stays on its computer')
    return true
  })
  assert.match(await readFile(path.join(ann.home, '.orca-team-sessions', 'host.log'), 'utf8'), /say：那台电脑上的 Orca 没有接受这条消息，稍后再发一次：orca agent send：退出码 1\n/)
  await claude.refuse('agent send', JSON.stringify({ ok: false, error: { code: 'operation_unknown', message: 'It may already have reached the chat.' } }))
  await assert.rejects(sendAsBob('到了没有'), { code: 'unsure', message: /不确定送到没有/ })
  await claude.refuse('agent', 'error: unknown command \'agent\'') // an Orca from before it could send to agents
  await sendAsBob('老的 Orca 也收得到')
  assert.deepEqual(await claude.heard(), ['chat-7', 'orchestration', 'send', '--to', 'orca_session_id:chat-7', '--type', 'question', '--subject', 'bob 在共享会话里说', '--body', '【bob】老的 Orca 也收得到', '--json'])
  await claude.refuse(null)
  await sendAsBob('下一条照常')
  assert.equal((await claude.heard())[5], '【bob】下一条照常')
  await claude.close()
  await sendAsBob('还在吗')
  assert.deepEqual((await claude.heard()).slice(0, 6), ['chat-7', 'agent', 'send', 'orca_session_id:chat-7', '--text', '【bob】还在吗'])
  await claude.commands()

  // After /clear the chat goes on with another session, which nobody shared, and what is sent to the chat gets into that.
  await claude.isInChat(null)
  await assert.rejects(sendAsBob('只给这个会话的'), { code: 'closed' })
  await claude.refuse('agent', 'error: unknown command \'agent\'')
  await assert.rejects(sendAsBob('只给这个会话的'), { code: 'failed', message: /没能问出这个会话现在在 Orca 的哪个聊天里/ }, 'nor where Orca cannot say')
  await claude.refuse(null)
  assert.deepEqual((await claude.commands()).filter((one) => one.startsWith('send')), [])
  await claude.isInChat('chat-8')
  await sendAsBob('它自己的聊天')
  assert.deepEqual((await claude.heard()).slice(0, 6), ['chat-8', 'agent', 'send', 'orca_session_id:chat-8', '--text', '【bob】它自己的聊天'], 'its owner opened it again since')
})

test('a teammate hears of everything a session goes through, from starting to closed', async (t) => {
  const stop = new AbortController()
  t.after(() => stop.abort())
  /** What bob's list says of the session, read again only when he is told that something changed, as his panel does. */
  const shown = []
  const read = async () => {
    const [all, open] = [await bob.link.call('GET', '/api/sessions'), await bob.link.call('GET', '/api/sessions?running=1')]
    const now = `${all.find(({ id }) => id === shared.sharedId)?.state}${open.some(({ id }) => id === shared.sharedId) ? ', among those that are open' : ''}`
    if (now !== shown.at(-1)) shown.push(now)
  }
  let reading = Promise.resolve()
  await new Promise((resolve) => {
    void bob.link.listen('/api/events', ({ type }) => {
      if (type === 'connected') resolve()
      if (type === 'sessions') reading = reading.then(read)
    }, stop.signal)
  })
  assert.equal((await sharedSession()).state, 'closed')
  const claude = await runningClaude({ ORCA_TERMINAL_HANDLE: 'term-3' })
  // Claude Code says nothing about itself at first.
  const steps = [[undefined, 'starting'], ['idle', 'idle'], ['busy', 'working'], ['waiting', 'waiting'], ['busy', 'working'], ['idle', 'idle']]
  const expected = steps.map(([, state]) => `${state}, among those that are open`)
  for (const [at, [status]] of steps.entries()) {
    await claude.become(status)
    await until(() => shown.at(-1) === expected[at])
  }
  claude.end()
  await until(() => shown.at(-1) === 'closed')
  assert.deepEqual(shown, [...expected, 'closed'], 'each of them, and nothing in between')
})

test('in a terminal, a message waits for Claude Code to start and never answers a question for the owner', async () => {
  const claude = await runningClaude({ ORCA_TERMINAL_HANDLE: 'term-3' })
  await claude.become('waiting')
  await until(async () => (await sharedSession()).state === 'waiting')
  const sendAsAnn = (text) => ann.link.call('POST', `/api/sessions/${shared.sharedId}/messages`, { text })
  const readBy = async (text) => Promise.all([sendAsBob, sendAsAnn].map((send) => send(text).then(() => 'sent', ({ code, message }) => `${code}: ${message}`)))
  assert.deepEqual(await readBy('好的'), [
    'busy: 这个会话正在等它的主人确认一步操作，确认之后才能送消息', 'busy: 这个会话正在等你确认一步操作。先到 Orca 里打开它、确认完，再发这条'
  ], 'the owner reads what they can do about it')
  await claude.become('idle')
  for (const [input, toBob, toAnn] of [
    ['把 users 表', '这个会话的输入框里有还没发出去的字，等它的主人处理完再发', '这个会话的输入框里有你还没发出去的字。先到 Orca 里发掉或者删掉，再发这条'],
    [null, '这个会话现在收不了消息，稍后再发一次', '这个会话现在收不了消息：它还在启动，或者屏幕上开着菜单。到 Orca 里看一眼，回到输入框再发']
  ]) {
    await claude.show(input)
    assert.deepEqual(await readBy('好的，就按你说的做'), [`busy: ${toBob}`, `busy: ${toAnn}`], 'what the owner is typing is theirs')
  }
  await claude.show('跑一下测试', { isSuggestion: true })
  await sendAsBob('先别跑')
  assert.equal((await claude.heard())[6], '【bob】先别跑', 'a suggestion is nobody’s words')
  for (const [text, typed] of [['/clear', '【bob】/clear'], ['!rm -rf .', '【bob】!rm -rf .'], ['看这个\n/clear\n!ls', '【bob】看这个 /clear !ls']]) {
    await sendAsBob(text)
    assert.deepEqual((await claude.heard()).slice(5), ['--text', typed, '--enter', '--json'], 'typed on one line after who says it, so it is no command')
  }
  await claude.commands()
  await Promise.all([sendAsBob('第一条'), ann.link.call('POST', `/api/sessions/${shared.sharedId}/messages`, { text: '第二条' })])
  const typed = await claude.commands()
  const oneMessage = (said) => ['read --json', 'read --json', 'send ·', 'read --json', 'send \x7f', 'read --json', `send ${said}`, 'read --json', 'read --json', 'send ⏎', 'read --json']
  const [first, second] = typed.filter((what) => what.startsWith('send 【')).map((what) => what.slice(5))
  assert.deepEqual([first, second].sort(), ['【ann】第二条', '【bob】第一条'])
  assert.deepEqual(typed, [...oneMessage(first), ...oneMessage(second)], 'one is through before the next one looks at the screen')
  const early = assert.rejects(sendAsBob('好的'), { code: 'busy', message: /等它的主人确认/ }, 'a question that comes up while its screen is read')
  // Reading the screen takes over a second, as a suggestion stands in the box. It has seen before that Claude does not wait for its owner.
  await until(async () => (await claude.commands({ keep: true })).includes('read --json'))
  await claude.become('waiting')
  await early
  const sent = await claude.commands()
  assert.deepEqual([sent[0], sent.filter((what) => what.includes('【'))], ['read --json', []], 'it had started to look')
  await claude.become('idle')
  await claude.show('')
  await claude.stop('SIGSTOP')
  assert.deepEqual((await Promise.allSettled([sendAsBob('甲'), sendAsBob('乙')])).map(({ reason }) => reason?.code), ['busy', 'busy'], 'one that fails does not hold up the next')
  await assert.rejects(sendAsBob('在吗'), { code: 'busy' }, 'its terminal is showing something else now')
  await claude.stop('SIGCONT')
  await claude.become('idle', '1')
  await assert.rejects(sendAsBob('rm -rf .'), { code: 'closed' }, 'another program has its process number now')
  await claude.become(undefined)
  const sending = sendAsBob('继续\n; ls')
  await sleep(500)
  await claude.become('idle')
  await sending
  assert.deepEqual(await claude.heard(), ['nobody', 'terminal', 'send', '--terminal', 'term-3', '--text', '【bob】继续 ; ls', '--enter', '--json'])
  await claude.close()
  const inTmux = await runningClaude({ ORCA_TERMINAL_HANDLE: 'term-3', TMUX: '/tmp/tmux,1,0' })
  await inTmux.become('idle')
  await until(async () => (await sharedSession()).state === 'idle')
  await assert.rejects(sendAsBob('你好'), { code: 'not_in_orca' }, 'the terminal may be showing another window')
  await inTmux.close()
})

test('a teammate takes the session over on their own computer', async () => {
  const { sessionId, warnings } = await ask(bob, 'takeover', { sharedId: shared.sharedId, cwd: bob.cwd })
  assert.deepEqual(warnings, [])
  assert.deepEqual(await readdir(folderOf(bob)), [`${sessionId}.jsonl`])
  const [first, second] = await Promise.all(['.claude', '.claude-accounts/second'].map((account) => stat(path.join(folderOf(bob, account), `${sessionId}.jsonl`))))
  assert.equal(first.ino, second.ino, 'whichever account opens it finds the same session')
  const file = await readFile(path.join(folderOf(bob), `${sessionId}.jsonl`), 'utf8')
  const records = file.trim().split('\n').map(JSON.parse)
  assert.equal(records[1].message.content[0].input.file_path, path.join(bob.cwd, 'src', 'login.ts'))
  assert.ok(records.slice(0, -1).every((record) => record.sessionId === sessionId && record.cwd === bob.cwd))
  assert.equal(file.includes(ann.home), false)
  assert.ok(file.includes(`是空指针，在 ${bob.cwd}。`), 'a folder is his own also right before a Chinese full stop')
  const copy = await copyOf(bob, sessionId)
  assert.deepEqual(copy.said, await saidIn(bob, shared.sharedId), 'all that was said, by whom, and what every step came to')
  assert.deepEqual(copy.said.map(({ kind, t }) => `${kind} ${t}`), ['user text', 'assistant use', 'user result', 'assistant text', 'user text', 'assistant text'])
  assert.match(copy.note, /^（这个会话接自 ann。/)
  assert.match((await ask(bob, 'sessions.list'))[0].title, /^接自 ann：登录接口报 500，帮我看看，key 是 \[REDACTED/)
  const { visits } = await ann.link.call('GET', `/api/sessions/${shared.sharedId}`)
  assert.deepEqual(new Set(visits.map(({ name, kind }) => `${name} ${kind}`)), new Set(['bob takeover', 'bob message', 'bob view']))
})

const blocksOf = (items) => items.flatMap(({ kind, blocks }) => blocks.map((block) => ({ kind, ...block })))
/** A session that was copied to this person's computer: what was said in it block by block, and the note at its end. */
async function copyOf(who, sessionId) {
  const file = await readFile(path.join(folderOf(who), `${sessionId}.jsonl`), 'utf8')
  const records = file.trim().split('\n').map(JSON.parse)
  const reader = new ConversationReader()
  const items = records.flatMap((record) => reader.read(record)?.item ?? [])
  return { file, records, said: blocksOf(items.slice(0, -1)), note: items.at(-1).blocks[0].text }
}
/** What the server has of a session, as it reads on this person's computer. */
const saidIn = async (who, sharedId) => blocksOf(localize(await who.link.call('GET', `/api/sessions/${sharedId}/items`), { projectRoot: who.cwd, home: who.home, storeDir: folderOf(who) }))
const removeCopy = async (who, sessionId) => {
  for (const account of ['.claude', '.claude-accounts/second']) await rm(path.join(folderOf(who, account), `${sessionId}.jsonl`))
}

test('a copy made while the session runs has all of it up to then; after that, the session and its copy go their own ways', async () => {
  const claude = await runningClaude({ ORCA_TERMINAL_HANDLE: 'term-3' })
  await claude.become('busy')
  await write(says('跑一下测试'), replies('m4', { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm test' } }))
  await until(async () => (await texts(bob, shared.sharedId)).at(-1) === 'Bash' && (await sharedSession()).state === 'working')
  const before = await saidIn(bob, shared.sharedId)
  const { sessionId } = await ask(bob, 'takeover', { sharedId: shared.sharedId, cwd: bob.cwd })
  const copy = await copyOf(bob, sessionId)
  assert.deepEqual(copy.said, [...before, { kind: 'user', t: 'result', id: 't2', text: '（交接时这一步还没有结果）', error: true }], 'the step that still ran is told to have no result yet')
  assert.equal((await sharedSession()).state, 'working', 'its owner goes on undisturbed')

  await write(line('user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: '都通过了' }] }), replies('m5', { type: 'text', text: '测试都通过了。' }))
  const added = `${JSON.stringify({ ...copy.records.at(-2), uuid: crypto.randomUUID(), parentUuid: copy.records.at(-2).uuid, message: { role: 'user', content: 'bob 在副本里接着说' } })}\n`
  await appendFile(path.join(folderOf(bob), `${sessionId}.jsonl`), added)
  await until(async () => (await texts(bob, shared.sharedId)).at(-1) === '测试都通过了。')
  await sleep(6_500) // had bob's computer taken the copy for something to store, it would be there by now
  assert.equal((await texts(bob, shared.sharedId)).includes('bob 在副本里接着说'), false)
  assert.deepEqual((await bob.link.call('GET', '/api/sessions')).filter(({ mine }) => mine), [], 'the copy is on his computer, and nowhere else')
  assert.equal((await copyOf(bob, sessionId)).file, copy.file + added, 'and nothing of what its owner did since is in it')
  await claude.close()
  await removeCopy(bob, sessionId)
})

/** Who took the session over since then, as its owner sees it. */
const takeoversSince = async (time) => (await ann.link.call('GET', `/api/sessions/${shared.sharedId}`)).visits.filter(({ kind, at }) => kind === 'takeover' && at >= time).map(({ name }) => name)

test('two teammates who take a session over at the same moment each get all of it, as a session of their own', async (t) => {
  const cat = await person('cat', (await ann.link.call('POST', '/api/invites')).code)
  t.after(() => program(cat, '--stop').catch(() => {}))
  await connect(cat)
  const before = Date.now()
  const [bobs, cats] = await Promise.all([bob, cat].map((who) => ask(who, 'takeover', { sharedId: shared.sharedId, cwd: who.cwd })))
  assert.notEqual(bobs.sessionId, cats.sessionId)
  for (const [who, { sessionId }] of [[bob, bobs], [cat, cats]]) {
    const { said, records } = await copyOf(who, sessionId)
    assert.deepEqual(said, await saidIn(who, shared.sharedId), `${who.name} has all of it`)
    assert.ok(records.slice(0, -1).every((record) => record.sessionId === sessionId && record.cwd === who.cwd))
  }
  assert.deepEqual((await takeoversSince(before)).sort(), ['bob', 'cat'], 'its owner sees that each of them did')
  await removeCopy(bob, bobs.sessionId)
})

test('a takeover that fails leaves nothing behind, and its owner hears nothing of it', { skip: process.getuid?.() === 0 }, async (t) => {
  const told = []
  const stop = new AbortController()
  t.after(() => stop.abort())
  await new Promise((resolve) => {
    void ann.link.listen('/api/events', (event) => (event.type === 'connected' ? resolve() : told.push(event)), stop.signal)
  })
  const notices = () => told.filter(({ type }) => type === 'notice').map(({ data }) => data.text)
  const [before, files] = [Date.now(), await readdir(folderOf(bob))]
  const takeOver = () => ask(bob, 'takeover', { sharedId: shared.sharedId, cwd: bob.cwd })
  await chmod(folderOf(bob, '.claude-accounts/second'), 0o500)
  try {
    await assert.rejects(takeOver(), /没能把会话写到这台电脑上/)
  } finally {
    await chmod(folderOf(bob, '.claude-accounts/second'), 0o700)
  }
  assert.deepEqual([await takeoversSince(before), await readdir(folderOf(bob))], [[], files])
  const { sessionId } = await takeOver()
  assert.deepEqual(await takeoversSince(before), ['bob'])
  await until(() => notices().length > 0)
  assert.equal(notices().length, 1, 'only of the one that worked')
  assert.match(notices()[0], /^bob 复制了「/)
  for (const account of ['.claude', '.claude-accounts/second']) await rm(path.join(folderOf(bob, account), `${sessionId}.jsonl`))
})

test('taking over into different code says what is different', async () => {
  const other = path.join(bob.home, 'code', 'other')
  await run('git', ['init', '--quiet', other])
  const { warnings } = await ask(bob, 'takeover', { sharedId: shared.sharedId, cwd: other })
  assert.match(warnings[0], /不是同一个代码仓库/)
  await assert.rejects(ask(bob, 'takeover', { sharedId: shared.sharedId, cwd: path.join(bob.home, 'nowhere') }), /没有文件夹/)

  // ann went on from a commit that she has not pushed.
  const git = async (who, ...args) => (await run('git', ['-C', who.cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { env: who.env })).stdout.trim()
  await git(ann, 'commit', '--quiet', '--allow-empty', '-m', 'second')
  const { id } = await sessionOf([ann.cwd, '在没推送的提交上'])
  const { sharedId } = await ask(ann, 'share', { sessionId: id, access: TEAM })
  const takeOver = async () => {
    const { sessionId, warnings } = await ask(bob, 'takeover', { sharedId, cwd: bob.cwd })
    const { note } = await copyOf(bob, sessionId)
    await removeCopy(bob, sessionId)
    return { warnings, note: note.split('\n').slice(1) }
  }
  const [lacking, elsewhere] = [`这里还没有原来的提交 ${(await git(ann, 'rev-parse', 'HEAD')).slice(0, 8)}，先拉一下代码`, '原来在分支 main，这里是 fix']
  assert.deepEqual(await takeOver(), { warnings: [lacking], note: [`注意：${lacking}`] })
  await git(bob, 'switch', '--quiet', '-c', 'fix')
  assert.deepEqual(await takeOver(), { warnings: [lacking, elsewhere], note: [`注意：${lacking}`, `注意：${elsewhere}`] }, 'everything that differs, for the one who goes on and for the agent')
  await git(bob, 'fetch', '--quiet', ann.cwd, 'main')
  assert.deepEqual(await takeOver(), { warnings: [elsewhere], note: [`注意：${elsewhere}`] })
  await git(bob, 'switch', '--quiet', 'main')
  await ann.link.call('DELETE', `/api/sessions/${sharedId}`)
})

test('a session is left as a file for an agent of any kind: outside the repository, for its new owner alone, and one that is a week old goes', async () => {
  /** When its owner reads that somebody copied it last: there is one entry for each person. */
  const lastCopied = async () => Math.max(0, ...(await ann.link.call('GET', `/api/sessions/${shared.sharedId}`)).visits.filter(({ kind }) => kind === 'takeover').map(({ at }) => at))
  const leave = (who, how = {}) => ask(who, 'takeover', { sharedId: shared.sharedId, cwd: '?record', record: { folder: who.cwd, gets: 'latest', project: 'web', agent: 'Claude', isMine: false, ...how } })
  const [before, copies] = [await lastCopied(), await readdir(folderOf(bob))]
  const { file, prompt, warnings } = await leave(bob)
  const folder = path.join(bob.home, '.orca-team-sessions', 'hand-offs')
  assert.equal(path.dirname(file), folder)
  assert.deepEqual(await Promise.all([file, folder].map(async (one) => ((await stat(one)).mode & 0o777).toString(8))), ['600', '700'])
  assert.deepEqual([warnings, await readdir(folderOf(bob)), (await run('git', ['-C', bob.cwd, 'status', '--porcelain'], { env: bob.env })).stdout], [[], copies, ''], 'nothing in the repository, and no copy for Claude')
  const record = await readFile(file, 'utf8')
  assert.match(record, /^# 登录接口报 500，帮我看看，key 是 \[REDACTED.*\n\n- 会话的主人：ann\n- AI 工具：Claude\n- 项目：git\.example\.com\/team\/web\n- 分支：main\n- 提交：[0-9a-f]{40}\n/)
  assert.ok(record.includes(`\n> file_path: ${path.join(bob.cwd, 'src', 'login.ts')}\n`) && !record.includes(ann.home), 'with the folders of the computer it is on')
  assert.ok(prompt.includes(`\n\`\`\`text\n${file}\n\`\`\`\nIt has ${record.split('\n').length - 1} lines, the newest at the end.`) && prompt.includes('\nOwner: ann\n'), prompt)
  assert.ok(await lastCopied() > before, 'its owner sees it as any other')

  const [old, recent] = ['old', 'recent'].map((name) => path.join(folder, `${name}.md`))
  for (const [one, days] of [[old, 8], [recent, 6]]) {
    await writeFile(one, 'x')
    await utimes(one, new Date(), new Date(Date.now() - days * 86_400_000))
  }
  const own = await leave(ann, { isMine: true, isSameFolder: true, gets: 'full' })
  assert.match(own.prompt, /\nIt was my own session:\n[^]*\nIt ran in this very workspace, so its files are here as they were left\.\n[^]*\nRead the complete saved chat record from this path before continuing:\n/)
  await assert.rejects(leave(bob, { folder: path.join(bob.home, 'nowhere') }), /没有文件夹/)
  await connect(bob) // which starts its program anew
  await until(async () => !(await readdir(folder)).includes('old.md'))
  assert.deepEqual((await readdir(folder)).sort(), ['recent.md', path.basename(file)])
})

test('sharing goes on after the owner’s computer restarts, and ends when the owner says so', async () => {
  await program(ann, '--stop')
  await until(async () => (await ann.link.call('GET', '/api/hosts')).every(({ online }) => !online))
  await write(says('重启期间说的话'))
  again = spawn(process.execPath, [path.join(ann.home, '.orca-team-sessions', 'host', 'main.mjs'), '--background'], { env: ann.env, stdio: 'ignore' })
  await until(async () => (await texts(bob, shared.sharedId)).at(-1) === '重启期间说的话')
  assert.equal((await ann.link.call('GET', '/api/hosts')).length, 1, 'it is still the same computer')
  await ann.link.call('DELETE', `/api/sessions/${shared.sharedId}`)
  assert.deepEqual(await bob.link.call('GET', '/api/sessions'), [])
  await until(async () => (await ask(ann, 'sessions.list'))[0].sharedId === null)
  await assert.rejects(ask(ann, 'say', { sessionId: SOURCE }), { code: 'bad_input' }, 'only teammates’ messages come this way: the server does not pass this on to her computer')
})

test('sessions in the team’s repositories are collected by themselves; others and what programs ran are not', async () => {
  const session = async (folder, words, extra = {}) => {
    const id = crypto.randomUUID()
    const record = { parentUuid: null, isSidechain: false, type: 'user', message: { role: 'user', content: words }, uuid: crypto.randomUUID(), timestamp: new Date().toISOString(), cwd: folder, sessionId: id, version: '1', ...extra }
    const at = path.join(ann.home, '.claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'))
    await mkdir(at, { recursive: true })
    const file = path.join(at, `${id}.jsonl`)
    await writeFile(file, `${JSON.stringify(record)}\n`)
    return { id, file, record }
  }
  const work = await session(ann.cwd, '公司项目里的会话')
  for (const entrypoint of ['sdk-cli', 'sdk-ts']) await session(ann.cwd, `程序自己跑的 ${entrypoint}`, { entrypoint })
  await session(ann.home, '私人的事')
  const titles = async () => (await ann.link.call('GET', '/api/sessions')).map(({ title }) => title)
  const own = (await ask(ann, 'sessions.list')).map(({ title }) => title)
  assert.deepEqual([own.includes('私人的事'), own.filter((title) => title.startsWith('程序自己跑的'))], [true, []])
  await sleep(1_500)
  assert.deepEqual(await titles(), [], 'nothing is collected before the team decides to')

  await ann.link.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })
  await until(async () => (await titles()).includes('公司项目里的会话'))
  await sleep(1_500)
  assert.deepEqual(await titles(), ['公司项目里的会话'], 'the one its owner stopped sharing stays away, too')
  assert.deepEqual((await bob.link.call('GET', '/api/sessions')).filter(({ mine }) => !mine), [], 'and nobody else sees them')

  const [{ id }] = await ann.link.call('GET', '/api/sessions')
  await ann.link.call('DELETE', `/api/sessions/${id}`)
  await appendFile(work.file, `${JSON.stringify({ ...work.record, uuid: crypto.randomUUID(), parentUuid: work.record.uuid, message: { role: 'user', content: '接着用' } })}\n`)
  await sleep(6_500)
  assert.deepEqual(await titles(), [], 'removed is removed, even when it is used again')
})

test('what was last used over thirty days ago is collected once it is used again, and nothing more of a repository that the team has stopped collecting', async () => {
  const collect = (repositories) => ann.link.call('PUT', '/api/rules', { repositories, visibility: 'private', keepDays: 0 })
  const stored = async () => new Map((await ann.link.call('GET', '/api/sessions')).map(({ title, id }) => [title, id]))
  const daysAgo = (days) => new Date(Date.now() - days * 86_400_000)
  await collect([])
  const [old, recent] = [await sessionOf([ann.cwd, '三十一天前用过']), await sessionOf([ann.cwd, '二十九天前用过'])]
  await utimes(old.file, daysAgo(31), daysAgo(31))
  await utimes(recent.file, daysAgo(29), daysAgo(29))
  const claude = await startClaude({ root: await mkdtemp(path.join(root, 'claude-')), home: ann.home, sessionId: recent.id, env: { ORCA_TERMINAL_HANDLE: 'term-5' } })
  processes.push(claude)
  await claude.become('busy')
  await collect(['git.example.com/team'])
  await until(async () => (await stored()).has('二十九天前用过'))
  const recentId = (await stored()).get('二十九天前用过')
  await until(async () => (await ann.link.call('GET', `/api/sessions/${recentId}`)).state === 'working')
  await sleep(6_500)
  assert.equal((await stored()).has('三十一天前用过'), false)
  await old.say(ann.cwd, '今天又用了')
  await until(async () => (await stored()).has('三十一天前用过'), 9_000)

  const { sharedId } = await ask(ann, 'share', { sessionId: old.id, access: TEAM })
  await collect([])
  // Once the computer has asked the server about it again; what it was just sending when the rule changed still got there.
  const noted = async () => JSON.parse(await readFile(path.join(ann.home, '.orca-team-sessions', 'host.json'), 'utf8')).known
  await until(async () => !(await noted())[recent.id], 9_000)
  await recent.say(ann.cwd, '这句不再收')
  await old.say(ann.cwd, '共享的照常更新')
  await until(async () => (await texts(bob, sharedId)).at(-1) === '共享的照常更新', 9_000)
  await sleep(2_000) // the other one was looked at in the same go, or is in the next
  assert.deepEqual(await texts(ann, recentId), ['二十九天前用过'], 'what is there stays, and nothing is added')
  claude.end()
  await ann.link.call('DELETE', `/api/sessions/${sharedId}`)
})

test('goes on with what was shared after a computer was disconnected and connected again, or was away', async () => {
  const id = crypto.randomUUID()
  const say = (words, parentUuid = null) => `${JSON.stringify({ parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content: words }, uuid: words, timestamp: new Date().toISOString(), cwd: ann.home, sessionId: id, version: '1' })}\n`
  const file = path.join(folderOf(ann), `${id}.jsonl`)
  await writeFile(file, say('一'))
  const { sharedId } = await ask(ann, 'share', { sessionId: id, access: { visibility: 'team', role: 'view' } })
  const isListed = async (hostId) => (await ann.link.call('GET', '/api/hosts')).some((host) => host.id === hostId && host.online)

  const before = ann.hostId
  await ann.link.call('DELETE', `/api/hosts/${before}`)
  await until(async () => !(await isListed(before)))
  await connect(ann)
  assert.notEqual(ann.hostId, before)
  await appendFile(file, say('二', '一'))
  await until(async () => (await texts(bob, sharedId)).includes('二'))

  await program(ann, '--stop')
  await until(async () => !(await isListed(ann.hostId)))
  await ann.link.call('DELETE', `/api/sessions/${sharedId}`)
  again = spawn(process.execPath, [path.join(ann.home, '.orca-team-sessions', 'host', 'main.mjs'), '--background'], { env: ann.env, stdio: 'ignore' })
  await until(() => isListed(ann.hostId))
  await until(async () => (await ask(ann, 'sessions.list')).find((session) => session.id === id).sharedId === null)
  await ask(ann, 'share', { sessionId: id, access: { visibility: 'team', role: 'view' } })
  assert.equal((await bob.link.call('GET', '/api/sessions')).filter(({ mine }) => !mine).length, 1, 'it can be shared once more')
})

test('a chat that is rewound stays the same shared session, though it goes on in a new file', async () => {
  const [before, after] = [crypto.randomUUID(), crypto.randomUUID()]
  const record = (sessionId, uuid, parentUuid, extra = {}) => `${JSON.stringify({ parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content: uuid }, uuid, timestamp: new Date().toISOString(), cwd: ann.home, sessionId, version: '1', ...extra })}\n`
  const file = (id) => path.join(folderOf(ann), `${id}.jsonl`)
  await writeFile(file(before), record(before, '甲', null) + record(before, '乙', '甲'))
  const chat = await startClaude({ root, home: ann.home, sessionId: before, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  processes.push(chat)
  await chat.become('idle')
  const { sharedId } = await ask(ann, 'share', { sessionId: before, access: { visibility: 'team', role: 'view' } })
  await sleep(1_200)
  await writeFile(file(after), record(after, '甲二', null, { forkedFrom: { sessionId: before, messageUuid: '甲' } }) + record(after, '丙', '甲二'))
  await chat.become('idle', undefined, after)
  await until(async () => (await texts(bob, sharedId)).join() === '甲二,丙', 9_000)
  // The computer notes it once the server has everything, a moment after the text is there.
  const sharedIds = async () => {
    const listed = await ask(ann, 'sessions.list')
    return [before, after].map((id) => listed.find((session) => session.id === id).sharedId)
  }
  await until(async () => (await sharedIds())[1] === sharedId)
  assert.equal((await sharedIds())[0], null)
  chat.end()
})

test('a computer whose notes are broken can be connected again', async () => {
  const notes = path.join(ann.home, '.orca-team-sessions', 'host.json')
  const pid = await readFile(path.join(ann.home, '.orca-team-sessions', 'host.pid'), 'utf8')
  await program(ann, '--stop')
  // It may save its notes once more after the server has lost it.
  await until(() => run('ps', ['-p', pid]).then(() => false, () => true))
  await writeFile(notes, '')
  await connect(ann)
  assert.equal(await readFile(`${notes}.broken`, 'utf8'), '')
  await until(async () => (await ask(ann, 'sessions.list')).some(({ sharedId }) => sharedId)) // the server tells it again
})

/** Starts ann's host program once more, as after a restart of her computer; what `change` does happens while it is away. */
async function restartAnn(change) {
  const isOnline = async () => (await ann.link.call('GET', '/api/hosts')).some(({ online }) => online)
  await program(ann, '--stop')
  await until(async () => !(await isOnline()))
  await change()
  again = spawn(process.execPath, [path.join(ann.home, '.orca-team-sessions', 'host', 'main.mjs'), '--background'], { env: ann.env, stdio: 'ignore' })
  await until(isOnline)
}

const sessionOf = (...said) => sessionBy(ann, ...said)

/** Writes a session of this person's with one thing said in each folder: `[folder, words]`. `say` adds to it; `more` is what else is particular about that record. */
async function sessionBy(who, ...said) {
  const id = crypto.randomUUID()
  const at = path.join(who.home, '.claude', 'projects', said[0][0].replace(/[^a-zA-Z0-9]/g, '-'))
  await mkdir(at, { recursive: true })
  const file = path.join(at, `${id}.jsonl`)
  let parentUuid = null
  const say = async (cwd, words, more = {}) => {
    const uuid = crypto.randomUUID()
    await appendFile(file, `${JSON.stringify({ parentUuid, isSidechain: false, type: 'user', message: { role: 'user', content: words }, uuid, timestamp: new Date().toISOString(), cwd, sessionId: id, version: '1', ...more })}\n`)
    parentUuid = uuid
  }
  for (const one of said) await say(...one)
  return { id, file, say }
}

test('a session is collected although its workspace is gone, if this computer ever saw which repository that was', async () => {
  const collect = (repositories) => ann.link.call('PUT', '/api/rules', { repositories, visibility: 'private', keepDays: 0 })
  await collect([])
  const [seen, unseen] = ['seen', 'unseen'].map((name) => path.join(ann.home, 'workspaces', 'web', name))
  const own = path.join(ann.home, 'code', 'own-names')
  for (const one of [seen, unseen]) await run('git', ['-C', ann.cwd, 'worktree', 'add', '--quiet', '-b', path.basename(one), one], { env: ann.env })
  await run('git', ['init', '--quiet', own], { env: ann.env })
  await run('git', ['-C', own, 'remote', 'add', 'upstream', 'https://git.example.com/team/api.git'], { env: ann.env })
  await sessionOf([seen, '工作区删掉之前看到过'])
  await sleep(6_500) // it looks around every five seconds
  await restartAnn(async () => {
    await sessionOf([unseen, '从没见过它的工作区'])
    await sessionOf([own, '地址叫 upstream'])
    for (const one of [seen, unseen]) await rm(one, { recursive: true })
  })
  const listed = new Map((await ask(ann, 'sessions.list')).map(({ title, project }) => [title, project]))
  assert.deepEqual([listed.get('工作区删掉之前看到过'), listed.get('从没见过它的工作区'), listed.get('地址叫 upstream')], ['web', 'unseen', 'api'])
  await collect(['git.example.com/team'])
  const stored = async () => new Map((await ann.link.call('GET', '/api/sessions')).map(({ title, project, remote }) => [title, `${project} ${remote}`]))
  await until(async () => (await stored()).has('工作区删掉之前看到过') && (await stored()).has('地址叫 upstream'))
  await sleep(6_500)
  const now = await stored()
  assert.deepEqual([now.get('工作区删掉之前看到过'), now.get('地址叫 upstream')], ['web git.example.com/team/web', 'api git.example.com/team/api'])
  assert.equal(now.has('从没见过它的工作区'), false, 'nobody guesses: it may be private')

  const { id: sharedId } = (await ann.link.call('GET', '/api/sessions')).find(({ title }) => title === '工作区删掉之前看到过')
  assert.equal((await ann.link.call('GET', `/api/sessions/${sharedId}`)).envMissing, true, 'its owner is warned before sharing it: the passwords of that project cannot be told any more')
  assert.match((await ask(ann, 'takeover', { sharedId, cwd: own })).warnings[0], /不是同一个代码仓库/)
  await run('git', ['-C', own, 'remote', 'set-url', 'upstream', 'https://git.example.com/team/web.git'], { env: ann.env })
  assert.deepEqual((await ask(ann, 'takeover', { sharedId, cwd: own })).warnings.filter((warning) => /仓库/.test(warning)), [])
})

/** A project of ann's outside Git, with a password that only its `.env` tells to be one. */
async function project(name, password) {
  const at = path.join(ann.home, 'code', name)
  await mkdir(at, { recursive: true })
  await writeFile(path.join(at, '.env'), `DB_PASSWORD=${password}\n`)
  return at
}
const TEAM = { visibility: 'team', role: 'view', grants: [] }
/** Everything bob can see of a session, and what ann's own list shows of it. */
async function visible(id, sessionId) {
  const [about, items] = await Promise.all(['', '/items'].map((what) => bob.link.call('GET', `/api/sessions/${id}${what}`)))
  return JSON.stringify([about, items, (await ask(ann, 'sessions.list')).find((one) => one.id === sessionId)])
}

test('a session that goes to other projects gives away the passwords of none of them, at any time', async () => {
  const [shop, pay, stock] = [await project('shop', 'shop-violet-17'), await project('pay', 'pay-indigo-23'), await project('stock', 'stock-amber-31')]
  const { id, file, say } = await sessionOf([shop, '连 pay 用 pay-indigo-23，这里用 shop-violet-17'], [pay, '到了，pay-indigo-23 能用'])
  const listed = JSON.stringify((await ask(ann, 'sessions.list')).find((one) => one.id === id))
  assert.equal(/violet|indigo/.test(listed), false, listed)
  assert.match(listed, /REDACTED:env:DB_PASSWORD/)
  const { sharedId } = await ask(ann, 'share', { sessionId: id, access: TEAM })
  assert.equal(/violet|indigo/.test(await visible(sharedId, id)), false)

  await say(pay, '接着用 pay-indigo-23')
  await say(pay, '下一个是 stock-amber-31，新密码定为 pay-cyan-47')
  await until(async () => (await texts(bob, sharedId)).at(-1).includes('新密码'))
  await writeFile(path.join(pay, '.env'), 'DB_PASSWORD=pay-cyan-47\n')
  await say(stock, '到 stock 了')
  await appendFile(file, `${JSON.stringify({ type: 'custom-title', customTitle: '换成 pay-cyan-47 和 stock-amber-31' })}\n`)
  await until(async () => (await bob.link.call('GET', `/api/sessions/${sharedId}`)).title.startsWith('换成'))
  const all = await visible(sharedId, id)
  assert.equal(/violet|indigo|amber|cyan/.test(all), false, all)
  assert.equal((await texts(bob, sharedId)).length, 5)
})

test('the summary that a compaction writes into a shared session gives no password away, to those who read it or copy it', async () => {
  const shop = await project('shop', 'shop-violet-17')
  const hidden = '[REDACTED:env:DB_PASSWORD]'
  const { id, say } = await sessionOf([shop, '连库用 shop-violet-17'])
  const { sharedId } = await ask(ann, 'share', { sessionId: id, access: TEAM })
  await say(shop, '', { type: 'system', subtype: 'compact_boundary', parentUuid: null, message: undefined })
  await say(shop, '摘要：用户用 shop-violet-17 连上了库，还要改 shop-violet-17 的过期时间。', { isCompactSummary: true })
  await say(shop, '接着改，还是 shop-violet-17')
  await until(async () => (await texts(bob, sharedId)).at(-1).startsWith('接着改'))
  assert.equal((await visible(sharedId, id)).includes('violet'), false)
  const after = [`摘要：用户用 ${hidden} 连上了库，还要改 ${hidden} 的过期时间。`, `接着改，还是 ${hidden}`]
  assert.deepEqual((await bob.link.call('GET', `/api/sessions/${sharedId}/items`)).map(({ kind, blocks }) => `${kind} ${blocks[0].text}`), [`user 连库用 ${hidden}`, `summary ${after[0]}`, `user ${after[1]}`])
  const { sessionId } = await ask(bob, 'takeover', { sharedId, cwd: bob.cwd })
  const copy = await copyOf(bob, sessionId)
  assert.deepEqual([copy.said.map(({ text }) => text), copy.file.includes('violet')], [after, false], 'a copy goes on from the summary')
  await removeCopy(bob, sessionId)
})

test('what a list shows of a running session is clean, too: the command that runs, and the words around what a search found', async () => {
  const shop = await project('shop', 'shop-violet-17')
  const hidden = '[REDACTED:env:DB_PASSWORD]'
  const { id, say } = await sessionOf([shop, '把库迁过去，用 shop-violet-17 连，别写进日志'])
  const command = (word) => `./migrate.sh --db shop --secret-word ${word} --all`
  await say(shop, '', { type: 'assistant', message: { id: 'm1', type: 'message', role: 'assistant', model: 'claude', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: command('shop-violet-17') } }] } })
  const claude = await startClaude({ root: await mkdtemp(path.join(root, 'claude-')), home: ann.home, sessionId: id, env: { ORCA_TERMINAL_HANDLE: 'term-6' } })
  processes.push(claude)
  await claude.become('busy')
  const { sharedId } = await ask(ann, 'share', { sessionId: id, access: TEAM })
  const listed = async (search = '') => (await bob.link.call('GET', `/api/sessions?search=${encodeURIComponent(search)}`)).find((one) => one.id === sharedId)
  const { doing } = await until(async () => (await listed())?.state === 'working' && listed())
  assert.deepEqual([doing.name, doing.about], ['Bash', command(hidden)])
  assert.deepEqual([(await listed('迁过去')).excerpt, (await listed('migrate.sh')).excerpt], [`把库迁过去，用 ${hidden} 连，别写进日志`, `${command(hidden).slice(0, 52)}…`])
  assert.deepEqual([await listed('shop-violet-17'), await listed('violet'), (await visible(sharedId, id)).includes('violet')], [undefined, undefined, false])
  claude.end()
})

test('when the .env of a project is gone, nothing is shared before its owner has decided', async () => {
  const gone = await project('gone', 'gone-olive-53')
  const { id, say } = await sessionOf([gone, '用 gone-olive-53'])
  await rm(gone, { recursive: true })
  const wanted = { sessionId: id, access: TEAM }
  assert.equal((await ask(ann, 'share', { ...wanted, askFirst: true })).sharedId, null)
  assert.equal((await ann.link.call('GET', '/api/sessions')).some(({ sourceId }) => sourceId === id), false)
  const { sharedId } = await ask(ann, 'share', wanted) // the owner wants it, or has an older plugin
  const [mine, bobs] = await Promise.all([ann, bob].map((who) => who.link.call('GET', `/api/sessions/${sharedId}`)))
  assert.deepEqual([mine.envMissing, 'envMissing' in bobs], [true, false])

  const kept = await project('kept', 'kept-coral-59')
  const other = await sessionOf([kept, '用 kept-coral-59'])
  const { sharedId: otherId } = await ask(ann, 'share', { sessionId: other.id, access: TEAM, askFirst: true })
  await rm(kept, { recursive: true })
  await other.say(kept, '再说一次 kept-coral-59')
  await until(async () => (await texts(bob, otherId)).length === 2)
  assert.equal((await texts(bob, otherId)).join().includes('kept-coral-59'), false, 'it was read while it was there')
  assert.equal((await ann.link.call('GET', `/api/sessions/${otherId}`)).envMissing, false)
  await other.say(path.join(ann.home, 'code', 'nowhere'), '换了地方')
  await until(async () => (await ann.link.call('GET', `/api/sessions/${otherId}`)).envMissing)
  await say(ann.cwd, '回来了')
  await until(async () => (await texts(bob, sharedId)).at(-1) === '回来了')
})

test('an agent goes on from a record for whoever copied the session alone, though the team stores sessions there for everybody to see', async (t) => {
  const rules = (visibility, ...repositories) => ann.link.call('PUT', '/api/rules', { repositories, visibility, keepDays: 0 })
  t.after(() => rules('private'))
  await rules('team', 'git.example.com/team')
  const cat = new ServerLink({ server, token: (await new ServerLink({ server }).call('POST', '/api/join', { name: 'kim', code: (await ann.link.call('POST', '/api/invites')).code })).token })
  const leave = async (who, sharedId, gets, isMine) => (await ask(who, 'takeover', { sharedId, cwd: '?record', record: { folder: who.cwd, gets, project: 'web', agent: 'Claude', isMine } })).prompt
  /** The server's id for it, once all of it is there. */
  const stored = ({ link }, { id }, count = 1) => until(async () => (await link.call('GET', '/api/sessions?limit=200')).find((session) => session.sourceId === id && session.messages >= count)?.id, 15_000)

  // One that only bob may see, and one of ann's that nobody may.
  const forBob = await sessionOf([ann.cwd, '月底要换掉支付宝，先别说'])
  const { id: bobsId } = await bob.link.call('GET', '/api/me')
  const { sharedId } = await ask(ann, 'share', { sessionId: forBob.id, access: { visibility: 'people', role: 'view', grants: [{ userId: bobsId, role: 'view' }] } })
  const alone = await sessionOf([ann.cwd, '想好了再说的一件事'])
  const aloneId = await stored(ann, alone)
  await ann.link.call('PATCH', `/api/sessions/${aloneId}`, { visibility: 'private' })

  const [latest, full] = [await leave(bob, sharedId, 'latest', false), await leave(bob, sharedId, 'full', false)]
  assert.ok([latest, full].every((prompt) => prompt.includes('月底要换掉支付宝，先别说')))
  const begun = [await sessionBy(bob, [bob.cwd, latest], [bob.cwd, '好，接着改']), await sessionBy(bob, [bob.cwd, full])]
  const usual = await sessionBy(bob, [bob.cwd, '别的活'])
  const pasted = await sessionBy(bob, [bob.cwd, '在吗']) // and what it is to go on from, only later
  const split = await sessionBy(bob, [bob.cwd, latest, { forkedFrom: { sessionId: begun[0].id, messageUuid: 'x' } }])
  const mine = await sessionOf([ann.cwd, await leave(ann, aloneId, 'latest', true)])
  const others = [await stored(bob, usual), await stored(bob, pasted)]
  const seenBy = async (link, query = '') => (await link.call('GET', `/api/sessions?limit=200${query}`)).map(({ id }) => id)
  assert.equal((await seenBy(cat)).filter((id) => others.includes(id)).length, 2, 'what bob does otherwise, everybody sees')
  await pasted.say(bob.cwd, latest)
  const hidden = [...await Promise.all([...begun, split].map((one) => stored(bob, one))), await stored(bob, pasted, 2), await stored(ann, mine)]
  for (const [name, link] of [['kim', cat], ['ann', ann.link], ['bob', bob.link]]) {
    const notTheirs = hidden.filter((_, at) => name !== (at === hidden.length - 1 ? 'ann' : 'bob'))
    for (const id of notTheirs) for (const what of ['', '/items']) await assert.rejects(link.call('GET', `/api/sessions/${id}${what}`), { code: 'not_found' }, `${name} ${hidden.indexOf(id)}`)
    const [listed, found] = [await seenBy(link), (await Promise.all(['换掉支付宝', '想好了再说'].map((words) => seenBy(link, `&search=${encodeURIComponent(words)}`)))).flat()]
    assert.deepEqual(notTheirs.filter((id) => listed.includes(id) || found.includes(id)), [], name)
  }
  const forAdministrators = (await ann.link.call('GET', '/api/sessions?limit=200&everyones=1')).filter(({ id }) => hidden.slice(0, -1).includes(id))
  assert.deepEqual(forAdministrators.map(({ canOpen, preview, doing }) => [canOpen, preview, doing]), hidden.slice(0, -1).map(() => [false, undefined, undefined]))
  assert.equal(JSON.stringify(forAdministrators).includes('支付宝'), false)
})

test('what older programs left on the server is replaced once by what is cleaned now, unless that knows less', async (t) => {
  const [first, second, gone] = [await project('first', 'first-ruby-61'), await project('second', 'second-jade-67'), await project('third', 'third-onyx-71')]
  const moved = await sessionOf([first, '开始'], [second, '用 second-jade-67'])
  const left = await sessionOf([gone, '用 third-onyx-71'])
  const [{ sharedId }, { sharedId: leftId }] = [await ask(ann, 'share', { sessionId: moved.id, access: TEAM }), await ask(ann, 'share', { sessionId: left.id, access: TEAM })]
  await until(async () => (await ann.link.call('GET', `/api/sessions/${leftId}`)).state === 'closed')
  const notes = path.join(ann.home, '.orca-team-sessions', 'host.json')
  await restartAnn(async () => {
    const state = JSON.parse(await readFile(notes, 'utf8'))
    for (const known of Object.values(state.known)) delete known.cleaned // the notes of an older program
    await writeFile(notes, JSON.stringify(state))
    const items = store.currentItems(sharedId)
    items[1].blocks[0].text = '用 second-jade-67'
    store.replaceItems(sharedId, items, 0)
    store.setState(sharedId, { ...store.getSession(sharedId), title: '用 second-jade-67' })
    await rm(gone, { recursive: true })
  })
  assert.match(await visible(sharedId, moved.id), /second-jade-67/)
  const { updatedAt } = await bob.link.call('GET', `/api/sessions/${sharedId}`)
  await until(async () => !(await visible(sharedId, moved.id)).includes('second-jade-67'))
  assert.equal((await bob.link.call('GET', `/api/sessions/${sharedId}`)).updatedAt, updatedAt, 'nobody used it')
  assert.deepEqual(await bob.link.call('GET', `/api/sessions?search=${encodeURIComponent('second-jade-67')}`), [])
  await sleep(6_500)
  assert.equal(JSON.stringify(await texts(bob, leftId)).includes('third-onyx-71'), false, 'its .env cannot be read any more')

  // Not by the places of what was said: those stay the same when the same conversation is brought once more.
  const brought = t.mock.method(store, 'replaceItems')
  await restartAnn(async () => {})
  await sleep(6_500)
  assert.equal(brought.mock.calls.filter(({ arguments: [id] }) => id === sharedId).length, 0, 'once is enough: it is not brought as a whole again')
})
