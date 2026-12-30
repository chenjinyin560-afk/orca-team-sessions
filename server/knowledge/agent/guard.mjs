/**
 * Sees to it that no agent outlives the team server, nor what an agent has started, whether the server is stopped, ends in
 * the middle, or is killed. That cannot be done by the server itself, which may not be there any more: a small program beside it
 * does it, one for each run. It is told of every agent before that knows its task, and ends them all when the server lets go of it.
 *
 * While the server is there it looks after them as well: what the guard has not ended, the server ends, and a run is only
 * over once none of them is there any more.
 *
 * Without a guard, no agent is started.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { endThem, leftBehind } from './left-behind.mjs'

const isWindows = process.platform === 'win32'
/** The first time, Windows compiles what the guard needs, on a busy machine for a while. */
const [READY_WITHIN, TAKES_WITHIN, ENDS_WITHIN, GONE_WITHIN] = [60_000, 10_000, 5_000, 15_000]
const LOOKS_EVERY = 100
const fileOf = (name) => fileURLToPath(new URL(name, import.meta.url))

const start = (mark) => (isWindows
  ? spawn(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileOf('guard-windows.ps1')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  : spawn(process.execPath, [fileOf('guard-elsewhere.mjs'), mark], { stdio: ['pipe', 'pipe', 'ignore'], detached: true }))

/**
 * @param {AbortSignal} signal nobody waits for it any more
 * @param {string} mark what stands in the environment of all that belongs to this run
 * @returns {Promise<{ take(pid: number): Promise<void>, release(pid: number): void, end(): Promise<number[]>, whenGone(work: () => void): void }>}
 *   `release`: this one has ended by itself. `end`: all agents are ended, at once; it is done when none is there any more, and gives those that still are after a while
 */
export async function openGuard(signal, mark) {
  const child = start(mark)
  /** What it is asked for and has not answered yet. @type {Map<string, (isOk: boolean) => void>} */
  const asked = new Map()
  /** @type {Set<number>} */
  const taken = new Set()
  /** @type {Promise<number[]> | null} */
  let ending = null
  let [isGone, whenGone] = [false, () => {}]
  const answered = (what, within) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => settle(false), within)
    const settle = (isOk) => {
      clearTimeout(timer)
      asked.delete(what)
      if (isOk) resolve(undefined)
      else reject(new Error('守着 AI 进程的小程序没有起来，这次不整理。没有它，服务器一停，AI 可能还在后面跑'))
    }
    asked.set(what, settle)
  })
  const exited = new Promise((resolve) => {
    const gone = () => {
      if (isGone) return
      isGone = true
      for (const settle of asked.values()) settle(false)
      // Elsewhere than on Windows nobody ends them now but the server.
      endAll()
      whenGone()
      resolve(undefined)
    }
    child.on('error', gone)
    child.on('exit', gone)
  })
  child.stdin.on('error', () => {})
  createInterface({ input: child.stdout }).on('line', (line) => {
    const [word, pid = ''] = line.trim().split(' ')
    asked.get(word === 'ready' ? word : pid)?.(word !== 'no')
  })
  const letGo = () => child.kill('SIGKILL')
  signal.addEventListener('abort', letGo, { once: true })
  try {
    await answered('ready', READY_WITHIN)
  } catch (error) {
    letGo()
    signal.throwIfAborted()
    throw error
  } finally {
    signal.removeEventListener('abort', letGo)
  }

  function endAll() {
    for (const pid of taken) endWith(pid)
  }

  async function endNow() {
    child.stdin.end()
    // Killed, it lets go of them as well: on Windows the system ends them then, elsewhere the server does.
    const timer = setTimeout(letGo, ENDS_WITHIN)
    await exited
    clearTimeout(timer)
    for (const end = Date.now() + GONE_WITHIN; Date.now() < end; await sleep(LOOKS_EVERY)) {
      for (const pid of taken) if (!isThere(pid)) taken.delete(pid)
      const others = leftBehind(mark)
      if (taken.size + others.length === 0) return []
      endAll()
      endThem(others)
    }
    return [...new Set([...taken, ...leftBehind(mark)])]
  }

  return {
    async take(pid) {
      if (isGone || ending) throw new Error('守着 AI 进程的小程序中途没了，停下了')
      taken.add(pid) // from now on somebody ends it, whatever the guard says
      const isIn = answered(String(pid), TAKES_WITHIN)
      child.stdin.write(`${pid}\n`)
      await isIn
    },
    release(pid) {
      if (!taken.has(pid)) return
      if (!isWindows) endWith(pid) // what it has started and left behind; there the job has it
      taken.delete(pid)
      // Its number can be given to somebody else's process by the time that the guard ends all that it knows.
      if (!isGone && !ending) child.stdin.write(`-${pid}\n`)
    },
    end: () => (ending ??= endNow()),
    whenGone(work) {
      whenGone = () => !ending && work()
    }
  }
}

/** Ends an agent with all that it has started. On Windows the job of the guard does that, and this only the agent itself. */
function endWith(pid) {
  try {
    process.kill(isWindows ? pid : -pid, 'SIGKILL')
  } catch { /* it has ended by itself */ }
}

function isThere(pid) {
  try {
    process.kill(isWindows ? pid : -pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** How an agent is started so that it can be ended with all that it starts. */
export const LED = isWindows ? { windowsHide: true } : { detached: true }
