/**
 * Which folder a session is about, and what is typed there to go on with it. Orca knows the folder and does not tell a
 * plugin, but the agents write it down themselves, in files of this person's that the worker may read. Where each of them
 * keeps those and what a line looks like is what Orca's own scanners go by (src/main/ai-vault/scanners in its source);
 * what is typed is what Orca types (ai-vault-resume-command.ts). Nothing else of a file is looked at, or kept.
 */
import { createReadStream, existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream'
import { createZstdDecompress } from 'node:zlib'
import { CodexConversationReader } from '../host/codex-conversation.mjs'
import { orcaFolders } from '../host/agent-homes.mjs'
import { claudeDirs, filesBelow, parse, plainFolder } from '../host/files.mjs'
import type { Traced } from './agents'
import type { Going } from './session-line'

/** What of a line may say where the session is; whoever wrote the file may have put anything there. */
type Line = { cwd?: unknown; directories?: unknown[]; data?: { context?: { cwd?: unknown } } } | null
type Agent = {
  /** The folders that its files are in. */
  places(): string[]
  words(sessionId: string, file: string): string[]
}

/**
 * How it is made of the line that goes on with a session that the same line goes on with a copy, and leaves the session as
 * it is: for the agents that Orca does this with in a terminal (FORK_ARGV of agent-resume-argv.ts in its source). It does
 * it with Grok as well, of whose sessions nothing here finds the folder.
 */
const COPIED = {
  claude: (words: string[]) => [...words, '--fork-session'],
  codex: (words: string[]) => words.with(-2, 'fork'),
  pi: (words: string[]) => words.with(-2, '--fork')
}
export const isCopied = (kind: string): kind is keyof typeof COPIED => Object.hasOwn(COPIED, kind)
export const asCopy = (kind: keyof typeof COPIED, going: Going): Going => ({ ...going, words: COPIED[kind](going.words) })

const inHome = (...way: string[]) => [path.join(homedir(), ...way)]

const AGENTS: Record<Exclude<Traced, 'codex'>, Agent> = {
  claude: { places: () => claudeDirs().map((dir) => path.join(dir!, 'projects')), words: (id) => ['claude', '--resume', id] },
  codebuddy: { places: () => inHome('.codebuddy', 'projects'), words: (id) => ['codebuddy', '--resume', id] },
  qoder: { places: () => inHome('.qoder', 'projects'), words: (id) => ['qodercli', '--resume', id] },
  droid: { places: () => [...inHome('.factory', 'sessions'), ...inHome('.factory', 'projects')], words: (id) => ['droid', '--resume', id] },
  copilot: { places: () => inHome('.copilot', 'session-state'), words: (id) => ['copilot', `--resume=${id}`] },
  pi: { places: () => inHome('.pi', 'agent', 'sessions'), words: (_, file) => ['pi', '--session', file] },
  omp: { places: () => inHome('.omp', 'agent', 'sessions'), words: (_, file) => ['omp', '--resume', file] },
  'prime-agent': { places: () => inHome('.prime', 'agent', 'sessions'), words: (_, file) => ['prime-agent', '--resume', file] }
}

/** Without the setting Codex asks which folder to go on in when this one is written in another way than it noted. */
const wordsForCodex = (sessionId: string) => ['codex', '-c', 'tui.resume_cwd=current', 'resume', sessionId]

/** What goes on with a session whose file is on another computer; null for an agent of which Orca alone knows that. */
export function wordsFor(kind: string, sessionId: string): string[] | null {
  if (kind === 'codex') return wordsForCodex(sessionId)
  return kind === 'claude' ? AGENTS.claude.words(sessionId, '') : null
}

/** @returns null when there is no file of it on this computer, or none that says where it is */
export async function traceOf(kind: Traced, sessionId: string): Promise<Going | null> {
  if (kind === 'codex') return traceOfCodex(sessionId)
  const found = await recordOf(kind, sessionId)
  return found && { folder: found.folder, words: AGENTS[kind].words(sessionId, found.file) }
}

/** The file of a session, and the folder that it began in; null as for `traceOf`. */
export async function recordOf(kind: Exclude<Traced, 'codex'>, sessionId: string): Promise<{ file: string; folder: string } | null> {
  for (const place of AGENTS[kind].places()) {
    const name = await fileOf(sessionId, place)
    const file = path.join(place, name ?? '')
    const folder = name && await firstFolder(file)
    if (folder) return { file, folder }
  }
  return null
}

/** The data folders that Codex runs with here: its usual one, and one for each account that Orca keeps. */
export async function codexHomes(): Promise<string[]> {
  const accounts = await Promise.all(orcaFolders().map((folder) => inside(path.join(folder, 'codex-accounts'))))
  return [...inHome('.codex'), ...accounts.flat().map((account) => path.join(account, 'home')).filter((home) => existsSync(path.join(home, 'sessions')))]
}

/**
 * Codex finds a session only in the data folder that it runs with. Orca gives each account one of its own, starts a
 * terminal with the one that is chosen, and usually has all of them share their sessions. Where they do not, Codex is told
 * which one has this session. The last place is where older versions of Orca had them.
 */
async function traceOfCodex(sessionId: string): Promise<Going | null> {
  const homes = await codexHomes()
  const before = orcaFolders().map((folder) => path.join(folder, 'codex-runtime-home', 'home'))
  for (const home of [...homes, ...before]) {
    const name = await fileOf(sessionId, path.join(home, 'sessions'))
    const folder = name && await lastFolderOfCodex(path.join(home, 'sessions', name))
    if (!folder) continue
    const isInEach = homes.every((one) => existsSync(path.join(one, 'sessions', name)))
    return { folder, words: wordsForCodex(sessionId), ...(!isInEach && { codexHome: home }) }
  }
  return null
}

const inside = (folder: string) => readdir(folder).then((names) => names.map((name) => path.join(folder, name)), () => [])

/** The way from a place to the file of a session, which is named by it; Copilot names the folder. Codex packs those that were not used for a week, and one that is not packed is the newer one. */
async function fileOf(sessionId: string, place: string): Promise<string | undefined> {
  const ways = (await filesBelow(place)).map((file) => path.relative(place, file))
  return ways.filter((way) => {
    const { dir, base } = path.parse(way)
    const name = base.replace(/\.jsonl(\.zst)?$/, '')
    if (name === base) return false
    return name === sessionId || name.endsWith(`-${sessionId}`) || name.endsWith(`_${sessionId}`) || (name === 'events' && path.basename(dir) === sessionId)
  }).sort((one, other) => one.length - other.length)[0]
}

/** Where a session began, which is where it is found again. */
async function firstFolder(file: string): Promise<string | null> {
  for await (const text of linesOf(file)) {
    const line = parse(text) as Line
    const folder = named(line?.cwd ?? line?.directories?.[0] ?? line?.data?.context?.cwd)
    if (folder) return folder
  }
  return null
}

/** A session of Codex's can move on to another folder: the last one counts, as for Orca. */
async function lastFolderOfCodex(file: string): Promise<string | null> {
  const reader = new CodexConversationReader()
  for await (const text of linesOf(file)) reader.read(text)
  return named(reader.about.cwd)
}

const named = (folder: unknown) => (typeof folder === 'string' && folder ? plainFolder(folder) : null)

/** The lines that may name a folder. A file can be large, with pictures in it: it is read piece by piece, and nothing is made of other lines. */
async function* linesOf(file: string): AsyncGenerator<string> {
  const namesOne = (text: string) => /"(?:cwd|directories)"/.test(text)
  const packed = createReadStream(file)
  const pieces = file.endsWith('.zst') ? pipeline(packed, createZstdDecompress(), () => {}) : packed
  let rest = ''
  for await (const piece of pieces.setEncoding('utf8') as AsyncIterable<string>) {
    if (!piece.includes('\n')) {
      rest += piece
      continue
    }
    const lines = (rest + piece).split('\n')
    rest = lines.pop()!
    yield* lines.filter(namesOne)
  }
  if (namesOne(rest)) yield rest
}
