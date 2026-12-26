/**
 * Orca's own list of MCP servers: added once, and all agents in Orca have them. Orca keeps their keys and signs in to them.
 * Neither the plugin interface nor the `orca` command can add one (host API 1.10), so it is asked as its settings page asks
 * it (`mcpServers.*` in src/main/runtime/rpc/methods/mcp-servers.ts of its source, commit 302b45e6e3). That is no promise of
 * Orca's: where it does not say that it can, or answers otherwise than here, the server goes into the files of the agents.
 *
 * What is sent there can have keys in it. It goes over the connection of this person's own Orca, and into no log.
 */
import type { McpServer } from '../../host/mcp/card.mjs'
import { OrcaCommandError } from '../orca-command'
import type { askRuntime } from '../orca-runtime'
import type { Tried } from './protocol'

/** What Orca says of itself when it has such a list. */
const HAS_LIST = 'mcp-servers.v1'
/** Adding one has Orca ask its address whether one signs in there; to check one is to start it. */
const [LIMIT, ADD_LIMIT, CHECK_LIMIT] = [10_000, 40_000, 90_000]

export type InOrca = { id: string; name: string; transport: 'http' | 'command'; detail: string; signIn?: unknown; plugin?: { name: string } }
type Row = { key: string; value: string } | { key: string; keep: true }
type Config = { name: string; url: string; transport: 'http'; headers: Row[] } | { name: string; command: string; args: string[]; env: Row[] }
type Details = { id: string; version: string; server: { name: string; url: string; headers: { key: string }[] } | { name: string; command: string; args: string[]; env: { key: string }[] } }

export class OrcaServers {
  readonly #ask: typeof askRuntime

  constructor(ask: typeof askRuntime) {
    this.#ask = ask
  }

  /** null: this Orca has no such list, or cannot be asked. */
  async list(): Promise<InOrca[] | null> {
    const { capabilities = [] } = await this.#ask<{ capabilities?: string[] }>('status.get', undefined, LIMIT).catch(() => ({ capabilities: [] }))
    if (!capabilities.includes(HAS_LIST)) return null
    const said = await this.#ask<{ servers?: InOrca[] }>('mcpServers.list', {}, LIMIT).catch(() => null)
    return Array.isArray(said?.servers) ? said.servers : null
  }

  /** What it starts or where it goes, with the names of what is kept for it, and nothing of what that is. */
  async about(id: string): Promise<McpServer> {
    const { server } = await this.#ask<Details>('mcpServers.details', { id }, LIMIT)
    const names = (rows: { key: string }[]) => Object.fromEntries(rows.map(({ key }) => [key, '']))
    return 'url' in server ? { url: server.url, headers: names(server.headers) } : { command: server.command, args: server.args, env: names(server.env) }
  }

  /** @returns what Orca calls it from now on */
  async add(name: string, server: McpServer): Promise<string> {
    const { server: added } = await this.#ask<{ server: InOrca }>('mcpServers.add', { config: configOf(name, server) }, ADD_LIMIT)
    return added.id
  }

  /**
   * Another version in the place of the one that is there. What this person filled in before stays, as far as it is not in
   * `server` anew: Orca keeps it only while the program, or the place that the address leads to, is the same.
   */
  async replace(id: string, server: McpServer): Promise<void> {
    const { version, server: before } = await this.#ask<Details>('mcpServers.details', { id }, LIMIT)
    await this.#ask('mcpServers.update', { id, version, config: configOf(before.name, server) }, ADD_LIMIT)
  }

  async remove(id: string): Promise<void> {
    await this.#ask('mcpServers.remove', { id }, LIMIT).catch((error: OrcaCommandError) => {
      if (error.code !== 'mcp_server_gone') throw error
    })
  }

  /** Has Orca get through to it, with what is kept for it. */
  async check(id: string): Promise<Tried> {
    const { problems } = await this.#ask<{ problems: Record<string, { kind: string; detail?: string }> }>('mcpServers.problems', { agent: 'claude', ids: [id] }, CHECK_LIMIT)
    const problem = problems[id]
    if (!problem) return { kind: 'checked' }
    return problem.kind === 'sign-in' ? { kind: 'login' } : { kind: 'odd', said: (problem.detail ?? '').slice(0, 500) }
  }

  /** @returns where this person signs in, in their browser; Orca itself waits for them to come back from there */
  async signIn(id: string): Promise<string> {
    const said = await this.#ask<{ state: string; authorizationUrl?: string }>('mcpServers.signIn.start', { id, mode: 'routed' }, ADD_LIMIT)
    if (said.state !== 'waiting' || !said.authorizationUrl) throw new Error('Orca 没有给出登录的地址。到 Orca 的“设置 → MCP 服务器”里点它的“登录”')
    return said.authorizationUrl
  }
}

/** One whose value is '' is kept there as it is. */
function configOf(name: string, server: McpServer): Config {
  const rows = (values: Record<string, string>): Row[] => Object.entries(values).map(([key, value]) => (value === '' ? { key, keep: true } : { key, value }))
  return 'url' in server ? { name, url: server.url, transport: 'http', headers: rows(server.headers) } : { name, command: server.command, args: server.args, env: rows(server.env) }
}
