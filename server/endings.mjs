/**
 * What is told of something, or done because of it, once it is written down: see `afterwards` in store.mjs. What was asked for is
 * done by then, so whoever asked hears that, whatever becomes of this. Each is done by itself: one that fails is logged and
 * tried again, and holds up none of the others.
 */
import { unasked } from './unasked.mjs'

/** How long after each try that failed. After the last one, the log is all that there is of it. */
const AGAIN = [5_000, 60_000, 600_000]

/** @param {(line: string) => void} log */
export function createEndings(log) {
  const waiting = new Set()
  return { carryOut, stop }

  /** @param {() => void} work can be done twice: what it did before it failed, it does once more */
  function carryOut(work, failures = 0) {
    unasked(log, work, () => {
      if (failures === AGAIN.length) return log('这一件收尾没有做成，不再试了')
      const timer = setTimeout(() => {
        waiting.delete(timer)
        carryOut(work, failures + 1)
      }, AGAIN[failures])
      timer.unref()
      waiting.add(timer)
    })
  }

  function stop() {
    for (const timer of waiting) clearTimeout(timer)
    waiting.clear()
  }
}
