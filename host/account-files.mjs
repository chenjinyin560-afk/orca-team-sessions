/**
 * In which files each agent keeps whose account it runs with, and the keys for that. What is in them: agent-accounts.mjs.
 *
 * All files of an agent's own folders are looked at whose name says so. What it calls them, a next version changes, and what
 * it keeps beside its login, as the keys of the servers that it talks to, has names of its own: one that is looked at for
 * nothing costs nothing, and one that is missed gives a key away. So an agent's entry has its folders, wherever this person
 * or Orca has put them, and only those files that have another name. An agent that can be started with another home finds its
 * login in that one, and its sessions may be found all the same: so the usual folder is always among them.
 */
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { accountFrom } from './agent-accounts.mjs'
import { codexHomes, orcaFolders, orcasAccounts } from './agent-homes.mjs'
import { NOT_THERE } from './env-files.mjs'
import { childFolders, claudeDirs } from './files.mjs'

const TELLS = /auth|cred|secret|token|account|config|setting|provider|model|mcp|api[_-]?key|\.env/i
/** What is no settings, or not whole: conversations, notes, programs, and what was read from elsewhere. */
const TELLS_NOTHING = /\.(?:jsonl|log|lock|md|tmp|sh|ps1|py|[cm]?[jt]sx?|db|sqlite3?|html|css)(?:[-.]|$)|cache|schema/i
/** A folder of an agent's in which there is nothing else, whatever it is called there. */
const OF_LOGINS = /auth|credential|secret|token|account/i

const home = (...names) => path.join(homedir(), ...names)
const inEach = (folders, ...names) => folders.map((folder) => path.join(folder, ...names))
const eachIn = (folders) => folders.flatMap(childFolders)
/** Where this person has put something instead; nowhere, if they did not say. */
function putAt(variable, ...names) {
  const there = process.env[variable]?.trim().replace(/^~(?=[\\/]|$)/, homedir())
  return there && path.isAbsolute(there) ? [path.join(there, ...names)] : []
}
/** Where programs keep what is their own, on each system. */
const shared = () => [...putAt('APPDATA'), home('AppData', 'Roaming'), home('Library', 'Application Support')]
const dataFolders = () => [home('.local', 'share'), ...putAt('XDG_DATA_HOME'), ...shared()]
const configFolders = () => [home('.config'), ...putAt('XDG_CONFIG_HOME'), ...shared()]

