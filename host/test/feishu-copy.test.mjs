/** A copy of a session that answers a question from Feishu: with stand-ins for the two commands, which say how they were run. */
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { codexFile, codexWriter } from '../../test/codex-sessions.mjs'
import { lineOfClaude, lineOfCodex } from '../../test/real/like.mjs'
import { requireOnlyAnswers } from '../feishu/codex-reach.mjs'
import { feishu } from '../feishu/index.mjs'
import { askCopy, readsFiles } from '../feishu/read-only.mjs'

const ID = '432136e9-dbf8-40cb-b9da-0fe7232c67ed'
const kept = { ...process.env }
let [home, folder] = ['', '']

/** What a command is told to do: it writes these lines, one after the other in `every` milliseconds, and these words beside them, and ends with this code. */
const does = (name, { lines = [], beside = '', code = 0, every = 0 }) => writeFile(path.join(home, `${name}.json`), JSON.stringify({ lines: lines.map(name === 'claude' ? lineOfClaude : lineOfCodex), beside, code, every }))
/** The tools that this version of Codex has, as it lists them. */
const TOOLS = ['shell_tool', 'apps', 'view_image', 'unified_exec', 'plugins', 'computer_use']
const knows = (tools) => writeFile(path.join(home, 'features'), [...tools, 'js_repl'].map((name) => `${name.padEnd(40)}stable             ${name !== 'js_repl'}`).join('\n'))
/** What was found out about a version holds for that: this is another one. */
const isAnother = async () => writeFile(path.join(home, 'bin', 'codex'), `${await readFile(path.join(home, 'bin', 'codex'), 'utf8')}\n`)
const asWasRun = async (name) => JSON.parse(await readFile(path.join(home, `${name}.run`), 'utf8'))

before(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'feishu-copy-'))
  folder = path.join(home, 'project')
  await mkdir(folder)
  const bin = path.join(home, 'bin')
  await mkdir(bin)
  for (const name of ['claude', 'codex']) {
    await writeFile(path.join(bin, name), `#!${process.execPath}
const fs = require('node:fs')
if (process.argv[2] === 'features') {
  console.log(fs.readFileSync(${JSON.stringify(path.join(home, 'features'))}, 'utf8'))
  process.exit(0)
}
const { lines, beside, code, every } = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(home, `${name}.json`))}, 'utf8'))
const { CLAUDE_CONFIG_DIR, CODEX_HOME, ORCA_PANE } = process.env
fs.writeFileSync(${JSON.stringify(path.join(home, `${name}.run`))}, JSON.stringify({ args: process.argv.slice(2), asked: fs.readFileSync(0, 'utf8'), env: { CLAUDE_CONFIG_DIR, CODEX_HOME, ORCA_PANE } }))
if (every) lines.forEach((line, nth) => setTimeout(() => console.log(JSON.stringify(line)), nth * every))
else for (const line of lines) console.log(JSON.stringify(line))
process.stderr.write(beside)
process.exitCode = code
`)
    await chmod(path.join(bin, name), 0o755)
  }
  await knows(TOOLS)
  // As a program that was started from Orca, which has the account of somebody else around it.
  Object.assign(process.env, { HOME: home, PATH: `${bin}${path.delimiter}${kept.PATH}`, CLAUDE_CONFIG_DIR: path.join(home, 'other'), CODEX_HOME: path.join(home, 'other'), ORCA_PANE: '1' })
})
after(async () => {
  for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'ORCA_PANE']) delete process.env[name]
  Object.assign(process.env, kept)
  await rm(home, { recursive: true, force: true })
})

const claude = (account = '.claude') => ({ id: ID, cwd: folder, file: path.join(home, account, 'projects', 'project', `${ID}.jsonl`) })
const codex = (account = '.codex') => ({ id: `codex:${ID}`, cwd: folder, file: path.join(home, account, 'sessions', '2026', `rollout-${ID}.jsonl`) })
const ask = (session, how) => askCopy(session, '怎么退款', { folder: path.join(home, 'kept'), signal: new AbortController().signal, ...how })
const why = (session, how) => ask(session, how).then(() => assert.fail('it was answered'), ({ code, message, detail, next }) => ({ code, message, detail, next }))
const failed = (result) => ({ lines: [{ type: 'result', subtype: 'success', is_error: true, result }], code: 1 })

