/**
 * What an agent has started and that has left its group since, as `setsid` makes it do: nobody ends that along with the group. It is
 * known by a word in its environment, which goes on to whatever is started from there. Only Linux tells that of a process;
 * on Windows the job of the guard has all of them anyway, and nobody gets out of it.
 */
import { readdirSync, readFileSync } from 'node:fs'

export const MARK = 'TEAM_SESSIONS_RUN'

/** @param {string} mark @returns {number[]} */
export function leftBehind(mark) {
  if (process.platform !== 'linux') return []
  return readdirSync('/proc').filter((name) => /^\d+$/.test(name)).map(Number).filter((pid) => {
    try {
      return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`${MARK}=${mark}`)
    } catch {
      return false // it has ended, or is somebody else's
    }
  })
}

export function endThem(pids) {
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch { /* it has ended by itself */ }
  }
}
