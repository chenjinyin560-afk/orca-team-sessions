/**
 * The agents that can go through the sessions on the team server, one entry for each: another one is an entry more here, and
 * nothing else in this block knows one from the other.
 *
 * What each is started with holds it to its folder: it reads what is laid out for it and writes into `result`, and has no
 * network, no servers of tools, and nothing of what anybody has set up for their own work. That is what the program itself keeps
 * to, and no wall of the system: so `wall.mjs` has it run into that wall before it is used, and `work.mjs` looks at each step.
 */
import path from 'node:path'
import { deepseek } from './deepseek.mjs'
import { asCode, inOneLine, inWords } from './heard.mjs'

/** @typedef {{ input: number, output: number, cached: number }} Tokens */
/**
 * What came of a line that an agent wrote. `uses`: the tools that it calls, each with the file or folder
 * it is about, and for people `about`. `answers`: whether such a call was refused or failed, and what the agent got to `read` by it. `began`: what it says at the beginning that it
 * has. `soFar`: what one answer of the model has used, which may be said several times; `tokens`: all of it, at the end. `problem`: in its own words, which can
 * have anything in them; `code`: the same in one of the program's own, for the log.
 * @typedef {{ uses?: { id: string, name: string, places: string[], about: string }[], answers?: { id: string, isError: boolean, read: string }[], began?: { tools: string[], servers: string[] },
 *   soFar?: Tokens & { id: string }, tokens?: Tokens, dollars?: number, isOver?: boolean, problem?: string, code?: string }} Heard
 * `isOver`: it says that it has come to its end, of one that `tellsEnd`.
 */
/** One way to sign in. `isPlan`: an account that is paid by the month, so that nothing is paid for each run. `env`: the secret stands in this variable of its environment; without one, it signs in by itself with a link (`signIn`). @typedef {{ id: string, name: string, about: string, hint?: string, looks?: RegExp, env?: string, isPlan?: true }} Way */
/**
 * @typedef {object} Kind
 * @property {string} kind as Orca calls it
 * @property {string} name
 * @property {boolean} isAdvised
 * @property {string} about for whoever chooses
 * @property {string} program its name on the PATH
 * @property {string} package of npm
 * @property {string} version the one that is installed
 * @property {string} least older ones cannot be held
 * @property {true} [isExact] neither can newer ones, before somebody has looked at them: it has to be `version`
 * @property {string} [size] how much room it takes, where that is much
 * @property {{ words: string, isEnough: (version: number[]) => boolean }} [node] the Node that it needs, where that is another one than this server does
 * @property {Way[]} ways
 * @property {'dollars' | 'yuan' | 'tokens'} unit in which it is counted what it has used
 * @property {(tokens: Tokens, at: number) => number} [price] what an answer has cost, in its unit, of one that does not say that itself: then it is ended here at the amount, and not by its own program
 * @property {{ id: string, name: string }[]} models besides the one that it takes by itself
 * @property {string} home the variable that says where its settings are
 * @property {Record<string, string>} env
 * @property {Record<string, string>} settings the files in that folder
 * @property {string[] | null} tools exactly these may be there; null: it does not say which it has
 * @property {(how: { folder: string, model: string, limit: number }) => string[]} args it reads its task from what is piped in. `limit`: what it may use, in its unit; one that cannot be told only stops when it is done
 * @property {(how: { program: string, home: string, folder: string }) => string[]} [held] of one that Node runs: what Node itself lets it do. `program`: its file
 * @property {true} [tellsEnd] it always says when it has come to its end: one that is gone without that has not done its work
 * @property {(line: any) => Heard} hear
 * @property {string[]} [signIn] prints a link and a code, and ends when somebody has agreed there
 * @property {string} [login] the file that it keeps its login in, in its folder
 * @property {(command: string[], folder: string) => string[]} [enclosed] runs a command with what holds the agent's own commands, without any model
 */

