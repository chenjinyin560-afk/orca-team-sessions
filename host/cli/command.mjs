/**
 * Puts the command `team` on this computer: a small file that starts `team.mjs` with whatever Node there is, which can be
 * Orca itself. It is written anew each time this program starts, as the plugin and Orca move when they are updated; the
 * path of the command stays the same.
 *
 * Orca gives a plugin no way to put anything on the PATH of its terminals and chats: a hook can add a variable for an agent
 * that is started in a terminal, none for a chat. So the words that an agent gets name the command by its whole path.
 */
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { BIN, writePrivately } from './place.mjs'

const PROGRAM = fileURLToPath(new URL('team.mjs', import.meta.url))
const isWindows = process.platform === 'win32'
const GONE = 'Orca 的“团队会话”插件不在了，或者刚更新过。请他打开一次 Orca，再运行一次同一条命令。'
/** For Windows' own shell, which reads no letters but its own. */
const GONE_PLAIN = 'Orca or its plugin is not there. Open Orca once, then run this again.'
const OURS = 'orca-team-sessions'

/** Looks for Node on the PATH, new enough for this program. */
async function nodeOnPath() {
  try {
    const { stdout } = await promisify(execFile)('node', ['-p', 'process.version + "\\n" + process.execPath'], { encoding: 'utf8', timeout: 5_000, windowsHide: true })
    const [version, file] = stdout.trim().split('\n')
    const [major, minor] = version.slice(1).split('.').map(Number)
    return major > 20 || (major === 20 && minor >= 3) || (major === 18 && minor >= 17) ? file : null
  } catch {
    return null
  }
}

export async function writeCommand() {
  const programs = [...new Set([await nodeOnPath(), process.execPath].filter(Boolean))]
  // All that can have letters of other alphabets in it, as somebody's name in a path, is in a file that Node reads: cmd.exe does not read such letters.
  writePrivately(path.join(BIN, 'team-start.mjs'), [
    "import { existsSync } from 'node:fs'", `const program = new URL(${JSON.stringify(pathToFileURL(PROGRAM).href)})`,
    `if (existsSync(program)) await import(program)`, `else { console.log(${JSON.stringify(GONE)}); process.exitCode = 3 }`, ''
  ].join('\n'))
  writePrivately(path.join(BIN, 'team'), shellCommand(programs), 0o700)
  if (isWindows) writePrivately(path.join(BIN, 'team.cmd'), windowsCommand(programs))
}

/** For every shell but Windows' own; there, Git Bash uses it. A link that leads here is followed first. */
function shellCommand(programs) {
  const quoted = programs.map((file) => `'${(isWindows ? file.replaceAll('\\', '/') : file).replaceAll("'", `'\\''`)}'`)
  return [
    '#!/bin/sh',
    `# ${OURS}: Orca 的“团队会话”插件放的，给 AI 用：team --help`,
    'self=$0',
    'while [ -h "$self" ]; do',
    '  to=$(readlink "$self")',
    '  case $to in /*) self=$to ;; *) self=$(dirname "$self")/$to ;; esac',
    'done',
    'here=$(cd "$(dirname "$self")" && pwd)',
    // Git Bash writes a path as /c/Users/…, which Node takes for a folder on the disk that it is on.
    ...(isWindows ? ['command -v cygpath >/dev/null 2>&1 && here=$(cygpath -m "$here")'] : []),
    `for program in ${quoted.join(' ')} "$(command -v node 2>/dev/null)" "$HOME"/.orca-remote/runtimes/node-*/bin/node; do`,
    '  [ -x "$program" ] || continue',
    '  unset NODE_OPTIONS',
    '  ELECTRON_RUN_AS_NODE=1 exec "$program" "$here/team-start.mjs" "$@"',
    'done',
    `echo '${GONE}'`,
    'exit 3',
    ''
  ].join('\n')
}

/**
 * What stands behind it goes through cmd.exe once more, which takes `%…%` for a variable and ends at a new line: the help
 * tells agents to put anything longer into a file.
 */
function windowsCommand(programs) {
  const home = homedir()
  const written = programs.map((file) => (file.toLowerCase().startsWith(`${home.toLowerCase()}\\`) ? `%USERPROFILE%${file.slice(home.length)}` : file))
  return [
    '@echo off', `rem ${OURS}`, 'setlocal DisableDelayedExpansion', 'set "ELECTRON_RUN_AS_NODE=1"', 'set "NODE_OPTIONS="',
    ...written.map((file) => `if exist "${file}" ("${file}" "%~dp0team-start.mjs" %* & exit /b)`),
    'where node >nul 2>nul && (node "%~dp0team-start.mjs" %* & exit /b)', `echo ${GONE_PLAIN}`, 'exit /b 3', ''
  ].join('\r\n')
}
