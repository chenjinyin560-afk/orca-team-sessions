/**
 * What differs between the agents whose sessions are read with Orca's own code (`vendor/orca-readers`), each in one place.
 * Where the files of an agent are, which of them are sessions, and what a line or a file says is known to that code. An
 * entry has only what goes beyond it; one more agent is one more entry, empty for most, and a sample in
 * test/agent-sessions.mjs. Claude and Codex are not among them: their files are read in more detail, see sessions.mjs.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { orcaFolders, orcasAccounts } from './agent-homes.mjs'
import {
  activeAntigravityScanTitle, AI_VAULT_AGENT_SOURCES, antigravityChatBrainDir, antigravityDiscoveries, decodeCopilotTranscriptLine, decodeDshTranscriptLine, decodeGrokTranscriptLine,
  decodeOmpTranscriptLine, decodeSessionMessage, devinDatabaseDiscoveries, discoverFiles, grokTranscriptPathForMetadata, hermesDiscoveries, isKnownHarnessInjectedUserTurnText, isSqliteAvailable,
  opencodeDiscoveries, readCursorDesktopProjectCwd, readHermesChatTranscript, readOpenCodeNativeChatTranscriptFull, stripGrokUserQueryEnvelope, withAntigravityWorkspaceScan, withCursorChatMetaScan, zcodeDiscoveries
} from './vendor/orca-readers/readers.mjs'

/**
 * @typedef {{ role: string, blocks: object[], timestamp: string | number | null, id?: string, model?: string }} Message one thing that Orca's code read
 * @typedef {object} Entry
 * @property {(issues: object[]) => Promise<object>[]} [find] where its sessions are, for one that does not keep each in a file of its own; without it, as `AI_VAULT_AGENT_SOURCES` says
 * @property {(path: string, files: string[]) => string[] | null} [pieces] the files whose lines are the session, for one that
 *   is found by another file than that, or is in several; `files`: all that Orca's code read of it. null: it is this one file
 * @property {(text: string) => object[]} [recordsIn] what is in a file that is one JSON text, for an agent that now writes the
 *   same records line by line: then both are read alike
 * @property {(line: string, known: { record: object, id: string, told: Message[], seen: Set<string> }) => (Message | null)[]} [read] what
 *   a line says, with the steps in it that Orca leaves out of what it reads of all agents, and without what nobody said; what
 *   Orca reads is `told`, and all there is without this. `seen`: empty for the first line, and the same one for all others
 * @property {(database: string, sessionId: string) => Promise<Message[]>} [readAll] likewise for a session in a database
 * @property {(about: object, candidate: object) => Promise<object>} [complete] adds to what Orca knows of a session what stands elsewhere: its folder, or what it is called
 * @property {(record: object) => string | undefined} [takesBack] that a chat was rewound: which of its messages, by the `id` of their lines, was the first that is no part of it any more
 * @property {(record: object) => string | null | undefined} [follows] after which line one comes, by its `id`, in a chat that is a
 *   tree; null: after none. Where that is not the one before it, somebody went back to there and goes on in another way
 * @property {boolean} [keepsNoResults] whether it writes down what its steps are, and never what they gave
 * @property {boolean} [isInChats] whether what is said in one of Orca's chats with it stands nowhere but in Orca's own database
 */

/** Orca's detailed readers of single lines tell a message from its line, or bring both. */
const said = (found) => found?.message ?? found ?? null
const detailed = (decode) => (line, { id }) => [said(decode(line, id))]
/** Several agents are made after Pi, and write as it does. */
const AS_PI = { read: detailed(decodeOmpTranscriptLine), follows: ({ parentId }) => parentId }

