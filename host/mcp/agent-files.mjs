/**
 * Where each agent keeps its own MCP servers on a computer, and how it writes one down. The table and the ways of writing
 * are Orca's own (agent-mcp-config-locations.ts and agent-mcp-config-entry.ts in its source, commit 302b45e6e3), and
 * what Orca does not carry over is not carried over here either: an entry that says more than which program or address it
 * is would be another server without that.
 */
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { isOrcasPlace } from '../agent-homes.mjs'
import { claudeDirs } from '../files.mjs'

/** @typedef {import('./card.mjs').McpServer} McpServer */
/**
 * `under`: the names that lead to the servers in it. `dialect`: how one is written there. `mark`: of what was put there from
 * the team, so that nothing else that has its name by now is taken for it.
 * @typedef {{ agent: string, file: string, format: 'json' | 'toml', dialect: 'json' | 'gemini' | 'pi' | 'opencode' | 'codex' | 'grok', under: string[], project?: string, mark?: string }} AgentFile
 */

const file = (agent, at, dialect = 'json', under = ['mcpServers']) => ({ agent, file: at, format: /** @type {'json' | 'toml'} */ (dialect === 'codex' || dialect === 'grok' ? 'toml' : 'json'), dialect: /** @type {AgentFile['dialect']} */ (dialect), under })

/** A folder that a variable names, or else the usual one. */
const told = (env, name, usual) => (env[name]?.trim() && path.isAbsolute(env[name].trim()) ? env[name].trim() : usual)

/** Those of this person, for all projects. The first of each agent is where a new server goes. @returns {AgentFile[]} */
export function ownFiles(env = process.env, home = homedir()) {
  const config = told(env, 'XDG_CONFIG_HOME', path.join(home, '.config'))
  const claude = env.CLAUDE_CONFIG_DIR ? [path.join(env.CLAUDE_CONFIG_DIR, '.claude.json')] : [] // where it is said, Claude reads that one alone
  const all = [
    ...[...claude, path.join(home, '.claude.json'), ...claudeDirs(env, home).map((dir) => path.join(dir, '.claude.json'))].map((at) => file('claude', at)),
    file('codex', path.join(told(env, 'CODEX_HOME', path.join(home, '.codex')), 'config.toml'), 'codex', ['mcp_servers']),
    file('cursor', path.join(told(env, 'CURSOR_CONFIG_DIR', path.join(home, '.cursor')), 'mcp.json')),
    file('gemini', path.join(home, '.gemini', 'settings.json'), 'gemini'),
    file('copilot', path.join(told(env, 'COPILOT_HOME', path.join(home, '.copilot')), 'mcp-config.json')),
    file('opencode', path.join(config, 'opencode', 'opencode.json'), 'opencode', ['mcp']),
    file('opencode', path.join(config, 'opencode', 'opencode.jsonc'), 'opencode', ['mcp']),
    file('antigravity', path.join(home, '.gemini', 'config', 'mcp_config.json')),
    file('droid', path.join(told(env, 'FACTORY_HOME_OVERRIDE', home), '.factory', 'mcp.json')),
    file('amp', path.join(config, 'amp', 'settings.json'), 'json', ['amp.mcpServers']),
    file('pi', path.join(told(env, 'PI_CODING_AGENT_DIR', path.join(home, '.pi', 'agent')), 'mcp.json'), 'pi'),
    file('grok', path.join(told(env, 'GROK_HOME', path.join(home, '.grok')), 'config.toml'), 'grok', ['mcp_servers'])
  ]
  return all.filter((one, at) => all.findIndex((other) => other.file === one.file) === at)
}

/** Those that may be written: Orca has a folder of its own for each Claude account that it knows, and what lies in there is Orca's. @returns {AgentFile[]} */
export const filesToWrite = (env = process.env, home = homedir()) => ownFiles(env, home).filter((where) => !isOrcasPlace(where.file))

/** Those of a project, which come with its code. @param {{ folder: string, name: string }} project @returns {AgentFile[]} */
export const projectFiles = ({ folder, name }) => [
  file('claude', path.join(folder, '.mcp.json')), file('codex', path.join(folder, '.codex', 'config.toml'), 'codex', ['mcp_servers']),
  file('cursor', path.join(folder, '.cursor', 'mcp.json')), file('gemini', path.join(folder, '.gemini', 'settings.json'), 'gemini'),
  file('opencode', path.join(folder, 'opencode.json'), 'opencode', ['mcp']), file('droid', path.join(folder, '.factory', 'mcp.json')),
  file('pi', path.join(folder, '.pi', 'mcp.json'), 'pi'), file('grok', path.join(folder, '.grok', 'config.toml'), 'grok', ['mcp_servers'])
].map((one) => ({ ...one, project: name }))

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const wordsIn = (value) => (value === undefined ? [] : Array.isArray(value) && value.every((word) => typeof word === 'string') ? value : null)
const textsIn = (value) => (value === undefined ? {} : isRecord(value) && Object.values(value).every((one) => ['string', 'number', 'boolean'].includes(typeof one)) ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, String(one)])) : null)

