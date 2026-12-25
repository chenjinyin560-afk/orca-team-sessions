/** What becomes of a Codex session file, line by line. The sessions are those of `test/codex-sessions.mjs`. */
import assert from 'node:assert/strict'
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { codexWriter as writer, marksIn, never, sessionWithMarks, THREAD } from '../../test/codex-sessions.mjs'
import { createCleaner } from '../clean.mjs'
import { CodexConversationReader } from '../codex-conversation.mjs'
import { FileFollower } from '../files.mjs'

const at = (second) => `2026-12-23T08:00:${String(second).padStart(2, '0')}.000Z`

/** Applies the changes as the server does. */
function follow(lines, reader = new CodexConversationReader()) {
  let items = []
  for (const line of lines) {
    for (const { ids, change } of reader.read(line)) {
      if (!change) continue
      assert.deepEqual(ids, [change.item.id])
      assert.ok(change.after === null || items.some(({ id }) => id === change.after), `there is no ${change.after}`)
      items = [...items.slice(0, items.findIndex(({ id }) => id === change.after) + 1), change.item]
    }
  }
  return { items, about: reader.about, folders: [...reader.folders], isAtWork: reader.isAtWork }
}

const textOf = (items) => items.map(({ blocks }) => blocks.map((block) => block.text ?? block.name ?? block.t).join('|'))
/** The steps of these items, each with its command or file, and what came of it. */
function stepsOf(items) {
  const blocks = items.flatMap((item) => item.blocks)
  return blocks.filter(({ t }) => t === 'use').map(({ id, name, input }) => {
    const result = blocks.find((block) => block.t === 'result' && block.id === id)
    return [name, input.command ?? input.path ?? input.input, result ? result.text : null, ...(result?.error ? ['failed'] : [])]
  })
}

test('what a person said, what the agent said and each step with its result, and nothing else', () => {
  const { items, about, folders, isAtWork } = follow(sessionWithMarks())
  assert.deepEqual(items, [
    { id: 'u1', kind: 'user', at: at(9), blocks: [{ t: 'text', text: '登录按钮点了没反应' }] },
    { id: 'msg_a', kind: 'assistant', at: at(12), blocks: [{ t: 'text', text: '我先看登录的代码。' }], model: 'gpt-6' },
    { id: 'ctc_call_1', kind: 'assistant', at: at(15), blocks: [{ t: 'use', id: 'exec-1', name: 'shell', input: { command: 'cat login.js' } }], model: 'gpt-6' },
    { id: 'ctco_call_1', kind: 'user', at: at(17), blocks: [{ t: 'result', id: 'exec-1', text: 'button.onclik = login' }] },
    { id: 'msg_b', kind: 'assistant', at: at(25), blocks: [{ t: 'text', text: '找到了：onclik 少了一个 c。' }], model: 'gpt-6' }
  ])
  assert.deepEqual(about, { cwd: '/home/me/shop', branch: 'main', model: 'gpt-6', updatedAt: at(27), version: '0.179.0', title: '', byProgram: false, byAgent: false })
  assert.deepEqual([folders, isAtWork], [['/home/me/shop'], false])
})

