/**
 * The agents of one run at work: each is started with what holds it (`kinds.mjs`), told its task once the guard has it, and
 * followed line by line. What it says it has and what it reaches for is looked at as it comes: one that has more than it should,
 * or reaches out of its folder, ends all of them.
 *
 * What they do is told on, for everybody in the team to read: without what is only the server's, as a path of it.
 */
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { cleanTextAgain } from '../../../host/clean.mjs'
import { shortened } from '../../../host/knowledge/text.mjs'
import { LED, openGuard } from './guard.mjs'
import { isInside } from './kinds.mjs'
import { waysOut } from './program.mjs'

const MOST_LINE = 380
/** Of what an agent complains about, for the log. */
const MOST_COMPLAINT = 600

/** @typedef {{ why: string, opened: Set<string>, uses: { id: string, name: string, places: string[] }[], refused: Set<string> }} Came `why`: why it did not end well; '' when it did. `opened`: the sessions of which it opened a file. `refused`: which of its calls were */

/**
 * @param {object} job
 * @param {string} job.root the server's folder for agents
 * @param {string} job.folder where the agents work
 * @param {import('./connection.mjs').Ready} job.ready
 * @param {Record<string, string>} [job.names] session -> its title, for people
 * @param {number} job.mostTime
 * @param {{ onStep?: (words: string, spent: object) => void, onLine?: (line: string) => void, log?: (line: string) => void }} job.told
 * @param {boolean} [job.mayStray] it is told to reach out of its folder, to see that it does not get there; `sees` gets every line then
 * @param {(line: string) => void} [job.sees]
 */
