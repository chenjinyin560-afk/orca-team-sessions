/**
 * Where the agents on a computer look for their skills. The table is Orca's own (skill-discovery-sources.ts and
 * skill-install-providers.ts in its source, commit 302b45e6e3), so that a skill is said to be there for the same agents
 * in both places. Nearly all of them read `~/.agents/skills`; those that do not get a link to what lies there.
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { isOrcasPlace } from '../agent-homes.mjs'
import { claudeDirs } from '../files.mjs'

/** The folder that nearly every agent reads, and where a skill of a colleague is put. */
export const sharedFolder = (home = homedir()) => path.join(home, '.agents', 'skills')

/**
 * The agents that have a folder of their own for the skills of all projects. `needsLink`: it does not read the shared
 * folder. `moved`: the variable that says its home is somewhere else, and what is below that home then.
 * @type {{ agent: string, folder: string[], needsLink?: true, moved?: [string, ...string[]] }[]}
 */
const AT_HOME = [
  { agent: 'claude', folder: ['.claude', 'skills'], needsLink: true, moved: ['CLAUDE_CONFIG_DIR', 'skills'] },
  { agent: 'codex', folder: ['.codex', 'skills'] },
  { agent: 'cursor', folder: ['.cursor', 'skills'], needsLink: true },
  { agent: 'continue', folder: ['.continue', 'skills'], needsLink: true },
  { agent: 'trae', folder: ['.trae-cn', 'skills'], needsLink: true },
  { agent: 'grok', folder: ['.grok', 'skills'], needsLink: true, moved: ['GROK_HOME', 'skills'] },
  { agent: 'aug', folder: ['.augment', 'skills'], needsLink: true },
  { agent: 'zcode', folder: ['.zcode', 'skills'], needsLink: true },
  { agent: 'codebuddy', folder: ['.codebuddy', 'skills'], needsLink: true, moved: ['CODEBUDDY_CONFIG_DIR', 'skills'] },
  { agent: 'kiro', folder: ['.kiro', 'skills'], needsLink: true, moved: ['KIRO_HOME', 'skills'] },
  { agent: 'antigravity', folder: ['.gemini', 'config', 'skills'], needsLink: true },
  { agent: 'openclaude', folder: ['.openclaude', 'skills'], needsLink: true, moved: ['OPENCLAUDE_CONFIG_DIR', 'skills'] },
  { agent: 'antigravity', folder: ['.gemini', 'antigravity-cli', 'skills'] },
  { agent: 'gemini', folder: ['.gemini', 'skills'] },
  { agent: 'droid', folder: ['.factory', 'skills'], moved: ['FACTORY_HOME_OVERRIDE', '.factory', 'skills'] },
  { agent: 'pi', folder: ['.pi', 'agent', 'skills'], moved: ['PI_CODING_AGENT_DIR', 'skills'] },
  { agent: 'omp', folder: ['.omp', 'agent', 'skills'] },
  { agent: 'qoder', folder: ['.qoder', 'skills'] },
  { agent: 'prime-agent', folder: ['.prime', 'agent', 'skills'], moved: ['PRIME_AGENT_CODING_AGENT_DIR', 'skills'] },
  { agent: 'copilot', folder: ['.copilot', 'skills'], moved: ['COPILOT_HOME', 'skills'] },
  { agent: 'dsh', folder: ['.dsh', 'skills'], moved: ['DSH_HOME', 'skills'] },
  { agent: 'hermes', folder: ['.hermes', 'skills'], moved: ['HERMES_HOME', 'skills'] },
  { agent: 'qwen-code', folder: ['.qwen', 'skills'] },
  { agent: 'muse', folder: ['.config', 'muse', 'skills'], moved: ['XDG_CONFIG_HOME', 'muse', 'skills'] },
  { agent: 'opencode', folder: ['.config', 'opencode', 'skills'], moved: ['XDG_CONFIG_HOME', 'opencode', 'skills'] }
]

/**
 * What the same agents read of a project, beside `.agents/skills`. `needsLink`: it does not read that one there. Gemini CLI's
 * own documents name `.gemini/skills` as well, which Orca's table does not.
 * @type {{ agent: string, folder: string[], needsLink?: true }[]}
 */
