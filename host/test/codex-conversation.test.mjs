/** All sessions in here are made up. The records have the fields that Codex 0.179 writes. */
import assert from 'node:assert/strict'
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createCleaner } from '../clean.mjs'
import { CodexConversationReader } from '../codex-conversation.mjs'
import { FileFollower } from '../files.mjs'

const ID = '01a00000-1111-7222-8333-444444444444'
const at = (second) => `2026-12-23T08:00:${String(second).padStart(2, '0')}.000Z`
/** Stands wherever something is that must never leave the computer. */
const never = (what) => `NEVER-${what}`

/** Writes records the way Codex does, one a second. */
function writer({ isPaginated = true } = {}) {
  let count = 0
  const add = (type, payload) => JSON.stringify({ timestamp: at(count), ...(isPaginated && { ordinal: count }), type, payload, count: count++ })
  const event = (payload) => add('event_msg', payload)
  const forModel = (payload) => add('response_item', payload)
  const done = (item) => event({ type: 'item_completed', thread_id: ID, turn_id: 't1', item })
  return {
    add, event, forModel, done,
    begins: (fields) => add('session_meta', {
      creator_user_id: never('account-user'), creator_account_id: never('account'), id: ID, session_id: ID, cwd: '/home/me/shop', originator: 'codex_cli_rs',
      cli_version: '0.179.0', source: 'cli', thread_source: 'user', base_instructions: { text: never('system-base') }, git: { branch: 'main' },
      history_mode: isPaginated ? 'paginated' : 'legacy', ...fields
    }),
    turn: (fields) => add('turn_context', { turn_id: 't1', cwd: '/home/me/shop', model: 'gpt-6', developer_instructions: never('system-turn'), user_instructions: never('system-user'), ...fields }),
    toModel: (role, ...texts) => forModel({ type: 'message', id: `msg_${count}`, role, content: texts.map((text) => ({ type: role === 'assistant' ? 'output_text' : 'input_text', text })) }),
    says: (id, ...content) => done({ type: 'UserMessage', id, content: content.map((part) => (typeof part === 'string' ? { type: 'text', text: part, text_elements: [] } : part)) }),
    replies: (id, text) => done({ type: 'AgentMessage', id, content: [{ type: 'Text', text }], phase: 'commentary' }),
    calls: (id, name, input) => forModel({ type: 'custom_tool_call', id: `ctc_${id}`, status: 'completed', call_id: id, name, input }),
    gives: (id, output) => forModel({ type: 'custom_tool_call_output', id: `ctco_${id}`, call_id: id, output })
  }
}

/** Applies the changes as the server does. */
function follow(lines, reader = new CodexConversationReader()) {
  let items = []
  for (const line of lines) {
    const change = reader.read(line)
    if (!change) continue
    assert.ok(change.after === null || items.some(({ id }) => id === change.after), `there is no ${change.after}`)
    items = [...items.slice(0, items.findIndex(({ id }) => id === change.after) + 1), change.item]
  }
  return { items, about: reader.about }
}

const textOf = (items) => items.map(({ blocks }) => blocks.map((block) => block.text ?? block.name ?? block.t).join('|'))

/** One of each place that the file has for what belongs to the account, to Codex, or to the agent's thinking. */
function sessionWithMarks() {
  const w = writer()
  return [
    w.begins(),
    w.event({ type: 'task_started', turn_id: 't1', turn_attribution: { turn_trigger: null } }),
    w.forModel({ type: 'additional_tools', role: 'developer', tools: [{ name: 'functions', description: never('system-tools') }] }),
    w.toModel('developer', never('system-developer'), never('system-skills')),
    w.add('world_state', { full: true, state: { host_skills: { body: never('system-state') }, agents_md: { text: never('instructions-state') } } }),
    w.turn(),
    w.event({ type: 'thread_settings_applied', thread_id: ID, thread_settings: { cwd: '/home/me/shop', collaboration_mode: { settings: { developer_instructions: never('system-settings') } } } }),
    w.toModel('user', `# AGENTS.md instructions\n\n<INSTRUCTIONS>\n${never('instructions-file')}\n</INSTRUCTIONS>`, `<environment_context>\n  <cwd>/home/me/shop</cwd>\n  ${never('environment')}\n</environment_context>`),
    w.toModel('user', '登录按钮点了没反应'),
    w.says('u1', '登录按钮点了没反应'),
    w.forModel({ type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: never('thinking-summary') }], content: [{ type: 'reasoning_text', text: never('thinking-content') }], encrypted_content: never('thinking-encrypted') }),
    w.done({ type: 'Reasoning', id: 'rs_1', summary_text: [never('thinking-item')], raw_content: [never('thinking-raw')] }),
    w.replies('msg_a', '我先看登录的代码。'),
    w.toModel('assistant', '我先看登录的代码。'),
    w.event({ type: 'agent_message', message: '我先看登录的代码。' }),
    w.calls('call_1', 'exec', 'text(await tools.exec_command({cmd:"cat login.js"}))'),
    w.done({ type: 'CommandExecution', id: 'exec-1', command: ['/bin/zsh', '-lc', 'cat login.js'], cwd: 'file:///home/me/shop', status: 'completed', aggregated_output: 'button.onclik = login', exit_code: 0 }),
    w.gives('call_1', [{ type: 'input_text', text: 'Script completed\nOutput:\n' }, { type: 'input_text', text: 'button.onclik = login' }]),
    w.add('token_usage_record', { thread_id: ID, model: 'gpt-6', account: never('account-usage') }),
    w.event({ type: 'token_count', info: { total_token_usage: { total_tokens: 5 } }, rate_limits: { plan_type: never('account-plan'), credits: { balance: never('account-credits') } } }),
    w.done({ type: 'HookPrompt', id: 'h1', content: [{ type: 'text', text: never('system-hook') }] }),
    w.done({ type: 'SomethingNew', id: 'n1', text: never('unknown-item'), content: [{ type: 'text', text: never('unknown-content') }] }),
    w.add('something_new', { type: 'message', role: 'assistant', content: never('unknown-record') }),
    w.add('compacted', { message: never('system-compacted'), replacement_history: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: never('system-history') }] }] }),
    w.done({ type: 'ContextCompaction', id: 'c1', summary: never('system-compaction') }),
    w.replies('msg_b', '找到了：onclik 少了一个 c。'),
    w.event({ type: 'task_complete', turn_id: 't1', last_agent_message: '找到了：onclik 少了一个 c。' }),
    w.event({ type: 'turn_aborted', turn_id: 't2', reason: 'interrupted' })
  ]
}

