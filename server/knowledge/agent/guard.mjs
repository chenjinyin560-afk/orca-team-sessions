/**
 * Sees to it that no agent outlives the team server, nor what an agent has started, whether the server is stopped, ends in
 * the middle, or is killed. That cannot be done by the server itself, which may not be there any more: a small program beside it
 * does it, one for each run. It is told of every agent before that knows its task, and ends them all when the server lets go of it.
 *
 * Without a guard, no agent is started.
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const isWindows = process.platform === 'win32'
/** The first time, Windows compiles what the guard needs, on a busy machine for a while. */
const [READY_WITHIN, TAKES_WITHIN, ENDS_WITHIN] = [60_000, 10_000, 5_000]
const fileOf = (name) => fileURLToPath(new URL(name, import.meta.url))

const start = () => (isWindows
  ? spawn(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileOf('guard-windows.ps1')], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  : spawn(process.execPath, [fileOf('guard-elsewhere.mjs')], { stdio: ['pipe', 'pipe', 'ignore'], detached: true }))

/** @returns {Promise<{ take(pid: number): Promise<void>, end(): void, whenGone(work: () => void): void }>} `end`: all agents are ended, at once */
export async function openGuard() {
  const child = start()
  /** What it is asked for and has not answered yet. @type {Map<string, (isOk: boolean) => void>} */
  const asked = new Map()
  const taken = new Set()
  let [isGone, isEnding, whenGone] = [false, false, () => {}]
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
  const gone = () => {
    if (isGone) return
    isGone = true
    for (const settle of asked.values()) settle(false)
    // Elsewhere than on Windows nobody ends them now but the server.
    if (!isWindows && !isEnding) for (const pid of taken) endGroup(pid)
    whenGone()
  }
  child.on('error', gone)
  child.on('exit', gone)
  child.stdin.on('error', () => {})
  createInterface({ input: child.stdout }).on('line', (line) => {
    const [word, pid = ''] = line.trim().split(' ')
    asked.get(word === 'ready' ? word : pid)?.(word !== 'no')
  })
  try {
    await answered('ready', READY_WITHIN)
  } catch (error) {
    child.kill()
    throw error
  }
  return {
    async take(pid) {
      if (isGone) throw new Error('守着 AI 进程的小程序中途没了，停下了')
      const isIn = answered(String(pid), TAKES_WITHIN)
      child.stdin.write(`${pid}\n`)
      await isIn
      taken.add(pid)
    },
    end() {
      isEnding = true
      child.stdin.end()
      // Killed, it lets go of them as well.
      setTimeout(() => isGone || child.kill('SIGKILL'), ENDS_WITHIN).unref()
    },
    whenGone(work) {
      whenGone = () => !isEnding && work()
    }
  }
}

function endGroup(pid) {
  try {
    process.kill(-pid, 'SIGKILL')
  } catch { /* it has ended by itself */ }
}

/** How an agent is started so that it can be ended with all that it starts. */
export const LED = isWindows ? { windowsHide: true } : { detached: true }