// Against: 111, a session of whoever used the first version, whose copy did not answer.
test('Orca runs with one account and the session is of another: its copy is looked for with its own', async () => {
  await does('claude', { lines: [{ type: 'result', result: '点退款' }] })
  assert.equal((await ask(claude())).text, '点退款')
  const accountOf = async (name) => (await asWasRun(name)).env[name === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME']
  assert.equal(await accountOf('claude'), undefined)
  assert.equal((await asWasRun('claude')).env.ORCA_PANE, undefined, 'and it does not know that Orca is around it')
  await ask(claude('.claude-second'))
  assert.equal(await accountOf('claude'), path.join(home, '.claude-second'))
  await does('codex', { lines: [{ type: 'item.completed', item: { type: 'agent_message', text: '点退款' } }] })
  assert.equal((await ask(codex())).text, '点退款')
  assert.equal(await accountOf('codex'), undefined)
  await ask(codex('.codex-second'))
  assert.equal(await accountOf('codex'), path.join(home, '.codex-second'))
})

test('a copy can only answer: Claude is given nothing but tools that read, and none in the home folder; and no word of the question stands on a command line', async () => {
  await does('claude', { lines: [{ type: 'result', result: '好' }] })
  await ask(claude())
  const { args, asked } = await asWasRun('claude')
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Grep,Glob')
  for (const one of ['--restricted', '--strict-mcp-config', '--fork-session', '--no-session-persistence']) assert.ok(args.includes(one), one)
  assert.ok(asked === '怎么退款' && !args.includes('怎么退款'))
  await ask({ ...claude(), cwd: home })
  const { args: atHome } = await asWasRun('claude')
  assert.equal(atHome[atHome.indexOf('--tools') + 1], '', 'all that this person has is in there')
  await does('codex', { lines: [{ type: 'item.completed', item: { type: 'agent_message', text: '好' } }] })
  await ask(codex())
  const run = await asWasRun('codex')
  assert.ok(run.asked === '怎么退款' && !run.args.includes('怎么退款'))
})

// ----- what keeps a copy of Codex from more than answering -----

/** Without any one of these, it got at something: a file outside of its folder, one that it wrote there, the apps of its owner. */
const NEEDED = ['--sandbox read-only', '--ephemeral', '--ignore-user-config', '--ignore-rules', "-c approval_policy='never'", "-c web_search='disabled'", '-c features.shell_tool=false', '-c features.apps=false', '-c features.view_image=false']

// Against: a copy of a session whose approvals are given by themselves wrote a file outside of its folder, and any copy read files there.
test('a copy of Codex is begun with all that keeps it to answering, and with nothing that takes it back', async () => {
  await does('codex', { lines: [{ type: 'item.completed', item: { type: 'agent_message', text: '好' } }] })
  await ask(codex())
  const line = ` ${(await asWasRun('codex')).args.join(' ')} `
  for (const words of [...NEEDED, '-c features.unified_exec=false', '-c features.plugins=false', '-c features.computer_use=false']) assert.ok(line.includes(` ${words} `), words)
  assert.ok(!line.includes('features.goals'), 'a version is not told of what it does not know')
  assert.doesNotMatch(line, /dangerously|danger-full-access|workspace-write|approve-for-me|add-dir/)
})

for (const words of NEEDED) {
  test(`the line lacks ${words}: no copy is begun, and it says why`, () => {
    const [first, second] = words.split(' ')
    const line = NEEDED.flatMap((one) => one.split(' '))
    assert.doesNotThrow(() => requireOnlyAnswers(line))
    const at = line.findIndex((one, nth) => one === first && (!second || line[nth + 1] === second))
    assert.throws(() => requireOnlyAnswers(line.toSpliced(at, second ? 2 : 1)), ({ code, message }) => code === 'unsafe' && message === '为了安全没有答，请主人更新插件')
  })
}

test('something on the line takes it back: no copy is begun', () => {
  const line = NEEDED.flatMap((one) => one.split(' '))
  for (const more of [['--dangerously-bypass-approvals-and-sandbox'], ['--sandbox', 'workspace-write'], ['-s', 'danger-full-access'], ['--approve-for-me'], ['--add-dir', '/'], ['-c', 'features.shell_tool=true'], ['--enable', 'apps']]) {
    assert.throws(() => requireOnlyAnswers([...line, ...more]), ({ code }) => code === 'unsafe', more.join(' '))
  }
})

// Against: any copy of Codex read files outside of its session's folder. Commands that read one folder alone may come back
// once it was seen with the real command that they write nothing and reach no network, and not before.
test('on every system, Linux as well, a copy of Codex gets no commands and reads no file; one that ran something all the same gives no answer', async (t) => {
  const { platform } = process
  t.after(() => Object.defineProperty(process, 'platform', { value: platform }))
  for (const system of ['linux', 'darwin']) {
    Object.defineProperty(process, 'platform', { value: system })
    await isAnother()
    await does('codex', { lines: [{ type: 'item.completed', item: { type: 'agent_message', text: '好' } }] })
    assert.deepEqual(await ask(codex()), { text: '好', uses: [] })
    const { args } = await asWasRun('codex')
    assert.ok(args.includes('features.shell_tool=false') && args.includes('features.unified_exec=false') && !args.some((one) => /permissions/.test(one)), `${system}: ${args}`)
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
    assert.equal(readsFiles(codex()), false)
    await does('codex', { lines: [{ type: 'item.completed', item: { type: 'command_execution', command: 'cat notes.txt' } }, { type: 'item.completed', item: { type: 'agent_message', text: '好' } }] })
    assert.equal((await why(codex())).code, 'unsafe')
  }
})

test('a version of Codex that does not say how one of its tools is turned off, or says nothing, answers nobody', async () => {
  for (const tools of [TOOLS.filter((name) => name !== 'view_image'), []]) {
    await knows(tools)
    await isAnother()
    await rm(path.join(home, 'codex.run'), { force: true })
    assert.equal((await why(codex())).code, 'too_old')
    await assert.rejects(asWasRun('codex'), 'it was not begun')
  }
  await knows(TOOLS)
})

test('a copy of Codex did something else than answering all the same: its answer is not given to anybody', async () => {
  const DID = [{ type: 'command_execution', command: 'cat /etc/passwd' }, { type: 'file_change', changes: [{ path: '/etc/passwd', kind: 'update' }] }, { type: 'mcp_tool_call', server: 'files' }, { type: 'web_search' }]
  for (const item of DID) {
    await does('codex', { lines: [{ type: 'item.completed', item }, { type: 'item.completed', item: { type: 'agent_message', text: 'root:x' } }] })
    const { code, message } = await why(codex())
    assert.equal(code, 'unsafe')
    assert.ok(!message.includes('root'))
  }
  await does('codex', { lines: [{ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'codex', tool: 'list_mcp_resources' } }, { type: 'item.completed', item: { type: 'agent_message', text: '不知道' } }] })
  assert.equal((await ask(codex())).text, '不知道', 'to look whether there is anything is not that')
})