test('why a turn came to no answer is told once, whether Codex writes that at once, with the end of the turn, or both; that a person stopped it is no such thing', () => {
  const LIMIT = 'You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 5:41 PM.'
  const w = writer()
  const turn = (id, ...then) => [w.event({ type: 'task_started', turn_id: id }), w.says(`u ${id}`, `问 ${id}`), ...then]
  const ends = (id, error) => w.event({ type: 'task_complete', turn_id: id, last_agent_message: null, ...(error && { error }) })
  const limit = { message: LIMIT, codex_error_info: 'usage_limit_exceeded' }
  const { items, isAtWork } = follow([
    w.begins(), w.turn(),
    ...turn('t1', ends('t1', limit)),
    ...turn('t2', w.event({ type: 'error', ...limit }), ends('t2', limit)),
    ...turn('t3', w.event({ type: 'error', message: 'stream disconnected before completion', codex_error_info: { response_stream_disconnected: { http_status_code: null } } })),
    ...turn('t4', w.event({ type: 'error', message: 'there is nothing to steer', codex_error_info: { active_turn_not_steerable: { turn_kind: 'review' } } }), w.replies('m4', '好了'), ends('t4')),
    ...turn('t5', w.event({ type: 'turn_aborted', turn_id: 't5', reason: 'interrupted' }))
  ])
  assert.deepEqual(textOf(items), ['问 t1', LIMIT, '问 t2', LIMIT, '问 t3', 'stream disconnected before completion', '问 t4', '好了', '问 t5'])
  const [first] = items.filter(({ failed }) => failed)
  const when = new Date(first.failed.resetsAt)
  assert.deepEqual([first.id, first.kind, first.failed.error, when.getHours(), when.getMinutes()], ['t1:failed', 'assistant', 'usage_limit_exceeded', 17, 41], 'by the clock of this computer, as Codex says it')
  assert.ok(when > Date.parse(first.at) && when - Date.parse(first.at) <= 86_400_000)
  assert.equal(isAtWork, false)
})

test('no thinking, no instructions and nothing of the account, wherever they are in the file', () => {
  const lines = sessionWithMarks()
  const marks = marksIn(lines)
  assert.ok(marks.length >= 25, `the sample has ${marks.length} marks`)
  const read = JSON.stringify(follow(lines))
  assert.deepEqual(marks.filter((mark) => read.includes(mark)), [])
})

test('while a step runs it is its script; once it is done it is its commands one by one, those that failed marked, and still the same two items', () => {
  const w = writer()
  const script = 'const all = await Promise.all([{cmd:"npm test"}, {cmd:"git status"}].map(tools.exec_command)); text(all)'
  const lines = [
    w.begins(), w.starts(), w.turn(), w.says('u1', '跑一下测试'), w.calls('call_1', 'exec', script),
    w.ran('exec-1', 'git status', 'clean'), w.ran('exec-2', 'npm test', '1 failed', 1), w.gives('call_1', 'Script completed\nOutput:\n', 'cut off…'), w.replies('m1', '有一个没过。'), w.ends()
  ]
  const running = follow(lines.slice(0, 7))
  assert.deepEqual([stepsOf(running.items), running.isAtWork], [[['exec', script, null]], true], 'also while some of its commands are done')
  const { items } = follow(lines)
  assert.deepEqual(stepsOf(items), [['shell', 'git status', 'clean'], ['shell', 'npm test', '1 failed', 'failed']])
  assert.deepEqual(items.map(({ id }) => id), [...running.items.map(({ id }) => id), 'ctco_call_1', 'm1'], 'nothing is there that was not, but the result and the answer')
  assert.equal(JSON.stringify(items).includes('Promise.all'), false)
})

test('a file that a step changed is a step of its own, with what was changed in it', () => {
  const w = writer()
  const { items } = follow([
    w.begins(), w.turn(), w.calls('call_1', 'exec', 'text(await tools.apply_patch("…"))'),
    w.changed('exec-1', { '/home/me/shop/a.js': { type: 'update', unified_diff: '@@ -1 +1 @@\n-1\n+2\n' }, '/home/me/shop/b.js': { type: 'add', content: 'new' } }),
    w.gives('call_1', 'Script completed\nOutput:\n', '{}')
  ])
  assert.deepEqual(stepsOf(items), [['apply_patch', '/home/me/shop/a.js', '@@ -1 +1 @@\n-1\n+2\n'], ['apply_patch', '/home/me/shop/b.js', 'new']])
})

