/**
 * What only Orca's command line does, and nothing in its plugin interface (host API 1.10): it starts a terminal with a
 * shell that is named, says which of its chats has a session, which agents are installed and with which models, and starts
 * one in a chat. Orca means a plugin's worker to use it (docs/reference/plugin-authoring.md in its source).
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { codeIn, hasWordsOfPeople, howItEnded } from '../host/command-failure.mjs'
import { isNewPlace } from './place-ids'

const run = promisify(execFile)
const LIMIT = 30_000
/** On Linux, `orca` is a screen reader. */
const NAMES: Partial<Record<NodeJS.Platform, string>> = { win32: 'orca.exe', linux: 'orca-ide' }

/**
 * `code`, the message and `data` are Orca's, but for three codes. `no_command`: there is no such program. `cut_off`: it did not
 * answer in time, and `failed`: it said nothing that can be read; it may have done it all the same. The message can go into
 * a log: of a command that brings what a person wrote, it is only how that ended.
 */
export class OrcaCommandError extends Error {
  readonly code: string
  readonly data: unknown

  constructor(code: string, message: string, data?: unknown) {
    super(message)
    this.code = code
    this.data = data
  }
}

/** The one that is part of the Orca which started this program, wherever that is installed; else whichever the system finds. */
export function program(): string {
  const name = NAMES[process.platform] ?? 'orca'
  const { resourcesPath } = process as { resourcesPath?: string }
  const beside = path.join(path.dirname(process.execPath), ...(process.platform === 'darwin' ? ['..', 'Resources'] : ['resources']))
  const parts = [process.env.ORCA_APP_RESOURCES_PATH, resourcesPath, beside].filter((folder) => folder !== undefined)
  return parts.map((folder) => path.join(folder, 'bin', name)).find((file) => existsSync(file)) ?? name
}

/** A workspace as the command wants it named. `workspace.list` gives two kinds of ids; Orca's own binding of the plugin interface tells them apart like this. */
export const worktreeOf = (workspaceId: string) => (workspaceId.startsWith('identity:') ? workspaceId : `id:${workspaceId}`)

/** On the line of a command: which workspace is meant; nothing for a folder that is none of Orca's yet, where this computer is meant. */
export const inWorkspace = (workspaceId: string) => (isNewPlace(workspaceId) ? [] : ['--worktree', worktreeOf(workspaceId)])

/** Runs `orca …`; no shell reads the words. @returns what Orca gives as the result */
export const askOrca = <T>(...words: string[]): Promise<T> => askOrcaFor(LIMIT, ...words)

/** The same for what can take longer: waits so many milliseconds at most. */
export async function askOrcaFor<T>(limit: number, ...words: string[]): Promise<T> {
  // On Windows the command finds the running Orca by this, which Orca hands on to a plugin since 1.4.280 only.
  const env = { APPDATA: path.join(homedir(), 'AppData', 'Roaming'), ...process.env }
  const ended = (error: { killed?: boolean; code?: unknown }, why = '') => howItEnded('orca', words, error, why)
  const said = await run(program(), [...words, '--json'], { env, cwd: homedir(), timeout: limit, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }).then(
    ({ stdout }) => stdout,
    (error: Error & { code?: unknown; killed?: boolean; stdout?: string; stderr?: string }) => {
      if (error.killed) throw new OrcaCommandError('cut_off', ended(error))
      if (!error.stdout) throw new OrcaCommandError(error.code === 'ENOENT' ? 'no_command' : 'failed', ended(error, codeIn(error.stderr)))
      return error.stdout // what it refuses, it says there, and ends with 1
    }
  )
  const answer = answerIn(said)
  if (!answer) throw new OrcaCommandError('failed', ended({}, codeIn(said) || '一句读不懂的话'))
  const { ok, result, error } = answer
  if (ok) return result
  throw new OrcaCommandError(error?.code ?? 'failed', error?.message && !hasWordsOfPeople(words) ? error.message : ended({}, error?.code))
}

/** Something else can stand there, as when Orca is just being updated: that is no answer, and it may have done it all the same. */
function answerIn(said: string): { ok: boolean; result: any; error?: { code: string; message: string } } | null {
  try {
    return JSON.parse(said)
  } catch {
    return null
  }
}
