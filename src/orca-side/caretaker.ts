/**
 * What becomes of the machine on the left when this plugin is turned off or uninstalled: host/orca-side/caretaker.cjs outlives it by
 * some seconds, and takes the machine away if the plugin does not come back. It is started each time that the worker ends.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { program } from '../orca-command'

const NOTE = () => path.join(homedir(), '.orca-team-sessions', 'left-is-off')
const WAIT = 3_000

export function watchOver({ environmentId, runtimeId }: { environmentId: string; runtimeId: string }, log: (line: string) => void): void {
  const node = nodeHere()
  if (!node) return log('左边的团队会话没有人照看：没找到能用的 Node')
  const { NODE_OPTIONS: _, ...env } = process.env
  // As text: the plugin's folder is there until the worker has ended, and then, when it is uninstalled, no more.
  const care = readFileSync(new URL('../../host/orca-side/caretaker.cjs', import.meta.url), 'utf8')
  const child = spawn(node, ['-e', care, program(), environmentId, runtimeId, NOTE(), String(WAIT)], {
    cwd: homedir(), detached: true, stdio: 'ignore', windowsHide: true,
    env: { APPDATA: path.join(homedir(), 'AppData', 'Roaming'), ...env, ELECTRON_RUN_AS_NODE: '1' }
  })
  child.on('error', () => {})
  child.unref()
}

/** Which one was taken away because the plugin was off; it is said once. */
export function takeNote(): string | null {
  const file = NOTE()
  if (!existsSync(file)) return null
  const environmentId = readFileSync(file, 'utf8')
  rmSync(file, { force: true })
  return environmentId
}

/** A worker is run by Orca itself as Node, or, where Orca has a smaller program for that, by one that cannot run a text: then Orca is beside it. */
function nodeHere(): string | null {
  if (process.versions.electron || !process.versions.bun) return process.execPath
  const resources = process.env.ORCA_APP_RESOURCES_PATH
  if (!resources) return null
  const [folder, names] = process.platform === 'darwin' ? [path.join(resources, '..', 'MacOS'), ['Orca']] : [path.dirname(resources), ['Orca.exe', 'orca-ide', 'Orca']]
  return names.map((name) => path.join(folder, name)).find((file) => existsSync(file)) ?? null
}