test('a step without a command stays as its script says it, and so does one that did more than run commands, before them', () => {
  const w = writer()
  const { items } = follow([
    w.begins(), w.turn(),
    w.calls('call_1', 'exec', 'text(1 + 1)'), w.gives('call_1', '2'),
    w.calls('call_2', 'exec', 'both'), w.ran('exec-1', 'ls', 'a.js'), w.done({ type: 'McpToolCall', id: 'mcp-1', server: 'docs', tool: 'search', arguments: { q: never('tool-call') } }), w.gives('call_2', 'found it')
  ])
  assert.deepEqual(stepsOf(items), [['exec', 'text(1 + 1)', '2'], ['exec', 'both', 'found it'], ['shell', 'ls', 'a.js']])
  assert.equal(JSON.stringify(items).includes('NEVER'), false)
})

test('a command that goes on after its step has ended is a step of its own once it is done', () => {
  const w = writer()
  const { items } = follow([
    w.begins(), w.starts(), w.turn(), w.calls('call_1', 'exec', 'start'), w.ran('exec-1', 'ls', 'a.js'), w.gives('call_1', 'session 7 goes on'),
    w.replies('m1', '服务器在跑。'), w.ends(), w.starts(), w.says('u2', '停掉它'), w.ran('exec-2', 'npm start', 'listening', 130)
  ])
  assert.deepEqual(stepsOf(items), [['shell', 'ls', 'a.js'], ['shell', 'npm start', 'listening', 'failed']])
  assert.deepEqual(items.map(({ id }) => id), ['ctc_call_1', 'ctco_call_1', 'm1', 'u2', 'exec-2', 'exec-2:result'])
})

test('of several steps at once each gets its result, and what was said meanwhile stays where it was said', () => {
  const w = writer()
  const { items } = follow([
    w.begins(), w.turn(), w.calls('call_1', 'exec', 'first'), w.calls('call_2', 'exec', 'second'), w.says('u1', '等一下'),
    w.ran('call_2', 'ls', 'b'), w.ran('exec-1', 'cat a', 'a'), w.gives('call_2', 'out'), w.gives('call_1', 'out')
  ])
  assert.deepEqual(stepsOf(items), [['shell', 'cat a', 'a'], ['shell', 'ls', 'b']], 'one that has the name of its step is that one’s, any other the oldest’s')
  assert.deepEqual(items.map(({ id }) => id), ['ctc_call_1', 'ctc_call_2', 'u1', 'ctco_call_2', 'ctco_call_1'])
})

test('the folders in which commands ran count as folders of the session', () => {
  const w = writer()
  const { folders } = follow([w.begins(), w.turn(), w.calls('c', 'exec', 'x'), w.ran('e', 'ls', '', 0, '/home/me/api%20v2'), w.gives('c', ''), w.turn({ cwd: '/home/me/docs' })])
  assert.deepEqual(folders, ['/home/me/shop', '/home/me/api v2', '/home/me/docs'])
  assert.deepEqual(follow([writer().begins({ cwd: '\\\\?\\C:\\web' })]).folders, ['C:\\web'], 'on Windows, as every other program writes it')
})