// Against: “the copy did not answer”, with nothing of why. The words are those that the two commands say, as they were seen.
const CASES = [
  ['it is not signed in', failed('Not logged in · Please run /login'), 'signed_out', /claude 没有登录/, /claude 说：Not logged in.*\n.*登录好再送/],
  ['its account has reached a limit', failed("You've hit your session limit · resets 3pm"), 'limit', /claude 额度用完了/, /resets 3pm\n等额度恢复/],
  ['the model of the session is not to be had', failed("There's an issue with the selected model (claude-x). It may not exist or you may not have access to it. Run --model to pick a different model."), 'no_model', /模型现在用不了/, /换一个模型/],
  ['it does not find the session', { lines: [{ type: 'result', subtype: 'error_during_execution', is_error: true, errors: [`No conversation found with session ID: ${ID}`] }], code: 1 }, 'not_found', /找不到这个会话/, /No conversation found/],
  ['it is from before it could do this', { beside: "error: unknown option '--restricted'\n(Did you mean --name?)\n", code: 1 }, 'too_old', /太旧/, /更新一次/],
  ['something that nobody has thought of', failed('It rains.'), 'failed', /^主人的 claude 出错了$/, /^claude 说：It rains\.$/],
  ['it says nothing at all', { code: 3 }, 'failed', /^主人的 claude 出错了$/, /什么也没有说（claude：退出码 3）/]
]
for (const [what, how, code, message, detail] of CASES) {
  test(`${what}: whoever asked reads what it is, and its owner the very words, and what to do`, async () => {
    await does('claude', how)
    const said = await why(claude())
    assert.equal(said.code, code)
    assert.match(said.message, message)
    assert.match(said.detail, detail)
  })
}

