/**
 * Finds and describes the sessions of the agents in orca-agents.mjs, whatever they are kept in: a file for each, several
 * files, or a database for all. How each is found and read is Orca's; here is what our program needs to know of it, like
 * files.mjs has it for Claude Code. Following one that goes on: orca-transcript.mjs.
 */
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { accountOf } from './account-files.mjs'
import { orcaFolders } from './agent-homes.mjs'
import { agentOf, sourceIdOf, sourceOf } from './agents.mjs'
import { firstWords } from './files.mjs'
import { lastModel, lastSaid, saidAtEnds } from './gist.mjs'
import { AGENTS, discover } from './orca-agents.mjs'
import { OrcaConversation } from './orca-conversation.mjs'
import { IN_CHAT, IN_DATABASE, isUnreadable, readWhole, stateFactoryOf } from './orca-reading.mjs'
import { discoverOrcaJournalRowsViaWorker, generatedSessionTitle, isSqliteAvailable, normalizeTitleText, sessionCandidatesFromDiscoveries } from './vendor/orca-readers/readers.mjs'

/** What a session is said to be in when nothing says which folder it is in. There is none, so that nobody takes its `.env` for read. */
const unknownFolder = () => path.join(homedir(), '（不知道哪个文件夹）')
/** Where Orca cuts a title, it ends like this. */
const [TITLE_LIMIT, CUT] = [96, '...']
const isCutOff = (title) => title.length === TITLE_LIMIT && title.endsWith(CUT)

/**
 * A session as it is kept: by the path of its file, or by that of its database and its name in there.
 * @typedef {{ id: string, kind: string, file: string, size: number, mtimeMs: number, ino: string, isUnreadable: boolean, candidates: object[] }} Kept
 *   `size`: any number that is another one as soon as something is added. `candidates`: as Orca finds it, the best first
 *   where there are several files of the same
 */

/**
 * All sessions of an agent, the newest first. What each is called often stands only inside: unless it was read before, its
 * path stands for the name. With `ids`, only those are looked for, by their names.
 * @param {string} kind
 * @param {Set<string>} [ids]
 * @returns {Promise<Kept[]>}
 */
export async function sessionsOf(kind, ids) {
  const choices = await sessionCandidatesFromDiscoveries(await discover(kind), {})
  const kept = [...choices.map((choice) => keptIn(kind, choice.alternatives ?? [choice])), ...AGENTS[kind].isInChats ? await inChats(kind) : []]
  if (!ids) return kept
  const found = new Map()
  // One can be there twice, as its agent has it and in one of Orca's chats: the one that was used last counts, as in a list of all.
  kept.sort((one, other) => other.mtimeMs - one.mtimeMs)
  // Most have their name in that of their file or its folder: whoever looks for a few need not read all others first.
  const wanted = [...ids].map((id) => sourceOf(id).id)
  const isLikely = ({ id, file }) => ids.has(id) || wanted.some((name) => file.includes(name))
  for (const one of [...kept.filter(isLikely), ...kept.filter((other) => !isLikely(other))]) {
    if (found.size === ids.size) break
    const id = names.has(one.file) || IN_DATABASE.test(one.file) ? one.id : (await describe(one).catch(() => null))?.id // one that cannot be read does not hide the others
    if (ids.has(id) && !found.has(id)) found.set(id, { ...one, id })
  }
  return [...found.values()]
}

/** What the sessions are called, by what they are kept in: that never changes. Of one in a database, its name is in the path. */
const names = new Map()

function keptIn(kind, candidates) {
  const [candidate] = candidates
  const { path: at, sizeBytes, revision, sidecar, aliasMtimeMs, mtimeMs } = candidate.file
  // One that is written anew can stay as long as it was, and another file of it can change alone; in a database nothing has a size.
  const size = stateFactoryOf(candidate) ? sizeBytes : revision ?? Math.floor(Math.max(mtimeMs, aliasMtimeMs ?? 0, sidecar?.mtimeMs ?? 0))
  const name = IN_DATABASE.exec(at)?.[2]
  return { id: names.get(at) ?? sourceIdOf(agentOf(kind), name ?? at), kind, file: at, size, mtimeMs: aliasMtimeMs ?? mtimeMs, ino: at, isUnreadable: isUnreadable(at), candidates }
}

/** The sessions of an agent in Orca's chats, for one that writes down nothing itself of what is said there. */
async function inChats(kind) {
  const databases = orcaFolders().map((folder) => path.join(folder, 'agent-session-domain.db')).filter((file) => existsSync(file))
  if (!isSqliteAvailable()) return []
  const rows = await Promise.all([...new Set(databases)].map(async (dbPath) => (await discoverOrcaJournalRowsViaWorker({ dbPath, issues: [] })).map((row) => ({ ...row, dbPath }))))
  return rows.flat().filter(({ agent }) => agent === kind).map(({ dbPath, sessionId, nativeId, mtimeMs, lastSequence }) => {
    const at = `${dbPath}${IN_CHAT}${sessionId}`
    names.set(at, sourceIdOf(agentOf(kind), nativeId ?? sessionId))
    return keptIn(kind, [{ agent: kind, file: { path: at, mtimeMs, modifiedAt: new Date(mtimeMs).toISOString(), revision: lastSequence }, codexHome: null }])
  })
}

