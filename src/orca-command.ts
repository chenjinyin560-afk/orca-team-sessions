/**
 * What only Orca's command line does, and nothing in its plugin interface (host API 1.10): it starts a terminal with a
 * shell that is named, says which of its chats has a session, and which agents are installed. Orca means a plugin's
 * worker to use it (docs/reference/plugin-authoring.md in its source).
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const LIMIT = 30_000
/** On Linux, `orca` is a screen reader. */
const NAMES: Partial<Record<NodeJS.Platform, string>> = { win32: 'orca.exe', linux: 'orca-ide' }

/** `code`, the message and `data` are Orca's. `cut_off`: it did not answer in time, and may have done it all the same. */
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
function program(): string {
  const name = NAMES[process.platform] ?? 'orca'
  const { resourcesPath } = process as { resourcesPath?: string }
  const beside = path.join(path.dirname(process.execPath), ...(process.platform === 'darwin' ? ['..', 'Resources'] : ['resources']))
  const parts = [process.env.ORCA_APP_RESOURCES_PATH, resourcesPath, beside].filter((folder) => folder !== undefined)
  return parts.map((folder) => path.join(folder, 'bin', name)).find((file) => existsSync(file)) ?? name
}

/** A workspace as the command wants it named. `workspace.list` gives two kinds of ids; Orca's own binding of the plugin interface tells them apart like this. */
export const worktreeOf = (workspaceId: string) => (workspaceId.startsWith('identity:') ? workspaceId : `id:${workspaceId}`)

/** Runs `orca …`; no shell reads the words. @returns what Orca gives as the result */
export async function askOrca<T>(...words: string[]): Promise<T> {
  // On Windows the command finds the running Orca by this, which Orca hands on to a plugin since 1.4.280 only.
  const env = { APPDATA: path.join(homedir(), 'AppData', 'Roaming'), ...process.env }
  const said = await run(program(), [...words, '--json'], { env, cwd: homedir(), timeout: LIMIT, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }).then(
    ({ stdout }) => stdout,
    (error: Error & { killed?: boolean; stdout?: string }) => {
      if (error.killed) throw new OrcaCommandError('cut_off', error.message)
      if (!error.stdout) throw new OrcaCommandError('failed', error.message)
      return error.stdout // what it refuses, it says there, and ends with 1
    }
  )
  const { ok, result, error } = JSON.parse(said) as { ok: boolean; result: T; error?: { code: string; message: string } }
  if (!ok) throw new OrcaCommandError(error?.code ?? 'failed', error?.message ?? said)
  return result
}
