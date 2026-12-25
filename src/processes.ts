/**
 * What runs on this computer, as far as the command lines tell. Orca says of a terminal that it is open, and to a plugin
 * nothing says whether the agent that was started in it is still there.
 */
import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const LIMIT = 15_000
/** What is looked for comes by the environment: on its own command line PowerShell would find itself. Gives the names of the programs, one in a line. */
const NAMES = 'Get-CimInstance Win32_Process -Property Name, CommandLine | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:TEAM_SESSIONS_SOUGHT) } | ForEach-Object { $_.Name }'
/**
 * Orca starts cmd with the agent's command in its own command line (`cmd.exe /K chcp 65001 > nul & claude --resume …`), and
 * it stays there after the agent. It gives none of its other shells the command in words that can be found (shell-args.ts in
 * its source): PowerShell gets it encoded, and into Git Bash, or any shell elsewhere, it is typed. An agent that is a .cmd
 * file runs in a program of its own, Node mostly, that has the same words.
 */
const SHELL = 'cmd.exe'
/** Orca's own command has them, too, while it is asked about the session. */
const ORCAS = ['orca.exe', 'orca-sidecar.exe']
const ASKS_ORCA = / agent show /

/** Whether a program is there that was started with this in its command line, as an agent is with the name of the session it goes on with. */
export async function runsWith(sought: string): Promise<boolean> {
  if (process.platform !== 'win32') {
    const { stdout } = await run('ps', ['-axww', '-o', 'command='], { timeout: LIMIT, maxBuffer: 32 * 1024 * 1024 })
    return stdout.split('\n').some((line) => line.includes(sought) && !ASKS_ORCA.test(line))
  }
  const { SystemRoot = 'C:\\Windows' } = process.env
  const powershell = path.join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const { stdout } = await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', NAMES], { env: { ...process.env, TEAM_SESSIONS_SOUGHT: sought }, timeout: LIMIT, windowsHide: true })
  return isAnAgentAmong(stdout)
}

/** Whether one of these programs on Windows, one in a line, is another than the shell that an agent was started from, and than Orca's command. */
export const isAnAgentAmong = (names: string) => names.split('\n').map((name) => name.trim().toLowerCase()).some((name) => name !== '' && name !== SHELL && !ORCAS.includes(name))
