/**
 * Puts an MCP server into the files of the agents on a computer, for those agents and projects that its owner has chosen,
 * and takes it out again. Of each file only the one entry changes, see edit.mjs. What a file said before is kept.
 *
 * A key never gets into a file that goes along with the code. For somebody's own use in one project it goes where Git does
 * not see it: Claude Code has a place for that among its own settings, for the others it is a file that Git leaves out.
 * What is there for everybody who has the code only names a variable of the environment, and each has it set themselves.
 */
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readdir, readFile, realpath, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { writeWhole } from '../files.mjs'
import { isInGit, isTracked, leaveOut, letIn } from '../skills/git-exclude.mjs'
import { ownFolder } from '../skills/notes.mjs'
import { savePrivately } from '../state-file.mjs'
import { entryFor, ownFiles, projectFiles, serverIn } from './agent-files.mjs'
import { filledIn } from './card.mjs'
import { EditError, readSettings, under, withEntry, withoutEntry } from './edit.mjs'
import { packageOf } from './package-of.mjs'
import { settingsIn } from './servers.mjs'

/** @typedef {import('./agent-files.mjs').AgentFile} AgentFile */
/** @typedef {import('./card.mjs').Card} Card */
/** @typedef {import('./card.mjs').McpServer} McpServer */
/** @typedef {import('../skills/notes.mjs').How} How */

/** How often a file is read anew that an agent has written to in the same moment, and how many copies of before are kept. */
const [TRIES, KEPT] = [4, 5]

/** How each agent names a variable of the environment in its file. Codex has names of its own for the same, see `namedIn`. */
const NAMES = { claude: (name) => `\${${name}}`, cursor: (name) => `\${env:${name}}`, gemini: (name) => `\${${name}}`, opencode: (name) => `{env:${name}}`, pi: (name) => `\${${name}}` }

/** The agents on this computer that keep MCP servers, by what is there of them. @returns {Promise<AgentFile[]>} the one file of each in which a new one goes */
export async function agentsWithServers({ env = process.env, home = homedir() } = {}) {
  const here = []
  for (const where of ownFiles(env, home)) {
    if (here.some(({ agent }) => agent === where.agent)) continue
    const folder = path.dirname(where.file)
    const isThere = await stat(where.file).then((info) => info.isFile(), () => false)
    const hasFolder = folder !== home && await stat(folder).then((info) => info.isDirectory(), () => false)
    if (isThere || hasFolder) here.push(where)
  }
  return here
}

/** The files that it goes into. @param {How} how @returns {Promise<AgentFile[]>} */
async function filesFor({ agents, where }, given) {
  const here = (await agentsWithServers(given)).filter(({ agent }) => agents === 'all' || agents.includes(agent))
  if (where === 'everywhere') return here
  const inProject = projectFiles(where)
  return here.flatMap((own) => {
    // Among Claude Code's own settings there is a part for each folder that only its owner has.
    if (own.agent === 'claude' && where.git !== 'code') return [{ ...own, under: ['projects', where.folder, 'mcpServers'], project: where.name }]
    return inProject.find(({ agent }) => agent === own.agent) ?? []
  })
}

/** The entry for a file that everybody gets: with the name of a variable wherever a key belongs. null: this agent has no way to say that. @param {Card} card @param {AgentFile} file */
function namedIn(card, { agent, dialect }) {
  if (card.keys.length === 0) return entryFor(filledIn(card, {}), dialect)
  const isVariable = card.keys.every(({ name }) => /^[A-Za-z_]\w*$/.test(name))
  const variable = (name) => name.replace(/\W/g, '_').toUpperCase()
  if (agent === 'codex') {
    if (card.type === 'command') return card.keys.every(({ where }) => where === 'env') ? { command: card.command, args: card.args, ...(Object.keys(card.given).length > 0 && { env: card.given }), env_vars: card.keys.map(({ name }) => name) } : null
    return card.keys.every(({ where, shape }) => where === 'header' && !shape) ? { url: card.url, env_http_headers: Object.fromEntries(card.keys.map(({ name }) => [name, variable(name)])) } : null
  }
  const write = NAMES[agent]
  if (!write || (card.type === 'command' && !isVariable)) return null
  return entryFor(filledIn(card, Object.fromEntries(card.keys.map(({ name }) => [name, write(variable(name))]))), dialect)
}

/** On Windows an agent starts `npx.cmd` only through `cmd`. @param {McpServer} server @returns {McpServer} */
const forThisSystem = (server) => ('url' in server || process.platform !== 'win32' || packageOf(server)?.source === 'docker' ? server : { ...server, command: 'cmd', args: ['/c', server.command, ...server.args] })

/**
 * Changes one file. What it said before is kept in a folder of this program's own that nobody else can read, as there are
 * keys in it. An agent that writes to it meanwhile does not lose anything: then it is read anew.
 */
