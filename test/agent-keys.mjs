/**
 * Every place where one of the 26 agents can keep a key, each with a made-up one, for tests. `write` puts it there the way that
 * agent writes; `env` is what has to be set for the place to count. Found in reviews: OpenCode's database under another name,
 * each profile of Hermes, and Antigravity's chats in Orca were not looked at (Gemini, all agents, 3).
 *
 * `isGuess`: no source says so that was at hand, neither Orca's nor the agent's. If the file is really elsewhere, the test
 * still passes and says nothing about that agent, so these are to be compared with a computer that has it:
 * the table `auth_credentials` in OMP's `agent.db`, the table `auth_kv` in `data.sqlite3` of Kiro's command, Amazon's
 * `sso/cache`, `.qoder/.auth`, and any login at all of Muse and Jcode. ZCode encrypts what it keeps in `credentials.json`, and
 * several can use the key store of the system: such a key is known by its shape alone, and no test can say otherwise.
 */
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { put } from './agent-sample.mjs'

/** What no rule takes for a key by its shape: only who has read the agent's file knows it. */
const keyOf = (nth) => `Rt7-Qx81-Lm44-Zp90-K${String(nth).padStart(3, '0')}z`

const json = (value) => (file, key) => put(file, JSON.stringify(value(key), null, 2))
const text = (words) => (file, key) => put(file, words(key))
const [token, inServer, alone] = [json((key) => ({ access_token: key })), json((key) => ({ mcpServers: { db: { command: 'x', env: { DB_API_KEY: key } } } })), text((key) => `${key}\n`)]
const [toml, yaml, variable] = [text((key) => `model = "m"\n[provider]\napi_key = "${key}"\n`), text((key) => `providers:\n  relay:\n    apiKey: ${key}\n`), text((key) => `RELAY_API_KEY=${key}\n`)]
/** A database with a table for logins, and one with what somebody asked: nobody may read that. */
const database = (table, columns, values) => (file, key) => {
  mkdirSync(path.dirname(file), { recursive: true })
  const it = new DatabaseSync(file)
  it.exec(`CREATE TABLE ${table} (${columns}); CREATE TABLE message (id TEXT, data TEXT); INSERT INTO message VALUES ('m', '${JSON.stringify({ text: UNSHARED, token: 'Rt7-Qx81-Lm44-Zp90-Other' })}')`)
  it.prepare(`INSERT INTO ${table} VALUES (${values(key).map(() => '?').join()})`).run(...values(key))
  it.close()
}
/** Stands in a conversation of such a database. */
export const UNSHARED = '没共享的会话里说的话'

const credential = database('credential', 'id TEXT, integration_id TEXT, value TEXT', (key) => ['c1', 'relay', JSON.stringify({ type: 'api', key })])
const orca = (...way) => ['.config', 'orca', ...way]