/** @type {Record<string, Entry>} by Orca's names for them */
export const AGENTS = {
  gemini: {
    recordsIn: (text) => JSON.parse(text).messages ?? [],
    read: stepsOfGemini,
    takesBack: ({ $rewindTo: first }) => first
  },
  antigravity: {
    // Its own sessions, those of its editor, and those of Orca's chats, which have places of their own: one for all, wherever Orca is, and one each.
    find: (issues) => [
      ...antigravityDiscoveries({ includeAntigravityIdeSessions: true, antigravitySessionSlotsDirs: orcaFolders().map((folder) => path.join(folder, 'agy-sessions')) }, [], Infinity, issues),
      ...orcaFolders().map((folder) => antigravityChatBrainDir(folder)).filter((folder) => existsSync(folder)).flatMap((antigravityBrainDir) => antigravityDiscoveries({ antigravityBrainDir }, [], Infinity, issues))
    ],
    complete: async (about, { antigravityHistoryPath: history }) => {
      const { resolver, titleOf } = await notesOfAntigravity()
      const title = await titleOf(about.sessionId, history)
      return { ...await resolver.enrich(about, history), ...(title && { title }) }
    },
    pieces: (file, files) => (IN_CHUNKS.test(file) ? files.filter((one) => IN_CHUNKS.test(one)) : null),
    read: stepsOfAntigravity
  },
  cursor: {
    complete: async (about, { file }) => (about.cwd ? about : { ...about, cwd: await withCursorChatMetaScan({}, () => readCursorDesktopProjectCwd(file.path)) }),
    read: askedOfCursor,
    keepsNoResults: true,
    isInChats: true
  },
  dsh: { read: detailed(decodeDshTranscriptLine) },
  opencode: { find: opencodes, readAll: (database, id) => inOpencodes(database, id) },
  opencode2: { find: opencodes, readAll: (database, id) => inOpencodes(database, id) },
  copilot: { read: saidToCopilot },
  pi: AS_PI,
  omp: AS_PI,
  'prime-agent': AS_PI,
  openclaw: AS_PI,
  grok: {
    // One of its two kinds is found by a summary, beside which the chat is.
    pieces: (file) => (file.endsWith('.json') ? [grokTranscriptPathForMetadata(file)] : null),
    read: (line, { record, id }) => (record.synthetic_reason ? [] : [onlyAsked(said(decodeGrokTranscriptLine(line, id)), record)])
  },
  droid: {},
  kimi: {},
  qoder: { read: stepsOfQoder },
  codebuddy: { read: saidToCodebuddy },
  hermes: { find: (issues) => hermesDiscoveries({}, [], Infinity, issues), readAll: async (dbPath, sessionId) => readHermesChatTranscript({ dbPath, sessionId }) },
  zcode: { find: (issues) => zcodeDiscoveries({}, [], Infinity, issues), readAll: (database, id) => inOpencodes(database, id, 'zcode') },
  devin: {
    find: (issues) => {
      const known = { devinAccountCliDirs: orcasAccounts('devin').map((folder) => path.join(folder, 'cli')) }
      return [...inFiles('devin', issues, known), ...devinDatabaseDiscoveries(known, [], Infinity, issues)]
    },
    isInChats: true
  },
  rovo: {},
  cline: {},
  muse: {},
  jcode: {},
  kiro: {}
}

export const readsWithOrca = (kind) => Object.hasOwn(AGENTS, kind)

/** Where the sessions of an agent are, as Orca finds them; what could not be looked into is left out. @returns {Promise<object[]>} */
export async function discover(kind) {
  const issues = [] // of files that cannot be read; the others are there all the same
  const looking = AGENTS[kind].find?.(issues) ?? inFiles(kind, issues)
  const all = (await Promise.all(looking.map((one) => one.catch(() => null)))).filter((one) => one?.agent === kind)
  // An agent can have databases of which this Node can say no more than that they are there.
  isBlindTo[kind] = !isSqliteAvailable() && issues.some((one) => one.path)
  found[kind] = all
  return all
}
/** What was found of each agent last. */
const found = {}
const isBlindTo = {}
/** Whether an agent keeps its sessions here in a database, and this Node is too old to read one: only known after `discover`. */
export const cannotOpen = (kind) => isBlindTo[kind] === true