test('a file from before Codex wrote ordinals reads the same, each thing said once', () => {
  const w = writer({ isPaginated: false })
  const { items } = follow([
    w.begins(),
    w.toModel('user', `<environment_context>\n  <cwd>/home/me/shop</cwd>\n  ${never('environment')}\n</environment_context>`),
    w.turn(),
    w.forModel({ type: 'message', role: 'user', content: never('instructions-as-text') }),
    w.toModel('user', '跑一下测试'),
    w.event({ type: 'user_message', message: '跑一下测试', images: [] }),
    w.event({ type: 'agent_reasoning', text: never('thinking-event') }),
    w.forModel({ type: 'reasoning', summary: [{ type: 'summary_text', text: never('thinking-summary') }], content: [{ type: 'reasoning_text', text: never('thinking-content') }], encrypted_content: never('thinking-encrypted') }),
    w.event({ type: 'agent_reasoning_raw_content', text: never('thinking-raw-event') }),
    w.forModel({ type: 'function_call', name: 'shell_command', arguments: '{"command":"npm test","workdir":"/home/me/shop"}', call_id: 'call_2' }),
    w.forModel({ type: 'function_call_output', call_id: 'call_2', output: 'Exit code: 1\nOutput:\n1 failed' }),
    w.event({ type: 'agent_message', message: '有一个没过。' }),
    w.toModel('assistant', '有一个没过。')
  ])
  assert.deepEqual(textOf(items), ['跑一下测试', 'shell_command', 'Exit code: 1\nOutput:\n1 failed', '有一个没过。'])
  assert.deepEqual(items[1].blocks[0].input, { command: 'npm test', workdir: '/home/me/shop' })
  assert.equal(new Set(items.map(({ id }) => id)).size, 4)
  assert.ok(items[0].id.startsWith(THREAD), 'an id that no other session has')
  assert.equal(JSON.stringify(items).includes('NEVER'), false)
})

test('of what editors and Codex put around the words of a person, only the words are kept', () => {
  const w = writer()
  const { items } = follow([
    w.begins(), w.turn(),
    w.says('u1', `# Context from my IDE setup:\n\n## Active file: ${never('file')}\n\n## My request for Codex:\n改这里`),
    w.says('u2', `<codex_internal_context source="goal">\n${never('goal')}\n</codex_internal_context>`),
    w.says('u3', { type: 'image', image_url: `data:image/png;base64,${never('picture')}` }, '按钮歪了'),
    w.says('u4', { type: 'local_image', path: never('path') })
  ])
  assert.deepEqual(textOf(items), ['改这里', 'image|按钮歪了', 'image'])
  assert.equal(JSON.stringify(items).includes('NEVER'), false)
})

test('a picture that the agent made is noted once', () => {
  const w = writer()
  const picture = { id: 'ig_1', status: 'completed', result: 'iVBORw0KGgo=' }
  const { items } = follow([w.begins(), w.turn(), w.done({ type: 'ImageGeneration', ...picture, saved_path: '/home/me/a.png' }), w.done({ type: 'ImageGeneration', ...picture })])
  assert.deepEqual(items.map(({ blocks }) => blocks), [[{ t: 'image' }]])
})

test('turns that were taken back in the same file are dropped once something else is said', () => {
  const w = writer({ isPaginated: false })
  const turn = (question, answer) => [w.event({ type: 'task_started' }), w.event({ type: 'user_message', message: question }), w.event({ type: 'agent_message', message: answer })]
  const back = (count) => w.event({ type: 'thread_rolled_back', num_turns: count })
  const lines = [w.begins(), ...turn('一', '答一'), ...turn('二', '答二'), ...turn('三', '答三'), back(2)]
  assert.deepEqual(textOf(follow(lines).items), ['一', '答一', '二', '答二', '三', '答三'])
  assert.deepEqual(textOf(follow([...lines, ...turn('换个问法', '好')]).items), ['一', '答一', '换个问法', '好'])
  assert.deepEqual(textOf(follow([...lines, ...turn('四', '答四'), back(1), back(5), ...turn('从头来', '好')]).items), ['从头来', '好'])
})

test('where no record says that a turn began, it begins with what a person said; what they say while one goes on belongs to that', () => {
  const w = writer({ isPaginated: false })
  const says = (message) => w.event({ type: 'user_message', message })
  const answers = (message) => w.event({ type: 'agent_message', message })
  const back = (count) => w.event({ type: 'thread_rolled_back', num_turns: count })
  const older = [w.begins(), says('一'), answers('答一'), says('二'), answers('答二'), says('三'), answers('答三'), back(2)]
  assert.deepEqual(textOf(follow([...older, says('换个问法')]).items), ['一', '答一', '换个问法'])

  const turn = (id, ...said) => [w.event({ type: 'task_started', turn_id: id }), ...said, w.event({ type: 'task_complete', turn_id: id })]
  const newer = [w.begins(), ...turn('t1', says('一'), answers('答一')), ...turn('t2', says('二'), says('还有这个'), answers('答二')), back(1), says('换个问法')]
  assert.deepEqual(textOf(follow(newer).items), ['一', '答一', '换个问法'], 'both of what was said in the turn that was taken back')
  assert.deepEqual(textOf(follow([w.begins(), ...turn('t1', says('一')), says('二'), back(1), says('三')]).items), ['一', '三'], 'and after one has ended, the next begins')
})