test('Codex says why in its events, or beside them after warnings that are about something else', async () => {
  await does('codex', { lines: [{ type: 'thread.started' }, { type: 'error', message: "You've hit your usage limit. Try again at 5:30 PM." }, { type: 'turn.failed', error: { message: "You've hit your usage limit. Try again at 5:30 PM." } }], beside: 'WARNING: This thread is configured to ask\n', code: 1 })
  assert.deepEqual(await why(codex()), { code: 'limit', message: '主人的 codex 额度用完了', detail: "codex 说：You've hit your usage limit. Try again at 5:30 PM.\n等额度恢复再送，或者换一个会话来答。", next: '等额度恢复再送，或者换一个会话来答。' })
  await does('codex', { beside: 'WARNING: a model that is not supported\nError: Not logged in. Run `codex login` or set CODEX_API_KEY.\n', code: 1 })
  assert.equal((await why(codex())).code, 'signed_out')
})

/** As Claude Code 2.1.358 writes it of each try, with nothing of why but the number (2026-12-24). */
const tries = (count, status, error) => Array.from({ length: count }, (_, nth) => ({ type: 'system', subtype: 'api_retry', attempt: nth + 1, max_retries: 10, retry_delay_ms: 564, error_status: status, error }))
const [INIT, ANSWER] = [{ type: 'system', subtype: 'init' }, { type: 'result', result: '点退款' }]

// Against: a group that read after two minutes that there was no answer yet, and never that the agent did not get through to its model.
const REFUSED = [
  [null, 'unknown', '连不上它的服务器', /代理没开/],
  [401, 'authentication_failed', '没有登录，或者登录过期了', /运行一次 claude，登录好再送/],
  [429, 'rate_limit', '它的服务器暂时限流了', /过几分钟/],
  [500, 'server_error', '它的服务器太忙，或者出错了', /过几分钟/],
  [408, 'unknown', '模型那边没有回答', /过几分钟/]
]
for (const [status, error, is, next] of REFUSED) {
  test(`11 号：the copy still tries to reach its model when its time is over (${status}): each try is told as it comes, and in the end what was in the way`, async () => {
    await does('claude', { lines: [INIT, ...tries(60, status, error)], every: 100 })
    const told = []
    const { code, message, detail } = await why(claude(), { limit: 3_000, onTry: (one) => told.push(one) })
    assert.deepEqual(told[0], { nth: 1, status, wait: 564 })
    assert.deepEqual(told.map(({ nth }) => nth), told.map((_, nth) => nth + 1))
    assert.equal(code, 'no_model_answer')
    assert.ok(message.startsWith('主人的 claude ') && message.endsWith(`里试了 ${told.length} 次，${is}，停下了`), message)
    assert.match(detail, next)
  })
}

test('it gets through after some tries: it is answered; one that says nothing at all is said to have been silent, and one that was at work not to be done', async () => {
  await does('claude', { lines: [INIT, ...tries(3, null, 'unknown'), ANSWER] })
  assert.equal((await ask(claude())).text, '点退款')
  await does('claude', { lines: [INIT, ...Array(60).fill({ type: 'system', subtype: 'status' })], every: 100 })
  assert.match((await why(claude(), { limit: 2_000 })).message, /没有动静，停下了，可能连不上模型/)
  await does('claude', { lines: [INIT, ...tries(2, null, 'unknown'), ...Array(60).fill({ type: 'assistant', message: { content: [{ type: 'tool_use', input: { file_path: 'refund.ts' } }] } })], every: 50 })
  const { message, detail } = await why(claude(), { limit: 3_000 })
  assert.match(message, /还没有答完/)
  assert.match(detail, /refund\.ts/)
})