test('what a person said, what the agent said and each step with its result, and nothing else', () => {
  const { items, about } = follow(sessionWithMarks())
  assert.deepEqual(items, [
    { id: 'u1', kind: 'user', at: at(9), blocks: [{ t: 'text', text: '登录按钮点了没反应' }] },
    { id: 'msg_a', kind: 'assistant', at: at(12), blocks: [{ t: 'text', text: '我先看登录的代码。' }], model: 'gpt-6' },
    { id: 'ctc_call_1', kind: 'assistant', at: at(15), blocks: [{ t: 'use', id: 'call_1', name: 'exec', input: { input: 'text(await tools.exec_command({cmd:"cat login.js"}))' } }], model: 'gpt-6' },
    { id: 'ctco_call_1', kind: 'user', at: at(17), blocks: [{ t: 'result', id: 'call_1', text: 'Script completed\nOutput:\nbutton.onclik = login' }] },
    { id: 'msg_b', kind: 'assistant', at: at(25), blocks: [{ t: 'text', text: '找到了：onclik 少了一个 c。' }], model: 'gpt-6' }
  ])
  assert.deepEqual(about, { id: ID, cwd: '/home/me/shop', branch: 'main', model: 'gpt-6', updatedAt: at(27), version: '0.179.0', title: '', byProgram: false, byAgent: false })
})

test('no thinking, no instructions and nothing of the account, wherever they are in the file', () => {
  const lines = sessionWithMarks()
  const marks = new Set(lines.join().match(/NEVER-[a-z-]+/g))
  assert.ok(marks.size >= 25, `the sample has ${marks.size} marks`)
  const read = JSON.stringify(follow(lines))
  assert.deepEqual([...marks].filter((mark) => read.includes(mark)), [])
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
  assert.ok(items[0].id.startsWith(ID), 'an id that no other session has')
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

test('a title that was given counts, one made of the first words is not taken', () => {
  const w = writer()
  const words = `把密码 Abc12345xyz 换掉${'，再检查一遍所有用到它的地方'.repeat(10)}`
  assert.equal(follow([w.begins(), w.turn(), w.says('u1', words)]).about.title, '')
  assert.equal(follow([writer().begins({ thread_name: '换密码' })]).about.title, '换密码')
})

test('read in pieces while it grows, it is the same as read at once', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'codex-'))
  try {
    const lines = sessionWithMarks()
    const data = Buffer.from(lines.map((line) => `${line}\n`).join(''))
    const file = path.join(folder, `rollout-2026-12-23T08-00-00-${ID}.jsonl`)
    await writeFile(file, '')
    const follower = new FileFollower(file)
    const reader = new CodexConversationReader()
    const items = []
    for (let from = 0; from < data.length; from += 997) { // in the middle of lines, and of letters
      await appendFile(file, data.subarray(from, from + 997))
      for (const line of await follower.read()) items.push(reader.read(line)?.item)
    }
    assert.deepEqual({ items: items.filter(Boolean), about: reader.about }, follow(lines))
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('passwords in the steps of Codex are found, also where a step is given as one text', async () => {
  const w = writer()
  const { items } = follow([
    w.begins(), w.turn(),
    w.calls('call_1', 'exec', 'text(await tools.exec_command({cmd:"mysql -h db -pGeheim2026x shop"}))'),
    w.forModel({ type: 'function_call', name: 'login', arguments: '{"user":"me","password":"Geheim2026x"}', call_id: 'call_2' })
  ])
  const cleaner = await createCleaner({ projectRoot: '/home/me/shop', home: '/home/me', storeDir: '/home/me/.codex' })
  const cleaned = items.map((item) => cleaner.clean(item).item)
  assert.equal(JSON.stringify(cleaned).includes('Geheim2026x'), false)
  assert.deepEqual(cleaned.map(({ id }) => id), items.map(({ id }) => id))
})