/** @param {object} [known] places that Orca knows besides the usual ones */
function inFiles(kind, issues, known = {}) {
  const { rootDirs, ...source } = AI_VAULT_AGENT_SOURCES[kind]
  const roots = [...new Set(rootDirs(known, []))]
  return roots.map((rootDir) => discoverFiles({ ...source, rootDir, agent: kind, limit: Infinity, issues, directoryPredicate: (name, depth) => name !== SUBAGENTS && (source.directoryPredicate?.(name, depth) ?? true) }))
}
/** A long chat of Antigravity's is in several files, one after the other. */
const IN_CHUNKS = /[\\/]chunks[\\/]transcript(?:_full)?[\\/][^\\/]+$/
/** Several agents keep what their sub-agents did in a folder of this name, beside or below the session. */
const SUBAGENTS = 'subagents'

/** Both versions of OpenCode are in one database, and each of these discoveries says of which its sessions are. */
function opencodes(issues) {
  return opencodeDiscoveries({ opencodeAccountDataDirs: orcasAccounts('opencode') }, [], Infinity, issues)
}

/** With its steps, which Orca's reader for all agents makes one text of. */
async function inOpencodes(database, sessionId, agent) {
  const { messages, error } = await readOpenCodeNativeChatTranscriptFull(sessionId, { resolveDbPath: async () => database }, undefined, agent)
  if (!messages) throw new Error(error)
  return messages
}

/**
 * Orca reads of Antigravity only what was said. Nearly all of such a session is steps, though: what the model wants done
 * stands in its answers (`tool_calls`), and what came of each in a line of its own after that, in the same order. Those
 * lines are `GENERIC`; what else there is, like a checkpoint or a word of the system, nobody said and no step gave. A text
 * that a step is given is written with quotes around it.
 */
function stepsOfAntigravity(_, { record: { type, source, content, tool_calls: calls, status, error, created_at: timestamp }, told }) {
  if (source === 'MODEL' && type === 'GENERIC') {
    return [{ role: 'tool', timestamp, blocks: [{ kind: 'tool_result', textParts: typeof content === 'string' ? [content] : [], isError: status === 'ERROR' || Boolean(error) }] }]
  }
  if (source !== 'MODEL' || type !== 'PLANNER_RESPONSE' || !Array.isArray(calls)) return told
  const plain = (args) => Object.fromEntries(Object.entries(args ?? {}).map(([name, value]) => [name, unquoted(value)]))
  return [...told, { role: 'assistant', timestamp, blocks: calls.map(({ name, args }) => ({ kind: 'tool_call', name, input: plain(args) })) }]
}

/**
 * Orca reads of Gemini only what was said. The steps are in the same records (`ToolCallRecord` in the source of Gemini CLI):
 * it writes an answer again under its name as they go on, each time with all of them.
 */
function stepsOfGemini(_, { record: { type, content, displayContent, toolCalls, timestamp }, told, seen }) {
  if (type === 'user' && told.length > 0) return [{ role: 'user', timestamp, blocks: [{ kind: 'text', text: askedOfGemini(displayContent ?? content) }] }]
  if (type !== 'gemini' || !Array.isArray(toolCalls)) return told
  const isFirst = (what) => !seen.has(what) && Boolean(seen.add(what))
  const begun = toolCalls.filter(({ id }) => isFirst(`call ${id}`))
  const done = toolCalls.filter(({ id, status, result }) => (result || GEMINIS_ENDS.includes(status)) && isFirst(`result ${id}`))
  return [
    ...told,
    ...(begun.length > 0 ? [{ role: 'assistant', timestamp, blocks: begun.map(({ id, name, args }) => ({ kind: 'tool_call', id, name, input: args })) }] : []),
    ...(done.length > 0 ? [{ role: 'tool', timestamp, blocks: done.map(({ id, status, result, resultDisplay }) => ({ kind: 'tool_result', id, output: givenBy(result) || (typeof resultDisplay === 'string' ? resultDisplay : ''), isError: status !== 'success' })) }] : [])
  ]
}

/**
 * With a question that names a file (`@login.js`) goes all that is in it. Gemini writes down beside that what it shows of
 * the question itself; an older one does not, and there the files stand between two lines of its own.
 */