/** What each way of writing has for the program or the address, and what may stand beside that without changing what it does. */
const READ = {
  json: ['command', 'args', 'env', 'url', 'httpUrl', 'serverUrl', 'headers'], gemini: ['command', 'args', 'env', 'url', 'httpUrl', 'headers'], pi: ['command', 'args', 'env', 'url', 'httpUrl', 'headers'],
  opencode: ['command', 'environment', 'url', 'headers'], codex: ['command', 'args', 'env', 'url', 'http_headers'], grok: ['command', 'args', 'env', 'url', 'headers']
}
const HARMLESS = ['type', 'transport', 'enabled', 'disabled', 'timeout', 'description', 'trust', 'startup_timeout_sec', 'startup_timeout_ms', 'tool_timeout_sec', 'tool_timeouts', 'autoApprove', 'alwaysAllow']
/** What people know these by. */
const SAYS = {
  cwd: '指定了从哪个文件夹启动', envFile: '密钥写在另一个文件里', env_vars: '密钥取自这台电脑的环境变量', bearer_token_env_var: '密钥取自这台电脑的环境变量', env_http_headers: '密钥取自这台电脑的环境变量',
  headersHelper: '请求头由这台电脑上的一个程序给', oauth: '登录是单独配置的', auth: '登录是单独配置的', enabled_tools: '限制了能用哪几个工具', disabled_tools: '限制了能用哪几个工具',
  includeTools: '限制了能用哪几个工具', excludeTools: '限制了能用哪几个工具', tools: '限制了能用哪几个工具'
}

/**
 * One entry of a file. `odd`: it is more than that, or written in a way that only this agent takes, and in words what.
 * @param {unknown} raw @param {AgentFile['dialect']} dialect
 * @returns {{ server: McpServer, isOff: boolean, odd?: string } | null} null: that is no server
 */
export function serverIn(raw, dialect) {
  if (!isRecord(raw)) return null
  const type = raw.type ?? raw.transport
  const isOff = raw.enabled === false || raw.disabled === true
  const extra = Object.entries(raw).find(([name, value]) => !READ[dialect].includes(name) && !HARMLESS.includes(name) && !(name === 'tools' && Array.isArray(value) && value.length === 1 && value[0] === '*'))
  const odd = extra && (SAYS[extra[0]] ?? `里面写了 ${extra[0].slice(0, 40)}，只有这一种工具认得`)
  const command = dialect === 'opencode' ? wordsIn(raw.command)?.[0] : raw.command
  if (typeof command === 'string' && command !== '') {
    const args = dialect === 'opencode' ? wordsIn(raw.command)?.slice(1) ?? null : wordsIn(raw.args)
    const env = textsIn(dialect === 'opencode' ? raw.environment : raw.env)
    return { server: { command, args: args ?? [], env: env ?? {} }, isOff, ...((odd || args === null || env === null) && { odd: odd ?? '参数的写法读不懂' }) }
  }
  const url = raw.httpUrl ?? raw.url ?? raw.serverUrl
  if (typeof url !== 'string') return null
  const headers = textsIn(dialect === 'codex' ? raw.http_headers : raw.headers)
  const isOldWay = type === 'sse' || (dialect === 'gemini' && raw.httpUrl === undefined && type !== 'http')
  return { server: { url, headers: headers ?? {} }, isOff, ...((odd || isOldWay || headers === null) && { odd: odd ?? (isOldWay ? '用的是旧的那种连接（SSE），Orca 接不了' : '请求头的写法读不懂') }) }
}

/** Another one as soon as anything is that it starts with, its keys as well. What an agent notes beside that, as which tools need no asking, does not count. @param {McpServer} server */
export const markOfServer = (server) => createHash('sha256').update(JSON.stringify('url' in server ? [server.url, Object.entries(server.headers).sort()] : [server.command, server.args, Object.entries(server.env).sort()])).digest('hex').slice(0, 32)

/** An entry that Orca itself keeps in such a file, to hand its own list to that agent. */
export const isOrcasOwn = (server) => 'command' in server && (server.env.ORCA_USER_DATA_PATH !== undefined || [server.command, ...server.args].some((word, at, all) => /(?:^|[\\/])orca(?:-[a-z]+)?(?:\.(?:cmd|exe))?$/i.test(word) && all[at + 1] === 'mcp'))

/** A server as an agent wants it written. @param {McpServer} server @param {AgentFile['dialect']} dialect @returns {Record<string, unknown>} */
export function entryFor(server, dialect) {
  const some = (name, value) => (Object.keys(value).length > 0 ? { [name]: value } : {})
  if ('url' in server) {
    if (dialect === 'opencode') return { type: 'remote', url: server.url, ...some('headers', server.headers) }
    if (dialect === 'gemini') return { httpUrl: server.url, ...some('headers', server.headers) }
    if (dialect === 'codex') return { url: server.url, ...some('http_headers', server.headers) }
    return { ...(dialect === 'json' && { type: 'http' }), url: server.url, ...some('headers', server.headers) }
  }
  if (dialect === 'opencode') return { type: 'local', command: [server.command, ...server.args], ...some('environment', server.env) }
  return { command: server.command, args: server.args, ...some('env', server.env) }
}
