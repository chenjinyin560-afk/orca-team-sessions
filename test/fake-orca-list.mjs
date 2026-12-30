/**
 * The part of a running Orca that keeps MCP servers in a list of its own (`mcpServers.*`), as a plugin gets to it: over a
 * socket, with the key that lies in Orca's folder. It gives nobody the value of a key, forgets those of a server that
 * another one takes the place of, and can be made to break off before or after it does something.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'

const rowsOf = (config) => config.env ?? config.headers ?? []
const targetOf = (config) => ('url' in config ? new URL(config.url).host : config.command)

/** @param {string} folder what ORCA_USER_DATA_PATH says @param {{ name: string, command?: string, args?: string[], url?: string, env?: Record<string, string>, headers?: Record<string, string> }[]} [before] what its owner has in the list */
export async function orcaWithList(folder, before = []) {
  mkdirSync(folder, { recursive: true })
  const asConfig = ({ env, headers, ...one }) => ({ ...one, ...(one.url ? { transport: 'http', headers: Object.entries(headers ?? {}).map(([key, value]) => ({ key, value })) } : { env: Object.entries(env ?? {}).map(([key, value]) => ({ key, value })) }) })
  const orca = {
    /** @type {{ id: string, version: string, config: any }[]} all that it has, with its keys */
    servers: before.map((one, nth) => ({ id: `own-${nth}`, version: 'v1', config: asConfig(one) })),
    /** What was asked of it, but for what only reads. @type {{ method: string, params: any }[]} */
    did: [],
    /** The methods that it was asked for, also where it went off instead. @type {string[]} */
    asked: [],
    /** 'before': it goes off before it does what is asked for with this method; 'after': right after that; 'refuses': it says no. @type {Record<string, 'before' | 'after' | 'refuses'>} */
    breaks: {},
    /** false: a version of Orca that has no such list. */
    hasList: true,
    named: (name) => orca.servers.find(({ config }) => config.name === name),
    /** The environment or the headers that one is started with. */
    keysOf: (name) => Object.fromEntries(rowsOf(orca.named(name)?.config ?? {}).map(({ key, value }) => [key, value])),
    end: () => {}
  }
  const refuse = (code) => { throw Object.assign(new Error(code), { code }) }
  const found = (id) => orca.servers.find((one) => one.id === id) ?? refuse('mcp_server_gone')
  const METHODS = {
    'status.get': () => ({ capabilities: orca.hasList ? ['mcp-servers.v1'] : [] }),
    'window.list': () => ({ windows: [] }),
    'mcpServers.list': () => ({ servers: orca.servers.map(({ id, config }) => ({ id, name: config.name, transport: config.url ? 'http' : 'command', detail: config.url ?? [config.command, ...config.args].join(' ') })) }),
    'mcpServers.details': ({ id }) => {
      const { version, config } = found(id)
      const { env, headers, ...rest } = config
      const names = (rows) => rows.map(({ key }) => ({ key }))
      return { id, version, server: { ...rest, ...(env && { env: names(env) }), ...(headers && { headers: names(headers) }) } }
    },
    'mcpServers.add': ({ config }) => {
      if (orca.named(config.name)) refuse('mcp_server_name_taken')
      const one = { id: randomUUID(), version: randomUUID(), config }
      orca.servers.push(one)
      return { server: { id: one.id, name: config.name } }
    },
    'mcpServers.update': ({ id, version, config }) => {
      const one = found(id)
      if (one.version !== version) refuse('mcp_server_changed')
      const known = new Map(targetOf(one.config) === targetOf(config) ? rowsOf(one.config).map(({ key, value }) => [key, value]) : [])
      const filled = (rows) => rows.map(({ key, value, keep }) => ({ key, value: keep ? known.get(key) ?? refuse('mcp_server_value_needed') : value }))
      Object.assign(one, { version: randomUUID(), config: { ...config, ...(config.env && { env: filled(config.env) }), ...(config.headers && { headers: filled(config.headers) }) } })
      return { server: { id } }
    },
    'mcpServers.remove': ({ id }) => {
      orca.servers.splice(orca.servers.indexOf(found(id)), 1)
      return {}
    },
    'mcpServers.problems': () => ({ problems: {} })
  }
  const endpoint = path.join(folder, 'o.sock')
  const sockets = new Set()
  const listener = createServer((socket) => {
    sockets.add(socket)
    let text = ''
    socket.setEncoding('utf8').on('error', () => {}).on('close', () => sockets.delete(socket)).on('data', (piece) => {
      text += piece
      if (!text.endsWith('\n')) return
      const { id, method, params = {} } = JSON.parse(text)
      const how = orca.breaks[method]
      orca.asked.push(method)
      if (how === 'before') return // it goes off: nobody answers any more
      const say = (said) => socket.write(`${JSON.stringify({ id, ...said })}\n`)
      try {
        if (how === 'refuses') refuse('mcp_server_invalid')
        const result = METHODS[method] ? METHODS[method](params) : refuse('method_not_found')
        if (/\.(?:add|update|remove)$/.test(method)) orca.did.push({ method, params })
        if (how !== 'after') say({ ok: true, result })
      } catch (error) {
        say({ ok: false, error: { code: error.code ?? 'failed', message: error.message } })
      }
    })
  })
  await new Promise((resolve) => listener.listen(endpoint, resolve))
  writeFileSync(path.join(folder, 'orca-runtime.json'), JSON.stringify({ runtimeId: 'r', pid: process.pid, authToken: 'for tests', transports: [{ kind: 'unix', endpoint }] }))
  orca.end = () => {
    listener.close()
    for (const socket of sockets) socket.destroy()
  }
  return orca
}
