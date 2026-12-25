/**
 * What time it is on the team server, and what it does from time to time. Tests do not wait: they let time pass at
 * once, and what was due meanwhile is done then.
 */

/** How much later it is than the system says, for tests. */
let ahead = 0
/** What is done from time to time -> how often, and when next. */
const regular = new Map()

export const now = () => Date.now() + ahead

/**
 * Does `work` this often.
 * @returns {() => void} to call when it need not be done any more
 */
export function every(ms, work) {
  const due = { ms, at: now() + ms }
  const timer = setInterval(() => doNow(work, due), ms)
  regular.set(work, due)
  return () => {
    clearInterval(timer)
    regular.delete(work)
  }
}

/** For tests: this much time passes at once. */
export function pass(ms) {
  ahead += ms
  for (const [work, due] of regular) if (now() >= due.at) doNow(work, due)
}

function doNow(work, due) {
  due.at = now() + due.ms
  work()
}