async function rewrite(where, change, home) {
  const file = await realpath(where.file).catch(() => where.file)
  for (let tried = 1; ; tried++) {
    const before = await stat(file).catch(() => null)
    const text = before ? await readFile(file, 'utf8') : ''
    const next = change(text)
    if (next === text) return false
    if (before) await keepCopy(where.agent, file, text, home)
    const now = await stat(file).catch(() => null)
    if (now?.mtimeMs !== before?.mtimeMs || now?.size !== before?.size) {
      if (tried < TRIES) continue
      throw new EditError('这个文件正在被改，过一会儿再试')
    }
    await mkdir(path.dirname(file), { recursive: true })
    await writeWhole(file, next)
    if (before) await chmod(file, before.mode & 0o777).catch(() => {})
    return true
  }
}

async function keepCopy(agent, file, text, home) {
  const folder = path.join(ownFolder(home), 'backups')
  await savePrivately(path.join(folder, `${agent}-${Date.now()}-${path.basename(file)}`), text)
  const older = (await readdir(folder).catch(() => [])).filter((name) => name.startsWith(`${agent}-`)).sort().slice(0, -KEPT)
  for (const name of older) await rm(path.join(folder, name), { force: true })
}

const whyOf = (error) => (error instanceof EditError ? error.message : '文件写不进去')

/**
 * @param {{ name: string, card: Card, values: Record<string, string>, how: How, before?: AgentFile[] }} what `values`: what
 *   this person filled in. `before`: the files that an older version of it stands in
 * @returns {Promise<{ how: How, written: AgentFile[], skipped: { agent: string, why: string }[] }>}
 */
export async function writeServer({ name, card, values, how, before = [] }, { env = process.env, home = homedir() } = {}) {
  const [written, skipped] = [/** @type {AgentFile[]} */ ([]), /** @type {{ agent: string, why: string }[]} */ ([])]
  const { where } = how
  const git = where === 'everywhere' ? 'none' : !await isInGit(where.folder) ? 'none' : where.git === 'code' ? 'code' : 'mine'
  const settled = where === 'everywhere' ? how : { ...how, where: { ...where, git: /** @type {'mine' | 'code' | 'none'} */ (git) } }
  for (const file of await filesFor(settled, { env, home })) {
    const isOfProject = where !== 'everywhere' && !path.relative(where.folder, file.file).startsWith('..')
    const entry = git === 'code' ? namedIn(card, file) : entryFor(forThisSystem(filledIn(card, values)), file.dialect)
    try {
      if (!entry) throw new EditError('它的写法里没法只写密钥的名字，跟代码一起给大家的话密钥会露出去，没有写')
      if (isOfProject && git === 'mine' && card.keys.length > 0 && await isTracked(file.file)) throw new EditError('这个文件跟着 Git 走，密钥会被提交，没有写')
      await rewrite(file, (text) => {
        const has = under(readSettings(text, file.format), [...file.under, name]) !== undefined
        if (has && !before.some((one) => one.file === file.file && String(one.under) === String(file.under))) throw new EditError('已经有一个同名的')
        return withEntry(has ? withoutEntry(text, file, name) : text, file, name, entry)
      }, home)
      if (isOfProject && git === 'mine' && !await isTracked(file.file)) await leaveOut(/** @type {{ folder: string }} */ (where).folder, [file.file])
      written.push(file)
    } catch (error) {
      skipped.push({ agent: file.agent, why: whyOf(error) })
    }
  }
  return { how: settled, written, skipped }
}

/** Takes it out of the files that it was put into, and out of no other. @param {AgentFile[]} files @param {How} how */
export async function removeServer(name, files, how, { home = homedir() } = {}) {
  const left = []
  for (const file of files) {
    await rewrite(file, (text) => (text === '' ? text : withoutEntry(text, file, name)), home).then(async () => {
      const isEmpty = Object.keys(under(await settingsIn(file) ?? {}, file.under) ?? {}).length === 0
      // The file is left out of Git for this server alone: once nothing of that is in it, it is one like any other.
      if (how.where !== 'everywhere' && how.where.git === 'mine' && isEmpty) await letIn(how.where.folder, [file.file])
    }).catch((error) => left.push({ agent: file.agent, why: whyOf(error) }))
  }
  return { left }
}

/** What stands under this name in the files that it was put into: with its keys, for trying it here. @param {AgentFile[]} files @returns {Promise<McpServer | null>} */
export async function serverNamed(name, files) {
  for (const file of files) {
    const found = serverIn(under(await settingsIn(file) ?? {}, [...file.under, name]), file.dialect)
    if (found) return found.server
  }
  return null
}

/**
 * For one start of an agent alone: a file of its own, which only its owner can read. Claude Code takes one with
 * `--mcp-config`; of no other agent is it written down that it takes a server with its start without a key on the command line.
 * @returns {Promise<string>}
 */
export async function serverForOnce(name, card, values, { home = homedir() } = {}) {
  const file = path.join(ownFolder(home), 'once', randomUUID().slice(0, 8), 'mcp.json')
  await savePrivately(file, JSON.stringify({ mcpServers: { [name]: entryFor(forThisSystem(filledIn(card, values)), 'json') } }))
  return file
}
