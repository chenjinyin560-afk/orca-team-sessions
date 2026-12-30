/**
 * Hands out the host program (`host/`), so that a computer reached over SSH needs nothing
 * installed but Node. The plugin has that computer download the files, and run them if it knows them
 * (`host/connect-command.mjs`). Older plugins run `connect.mjs` there instead, with the server's address, what
 * Orca calls that computer, and a one-time code in the environment.
 */
import { fileURLToPath } from 'node:url'
import { readProgram } from '../host/program-files.mjs'

const FOLDER = process.env.HOST_FILES ?? fileURLToPath(new URL('../host', import.meta.url))

let program = null

/**
 * The files of the program, and which version that is. It stays the one this server was started with.
 * @returns {{ version: string, files: Record<string, string> }}
 */
export function hostProgram() {
  return program ??= readProgram(FOLDER)
}

/** For plugins from before the command that connects a computer downloaded the program itself: they run this there. */
export const CONNECT_SCRIPT = `
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
const [server, place] = process.argv.slice(-2)
const lost = (error) => {
  throw new Error('没能下载小程序，和服务器 ' + server + ' 的连接断了，请检查这台电脑的网络（' + (error.cause?.code ?? error.name) + '）')
}
const response = await fetch(server + '/host-files.json').catch(lost)
if (!response.ok) throw new Error('没能下载小程序，服务器 ' + server + ' 返回 ' + response.status + '，请告诉管理员')
const folder = path.join(homedir(), '.orca-team-sessions', 'host')
for (const [name, text] of Object.entries(await response.json().catch(lost))) {
  const file = path.join(folder, name)
  if (!file.startsWith(folder + path.sep)) throw new Error('文件名不对：' + name)
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, text, { mode: 0o600 })
}
writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}')
// It says itself how it went.
process.exit(spawnSync(process.execPath, [path.join(folder, 'main.mjs'), '--server', server, '--place', place], { stdio: 'inherit' }).status ?? 1)
`.trimStart()