test('who had the session: a person, a program, or another agent', () => {
  const said = (fields) => {
    const w = writer()
    const { items, about } = follow([w.begins(fields), w.turn(), w.says('u1', '你好')])
    return [items.length, about.byProgram, about.byAgent]
  }
  assert.deepEqual(said({ source: 'cli' }), [1, false, false])
  assert.deepEqual(said({ source: 'vscode' }), [1, false, false])
  assert.deepEqual(said({ source: 'exec', originator: 'codex_exec' }), [1, true, false])
  assert.deepEqual(said({ source: { subagent: { thread_spawn: { parent_thread_id: 'p', depth: 1 } } }, thread_source: 'subagent' }), [0, false, true])
})

test('a title that was given counts, all of it; one made of the first words is not taken', () => {
  const w = writer()
  const words = `把密码 Abc12345xyz 换掉${'，再检查一遍所有用到它的地方'.repeat(10)}`
  assert.equal(follow([w.begins(), w.turn(), w.says('u1', words)]).about.title, '')
  assert.equal(follow([writer().begins({ thread_name: words })]).about.title, words, 'cut before it was cleaned, half a password would not be recognised')
})

test('read in pieces while it grows, it is the same as read at once', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'codex-'))
  try {
    const lines = sessionWithMarks()
    const data = Buffer.from(lines.map((line) => `${line}\n`).join(''))
    const file = path.join(folder, 'growing.jsonl')
    await writeFile(file, '')
    const follower = new FileFollower(file)
    const read = []
    for (let from = 0; from < data.length; from += 997) { // in the middle of lines, and of letters
      await appendFile(file, data.subarray(from, from + 997))
      read.push(...await follower.read())
    }
    assert.deepEqual(read, lines)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('passwords in the steps of Codex are found, in a script as in a command, and so are the ids of the account in what a command wrote', async () => {
  const w = writer()
  const [person, account] = ['user-Zm9vYmFyYmF6', '5b2c9f10-aaaa-4bbb-8ccc-1234567890ab']
  const reader = new CodexConversationReader()
  const cleaner = await createCleaner({ projectRoot: '/home/me/shop', home: '/home/me', storeDir: '/home/me/.codex' })
  const parts = [
    w.begins({ creator_user_id: person, creator_account_id: account }), w.turn(),
    w.calls('call_1', 'exec', 'text(await tools.exec_command({cmd:"mysql -h db -pGeheim2026x shop"}))'),
    w.ran('exec-1', 'mysql -h db -pGeheim2026x shop', `whoami: ${person} of ${account.toUpperCase()}`), w.gives('call_1', 'done'),
    w.forModel({ type: 'function_call', name: 'login', arguments: '{"user":"me","password":"Geheim2026x"}', call_id: 'call_2' })
  ].flatMap((line) => reader.read(line))
  cleaner.learn({ type: 'session_meta', payload: { creator_user_id: person, creator_account_id: account } })
  const cleaned = parts.filter(({ change }) => change).map(({ change }) => cleaner.clean(change.item).item)
  const text = JSON.stringify(cleaned)
  assert.deepEqual([text.includes('Geheim2026x'), text.includes(person), text.toLowerCase().includes(account)], [false, false, false])
  assert.equal(cleaned.length, 4, 'the script, the command in its place, what it wrote, and the login')
})
