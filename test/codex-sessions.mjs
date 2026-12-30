/** Codex sessions for tests, all of them made up. The records have the fields that Codex 0.179 writes, in the order it writes them. */
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

export const THREAD = '01a00000-1111-7222-8333-444444444444'
/** Stands wherever something is that must never leave the computer. */
export const never = (what) => `NEVER-${what}`
const BEGUN = Date.parse('2026-12-23T08:00:00.000Z')

/**
 * Writes records the way Codex does, one a second.
 * @param {{ isPaginated?: boolean, thread?: string, cwd?: string, begun?: number, from?: number }} [how] `from`: the
 *   number of the first record, in a file that goes on from another one
 */
export function codexWriter({ isPaginated = true, thread = THREAD, cwd = '/home/me/shop', begun = BEGUN, from = 0 } = {}) {
  let count = from
  const add = (type, payload) => JSON.stringify({ timestamp: new Date(begun + count * 1_000).toISOString(), ...(isPaginated && { ordinal: count }), type, payload, count: count++ })
  const event = (payload) => add('event_msg', payload)
  const forModel = (payload) => add('response_item', payload)
  const done = (item) => event({ type: 'item_completed', thread_id: thread, turn_id: 't1', item })
  const outcome = (exit) => ({ status: exit === 0 ? 'completed' : 'failed', exit_code: exit })
  return {
    add, event, forModel, done,
    begins: (fields) => add('session_meta', {
      account_scoped: true, creator_user_id: never('account-user'), creator_account_id: never('account'), session_id: thread, id: thread, cwd, originator: 'codex_cli_rs',
      cli_version: '0.179.0', source: 'cli', thread_source: 'user', base_instructions: { text: never('system-base') }, history_mode: isPaginated ? 'paginated' : 'legacy', git: { branch: 'main' }, ...fields
    }),
    turn: (fields) => add('turn_context', { turn_id: 't1', cwd, model: 'gpt-6', developer_instructions: never('system-turn'), user_instructions: never('system-user'), ...fields }),
    starts: () => event({ type: 'task_started', turn_id: 't1', turn_attribution: { turn_trigger: null } }),
    ends: () => event({ type: 'task_complete', turn_id: 't1', last_agent_message: never('last-message') }),
    toModel: (role, ...texts) => forModel({ type: 'message', id: `msg_${count}`, role, content: texts.map((text) => ({ type: role === 'assistant' ? 'output_text' : 'input_text', text })) }),
    says: (id, ...content) => done({ type: 'UserMessage', id, content: content.map((part) => (typeof part === 'string' ? { type: 'text', text: part, text_elements: [] } : part)) }),
    replies: (id, text) => done({ type: 'AgentMessage', id, content: [{ type: 'Text', text }], phase: 'commentary' }),
    /** A step: the script that is run, the commands and changes of files that it has done, and what the script gave. */
    calls: (id, name, input) => forModel({ type: 'custom_tool_call', id: `ctc_${id}`, status: 'completed', call_id: id, name, input }),
    ran: (id, command, output = '', exit = 0, where = cwd) => done({ type: 'CommandExecution', id, command: ['/bin/zsh', '-lc', command], cwd: `file://${where}`, parsed_cmd: [{ type: 'unknown', cmd: command }], process_id: '1', source: 'unified_exec_startup', aggregated_output: output, duration: { secs: 0, nanos: 1 }, ...outcome(exit) }),
    changed: (id, changes, exit = 0) => done({ type: 'FileChange', id, changes, ...outcome(exit) }),
    gives: (id, ...texts) => forModel({ type: 'custom_tool_call_output', id: `ctco_${id}`, call_id: id, output: texts.map((text) => ({ type: 'input_text', text })) })
  }
}

/** One of each place that the file has for what belongs to the account, to Codex, or to the agent's thinking. */
export function sessionWithMarks(how) {
  const w = codexWriter(how)
  return [
    w.begins(),
    w.starts(),
    w.forModel({ type: 'additional_tools', role: 'developer', tools: [{ name: 'functions', description: never('system-tools') }] }),
    w.toModel('developer', never('system-developer'), never('system-skills')),
    w.add('world_state', { full: true, state: { host_skills: { body: never('system-state') }, agents_md: { text: never('instructions-state') } } }),
    w.turn(),
    w.event({ type: 'thread_settings_applied', thread_id: THREAD, thread_settings: { collaboration_mode: { settings: { developer_instructions: never('system-settings') } } } }),
    w.toModel('user', `# AGENTS.md instructions\n\n<INSTRUCTIONS>\n${never('instructions-file')}\n</INSTRUCTIONS>`, `<environment_context>\n  <cwd>/home/me/shop</cwd>\n  ${never('environment')}\n</environment_context>`),
    w.toModel('user', '登录按钮点了没反应'),
    w.says('u1', '登录按钮点了没反应'),
    w.forModel({ type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: never('thinking-summary') }], content: [{ type: 'reasoning_text', text: never('thinking-content') }], encrypted_content: never('thinking-encrypted') }),
    w.done({ type: 'Reasoning', id: 'rs_1', summary_text: [never('thinking-item')], raw_content: [never('thinking-raw')] }),
    w.replies('msg_a', '我先看登录的代码。'),
    w.toModel('assistant', '我先看登录的代码。'),
    w.event({ type: 'agent_message', message: '我先看登录的代码。' }),
    w.calls('call_1', 'exec', 'text(await tools.exec_command({cmd:"cat login.js"}))'),
    w.ran('exec-1', 'cat login.js', 'button.onclik = login'),
    w.gives('call_1', 'Script completed\nOutput:\n', 'button.onclik = login'),
    w.add('token_usage_record', { thread_id: THREAD, model: 'gpt-6', account: never('account-usage') }),
    w.event({ type: 'token_count', info: { total_token_usage: { total_tokens: 5 } }, rate_limits: { plan_type: never('account-plan'), credits: { balance: never('account-credits') } } }),
    w.done({ type: 'HookPrompt', id: 'h1', content: [{ type: 'text', text: never('system-hook') }] }),
    w.done({ type: 'SomethingNew', id: 'n1', text: never('unknown-item'), content: [{ type: 'text', text: never('unknown-content') }] }),
    w.add('something_new', { type: 'message', role: 'assistant', content: never('unknown-record') }),
    w.add('compacted', { message: never('system-compacted'), replacement_history: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: never('system-history') }] }] }),
    w.done({ type: 'ContextCompaction', id: 'c1', summary: never('system-compaction') }),
    w.replies('msg_b', '找到了：onclik 少了一个 c。'),
    w.ends(),
    w.event({ type: 'turn_aborted', turn_id: 't2', reason: 'interrupted' })
  ]
}
/** Every one of those marks that is in these lines. */
export const marksIn = (lines) => [...new Set(lines.join().match(/NEVER-[a-z-]+/g))]

/** Where Codex keeps a session of this thread; `part`: the id of a file in which it goes on after it was rewound. */
export const codexFile = (home, thread = THREAD, part = '') => path.join(home, 'sessions', '2026', '12', '23', `rollout-2026-12-23T08-00-00-${thread}${part && `_${part}`}.jsonl`)

export function appendLines(file, ...lines) {
  mkdirSync(path.dirname(file), { recursive: true })
  appendFileSync(file, lines.map((line) => `${line}\n`).join(''))
}