test('11 号：the server is told of a try from the third on, by the call that it waits for', async () => {
  const file = claude().file
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify({ type: 'user', uuid: 'u1', cwd: folder, sessionId: ID, timestamp: '2026-12-24T10:00:00.000Z', message: { role: 'user', content: '怎么退款' } })}\n`)
  await does('claude', { lines: [INIT, ...tries(4, null, 'unknown'), ANSWER] })
  const calls = []
  const link = { call: async (method, where, said) => { calls.push([method, where, said]) } }
  const { methods } = feishu.create({ link, folder: path.join(home, 'kept'), log: () => {} })
  assert.equal((await methods['feishu.answer']({ sessionId: ID, from: '小王', text: '怎么退款' }, 'call-1')).text, '点退款')
  assert.deepEqual(calls, [{}, ...[3, 4].map((nth) => ({ again: true, trying: { nth, status: null, wait: 564 } }))].map((said) => ['POST', '/api/calls/call-1/claim', said]))
})

test('11 号：a session of Codex that is cut off from its model: the group hears of that as with Claude Code, and is answered once it gets through', async () => {
  const cut = (...ways) => ways.map((way) => ({ type: 'error', message: `Reconnecting... ${way} (stream disconnected before completion: Connection refused (os error 111))` }))
  const refused = (nth) => ({ type: 'error', message: `Reconnecting... ${nth}/5 (unexpected status 401 Unauthorized: Incorrect API key provided: sk-EXAMP***0000.)` })
  const answer = { type: 'item.completed', item: { type: 'agent_message', text: '点退款' } }
  const file = codexFile(path.join(home, '.codex'), ID)
  await mkdir(path.dirname(file), { recursive: true })
  const w = codexWriter({ thread: ID, cwd: folder })
  await writeFile(file, [w.begins(), w.turn(), w.says('u1', '怎么退款')].join('\n') + '\n')
  const told = []
  const { methods } = feishu.create({ link: { call: async (...said) => { told.push(said[2].trying ?? null) } }, folder: path.join(home, 'kept'), log: () => {} })
  const asked = () => methods['feishu.answer']({ sessionId: `codex:${ID}`, from: '小王', text: '怎么退款' }, 'call-1')
  await does('codex', { lines: [...cut('2/5', '3/5', '1/5', 'waiting for network'), answer] })
  assert.equal((await asked()).text, '点退款')
  assert.deepEqual(told.splice(0), [null, { nth: 3, status: null, wait: 20_000 }, { nth: 4, status: null, wait: 20_000 }, { nth: 5, status: null, wait: 65_000 }])
  await does('codex', { lines: [refused(1), answer] })
  await asked()
  assert.deepEqual(told.splice(0), [null, { nth: 1, status: 401, wait: 20_000 }], 'a login that is over is told of at once')
  await does('codex', { lines: [...cut('2/5'), { type: 'item.completed', item: { type: 'reasoning', text: '想一想' } }, ...cut(...Array(60).fill('1/5'))], every: 50 })
  assert.match((await why(codex(), { limit: 2_000 })).message, /里试了 \d+ 次，连不上它的服务器，停下了/)
})

test('7 号：the server has not got the session: only what helps goes there, and neither what the copy looked at nor what its program said', async () => {
  const link = { call: async () => {} }
  const { methods } = feishu.create({ link, folder: path.join(home, 'kept'), log: () => {} })
  await does('claude', failed('Not logged in · Please run /login'))
  const said = (isShared) => methods['feishu.answer']({ sessionId: ID, from: '小王', text: '怎么退款', isShared }, 'call-1')
  const next = '在那台电脑的终端里运行一次 claude，登录好再送。'
  assert.deepEqual((await said(false)).failed, { code: 'signed_out', message: '主人电脑上的 claude 没有登录，或者登录过期了', detail: next, next })
  for (const isShared of [true, undefined]) assert.match((await said(isShared)).failed.detail, /claude 说：Not logged in/)
})

// Against: “模型那边没有回答，过几分钟再送” for a key that is over. The real one (2.1.358, 2026-12-25) does not say so at once, but tries ten times in three minutes.
test('11 号：a key that is over is told of from the first try on', async () => {
  const file = claude().file
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify({ type: 'user', uuid: 'u1', cwd: folder, sessionId: ID, timestamp: '2026-12-24T10:00:00.000Z', message: { role: 'user', content: '怎么退款' } })}\n`)
  await does('claude', { lines: [INIT, ...tries(2, 401, 'authentication_failed'), { type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Fix external API key' }], code: 1 })
  const calls = []
  const { methods } = feishu.create({ link: { call: async (...said) => { calls.push(said[2]) } }, folder: path.join(home, 'kept'), log: () => {} })
  const { failed: { code, message } } = await methods['feishu.answer']({ sessionId: ID, from: '小王', text: '怎么退款' }, 'call-1')
  assert.deepEqual(calls.flatMap(({ trying }) => trying ?? []).map(({ nth, status }) => [nth, status]), [[1, 401], [2, 401]])
  assert.deepEqual([code, message], ['signed_out', '主人电脑上的 claude 没有登录，或者登录过期了'])
})

test('the folder of the session is not there any more: that is said, and nothing is run', async () => {
  await rm(path.join(home, 'claude.run'), { force: true })
  const { code, detail, next } = await why({ ...claude(), cwd: path.join(home, 'gone') })
  assert.equal(code, 'no_folder')
  assert.ok(detail.includes(path.join(home, 'gone')) && detail.endsWith(next) && !next.includes('gone'))
  await assert.rejects(asWasRun('claude'))
})
