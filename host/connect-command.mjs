/**
 * The command that connects a computer reached over SSH or WSL. It needs only Node: the one on the
 * PATH, or the one Orca itself installs on the computers it reaches. The code travels in the
 * environment: arguments can be seen by everyone who uses that computer.
 *
 * All of it is one line, and within quotes: no `'` in what Node runs.
 */
import { ASKING, FAILED, JOINING, LOADING, STAYS } from './connect-titles.mjs'
import { knownPrograms } from './program-files.mjs'

const AGAIN = '处理好以后，回到 Orca 再点一次“连接”或“更新”。'

/** Said in the terminal when the server gives a program that the plugin does not know. No `"` in it: Node gets it as a string. */
const UNKNOWN_PROGRAM = '团队会话：没有连上。服务器上的程序比你的插件新，先更新插件：在 Orca 左边的“插件”里更新，或者运行 orca plugin update --all，然后回到 Orca 再点一次“连接”或“更新”。\\n你的插件不认识服务器给的这一份程序（也可能是下载途中被人改过），所以没有运行它，这台电脑上原来的程序也没有动。'
const NOT_CONFIRMED = '你没有确认，这台电脑上什么都没动'
const ANYWAY = '如果管理员确认服务器刚更新过、仍然要用这一份连接，输入 y 再按回车；直接按回车就不连接：'

/** The newest thing that the program uses; Node has it from 18.17 and 20.3 on. People are told to get one that is still looked after, and that can read what Codex has compressed. */
const IS_NEW_ENOUGH = 'process.exit(AbortSignal.any ? 0 : 1)'

/**
 * What Node does there: it downloads the program from the team server, and runs it only if it is one that the plugin
 * knows. A server in other hands, or anything on the way, could give a computer something else to run. Nothing is
 * written, either, before that is settled.
 */
const FETCH_AND_RUN = [
  'import { spawnSync } from "node:child_process"',
  'import { createHash } from "node:crypto"',
  'import { mkdirSync, writeFileSync } from "node:fs"',
  'import { homedir } from "node:os"',
  'import path from "node:path"',
  'const [server, place, known] = process.argv.slice(-3)',
  'const title = (words) => { if (process.stdout.isTTY) process.stdout.write("\\u001b]0;" + words + "\\u0007") }',
  `const fail = (why, more) => { console.error("团队会话：没有连上。" + why + (more ? "（" + more + "）" : "") + "。${AGAIN}"); if (process.stdout.isTTY) { title("${FAILED}" + why); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${STAYS * 1_000}) } process.exit(1) }`,
  'const there = await fetch(server + "/api/health", { signal: AbortSignal.timeout(10000) }).catch((error) => fail("连不上团队服务器，看看那台电脑的网络通不通", server + "，" + (error.cause?.code ?? error.name)))',
  'if (!there.ok) fail("团队服务器没有答应，请告诉管理员", server + " 返回 " + there.status)',
  'const lost = (error) => fail("没能下载小程序，团队服务器中途连不上了，看看那台电脑的网络通不通", server + "，" + (error.cause?.code ?? error.name))',
  'const response = await fetch(server + "/host-files.json").catch(lost)',
  'if (!response.ok) fail("没能下载小程序，团队服务器没有答应，请告诉管理员", server + " 返回 " + response.status)',
  'const files = Object.entries(Object(await response.json().catch(lost))).sort(([one], [other]) => (one < other ? -1 : 1))',
  'const print = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 32)',
  `const ask = async () => { console.error("${UNKNOWN_PROGRAM}"); if (!process.stdin.isTTY) process.exit(1); title("${ASKING}"); process.stderr.write("${ANYWAY}"); const typed = await new Promise((resolve) => process.stdin.once("data", (data) => resolve(String(data).trim()))); process.stdin.pause(); if (typed !== "y" && typed !== "Y") fail("${NOT_CONFIRMED}") }`,
  'if (!known.split(",").includes(print)) await ask()',
  'const folder = path.join(homedir(), ".orca-team-sessions", "host")',
  'for (const [name, text] of files) { const file = path.join(folder, name); if (!file.startsWith(folder + path.sep) || typeof text !== "string") fail("没能下载小程序，服务器给的文件名不对：" + name); mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); writeFileSync(file, text, { mode: 0o600 }) }',
  'writeFileSync(path.join(folder, "package.json"), JSON.stringify({ type: "module" }))',
  `title("${JOINING}")`,
  // It says itself how it went.
  'process.exit(spawnSync(process.execPath, [path.join(folder, "main.mjs"), "--server", server, "--place", place], { stdio: "inherit" }).status ?? 1)'
].join('; ')

const SCRIPT = [
  'say() { if [ -t 1 ]; then printf "\\033]0;%s\\007" "$1"; fi; }',
  `say "${LOADING}"`,
  'old=',
  'for node in "$(command -v node)" "$HOME"/.orca-remote/runtimes/node-*/bin/node',
  `do [ -x "$node" ] || continue`,
  `if "$node" -e '${IS_NEW_ENOUGH}' 2>/dev/null`,
  `then exec "$node" --input-type=module -e '${FETCH_AND_RUN}' "$@"`,
  'fi',
  'old=${old:-$("$node" --version 2>/dev/null)}',
  'done',
  'why="这台电脑上没有能用的 Node${old:+（现在是 ${old}，太旧）}，请先安装 Node 22.15 或更新的版本"',
  `echo "团队会话：没有连上。$why。${AGAIN}" >&2`,
  `if [ -t 1 ]; then say "${FAILED}$why"; sleep ${STAYS}; fi`,
  'exit 1'
].join('; ')

/**
 * Runs in `sh` whatever the login shell is.
 * @param {string[]} [known] the fingerprints of the programs that may be run there
 * @param {string} [orca] which Orca it is that connects it: what `team` asks for there goes to that one first
 */
export function connectCommand(server, code, place, known = knownPrograms(), orca = '') {
  return `TEAM_SESSIONS_CODE=${quoted(code)} ${orca && `TEAM_SESSIONS_ORCA=${quoted(orca)} `}${connecting(server, place, known)}`
}

/**
 * The same for a WSL that no terminal is open in, as the input of its `sh`. It goes on in the shell that a terminal there
 * would have: many have Node only in what that reads when it starts.
 */
export function connectScript(server, code, place, known = knownPrograms(), orca = '') {
  return `TEAM_SESSIONS_CODE=${quoted(code)}\nTEAM_SESSIONS_ORCA=${quoted(orca)}\nexport TEAM_SESSIONS_CODE TEAM_SESSIONS_ORCA\nexec "\${SHELL:-/bin/sh}" -lic ${quoted(connecting(server, place, known))} </dev/null\n`
}

const connecting = (server, place, known) => ['sh', '-c', SCRIPT, 'sh', server, place, known.join()].map(quoted).join(' ')

/** One word for a shell, whatever is in it. */
export function quoted(word) {
  return /^[\w./:-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`
}