const IN_A_PROJECT = [
  { agent: 'claude', folder: ['.claude'], needsLink: true }, { agent: 'codex', folder: ['.codex'] }, { agent: 'cursor', folder: ['.cursor'] }, { agent: 'gemini', folder: ['.gemini'] },
  { agent: 'copilot', folder: ['.github'] }, { agent: 'opencode', folder: ['.opencode'] }, { agent: 'droid', folder: ['.factory'] }, { agent: 'qoder', folder: ['.qoder'] },
  { agent: 'prime-agent', folder: ['.prime', 'agent'] }, { agent: 'omp', folder: ['.omp'] }, { agent: 'dsh', folder: ['.dsh'] }, { agent: 'qwen-code', folder: ['.qwen'] },
  { agent: 'continue', folder: ['.continue'], needsLink: true }, { agent: 'trae', folder: ['.trae'], needsLink: true }, { agent: 'grok', folder: ['.grok'], needsLink: true },
  { agent: 'aug', folder: ['.augment'], needsLink: true }, { agent: 'codebuddy', folder: ['.codebuddy'], needsLink: true }, { agent: 'kiro', folder: ['.kiro'], needsLink: true },
  { agent: 'openclaude', folder: ['.openclaude'], needsLink: true }
]
/** These read the shared folder and have no other that they still look into: what is put there for one of them, all others that read it have, too. */
const ONLY_SHARED = new Set(['codex', 'amp', 'kimi', 'goose', 'crush', 'cline', 'devin', 'openclaw', 'rovo'])
/** Who of these is on a computer is seen by the folder that each keeps its own things in. */
const OWN_HOMES = { codex: ['.codex'], amp: ['.config', 'amp'], kimi: ['.kimi'], goose: ['.config', 'goose'], crush: ['.config', 'crush'], cline: ['.cline'], devin: ['.devin'], openclaw: ['.openclaw'], rovo: ['.rovodev'] }

/**
 * `agent`: whose place it is; null for the folder that nearly all of them read. `kind`: whether what lies there is
 * somebody's own to share, or belongs to a project, came with an agent or with a plugin of one, or with an account.
 * @typedef {{ folder: string, agent: string | null, kind: 'home' | 'project' | 'builtin' | 'plugin' | 'account', project?: string, needsLink?: boolean }} Place
 */

/**
 * A folder that a variable names counts only where it can be meant: a whole path, and not the home folder or one around it. Nor
 * is it one of Orca's: this program may have been started from a terminal in which Orca had an account of its own chosen.
 * @param {{ folder: string[], moved?: string[] }} one
 */
function folderOf({ folder, moved: [variable, ...below] = [] }, env, home) {
  const told = variable && env[variable]?.trim()
  const isUsable = told && path.isAbsolute(told) && !isOrcasPlace(told) && (variable === 'XDG_CONFIG_HOME' || path.relative(told, home).startsWith('..') || path.isAbsolute(path.relative(told, home)))
  return isUsable ? path.join(told, ...below) : path.join(home, ...folder)
}

/** @returns {Place[]} */
export function homePlaces(env = process.env, home = homedir()) {
  const own = AT_HOME.map((one) => ({ folder: folderOf(one, env, home), agent: one.agent, kind: /** @type {const} */ ('home'), needsLink: one.needsLink ?? false }))
  // Every account of Claude's has a folder of its own, which most often leads to the one of before.
  const accounts = claudeDirs(env, home).map((folder) => ({ folder: path.join(folder, 'skills'), agent: 'claude', kind: /** @type {const} */ ('home'), needsLink: false }))
  const known = new Set(own.map(({ folder }) => folder))
  return [
    { folder: sharedFolder(home), agent: null, kind: 'home' }, ...own, ...accounts.filter(({ folder }) => !known.has(folder)),
    { folder: path.join(home, '.cursor', 'skills-cursor'), agent: 'cursor', kind: 'builtin' }
  ]
}

const inProject = (folder, inside) => path.join(folder, ...inside, 'skills')

/** @param {{ folder: string, name: string }[]} projects @returns {Place[]} */
export const projectPlaces = (projects) => projects.flatMap(({ folder, name }) => (
  [{ agent: null, folder: ['.agents'] }, ...IN_A_PROJECT].map((one) => ({ folder: inProject(folder, one.folder), agent: one.agent, kind: /** @type {const} */ ('project'), project: name }))
))

