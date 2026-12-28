/**
 * Puts an MCP server into the files of the agents on a computer, for those agents and projects that its owner has chosen,
 * and takes it out again. Of each file only the one entry changes, see edit.mjs. What a file said before is kept.
 *
 * A key never gets into a file that goes along with the code. For somebody's own use in one project it goes where Git does
 * not see it: Claude Code has a place for that among its own settings, for the others it is a file that Git leaves out.
 * What is there for everybody who has the code only names a variable of the environment, and each has it set themselves.
 */
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { isOrcasPlace } from '../agent-homes.mjs'
import { isInUse } from '../in-use.mjs'
import { isInGit, isLeftOut, isTracked, leaveOut, letIn } from '../skills/git-exclude.mjs'
import { savePrivately } from '../state-file.mjs'
import { entryFor, filesToWrite, markOfServer, projectFiles, serverIn } from './agent-files.mjs'
import { cardOf, filledIn, mayKeepKeys } from './card.mjs'
import { dropFromCopies, dropOnceFiles, keepCopy, onceFolder, othersCopiesWith } from './copies.mjs'
import { EditError, readSettings, under, withEntry, withoutEntry } from './edit.mjs'
import { inTurn } from './in-turn.mjs'
import { isUnfitHere, startsByCmd } from './on-windows.mjs'
import { accountsWith } from './orcas-accounts.mjs'
import { settingsIn } from './servers.mjs'

/** @typedef {import('./agent-files.mjs').AgentFile} AgentFile */
/** @typedef {import('./card.mjs').Card} Card */
/** @typedef {import('./card.mjs').McpServer} McpServer */
/** @typedef {import('../skills/notes.mjs').How} How */
/** Writes down a step before it is done, so that it can be taken back: see host/skills/undo.mjs. @typedef {(step: { do: string } & Record<string, any>) => Promise<unknown>} Note */

/** How often a file is read anew that an agent has written to in the same moment. */
const TRIES = 5
/** So long it is waited each time that Windows says that somebody has it open. */
const BUSY_FOR = 200

/** How each agent names a variable of the environment in its file. Codex has names of its own for the same, see `namedIn`. */
const NAMES = { claude: (name) => `\${${name}}`, cursor: (name) => `\${env:${name}}`, gemini: (name) => `\${${name}}`, opencode: (name) => `{env:${name}}`, pi: (name) => `\${${name}}` }

