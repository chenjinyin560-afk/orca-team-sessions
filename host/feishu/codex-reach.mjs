/**
 * What a copy of a Codex session can get at. Whoever is in a group asks it, and everybody there reads the answer: so it only
 * says what was said in its session. It runs no command, reads no file, and has none of what its owner has connected to
 * their account: apps, the web, pictures.
 *
 * The sandbox `read-only` alone does not do that. With it, a copy reads whatever its owner can, all over the computer. And a
 * copy takes over how its session is set: one whose approvals are given by themselves got out of the sandbox, and wrote files
 * outside of its folder. So it has no commands at all, and nothing can be approved, whatever that session says. (All of this
 * was seen with the real command, 0.180.)
 *
 * Which tools a version has, it says itself. One that cannot say it, or has no way to turn these off, answers nobody.
 */
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { CopyError } from './why-not.mjs'

const run = promisify(execFile)
/** For one look at a program. */
const LOOK = 15_000
/** By these it would run commands, reach what its owner is signed in to, or see pictures anywhere on the computer. A version has to know each of them. */
const NEVER = ['shell_tool', 'apps', 'view_image']
/** And these where there are: other ways to the same, others that it could begin, and what somebody set up. */
const NOT_EITHER = [
  'unified_exec', 'plugins', 'remote_plugin', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'browser_annotation_api', 'in_app_browser', 'computer_use', 'image_generation',
  'multi_agent', 'multi_agent_v2', 'js_repl', 'goals', 'hooks', 'tool_suggest'
]
const isOff = (name) => `features.${name}=false`
/** What has to stand on every line that begins a copy, and what never may. */
const NEEDED = [
  ['--sandbox', 'read-only'], ['--ephemeral'], ['--ignore-user-config'], ['--ignore-rules'], ['-c', "approval_policy='never'"], ['-c', "web_search='disabled'"], ...NEVER.map((name) => ['-c', isOff(name)])
]
const FORBIDDEN = /^--(?:dangerously|approve|full-auto|add-dir|trust|search|web-search|enable|image|profile)|^-[aips]$|danger-full-access|workspace-write|=true$/

/** What was found out about a program, as long as it is the same file. */
const known = new Map()

/**
 * What stands on the line of `codex exec`, so that a copy can do nothing but answer.
 * @param {string} program where Codex is @param {string} folder where something can lie while it is looked at
 * @param {(program: string, args: string[], env: object) => [command: string, args: string[], options: object]} lineFor how it is run
 * @returns {Promise<string[]>}
 */
export async function onlyAnswers(program, folder, lineFor) {
  const real = await realpath(program)
  const { mtimeMs, size } = await stat(real)
  const key = `${real} ${mtimeMs} ${size}`
  if (!known.has(key)) known.set(key, featuresOf(program, folder, lineFor))
  const features = await known.get(key).catch((error) => {
    known.delete(key)
    throw error
  })
  const off = [...NEVER, ...NOT_EITHER.filter((name) => features.has(name))].flatMap((name) => ['-c', isOff(name)])
  return ['--sandbox', 'read-only', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-c', "approval_policy='never'", '-c', "web_search='disabled'", ...off]
}

/** Asked right before a copy is begun, of the line as it is then, whoever put it together. @param {string[]} args */
export function requireOnlyAnswers(args) {
  const lacks = NEEDED.filter((words) => !args.some((_, at) => words.every((word, next) => args[at + next] === word)))
  const wrong = args.filter((one) => FORBIDDEN.test(one))
  if (lacks.length + wrong.length > 0) throw new CopyError('unsafe', '为了安全没有答，请主人更新插件', `启动 codex 的参数不对：${[...lacks.map((words) => `少了 ${words.join(' ')}`), ...wrong.map((one) => `不该有 ${one}`)].join('；')}`)
}

/** @returns {Promise<Set<string>>} */
async function featuresOf(program, folder, lineFor) {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const home = await mkdtemp(path.join(folder, 'feishu-codex-')) // so that nothing is looked at that its owner has set up
  try {
    const [command, line, options] = lineFor(program, ['features', 'list'], { CODEX_HOME: home })
    const { stdout } = await run(command, line, { ...options, timeout: LOOK, windowsHide: true }).catch(() => ({ stdout: '' }))
    // Each on a line, with how far it is and whether it is on: `apps  stable  true`.
    const features = new Set(stdout.split(/\r?\n/).filter((line) => / (?:true|false)\s*$/.test(line) && !/\bremoved\b/.test(line)).map((line) => line.trim().split(/\s+/)[0]))
    const lacks = NEVER.filter((name) => !features.has(name))
    if (lacks.length > 0) throw new CopyError('too_old', '为了安全没有答：主人电脑上的 codex 要更新', `看不出这个版本的 codex 能关掉这些：${lacks.join('、')}。\n把那台电脑上的 codex 更新一次。`)
    return features
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}