/** @typedef {{ folders: string[], files?: import('./agent-accounts.mjs').AccountFile[] }} Places */
/** By Orca's names of the agents. @type {Record<string, () => Places | Promise<Places>>} */
const PLACES = {
  claude: () => ({ folders: [home('.claude'), ...claudeDirs()], files: [home(), home('.claude'), ...claudeDirs()].map((folder) => ({ file: path.join(folder, '.claude.json'), only: ['oauthAccount', 'primaryApiKey', 'mcpServers'] })) }),
  // What Orca keeps of Codex's own login while an account of Orca's is chosen stands beside its homes.
  codex: () => ({ folders: codexHomes(), files: inEach(orcaFolders(), 'codex-runtime-home', 'system-default-auth.json') }),
  gemini: () => ({ folders: [home('.gemini'), ...putAt('GEMINI_CLI_HOME', '.gemini')] }),
  antigravity: antigravitys,
  // Its editor and its command share one login; the editor has it in the database of its window.
  cursor: () => ({
    folders: [home('.cursor'), ...putAt('CURSOR_CONFIG_DIR'), ...inEach(configFolders(), 'cursor'), ...inEach(configFolders(), 'Cursor')],
    files: inEach(configFolders(), 'Cursor', 'User', 'globalStorage', 'state.vscdb')
  }),
  dsh: () => {
    const homes = [home('.dsh'), ...putAt('DSH_HOME')]
    const parts = [...homes, ...inEach(homes, 'storages'), ...eachIn(inEach(homes, 'profiles'))]
    return { folders: parts, files: [...inEach(homes, '.anonymous-user-id'), ...inEach(parts, 'cordis.patch.yml')] }
  },
  opencode: opencodes,
  opencode2: opencodes,
  copilot: () => ({ folders: [home('.copilot'), ...putAt('COPILOT_HOME')] }),
  pi: () => ({ folders: [home('.pi'), home('.pi', 'agent'), ...putAt('PI_CODING_AGENT_DIR')] }),
  omp: () => {
    const roots = [home('.omp'), ...(process.env.PI_CONFIG_DIR ? [home(process.env.PI_CONFIG_DIR)] : []), ...inEach(dataFolders(), 'omp')]
    const each = [...roots, ...eachIn(inEach(roots, 'profiles'))]
    const folders = [...each, ...inEach(each, 'agent'), ...putAt('OMP_CODING_AGENT_DIR'), ...putAt('PI_CODING_AGENT_DIR')]
    return { folders, files: inEach(folders, 'agent.db') }
  },
  'prime-agent': () => ({ folders: [home('.prime'), home('.prime', 'agent'), ...putAt('PRIME_AGENT_CODING_AGENT_DIR')] }),
  // It had other names before, and still reads what is there.
  openclaw: () => {
    const homes = [...['.openclaw', '.clawdbot', '.moltbot'].map((name) => home(name)), ...putAt('OPENCLAW_STATE_DIR')]
    return { folders: [...homes, ...inEach(eachIn(inEach(homes, 'agents')), 'agent')], files: ['openclaw.json', 'clawdbot.json', 'moltbot.json'].flatMap((name) => inEach(homes, name)) }
  },
  grok: () => ({ folders: [home('.grok'), ...putAt('GROK_HOME')] }),
  droid: () => ({ folders: [home('.factory'), ...putAt('FACTORY_HOME_OVERRIDE', '.factory')] }),
  kimi: () => ({ folders: [home('.kimi-code'), ...putAt('KIMI_CODE_HOME')] }),
  qoder: () => ({ folders: [home('.qoder'), ...putAt('QODER_CONFIG_DIR'), ...putAt('QODER_CLI_HOME', '.qoder')] }),
  codebuddy: () => ({ folders: [home('.codebuddy'), ...putAt('CODEBUDDY_CONFIG_DIR')] }),
  // Each of its profiles has a login of its own, and the variable can name one of them: the others are beside it.
  hermes: () => {
    const homes = [home('.hermes'), ...putAt('LOCALAPPDATA', 'hermes'), home('AppData', 'Local', 'hermes'), ...putAt('HERMES_HOME').flatMap((one) => [one, one.replace(/[\\/]profiles[\\/][^\\/]+[\\/]?$/, '')])]
    return { folders: [...homes, ...eachIn(inEach(homes, 'profiles'))] }
  },
  zcode: () => {
    const homes = [home('.zcode'), ...putAt('ZCODE_DATA_BASE_DIR', '.zcode')]
    return { folders: [...homes, ...inEach(homes, 'v2'), ...inEach(homes, 'cli')], files: putAt('ZCODE_PERSONAL_PROVIDER_CONFIG_FILE') }
  },
  devin: () => {
    const homes = [...inEach([...dataFolders(), ...configFolders()], 'devin'), ...putAt('DEVIN_HOME', '..'), ...orcasAccounts('devin')]
    return { folders: [...homes, ...inEach(homes, 'cli'), ...putAt('DEVIN_HOME')] }
  },
  rovo: () => ({ folders: [home('.rovodev'), ...inEach(configFolders(), 'acli')] }),
  cline: () => {
    const homes = [home('.cline'), ...putAt('CLINE_DIR')]
    const data = [...inEach(homes, 'data'), ...putAt('CLINE_DATA_DIR')]
    return { folders: [...homes, ...data, ...inEach(data, 'settings')] }
  },
  muse: () => ({ folders: [...inEach(dataFolders(), 'muse'), ...inEach(configFolders(), 'muse')] }),
  jcode: () => ({ folders: [home('.jcode'), ...putAt('JCODE_HOME'), ...inEach(configFolders(), 'jcode')] }),
  // Its command has the login in a database, its editor where Amazon's own tools have theirs.
  kiro: async () => {
    const homes = [home('.kiro'), ...putAt('KIRO_HOME')]
    return { folders: [...homes, ...inEach(homes, 'settings')], files: [...inEach(dataFolders(), 'kiro-cli', 'data.sqlite3'), ...await filesIn(home('.aws', 'sso', 'cache'))] }
  }
}