/** The agents on this computer that keep MCP servers, by what is there of them. @returns {Promise<AgentFile[]>} the one file of each in which a new one goes */
export async function agentsWithServers({ env = process.env, home = homedir() } = {}) {
  const here = []
  for (const where of filesToWrite(env, home)) {
    if (here.some(({ agent }) => agent === where.agent)) continue
    // Claude's own is beside its folder, and is the one that Claude reads also where it was never opened yet: what else is in the folder does not say so.
    const folder = path.dirname(where.file) === home ? path.join(home, '.claude') : path.dirname(where.file)
    const isThere = await stat(where.file).then((info) => info.isFile(), () => false)
    const hasFolder = await stat(folder).then((info) => info.isDirectory(), () => false)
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
function forThisSystem(server) {
  if (isUnfitHere(server)) throw new EditError('这条命令里有 Windows 会当成别的意思的符号，没有写')
  return 'command' in server && startsByCmd(server) ? { ...server, command: 'cmd', args: ['/c', server.command, ...server.args] } : server
}

const textOf = (file) => readFile(file, 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return null
  throw error
})

/**
 * Changes one file. What it said before is kept in a folder of this program's own that nobody else can read, as there are
 * keys in it. It is read once more when all of the new one is on the disk already, and only takes its place when it says
 * still what it said: an agent that wrote to it meanwhile does not lose that. Between that look and the change of the name
 * lies less than a millisecond, in which another program could still write; no agent offers a way to lock it out.
 */
async function rewrite(where, change, home) {
  const file = await realpath(where.file).catch(() => where.file)
  // Also one that an earlier version noted, or that is a link into there.
  if ([where.file, file].some(isOrcasPlace)) throw new EditError('这个文件在 Orca 自己的文件夹里，我们不动它')
  return inTurn(file, async () => {
    let kept = null
    for (let tried = 1; ; tried++) {
      const before = await textOf(file)
      const next = change(before ?? '')
      if (next === (before ?? '')) return false
      if (before !== null && before !== kept) await keepCopy(where.agent, file, kept = before, home)
      if (await takesPlace(file, next, before)) return true
      if (tried === TRIES) throw new EditError('这个文件正在被改，过一会儿再试')
    }
  })
}

/** @returns {Promise<boolean>} false: it says something else than `before` by now, or somebody has it open, and was left as it is */
async function takesPlace(file, next, before) {
  await mkdir(path.dirname(file), { recursive: true })
  const partial = `${file}.${randomUUID()}.partial`
  try {
    await writeFile(partial, next, { mode: 0o600, flush: true })
    const mode = before === null ? null : await stat(file).then((info) => info.mode & 0o777, () => null)
    if (mode !== null) await chmod(partial, mode).catch(() => {})
    if (await textOf(file) !== before) return false
    await rename(partial, file)
    return true
  } catch (error) {
    if (!isInUse(error)) throw error
    // While it is waited for, an agent can write to it: so it is not only renamed once more, but read anew.
    await sleep(BUSY_FOR)
    return false
  } finally {
    await rm(partial, { force: true }).catch(() => {})
  }
}

/** When the computer went off while a file was written anew, half of that lies beside it, with whatever keys are in it: nobody else takes it away. */
async function dropPartial(where) {
  const file = await realpath(where.file).catch(() => where.file)
  const [folder, name] = [path.dirname(file), path.basename(file)]
  const left = (await readdir(folder).catch(() => [])).filter((one) => one.startsWith(`${name}.`) && /^\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.partial$/.test(one.slice(name.length)))
  for (const one of left) await rm(path.join(folder, one), { force: true })
}

const whyOf = (error) => (error instanceof EditError ? error.message : '文件写不进去')

const entryOf = (text, file, name) => under(readSettings(text, file.format), [...file.under, name])
/** What stands in a file under this name now. @throws where the file cannot be read */
const entryAt = async (file, name) => entryOf(await textOf(file.file) ?? '', file, name)
/** Whether that is what was put there from the team, and nothing that came into its place since. @param {unknown} entry @param {AgentFile} file */
const isOurs = (entry, file) => file.mark !== undefined && markOf(entry, file) === file.mark
function markOf(entry, file) {
  const found = serverIn(entry, file.dialect)
  return found && markOfServer(found.server)
}

/**
 * Whether an entry is this server of the team: as it was put there, or with another key or in another version, which is `start`.
 * @param {AgentFile} file @param {{ start?: string, own?: object[] }} what `own`: what this person had themselves under its name, which is never meant
 */
const isTheOne = (file, { start, own = [] }) => (entry) => {
  if (own.some((one) => isDeepStrictEqual(one, entry))) return false
  if (isOurs(entry, file)) return true
  const found = serverIn(entry, file.dialect)
  return found !== null && start !== undefined && mayKeepKeys(start, cardOf(found.server).card)
}
/** What was filled in, of an entry. @param {AgentFile} file @returns {string[]} */
function keysOf(entry, file) {
  const found = serverIn(entry, file.dialect)
  if (!found) return []
  const { card, values } = cardOf(found.server)
  return card.keys.map(({ name }) => values[name]).filter((value) => value && !/[${}]/.test(value)) // not the name of a variable
}

/**
 * Has an entry stand under this name in a file, in the place of whatever does, or nothing where `entry` is undefined.
 * @param {AgentFile} file @param {string} name @param {object | undefined} entry
 * @param {{ home?: string, note?: Note, look?: (was: unknown) => void }} [given] `look`: is shown what stands there, and throws where that is to stay
 */
export async function putEntry(file, name, entry, { home = homedir(), note = async () => {}, look = () => {} } = {}) {
  const was = await entryAt(file, name)
  look(was)
  if (isDeepStrictEqual(was, entry)) return
  await note({ do: 'entry', file, name, was: was ?? null, is: entry ?? null })
  await rewrite(file, (text) => {
    if (!isDeepStrictEqual(entryOf(text, file, name), was)) throw new EditError('这个文件正在被改，过一会儿再试')
    const without = was === undefined ? text : withoutEntry(text, file, name)
    return entry === undefined ? without : withEntry(without, file, name, entry)
  }, home)
}

/** How the steps in this folder are taken back, for `ways` in host/skills/undo.mjs. */
export const serverWays = (home = homedir()) => ({
  // What is there already as it was, or is somebody else's by now, stays.
  entry: {
    back: ({ file, name, was, is }) => dropPartial(file).then(() => rewrite(file, (text) => {
      const there = entryOf(text, file, name)
      const mark = is && markOf(is, file)
      const isNew = there !== undefined && is !== null && (isDeepStrictEqual(there, is) || (mark !== null && markOf(there, file) === mark))
      if (there !== undefined && !isNew) return text
      const without = isNew ? withoutEntry(text, file, name) : text
      return was === null ? without : withEntry(without, file, name, was)
    }, home)).catch((error) => { throw new Error(`${name} 要放回 ${file.file}，没有放成（${error instanceof EditError ? error.message : '这个文件现在读不了或者写不进去'}）。看一眼这个文件，再试一次`, { cause: error }) })
  },
  hidden: { back: ({ folder, file }) => letIn(folder, [file]) },
  shown: { back: ({ folder, file }) => leaveOut(folder, [file]) },
  aside: { back: ({ at }) => rm(at, { force: true }) }
})

/**
 * @param {{ name: string, card: Card, values: Record<string, string>, how: How, before?: AgentFile[] }} what `values`: what
 *   this person filled in. `before`: the files that an older version of it stands in
 * @param {{ env?: NodeJS.ProcessEnv, home?: string, note?: Note }} [given]
 * @returns {Promise<{ how: How, written: AgentFile[], skipped: { agent: string, why: string }[], copies: string[] }>} `copies`: of what was there before, those of ours in which its key may be still
 */
export async function writeServer({ name, card, values, how, before = [] }, { env = process.env, home = homedir(), note = async () => {} } = {}) {
  const [written, skipped, copies] = [/** @type {AgentFile[]} */ ([]), /** @type {{ agent: string, why: string }[]} */ ([]), /** @type {string[]} */ ([])]
  const { where } = how
  const git = where === 'everywhere' ? 'none' : !await isInGit(where.folder) ? 'none' : where.git === 'code' ? 'code' : 'mine'
  const settled = where === 'everywhere' ? how : { ...how, where: { ...where, git: /** @type {'mine' | 'code' | 'none'} */ (git) } }
  const files = await filesFor(settled, { env, home })
  if (where !== 'everywhere') {
    const chosen = (await agentsWithServers({ env, home })).filter(({ agent }) => how.agents === 'all' || how.agents.includes(agent))
    for (const { agent } of chosen) if (!files.some((file) => file.agent === agent)) skipped.push({ agent, why: '它没有只给一个项目用的 MCP 设置，要用就装到所有项目' })
  }
  for (const file of files) {
    const isOfProject = where !== 'everywhere' && !path.relative(where.folder, file.file).startsWith('..')
    try {
      const entry = git === 'code' ? namedIn(card, file) : entryFor(forThisSystem(filledIn(card, values)), file.dialect)
      if (!entry) throw new EditError('它的写法里没法只写密钥的名字，跟代码一起给大家的话密钥会露出去，没有写')
      // First Git passes it by, and has said so itself; only then is there a key in it.
      if (isOfProject && git === 'mine') await hide(/** @type {{ folder: string }} */ (where).folder, file.file, note)
      const mark = before.find((one) => one.file === file.file && String(one.under) === String(file.under))?.mark
      let isOver = false
      const look = (was) => {
        if (was !== undefined && !isOurs(was, { ...file, mark })) throw new EditError('已经有一个同名的，和当初装的不一样')
        isOver = was !== undefined && !isDeepStrictEqual(was, entry)
      }
      await putEntry(file, name, entry, { home, note, look })
      written.push({ ...file, mark: /** @type {string} */ (markOf(entry, file)) })
      // Whatever key it had is not in use any more, unless it is in the new one: that is where it stands then.
      if (isOver) copies.push(...(await dropFromCopies(file, name, isTheOne({ ...file, mark }, {}), home)).left)
    } catch (error) {
      skipped.push({ agent: file.agent, why: whyOf(error) })
    }
  }
  return { how: settled, written, skipped, copies }
}

/** Has Git pass by a file that is for this person alone. @throws where it does not: then nothing is written into it */
async function hide(folder, file, note) {
  if (await isTracked(file)) throw new EditError('这个文件跟着 Git 走，写进去会被提交，没有写')
  const isNew = !await isLeftOut(folder, file)
  if (!isNew) return
  await note({ do: 'hidden', folder, file })
  await leaveOut(folder, [file]).catch(() => {})
  if (await isLeftOut(folder, file)) return
  await letIn(folder, [file]).catch(() => {})
  throw new EditError('没能让 Git 不看这个文件，里面的密钥可能会被提交，没有写')
}

/**
 * Takes it out of the files that it was put into, and out of no other. What stands there by now under its name, and is
 * another one, stays: that is somebody's own. It goes out of the copies that this program kept of them as well, as its key is in those.
 * @param {AgentFile[]} files @param {How} how @param {{ home?: string, note?: Note, start?: string, own?: object[] }} [given] `start`, `own`: see `isTheOne`
 * @returns {Promise<{ left: { agent: string, why: string }[], others: string[], copies: string[], elsewhere: string[], accounts: string[] }>} `left`: where it could not be taken out; `others`: the agents in whose file something else has its name now;
 *   `copies`: those of ours in which its key may be still; `elsewhere`: those that others keep, with its key in them; `accounts`: the settings of Orca's accounts of Claude in which it is still
 */
export async function removeServer(name, files, how, { home = homedir(), note = async () => {}, start, own } = {}) {
  const [left, others, copies, elsewhere, accounts] = [[], [], [], [], []]
  for (const file of files) {
    const forgetKeys = async (there) => {
      const { left: kept, gone } = await dropFromCopies(file, name, isTheOne(file, { start, own }), home)
      copies.push(...kept)
      elsewhere.push(...await othersCopiesWith(file, [...(there === undefined ? [] : [there]), ...gone].flatMap((entry) => keysOf(entry, file)), home))
    }
    if (file.agent === 'claude' && !file.project) accounts.push(...await accountsWith(name, isTheOne(file, { start, own })))
    try {
      const there = await entryAt(file, name)
      if (there !== undefined && !isOurs(there, file)) {
        others.push(file.agent)
        await forgetKeys()
        continue
      }
      await putEntry(file, name, undefined, { home, note })
      await forgetKeys(there)
      const isEmpty = Object.keys(under(await settingsIn(file) ?? {}, file.under) ?? {}).length === 0
      // The file is left out of Git for this server alone: once nothing of that is in it, it is one like any other.
      if (how.where !== 'everywhere' && how.where.git === 'mine' && isEmpty) {
        await note({ do: 'shown', folder: how.where.folder, file: file.file })
        await letIn(how.where.folder, [file.file])
      }
    } catch (error) {
      left.push({ agent: file.agent, why: whyOf(error) })
    }
  }
  return { left, others, copies: [...new Set(copies)], elsewhere: [...new Set(elsewhere)], accounts: [...new Set(accounts)] }
}

/** Its key is not to lie either where an agent was once started with it. @param {{ name: string, start: string, files?: AgentFile[] }} server @returns {Promise<string[]>} those files in which it may be still */
export const forgetOnce = ({ name, start, files = [] }, { home = homedir() } = {}) => dropOnceFiles(name, isTheOne({ .../** @type {AgentFile} */ (files[0]), dialect: 'json' }, { start }), home)

/** What stands under this name in the files that it was put into, as long as it is that one: with its keys, for trying it here. @param {AgentFile[]} files @returns {Promise<McpServer | null>} */
export async function serverNamed(name, files) {
  for (const file of files) {
    const found = serverIn(under(await settingsIn(file) ?? {}, [...file.under, name]), file.dialect)
    if (found && markOfServer(found.server) === file.mark) return found.server
  }
  return null
}

/**
 * For one start of an agent alone: a file of its own, which only its owner can read. Claude Code takes one with
 * `--mcp-config`; of no other agent is it written down that it takes a server with its start without a key on the command line.
 * @returns {Promise<string>}
 */
export async function serverForOnce(name, card, values, { home = homedir() } = {}) {
  const file = path.join(onceFolder(home), randomUUID().slice(0, 8), 'mcp.json')
  await savePrivately(file, JSON.stringify({ mcpServers: { [name]: entryFor(forThisSystem(filledIn(card, values)), 'json') } }))
  return file
}