/** What was found out about sessions, as long as nothing is added to them. */
const described = new Map()
const REMEMBERED = 2_000

/** What is known about a session, as `describe` in files.mjs gives it; null for one that is empty, or that no person had. @param {Kept} kept */
export async function describe(kept) {
  const { file, size, mtimeMs, isUnreadable } = kept
  const before = described.get(file)
  if (before?.size === size && before.mtimeMs === mtimeMs) return before.about
  const about = isUnreadable ? null : await describeAnew(kept).catch((error) => {
    if (!before?.about) throw error
    return undefined // it is just being written anew: until it is whole, it is what it was
  })
  if (about === undefined) return before.about
  described.delete(file)
  described.set(file, { size, mtimeMs, about })
  if (described.size > REMEMBERED) described.delete(described.keys().next().value)
  if (about) names.set(file, about.id)
  return about
}

async function describeAnew({ kind, file, ino, mtimeMs, candidates }) {
  for (const candidate of candidates) {
    const { about, messages, files } = await readWhole(candidate)
    const id = about && sourceIdOf(agentOf(kind), about.sessionId)
    const conversation = new OrcaConversation(id, AGENTS[kind])
    const items = about ? messages.flatMap(({ message, place }) => conversation.add(message, place, about.model ?? '')).map(({ item }) => item) : []
    const words = items.filter(({ blocks }) => blocks.some(({ t }) => t === 'text'))
    if (words.length === 0 || about.agent !== kind) continue // in Pi's folder can be sessions of others that are made after it
    const cwd = about.cwd || unknownFolder()
    const own = ownTitle(about, words)
    return {
      id, kind, file, ino, candidate, files, cwd, folder: cwd, folders: foldersOf(about.cwd, conversation), title: own ?? firstWords(words), isOwnTitle: own !== null,
      updatedAt: Date.parse(about.updatedAt) || mtimeMs, version: '', branch: about.branch ?? '', copiedFrom: null,
      said: lastSaid(words), ...saidAtEnds(words, words), times: items.slice(-RECENT).map(({ at }) => at || new Date(mtimeMs).toISOString()), model: lastModel(items) || (about.model ?? ''),
      accountRecords: [await accountOf(kind)], byProgram: false
    }
  }
  return null
}
/** Every folder that a session has been in, as it is on this computer; where its own is not known, there is no way from there to another. */
export function foldersOf(cwd, { folders }) {
  const steps = [...folders].filter((folder) => cwd || path.isAbsolute(folder)).map((folder) => path.resolve(cwd || '', folder))
  return [...new Set([cwd || unknownFolder(), ...steps])]
}

/** Of how many of the newest things it is told when they were said. */
const RECENT = 60

/**
 * What somebody or the agent called the session; null where Orca only made a title of the first words, or of nothing. With
 * the words of a person can stand what an agent or an editor added to them, which is left out here: so a title that begins
 * with all that was said at once is made of that. Whoever cuts a title may cut it in the middle of a password, which nobody
 * would know any more. So one that is the beginning of what was said is made of that, too, and those words are cleaned as a
 * whole and cut here; and one that Orca cut loses its last word. `openings`: what stood there first in a person's name, whoever
 * said it.
 */
export function ownTitle({ agent, sessionId, title, openings = [] }, words) {
  if (!title || title === generatedSessionTitle(agent, sessionId)) return null
  const theirs = words.filter(({ kind }) => kind === 'user').flatMap(({ blocks }) => blocks.filter(({ t }) => t === 'text').map(({ text }) => text))
  const said = [...theirs, ...openings].map(normalizeTitleText).filter(Boolean)
  if (said.some((text) => isMadeOf(title, text))) return null
  return isCutOff(title) ? title.replace(/\s*\S*$/, '') || null : title
}

function isMadeOf(title, text) {
  const [begins, words] = [title, text].map((one) => one.replace(/\s*(?:…|\.{3})$/, ''))
  const isAll = words === text // or as much of it as a title has
  return words.startsWith(begins) || (begins.startsWith(words) && (!isAll || begins[words.length] === ' '))
}

export async function findSession(id) {
  const [kept] = await sessionsOf(sourceOf(id).agent.kind, new Set([id]))
  return kept ? describe(kept) : null
}

/** When any of these files changed last, and what tells whether one did: a file that is not there now can come. */
export async function stateOf(files) {
  const all = await Promise.all(files.map((file) => stat(file).then(({ size, mtimeMs }) => ({ size, mtimeMs }), () => null)))
  return { stamp: JSON.stringify(all), changedAt: Math.max(0, ...all.map((one) => one?.mtimeMs ?? 0)) }
}
