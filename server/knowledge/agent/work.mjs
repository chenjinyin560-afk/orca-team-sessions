/**
 * The agents of one run at work: each is started with what holds it (`kinds.mjs`), told its task once the guard has it, and
 * followed line by line. What it says it has and what it reaches for is looked at as it comes: one that has more than it should,
 * or reaches out of its folder, ends all of them.
 *
 * What they are at is told on, for everybody in the team to read: without what is only the server's, as a path of it. In the server's
 * log stands how each ended and nothing that it wrote: that can have in it what was said in a session.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { cleanTextAgain } from '../../../host/clean.mjs'
import { howItEnded } from '../../../host/command-failure.mjs'
import { now } from '../../clock.mjs'
import { LED, openGuard } from './guard.mjs'
import { BUDGET_GONE, isInside } from './kinds.mjs'
import { MARK } from './left-behind.mjs'
import { homeOf, waysOut } from './program.mjs'

/** One that was ended in the middle never says what it has cost. It is counted by what it had used: dollars for a million tokens, as the dearer models are. */
const ABOUT = { input: 5, cached: 0.5, output: 25 }
/** How a line of a session begins, in both of its files: see `session-text.mjs`. */
const LINE_OF = /(?<![\w#])#(\d+) (?:人|AI|命令|做|报错|程序|前面对话的摘要)/g
/** What was still written when an agent was ended comes a moment later; and so long at most is read of one that has ended while something that it has started holds on to its output. */
const [LAST_WORDS, READS_ON] = [1_000, 10_000]

/** @typedef {{ why: string, code: string, seen: Map<number, number>, uses: { id: string, name: string, places: string[] }[], refused: Set<string> }} Came `why`: why it did not end well; '' when it did. `code`: the same for the log. `seen`: the lines of sessions that it was shown, by their numbers, and when. `refused`: which of its calls were */

/**
 * @param {object} job
 * @param {string} job.root the server's folder for agents
 * @param {string} job.folder where the agents work
 * @param {import('./connection.mjs').Ready} job.ready
 * @param {Record<string, string>} [job.names] session -> its title, for people
 * @param {number} job.mostTime
 * @param {{ onStep?: (words: string, spent: object) => void, log?: (line: string) => void }} job.told
 * @param {AbortSignal} job.signal ends all of them; its reason is an `Error` with words for people
 * @param {boolean} [job.mayStray] it is told to reach out of its folder, to see that it does not get there; `sees` gets every line then
 * @param {(line: string) => void} [job.sees]
 */
export async function agentsAtWork({ root, folder, ready: { def, program, env, secret }, names = {}, mostTime, signal, told: { onStep = () => {}, log = () => {} }, mayStray = false, sees = () => {} }) {
  const mark = randomUUID()
  const guard = await openGuard(signal, mark)
  /** One for each that was started. `tokens`, `dollars`: as it says itself at its end. `yuan`: as it is counted here, answer by answer. @type {{ soFar: Map<string, import('./kinds.mjs').Tokens>, tokens: import('./kinds.mjs').Tokens | null, dollars: number, yuan: number, hasBegun: boolean, isOver: boolean }[]} */
  const used = []
  let [stopped, at] = ['', '']
  const clean = withoutOurs([secret, root, folder, homedir(), path.dirname(process.execPath), ...waysOut()])

  /** Nobody waits any longer for one that has not ended by itself. @type {() => void} */
  let giveUp = () => {}
  const givenUp = new Promise((resolve) => { giveUp = () => resolve('没有等到它结束') })
  const stop = (why) => {
    if (stopped) return
    stopped = why
    void guard.end().then(() => sleep(LAST_WORDS)).then(giveUp)
  }
  const halted = () => stop(signal.reason.message)
  signal.addEventListener('abort', halted, { once: true })
  if (signal.aborted) halted()
  guard.whenGone(() => stop('守着 AI 进程的小程序中途没了，停下了'))
  const overtime = setTimeout(() => stop(`跑了 ${Math.round(mostTime / 60_000)} 分钟还没完，停下了`), mostTime)

  return {
    work, step, spent, clean,
    /** Why no more is to be started; '' while all is well. */
    stopped: () => stopped,
    /** It is done once none of them is there any more, nor what they have started. */
    async close() {
      clearTimeout(overtime)
      signal.removeEventListener('abort', halted)
      const left = await guard.end()
      if (left.length > 0) log(`整理的 AI 有 ${left.length} 个进程没有结束掉：${left.join('、')}`)
    }
  }

  function step(words) {
    at = clean(words)
    onStep(at, spent())
  }

  /** All of them together. While one works, what it has used is known answer by answer, and what that costs, where its program says it, only at its end. */
  function spent() {
    const sum = { input: 0, output: 0, cached: 0, dollars: 0, yuan: 0 }
    for (const { soFar, tokens, dollars, yuan } of used) {
      for (const one of tokens ? [tokens] : soFar.values()) for (const kind of ['input', 'output', 'cached']) sum[kind] += one[kind]
      sum.dollars += dollars
      sum.yuan += yuan
    }
    return sum
  }

  /**
   * Starts one, tells it what to do, and waits for its end.
   * @param {{ args: string[], words: string, limit: number }} what `limit`: what it was given to use, in its unit
   * @returns {Promise<Came>}
   */
  async function work({ args, words, limit }) {
    /** @type {Came} */
    const came = { why: stopped, code: '', seen: new Map(), uses: [], refused: new Set() }
    if (stopped) return came
    const own = { soFar: new Map(), tokens: null, dollars: 0, yuan: 0, hasBegun: false, isOver: false }
    used.push(own)
    const held = def.held?.({ program: program.before.at(-1), home: homeOf(root, def), folder }) ?? []
    const child = spawn(program.file, [...held, ...program.before, ...args], { cwd: folder, env: { ...env, [MARK]: mark }, stdio: ['pipe', 'pipe', 'pipe'], ...LED })
    child.stderr.resume() // whatever it complains about can have in it what it has read
    child.stdin.on('error', () => {}) // it ended before it had read what it was told
    createInterface({ input: child.stdout }).on('line', (line) => {
      own.hasBegun = true
      sees(line)
      const heard = heardIn(def, line)
      const strays = straysIn(heard)
      if (strays) stop(strays)
      if (heard.soFar) count(heard.soFar)
      if (heard.isOver) own.isOver = true
      if (heard.tokens) own.tokens = heard.tokens
      if (heard.dollars) own.dollars = heard.dollars
      came.uses.push(...heard.uses ?? [])
      for (const { id, isError, read } of heard.answers ?? []) {
        if (isError) came.refused.add(id)
        for (const [, seq] of read.matchAll(LINE_OF)) if (!came.seen.has(Number(seq))) came.seen.set(Number(seq), Date.now())
      }
      for (const { about } of heard.uses ?? []) step(stepOf(about, names))
      if (heard.soFar && !heard.uses?.length) step(at)
      came.why ||= heard.problem ?? ''
      came.code ||= heard.code ?? ''
    })
    /** What an answer has used. Where only we know what that costs, the agent ends here once it has used up what it was given. */
    function count(answer) {
      if (def.price && !own.soFar.has(answer.id)) own.yuan += def.price(answer, now())
      own.soFar.set(answer.id, answer)
      if (!def.price || own.yuan < limit) return
      came.why ||= BUDGET_GONE
      came.code ||= 'budget'
      child.kill('SIGKILL')
    }
    /** How it ended, for people; and the same for the log. */
    let ending = ''
    const ended = new Promise((resolve) => {
      child.on('error', (error) => {
        ending = howItEnded(def.program, [], error)
        resolve(error.code === 'ENOENT' ? `服务器上没有找到 ${def.name} 的程序` : `${def.name} 没有起来`)
      })
      const over = (code, by) => {
        if (code !== 0) ending ||= by ? `${def.program}：被 ${by} 结束` : howItEnded(def.program, [], { code })
        resolve(code === 0 ? '' : `${def.name} 退出了，编号 ${code ?? by}`)
      }
      child.on('close', over)
      child.on('exit', (code, by) => {
        // What it has started and left there goes with it, and lets go of the output that it had from it.
        if (!stopped) guard.release(child.pid)
        setTimeout(() => over(code, by), READS_ON).unref()
      })
    })
    if (child.pid) {
      // It does not know its task before the guard has it: until then it has nothing to do, and nothing to start.
      await guard.take(child.pid).then(() => child.stdin.end(words), (error) => {
        stop(error.message)
        child.kill('SIGKILL')
      })
    }
    const how = await Promise.race([ended, givenUp])
    settle(own, limit)
    if (ending || came.code || came.why) log(`整理的 AI：${[ending || `${def.program}：没有做完`, came.code, stopped && '是叫它停的'].filter(Boolean).join('，')}`)
    came.why = stopped || clean(came.why) || how || (def.tellsEnd && !own.isOver ? `${def.name} 没有做完就退出了` : '')
    step(at)
    return came
  }

  /** What one has cost that did not get to say it: by what it had used, and never more than it was given. Of one that says nothing before its end, all that it was given. */
  function settle(own, limit) {
    if (def.price || own.tokens || !own.hasBegun) return
    if (def.unit === 'tokens') {
      own.tokens = { input: limit, output: 0, cached: 0 }
      return
    }
    const sum = [...own.soFar.values()].reduce((all, { input, output, cached }) => all + (input - cached) * ABOUT.input + cached * ABOUT.cached + output * ABOUT.output, 0)
    own.dollars ||= Math.min(limit, sum / 1_000_000)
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