const askedOfGemini = (content) => [content].flat().map((part) => (typeof part === 'string' ? part : part?.text ?? '')).join('').replace(GEMINIS_FILES, '')
const GEMINIS_FILES = /\n?--- Content from referenced files ---[^]*?(?:--- End of content ---|$)/g
const GEMINIS_ENDS = ['success', 'error', 'cancelled']

/** What a tool gave to the model: a text, or parts of which each is a text or has one inside. */
function givenBy(result) {
  const texts = [result].flat().map((part) => (typeof part === 'string' ? part : part?.text ?? part?.functionResponse?.response?.output ?? part?.functionResponse?.response?.error))
  return texts.filter((text) => typeof text === 'string').join('\n')
}

/** What Orca leaves out of Qoder's records, which are written as Claude Code does it: the steps in them. What no person said has a mark there, and Orca's reader for its search takes it all the same. */
function stepsOfQoder(_, { record: { type, isMeta, isSidechain, message, timestamp }, told }) {
  if (isMeta || isSidechain) return []
  if (!Array.isArray(message?.content)) return told
  const steps = decodeSessionMessage(type, message.content, timestamp).blocks.filter(({ kind }) => kind === 'tool_call' || kind === 'tool_result')
  return steps.length > 0 ? [...told, { role: type, blocks: steps, timestamp }] : told
}

/** With `source`, it is Copilot that says something in a person's name: a skill that they called, which stands there as a whole, what it remembers, or another agent. */
function saidToCopilot(line, { record, id }) {
  return record.type === 'user.message' && record.data?.source ? [] : [said(decodeCopilotTranscriptLine(line, id))]
}

/** What CodeBuddy says in a person's name: it marks what it does not even answer, and tells itself when something in the background is done. */
function saidToCodebuddy(_, { record: { role, providerData }, told }) {
  if (role !== 'user') return told
  return providerData?.skipRun === true ? [] : told.filter(({ blocks }) => !blocks.some(({ text }) => text && isKnownHarnessInjectedUserTurnText(text)))
}

/** Around what a person asked, Cursor writes what they have open, the files that they named and its own rules. */
function askedOfCursor(_, { record, told }) {
  return told.map((message) => onlyAsked(message, record))
}

/**
 * Of Cursor and Grok: what a person asked is in an envelope of its own (`<user_query>`), and the paragraphs beside that are
 * none of theirs. An older one writes no envelope, and there it is all.
 */
function onlyAsked(message, { message: inside, content = inside?.content }) {
  if (message?.role !== 'user') return message
  const texts = [content].flat().map((part) => (typeof part === 'string' ? part : part?.text)).filter((text) => typeof text === 'string')
  const asked = texts.filter((text) => stripGrokUserQueryEnvelope(text) !== text)
  if (asked.length === 0) return message
  return { ...message, blocks: [...message.blocks.filter((block) => (block.kind ?? block.type) !== 'text'), ...asked.map((text) => ({ kind: 'text', text: stripGrokUserQueryEnvelope(text) }))] }
}

function unquoted(value) {
  if (typeof value !== 'string' || !/^".*"$/s.test(value)) return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/** For how long what was read of the notes is taken for what they say. */
const LATELY = 10_000
const NONE = []
let [notes, isAbout] = [null, NONE]

/**
 * The folder and the title of each session of Antigravity are in files that all have in common, which can be large: they
 * are read once for all sessions that are looked at in the same moment. In which folder one of Orca's chats is, was found
 * together with it: so they are read anew once there may be another one.
 */
function notesOfAntigravity() {
  const discoveries = found.antigravity ?? NONE
  if (isAbout !== discoveries) notes = null
  isAbout = discoveries
  notes ??= new Promise((resolve, reject) => {
    const over = new Promise((end) => setTimeout(end, LATELY).unref()).then(() => { if (isAbout === discoveries) notes = null })
    withAntigravityWorkspaceScan({ discoveries }, async ({ resolver }) => {
      resolve({ resolver, titleOf: activeAntigravityScanTitle() })
      await over
    }).catch((error) => {
      notes = null
      reject(error)
    })
  })
  return notes
}