/** `[agent, way to the file in the home folder, what writes it, more]`; a variable names a folder in the home folder. @type {[string, string[], (file: string, key: string) => void, { env?: Record<string, string>, isGuess?: true }?][]} */
const PLACES = [
  ['claude', ['.claude', '.credentials.json'], json((key) => ({ claudeAiOauth: { accessToken: key } }))],
  ['claude', ['.claude', 'settings.json'], json((key) => ({ env: { ANTHROPIC_AUTH_TOKEN: key } }))],
  ['claude', ['.claude.json'], inServer],
  ['claude', ['.claude-accounts', 'second', '.credentials.json'], token],
  ['claude', ['elsewhere', '.credentials.json'], token, { env: { CLAUDE_CONFIG_DIR: 'elsewhere' } }],
  ['codex', ['.codex', 'auth.json'], token],
  ['codex', ['.codex', 'config.toml'], toml],
  ['codex', ['.codex', '.env'], variable],
  ['codex', orca('codex-accounts', 'a1', 'home', 'auth.json'), token],
  ['codex', ['elsewhere', 'auth.json'], token, { env: { CODEX_HOME: 'elsewhere' } }],
  ['gemini', ['.gemini', 'oauth_creds.json'], token],
  ['gemini', ['.gemini', '.env'], variable],
  ['gemini', ['.gemini', 'settings.json'], inServer],
  ['gemini', ['elsewhere', '.gemini', 'oauth_creds.json'], token, { env: { GEMINI_CLI_HOME: 'elsewhere' } }],
  ['antigravity', ['.gemini', 'antigravity-cli', 'antigravity-oauth-token'], token],
  ['antigravity', ['.gemini', 'antigravity-cli', 'antigravity-oauth-token-unified'], alone],
  ['antigravity', orca('antigravity-chat', 'antigravity-acp', 'antigravity-oauth-token'), token],
  ['antigravity', orca('agy-sessions', 'slot-1', 'antigravity-oauth-token'), token],
  ['antigravity', orca('antigravity-profiles', 'a1', 'antigravity-cli', 'antigravity-oauth-token'), token],
  ['cursor', ['.config', 'cursor', 'auth.json'], token],
  ['cursor', ['.cursor', 'mcp.json'], inServer],
  ['cursor', ['elsewhere', 'cli-config.json'], token, { env: { CURSOR_CONFIG_DIR: 'elsewhere' } }],
  ['cursor', ['.config', 'Cursor', 'User', 'globalStorage', 'state.vscdb'], database('ItemTable', 'key TEXT UNIQUE, value BLOB', (key) => ['cursorAuth/accessToken', key])],
  ['dsh', ['.dsh', '.credentials.yaml'], text((key) => `version: 1\nrefs:\n  DEEPSEEK_API_KEY: ${key}\n`)],
  ['dsh', ['.dsh', 'storages', 'settings.json'], json((key) => ({ relay: { apiKey: key } }))],
  ['dsh', ['.dsh', 'profiles', 'acp', 'cordis.patch.yml'], yaml],
  ['dsh', ['elsewhere', '.env'], variable, { env: { DSH_HOME: 'elsewhere' } }],
  ['opencode', ['.local', 'share', 'opencode', 'auth.json'], json((key) => ({ relay: { type: 'api', key } }))],
  ['opencode', ['.local', 'share', 'opencode', 'mcp-auth.json'], token],
  ['opencode', ['.config', 'opencode', 'opencode.json'], json((key) => ({ provider: { relay: { options: { baseURL: 'https://relay.example.com/v1', apiKey: key } } } }))],
  ['opencode', ['.config', 'opencode', 'opencode.jsonc'], text((key) => `// mine\n{ "provider": { "relay": { "options": { "apiKey": "${key}", } } } }\n`)],
  ['opencode', ['.local', 'share', 'opencode', 'opencode.db'], credential],
  ['opencode', ['.local', 'share', 'opencode', 'custom.db'], credential, { env: { OPENCODE_DB: '=custom.db' } }],
  ['opencode', ['db', 'opencode.sqlite3'], credential, { env: { OPENCODE_DB: 'db/opencode.sqlite3' } }],
  ['opencode', ['db', 'mine'], credential, { env: { OPENCODE_DB: 'db/mine' } }],
  ['opencode', orca('managed-data-accounts', 'opencode', 'a1', 'data', 'opencode', 'opencode.db'), credential],
  ['opencode2', ['.local', 'share', 'opencode', 'opencode.db'], credential],
  ['opencode2', ['elsewhere', 'opencode', 'auth.json'], token, { env: { XDG_DATA_HOME: 'elsewhere' } }],
  ['copilot', ['.copilot', 'config.json'], text((key) => `// This file is managed automatically.\n{ "copilotTokens": { "https://github.com:ann": "${key}", }, }\n`)],
  ['copilot', ['.copilot', 'mcp-config.json'], inServer],
  ['copilot', ['elsewhere', 'config.json'], token, { env: { COPILOT_HOME: 'elsewhere' } }],
  ['pi', ['.pi', 'agent', 'auth.json'], token],
  ['pi', ['.pi', 'agent', 'models.json'], json((key) => ({ providers: { relay: { apiKey: key } } }))],
  ['pi', ['elsewhere', 'auth.json'], token, { env: { PI_CODING_AGENT_DIR: 'elsewhere' } }],
  ['omp', ['.omp', 'agent', 'models.yml'], yaml],
  ['omp', ['.omp', 'profiles', 'work', 'agent', 'models.yaml'], yaml],
  ['omp', ['.omp', 'agent', 'agent.db'], database('auth_credentials', 'id INTEGER, provider TEXT, data TEXT', (key) => [1, 'relay', JSON.stringify({ access: key, refresh: 'x' })]), { isGuess: true }],
  ['omp', ['elsewhere', 'omp', 'agent.db'], database('auth_credentials', 'id INTEGER, provider TEXT, data TEXT', (key) => [1, 'relay', JSON.stringify({ apiKey: key })]), { env: { XDG_DATA_HOME: 'elsewhere' }, isGuess: true }],
  ['prime-agent', ['.prime', 'agent', 'auth.json'], token],
  ['prime-agent', ['elsewhere', 'auth.json'], token, { env: { PRIME_AGENT_CODING_AGENT_DIR: 'elsewhere' } }],
  ['openclaw', ['.openclaw', 'openclaw.json'], json((key) => ({ gateway: { auth: { token: key } } }))],
  ['openclaw', ['.openclaw', 'agents', 'main', 'agent', 'auth-profiles.json'], token],
  ['openclaw', ['.openclaw', 'credentials', 'oauth.json'], token],
  ['openclaw', ['.clawdbot', 'clawdbot.json'], token],
  ['openclaw', ['elsewhere', 'openclaw.json'], token, { env: { OPENCLAW_STATE_DIR: 'elsewhere' } }],
  ['grok', ['.grok', 'auth.json'], token],
  ['grok', ['.grok', 'config.toml'], toml],
  ['grok', ['elsewhere', 'auth.json'], token, { env: { GROK_HOME: 'elsewhere' } }],
  ['droid', ['.factory', 'auth.json'], token],
  ['droid', ['.factory', 'mcp.json'], inServer],
  ['droid', ['elsewhere', '.factory', 'auth.json'], token, { env: { FACTORY_HOME_OVERRIDE: 'elsewhere' } }],
  ['kimi', ['.kimi-code', 'credentials', 'kimi-code.json'], token],
  ['kimi', ['.kimi-code', 'config.toml'], toml],
  ['kimi', ['elsewhere', 'credentials', 'kimi-code.json'], token, { env: { KIMI_CODE_HOME: 'elsewhere' } }],
  ['qoder', ['.qoder', 'settings.json'], inServer],
  ['qoder', ['.qoder', '.auth', 'user'], alone, { isGuess: true }],
  ['qoder', ['elsewhere', '.qoder', 'settings.json'], token, { env: { QODER_CLI_HOME: 'elsewhere' } }],
  ['codebuddy', ['.codebuddy', 'settings.json'], token],
  ['codebuddy', ['elsewhere', 'settings.json'], token, { env: { CODEBUDDY_CONFIG_DIR: 'elsewhere' } }],
  ['hermes', ['.hermes', 'auth.json'], token],
  ['hermes', ['.hermes', '.env'], variable],
  ['hermes', ['.hermes', 'config.yaml'], yaml],
  ['hermes', ['.hermes', 'profiles', 'work', '.env'], variable],
  ['hermes', ['elsewhere', 'profiles', 'work', 'auth.json'], token, { env: { HERMES_HOME: 'elsewhere/profiles/home' } }],
  ['hermes', ['elsewhere', 'hermes', 'auth.json'], token, { env: { LOCALAPPDATA: 'elsewhere' } }],
  ['zcode', ['.zcode', 'v2', 'provider_config.json'], json((key) => ({ providers: [{ apiKey: key }] }))],
  ['zcode', ['.zcode', 'cli', 'config.json'], token],
  ['zcode', ['elsewhere', '.zcode', 'v2', 'credentials.json'], token, { env: { ZCODE_DATA_BASE_DIR: 'elsewhere' } }],
  ['zcode', ['mine', 'providers'], token, { env: { ZCODE_PERSONAL_PROVIDER_CONFIG_FILE: 'mine/providers' } }],
  ['devin', ['.local', 'share', 'devin', 'credentials.toml'], text((key) => `windsurf_api_key = "${key}"\n`)],
  ['devin', orca('managed-data-accounts', 'devin', 'a1', 'data', 'devin', 'credentials.toml'), toml],
  ['devin', ['elsewhere', 'credentials.toml'], toml, { env: { DEVIN_HOME: 'elsewhere/cli' } }],
  ['rovo', ['.rovodev', 'config.yml'], yaml],
  ['cline', ['.cline', 'data', 'secrets.json'], json((key) => ({ openRouterApiKey: key }))],
  ['cline', ['.cline', 'data', 'settings', 'providers.json'], token],
  ['cline', ['elsewhere', 'secrets.json'], token, { env: { CLINE_DATA_DIR: 'elsewhere' } }],
  ['muse', ['.local', 'share', 'muse', 'auth.json'], token, { isGuess: true }],
  ['muse', ['.config', 'muse', 'settings.json'], inServer],
  ['jcode', ['.jcode', 'config.toml'], toml],
  ['jcode', ['elsewhere', 'auth.json'], token, { env: { JCODE_HOME: 'elsewhere' }, isGuess: true }],
  ['kiro', ['.kiro', 'settings', 'mcp.json'], inServer],
  ['kiro', ['.local', 'share', 'kiro-cli', 'data.sqlite3'], database('auth_kv', 'key TEXT, value TEXT', (key) => ['kirocli:social:token', JSON.stringify({ access_token: key })]), { isGuess: true }],
  ['kiro', ['.aws', 'sso', 'cache', '0f1e2d3c.json'], json((key) => ({ accessToken: key, region: 'us-east-1' })), { isGuess: true }]
]

/**
 * `write(home)` puts it there; `env(home)` gives the variables, each with the whole way to the folder that it names. One that
 * begins with `=` stands as it is.
 */
export const KEYS = PLACES.map(([agent, way, write, { env = {}, isGuess = false } = {}], nth) => ({
  agent, isGuess, key: keyOf(nth), at: `${way.join('/')}${Object.keys(env).length > 0 ? `, by ${Object.keys(env)}` : ''}`,
  write: (home) => write(path.join(home, ...way), keyOf(nth)),
  env: (home) => Object.fromEntries(Object.entries(env).map(([name, value]) => [name, value.startsWith('=') ? value.slice(1) : path.join(home, value)]))
}))
