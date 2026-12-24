/**
 * The MCP servers that the agents on a computer have in their own files, each once. Reading starts nothing. What is read
 * with its keys stays in this program; for a list, only the card of a server goes on (`card.mjs`), on which there are none.
 */
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isOrcasOwn, ownFiles, projectFiles, serverIn } from './agent-files.mjs'
import { readSettings, under } from './edit.mjs'

/** @typedef {import('./card.mjs').McpServer} McpServer */
/**
 * `agents`: in whose files it stands. `odd`: see `serverIn`. `project`: it stands in a file of one, and comes with its
 * code; or, with `folder`, this person has it for that folder alone.
 * @typedef {{ key: string, name: string, server: McpServer, agents: string[], files: string[], isOff: boolean, odd?: string, project?: string, folder?: string }} FoundServer
 */

/** @param {{ name: string, server: McpServer }} one */
const keyOf = ({ name, server }) => createHash('sha256').update(JSON.stringify([name, 'url' in server ? [server.url, Object.entries(server.headers).sort()] : [server.command, server.args, Object.entries(server.env).sort()]])).digest('hex').slice(0, 16)

/** What a file says, by the time and size that it had then: Claude Code's is large, and is asked for with every look. */
const read = new Map()
/** @param {Pick<import('./agent-files.mjs').AgentFile, 'file' | 'format'>} where @returns {Promise<Record<string, any> | null>} */
export async function settingsIn({ file, format }) {
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) return null
  const known = read.get(file)
  if (known?.mtimeMs === info.mtimeMs && known.size === info.size) return known.settings
  // One that cannot be read, or is empty, counts as if nothing were in it: it does not hide what is in the others.
  const settings = await readFile(file, 'utf8').then((text) => readSettings(text, format), () => null)
  read.set(file, { mtimeMs: info.mtimeMs, size: info.size, settings })
  return settings
}

/**
 * @param {{ folder: string, name: string }[]} projects
 * @returns {Promise<{ servers: FoundServer[], accounts: string[] }>} `accounts`: the names of what is connected to an account of Claude's, on no computer
 */
export async function findServers(projects, { env = process.env, home = homedir() } = {}) {
  const found = []
  const accounts = new Set()
  const add = (where, name, raw, more = {}) => {
    const one = serverIn(raw, where.dialect)
    if (one && !isOrcasOwn(one.server)) found.push({ name, agents: [where.agent], files: [where.file], ...one, ...(where.project && { project: where.project }), ...more })
  }
  for (const where of [...ownFiles(env, home), ...projects.flatMap(projectFiles)]) {
    const settings = await settingsIn(where)
    if (!settings) continue
    const own = under(settings, where.under) ?? {}
    // OpenCode 2 has them one step further down.
    const servers = where.dialect === 'opencode' && own.servers && typeof own.servers.type !== 'string' ? own.servers : own
    for (const [name, raw] of Object.entries(Object(servers))) add(where, name, raw)
    if (where.agent !== 'claude' || where.project) continue
    for (const name of Array.isArray(settings.claudeAiMcpEverConnected) ? settings.claudeAiMcpEverConnected : []) if (typeof name === 'string') accounts.add(name.replace(/^claude\.ai /, ''))
    // What somebody has for one folder alone stands in the same file.
    for (const [folder, project] of Object.entries(Object(settings.projects))) {
      for (const [name, raw] of Object.entries(Object(project?.mcpServers))) add(where, name, raw, { project: path.basename(folder), folder })
    }
  }
  /** @type {Map<string, FoundServer>} */
  const once = new Map()
  for (const one of found) {
    const key = `${keyOf(one)}${one.project ? ` ${one.project}` : ''}`
    const known = once.get(key)
    if (!known) once.set(key, { ...one, key: createHash('sha256').update(key).digest('hex').slice(0, 16) })
    else {
      known.agents = [...new Set([...known.agents, ...one.agents])]
      known.files = [...new Set([...known.files, ...one.files])]
      known.isOff &&= one.isOff
    }
  }
  return { servers: [...once.values()], accounts: [...accounts] }
}