export async function agentsAtWork({ root, folder, ready: { def, program, env, secret }, names = {}, mostTime, told: { onStep = () => {}, onLine = () => {}, log = () => {} }, mayStray = false, sees = () => {} }) {
  const guard = await openGuard()
  /** One for each that was started. @type {{ soFar: Map<string, import('./kinds.mjs').Tokens>, tokens: import('./kinds.mjs').Tokens | null, dollars: number }[]} */
  const used = []
  let [stopped, at] = ['', '']
  const clean = withoutOurs([secret, root, folder, homedir(), path.dirname(process.execPath), ...waysOut()])

  const stop = (why) => {
    if (stopped) return
    stopped = why
    guard.end()
  }
  guard.whenGone(() => stop('守着 AI 进程的小程序中途没了，停下了'))
  const limit = setTimeout(() => stop(`跑了 ${Math.round(mostTime / 60_000)} 分钟还没完，停下了`), mostTime)

  return {
    work, say, step, spent, stop,
    /** Why no more is to be started; '' while all is well. */
    stopped: () => stopped,
    close() {
      clearTimeout(limit)
      guard.end()
    }
  }

  /** For whoever reads along. */
  function say(words) {
    for (const line of clean(words).split('\n')) if (line.trim()) onLine(shortened(line.trim(), MOST_LINE))
  }

  function step(words) {
    at = clean(words)
    onStep(at, spent())
  }

  /** All of them together. While one works, what it has used is known answer by answer, and what that costs only at its end. */
  function spent() {
    const sum = { input: 0, output: 0, cached: 0, dollars: 0 }
    for (const { soFar, tokens, dollars } of used) {
      for (const one of tokens ? [tokens] : soFar.values()) for (const kind of ['input', 'output', 'cached']) sum[kind] += one[kind]
      sum.dollars += dollars
    }
    return sum
  }

  /**
   * Starts one, tells it what to do, and waits for its end.
   * @param {{ args: string[], words: string, who?: string }} what `who`: stands before what it does, where several work at once
   * @returns {Promise<Came>}
   */
  async function work({ args, words, who = '' }) {
    /** @type {Came} */
    const came = { why: stopped, opened: new Set(), uses: [], refused: new Set() }
    if (stopped) return came
    const own = { soFar: new Map(), tokens: null, dollars: 0 }
    used.push(own)
    const before = who && `［${who}］`
    const child = spawn(program.file, [...program.before, ...args], { cwd: folder, env, stdio: ['pipe', 'pipe', 'pipe'], ...LED })
    let complaint = ''
    child.stderr.setEncoding('utf8').on('data', (piece) => { complaint = `${complaint}${piece}`.slice(-MOST_COMPLAINT) })
    child.stdin.on('error', () => {}) // it ended before it had read what it was told
    createInterface({ input: child.stdout }).on('line', (line) => {
      sees(line)
      const heard = heardIn(def, line)
      const strays = straysIn(heard)
      if (strays) stop(strays)
      if (heard.soFar) own.soFar.set(heard.soFar.id, heard.soFar)
      if (heard.tokens) own.tokens = heard.tokens
      if (heard.dollars) own.dollars = heard.dollars
      if (heard.say) say(`${before}${heard.say}`)
      came.uses.push(...heard.uses ?? [])
      for (const { id, isError } of heard.answers ?? []) if (isError) came.refused.add(id)
      for (const { about } of heard.uses ?? []) {
        const [, name] = /sessions[\\/]+(s\d+)\b/.exec(about) ?? []
        if (name) came.opened.add(name)
        say(`· ${before}${stepOf(about, names)}`)
        step(stepOf(about, names))
      }
      if (heard.soFar && !heard.uses?.length) step(at)
      came.why ||= heard.problem ?? ''
    })
    const ended = new Promise((resolve) => {
      child.on('error', (error) => resolve(error.code === 'ENOENT' ? `服务器上没有找到 ${def.name} 的程序` : `${def.name} 没有起来`))
      child.on('close', (code) => resolve(code === 0 ? '' : `${def.name} 退出了，编号 ${code}`))
    })
    if (child.pid) {
      // It does not know its task before the guard has it: until then it has nothing to do, and nothing to start.
      await guard.take(child.pid).then(() => child.stdin.end(words), (error) => {
        stop(error.message)
        child.kill('SIGKILL')
      })
    }
    const how = await ended
    if (complaint && (how || came.why)) log(`整理的 AI 抱怨：${clean(complaint).replace(/\s+/g, ' ')}`)
    came.why = stopped || came.why || how
    step(at)
    return came
  }

  /** What an agent must not have, or not reach for. @returns {string} why everything stops; '' when all is as it should be */
  function straysIn({ began, uses = [] }) {
    if (began?.servers.length) return '它接着别的工具服务器，不该有，停下了'
    if (def.tools && began?.tools.some((tool) => !def.tools.includes(tool))) return '它手里有不该有的工具，停下了'
    if (def.tools && uses.some(({ name }) => !def.tools.includes(name))) return '它用了不该有的工具，停下了'
    if (mayStray || !uses.some(({ places }) => places.some((place) => !isInside(folder, place)))) return ''
    log('整理的 AI 想打开给它的文件夹以外的东西，停下了')
    return '它想看给它的文件夹以外的东西，停下了'
  }
}

/** Takes out what everybody may not read: the key, the ways out of the network, and where things are on this server. */
export function withoutOurs(ours) {
  const written = [...new Set(ours.filter((one) => one && one.length > 3).flatMap((one) => [one, one.replaceAll('\\', '/'), one.replaceAll('/', '\\'), one.replaceAll('\\', '\\\\')]))].sort((a, b) => b.length - a.length)
  return (words) => cleanTextAgain(written.reduce((text, one) => text.replaceAll(one, '…'), String(words ?? '')))
}

function heardIn(def, line) {
  try {
    return def.hear(JSON.parse(line)) ?? {}
  } catch {
    return {} // something that is no JSON, or of a form that is newer than this
  }
}

/** What it is at, for people: 读「修登录」. */
function stepOf(what, names) {
  const [, name, isShort] = /sessions[\\/]+(s\d+)[\\/]+[\w-]+(\.short)?\.md/.exec(what) ?? []
  if (name) return `${isShort ? '翻' : '读'}「${names[name] ?? name}」`
  if (/changes\.json|DONE/.test(what)) return '写新的一版'
  if (/result[\\/]+notes/.test(what)) return '看笔记、写笔记'
  if (/knowledge[\\/]|STANDARD|LAST|TASK|INDEX/.test(what)) return '读现在的知识'
  return `在找 ${what.replace(/\s+/g, ' ').slice(0, 60)}`
}