/** Its command and its editors have each a folder in Gemini's. Orca's chats with it have a home of their own, and each a copy of the login; and so has each account that Orca keeps. */
function antigravitys() {
  const [gemini, chats] = [home('.gemini'), inEach(orcaFolders(), 'antigravity-chat')]
  const own = childFolders(gemini).filter((folder) => path.basename(folder).startsWith('antigravity'))
  const accounts = eachIn(inEach(orcaFolders(), 'antigravity-profiles'))
  return { folders: [gemini, path.join(gemini, 'config'), ...own, ...chats, ...eachIn(chats), ...eachIn(inEach(orcaFolders(), 'agy-sessions')), ...accounts, ...eachIn(accounts)] }
}

/** OpenCode has its keys in files, and since its second version in the database of its sessions, which can have any name. Providers can stand in its settings with theirs. */
async function opencodes() {
  const data = [...inEach(dataFolders(), 'opencode'), ...orcasAccounts('opencode')]
  const chosen = process.env.OPENCODE_DB?.trim()
  const named = await Promise.all(data.map(async (folder) => (await readdir(folder).catch(() => [])).filter((name) => /^opencode.*\.db$/.test(name)).map((name) => path.join(folder, name))))
  const selected = !chosen || chosen === ':memory:' ? [] : path.isAbsolute(chosen) ? [chosen] : inEach(data, chosen)
  const settings = ['opencode.json', 'opencode.jsonc'].flatMap((name) => inEach(configFolders(), 'opencode', name))
  return { folders: [...data, ...inEach(configFolders(), 'opencode')], files: [...named.flat(), ...selected, ...settings] }
}

/** Whose account an agent runs with on this computer, and with which keys: a record that a cleaner can learn from. */
export async function accountOf(kind) {
  const { folders = [], files = [] } = await PLACES[kind]?.() ?? {}
  const found = await Promise.all([...new Set(folders)].map(tellingIn))
  const named = files.map((one) => (typeof one === 'string' ? { file: one } : one))
  return accountFrom([...new Map([...found.flat().map((file) => ({ file })), ...named].map((one) => [one.file, one])).values()])
}

/** The files of a folder that may tell of an account. Of one that may not be looked into, one that would be there: whoever reads that says that it cannot be read. */
async function tellingIn(folder) {
  const entries = await readdir(folder, { withFileTypes: true }).catch(({ code }) => (NOT_THERE.has(code) ? [] : null))
  if (entries === null) return [path.join(folder, 'auth.json')]
  const inside = await Promise.all(entries.filter((entry) => entry.isDirectory() && OF_LOGINS.test(entry.name)).map(({ name }) => filesIn(path.join(folder, name))))
  return [...entries.filter((entry) => !entry.isDirectory() && TELLS.test(entry.name) && !TELLS_NOTHING.test(entry.name)).map(({ name }) => path.join(folder, name)), ...inside.flat()]
}

const filesIn = async (folder) => (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((entry) => !entry.isDirectory() && !TELLS_NOTHING.test(entry.name)).map(({ name }) => path.join(folder, name))

/** Tells whose account an agent runs with, before anything is cleaned that was said with it; and again when that is another: it signs in anew every hour or so. */
export class SignIns {
  #kind
  #last = ''

  constructor(kind) {
    this.#kind = kind
  }

  /** @returns {Promise<import('./claude-transcript.mjs').Part[]>} */
  async news() {
    const record = await accountOf(this.#kind)
    const now = JSON.stringify(record)
    if (now === this.#last) return []
    this.#last = now
    return [{ ids: [], record, change: null }]
  }
}