const TOOLS = ['Read', 'Glob', 'Grep', 'Write', 'Edit']
/** Claude's way to end a conversation is always there, and does nothing else. */
const HARMLESS = ['EndConversation']
/** Either the program itself stops at the amount, or it is ended there. That is seen after each answer, so that a little more than that can be spent. */
export const BUDGET_GONE = '到了这一次的上限，停下了'

const textIn = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map(({ text }) => text ?? '').join('\n') : '')

function claudeTokens(usage) {
  const cached = usage?.cache_read_input_tokens ?? 0
  return { input: (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0) + cached, output: usage?.output_tokens ?? 0, cached }
}

/** @type {Kind} */
const claude = {
  kind: 'claude', name: 'Claude', isAdvised: true, about: '没有命令行，只有读文件、搜文件、写结果；花了多少美元它自己会说，到了上限就停。',
  program: 'claude', package: '@anthropic-ai/claude-code', version: '2.1.358', least: '2.1.248',
  ways: [
    { id: 'key', name: 'API key', about: '团队按用量付费，能在 Claude 控制台里另设每月上限。', hint: 'sk-ant-api…', looks: /^sk-ant-api\S{20,}$/, env: 'ANTHROPIC_API_KEY' },
    {
      id: 'token', name: '团队账号的登录码', isPlan: true, about: '在任意一台装了 Claude 的电脑上运行 claude setup-token，点同意，把它给的那一串贴过来，一年有效。这是一个人的账号：全团队的会话都会从它过，用的是它的额度。',
      hint: 'sk-ant-oat…', looks: /^sk-ant-oat\S{20,}$/, env: 'CLAUDE_CODE_OAUTH_TOKEN'
    }
  ],
  unit: 'dollars', models: [{ id: 'opus', name: 'Opus' }, { id: 'sonnet', name: 'Sonnet' }, { id: 'haiku', name: 'Haiku' }],
  home: 'CLAUDE_CONFIG_DIR', settings: {},
  // No updates in between: what was tried is what runs. The last one also turns off that something is published.
  env: { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_DISABLE_ARTIFACT: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
  tools: [...TOOLS, ...HARMLESS],
  args: ({ model, limit }) => [
    '-p', '--output-format', 'stream-json', '--verbose',
    // Its file tools do not leave the folder that it is started in, and nothing but these is there; what is not allowed is refused without asking anybody.
    '--restricted', '--tools', TOOLS.join(','), '--permission-mode', 'dontAsk', '--allowedTools', 'Read(./**)', 'Write(./result/**)', 'Edit(./result/**)',
    '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--max-budget-usd', limit.toFixed(2), ...(model ? ['--model', model] : [])
  ],
  hear({ type, subtype, tools, mcp_servers: servers, message, total_cost_usd: dollars, usage, is_error: hasFailed, result, terminal_reason: reason }) {
    if (type === 'system' && subtype === 'init') return { began: { tools: tools ?? [], servers: (servers ?? []).map(({ name }) => String(name)) } }
    const blocks = (kind) => (Array.isArray(message?.content) ? message.content.filter((block) => block.type === kind) : [])
    if (type === 'assistant') {
      return {
        soFar: { id: message.id, ...claudeTokens(message.usage) },
        uses: blocks('tool_use').map(({ id, name, input }) => ({ id, name, about: inWords(input), places: [input?.file_path, input?.path, name === 'Glob' ? input?.pattern : undefined].filter((place) => typeof place === 'string') }))
      }
    }
    if (type === 'user') return { answers: blocks('tool_result').map(({ tool_use_id: id, is_error: isError, content }) => ({ id, isError: isError === true, read: textIn(content) })) }
    if (type !== 'result') return {}
    return { dollars, problem: subtype === 'error_max_budget_usd' ? BUDGET_GONE : hasFailed ? inOneLine(result) || subtype : undefined,
      code: hasFailed ? asCode(subtype === 'success' ? reason : subtype) : undefined, // where its model said no, it calls that a success, and an error beside it
      tokens: claudeTokens(usage) }
  }
}

/** Of what a command prints, Codex shows its model the beginning and the end, about so much of each; what it tells here is all of it. */
const SHOWN = 4_000
const ends = (text) => (text.length > 2 * SHOWN ? `${text.slice(0, SHOWN)}\n${text.slice(-SHOWN)}` : text)

/** The name under which Codex finds what its commands may read and write. */
const PROFILE = 'reading'

/** @type {Kind} */
const codex = {
  kind: 'codex', name: 'Codex', isAdvised: false, about: '它读文件靠运行命令，所以命令行去不掉，只能把命令关在它自己的沙箱里。沙箱在这台服务器上真的试过才能接。用了多少，要等它做完一段才知道，所以可能比上限多花一点：在 OpenAI 那边也设一个上限。',
  program: 'codex', package: '@openai/codex', version: '0.180.0', least: '0.179.0',
  ways: [
    { id: 'key', name: 'API key', about: '团队按用量付费，能在 OpenAI 后台另设每月上限。', hint: 'sk-…', looks: /^sk-\S{20,}$/, env: 'CODEX_API_KEY' },
    { id: 'login', name: '登录团队账号', isPlan: true, about: '会给一个链接和一个码，用浏览器打开点同意。这是一个人的账号：全团队的会话都会从它过，用的是它的额度。' }
  ],
  unit: 'tokens', models: [],
  home: 'CODEX_HOME', env: {}, login: 'auth.json', signIn: ['login', '--device-auth'],
  settings: {
    'config.toml': [
      `default_permissions = "${PROFILE}"`, 'approval_policy = "never"', 'web_search = "disabled"', 'cli_auth_credentials_store = "file"', 'check_for_update_on_startup = false', '',
      `[permissions.${PROFILE}.filesystem]`, '":minimal" = "read"', '',
      `[permissions.${PROFILE}.filesystem.":workspace_roots"]`, '"." = "read"', '"result" = "write"', '',
      `[permissions.${PROFILE}.network]`, 'enabled = false', '', '[features]', 'apps = false', 'browser_use = false', 'computer_use = false', ''
    ].join('\n')
  },
  tools: null,
  args: ({ folder, model }) => ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '--ignore-rules', '--no-subagents', '-C', folder, ...(model ? ['-m', model] : []), '-'],
  enclosed: (command, folder) => ['sandbox', '-P', PROFILE, '-C', folder, '--', ...command],
  hear({ type, item, usage, error }) {
    // A whole line for a shell: where it goes, only the sandbox knows.
    if (type === 'item.started' && item?.type === 'command_execution') return { uses: [{ id: String(item.id), name: '命令', about: String(item.command ?? ''), places: [] }] }
    if (type === 'item.completed' && item?.type === 'command_execution') return { answers: [{ id: String(item.id), isError: item.exit_code !== 0, read: ends(String(item.aggregated_output ?? '')) }] }
    if (type === 'item.started' && item?.type === 'mcp_tool_call') return { began: { tools: [], servers: [String(item.server ?? 'mcp')] } }
    if (type === 'turn.completed') return { tokens: { input: usage?.input_tokens ?? 0, output: usage?.output_tokens ?? 0, cached: usage?.cached_input_tokens ?? 0 } }
    // A line of the type `error` is no end of it: so it says each time that it was cut off and tries again, and then goes on.
    return type === 'turn.failed' ? { problem: inOneLine(error?.message) || '中途出错了', code: type } : {}
  }
}

/** The one that is advised first. @type {Kind[]} */
export const KINDS = [claude, codex, deepseek]
/** @param {string} kind @returns {Kind | undefined} */
export const kindOf = (kind) => KINDS.find((one) => one.kind === kind)

/** Whether a path that an agent names lies in a folder, however it is written. */
export function isInside(folder, place) {
  const from = path.relative(folder, path.resolve(folder, place))
  return from === '' || (!from.startsWith('..') && !path.isAbsolute(from))
}