/** What plugins of Claude Code and Codex bring along, and what an account of Claude's has the same on every computer. @returns {Promise<Place[]>} */
export async function pluginPlaces(home = homedir()) {
  const plugins = path.join(home, '.claude', 'plugins')
  const installed = await readFile(path.join(plugins, 'installed_plugins.json'), 'utf8').then((text) => Object.values(JSON.parse(text).plugins ?? {}).flat(), () => [])
  return [
    { folder: path.join(home, '.codex', 'plugins', 'cache'), agent: 'codex', kind: 'plugin' },
    { folder: path.join(plugins, 'synced'), agent: 'claude', kind: 'account' },
    ...installed.flatMap(({ installPath }) => (typeof installPath === 'string' && path.isAbsolute(installPath) ? [{ folder: installPath, agent: 'claude', kind: /** @type {const} */ ('plugin') }] : []))
  ]
}

/**
 * The agents that are on this computer. `reads`: whether one has a folder of its own, so that a skill can be for it alone.
 * @param {(folder: string) => boolean} exists
 * @returns {{ agent: string, reads: 'own' | 'shared' }[]}
 */
export function agentsHere(exists, env = process.env, home = homedir()) {
  const own = AT_HOME.filter((one) => !ONLY_SHARED.has(one.agent) && exists(path.dirname(folderOf(one, env, home)))).map(({ agent }) => agent)
  const shared = Object.entries(OWN_HOMES).filter(([, folder]) => exists(path.join(home, ...folder))).map(([agent]) => agent)
  const all = [...new Set([...own, ...shared])].map((agent) => ({ agent, reads: /** @type {'own' | 'shared'} */ (ONLY_SHARED.has(agent) ? 'shared' : 'own') }))
  const first = ['claude', 'codex', 'cursor', 'gemini', 'copilot', 'opencode']
  const rank = ({ agent }) => (first.includes(agent) ? first.indexOf(agent) : first.length)
  return all.sort((one, other) => rank(one) - rank(other))
}

/**
 * Where the folders of a skill go. The first is the one with the files; to the others goes a link to that, or, where
 * `isCopy`, a copy: only of Claude and Codex it is written down that they follow links, and what goes into Git is the same
 * for everybody only as files.
 * @param {import('./notes.mjs').How} how @param {string} name @param {(folder: string) => boolean} exists
 * @returns {{ folder: string, agent: string | null, isCopy: boolean }[]}
 */
export function placesFor({ agents, where }, name, exists, env = process.env, home = homedir()) {
  const isHere = (agent) => agentsHere(exists, env, home).some((one) => one.agent === agent)
  const own = where === 'everywhere' ? AT_HOME.map((one) => ({ ...one, folder: folderOf(one, env, home) })) : IN_A_PROJECT.map((one) => ({ ...one, folder: inProject(where.folder, one.folder) }))
  const shared = { folder: path.join(where === 'everywhere' ? sharedFolder(home) : inProject(where.folder, ['.agents']), name), agent: null, isCopy: false }
  const isForGit = where !== 'everywhere' && where.git === 'code'
  if (agents === 'all') return [shared, ...own.filter(({ agent, needsLink }) => needsLink && isHere(agent)).map(({ agent, folder }) => ({ folder: path.join(folder, name), agent, isCopy: isForGit }))]
  const chosen = agents.map((agent) => {
    const place = ONLY_SHARED.has(agent) ? undefined : own.find((one) => one.agent === agent)
    return place ? { folder: path.join(place.folder, name), agent, isCopy: isForGit || agent !== 'claude' } : shared
  })
  return chosen.filter((one, at) => chosen.findIndex((other) => other.folder === one.folder) === at)
}

/** Of a skill of one name in two places, which one an agent takes: its own documents say so. Of others nobody has written it down. */
export const WHO_WINS = { claude: '两个都在时，用你自己的（所有项目的那个）', codex: '两个都会出现，AI 不知道听哪个', gemini: '两个都在时，用项目里的那个' }
/** Whether sessions that are open have a new skill at once: Claude Code and Codex say that they notice it by themselves. */
export const NOTICES = new Set(['claude', 'codex'])
