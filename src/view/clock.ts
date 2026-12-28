/** The time, and doing something later: from one place, so that a test can move it on without waiting. */

export type Clock = {
  now(): number
  /** @returns calls it off */
  later(ms: number, work: () => void): () => void
  wait(ms: number): Promise<void>
}

/**
 * Changes at the worker have a list read anew this often at most, and the settings: running sessions say something
 * new every second, and what they are at changes as fast as the worker tells of it. Often enough is enough.
 */
export const LIST_EVERY = 3_000
/** How long after the last key what was typed is searched for, as in Orca's Session History. */
export const SEARCH_AFTER = 250

export const realClock: Clock = {
  now: () => Date.now(),
  later(ms, work) {
    const timer = setTimeout(work, ms)
    return () => clearTimeout(timer)
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
}

/** Whether this has ended within so long, however it did. */
export const isInTime = (clock: Clock, work: Promise<unknown>, within: number): Promise<boolean> => (
  Promise.race([work.then(() => true, () => true), clock.wait(within).then(() => false)])
)

/**
 * For what is asked for more often than it is to be done, which is once in `every` at most.
 * @returns how long from now it is to be done; it is taken to be done then, and asked again before that, the answer is that time again
 */
export function pacer(clock: Clock, every: number): () => number {
  /** When it is done next, or was done last. */
  let next = -Infinity
  return () => {
    const now = clock.now()
    if (next <= now) next = Math.max(now, next + every)
    return next - now
  }
}

/**
 * `work`, done once in `every` at most: at once when it is asked for, or as soon as it may be done again; asked for
 * more than once meanwhile, it is done once then.
 * @returns asks for it
 */
export function paced(clock: Clock, every: number, work: () => void): () => void {
  const dueIn = pacer(clock, every)
  let waiting = false
  return () => {
    if (waiting) return
    const wait = dueIn()
    if (wait <= 0) return work()
    waiting = true
    clock.later(wait, () => {
      waiting = false
      work()
    })
  }
}

/**
 * `work`, done once within the time it is asked for, however often that is meanwhile: whoever wants it soonest counts.
 * @returns asks for it
 */
export function atLatest(clock: Clock, work: () => void): (within: number) => void {
  let due: { at: number; callOff: () => void } | null = null
  return (within) => {
    const at = clock.now() + within
    if (due && due.at <= at) return
    due?.callOff()
    due = {
      at,
      callOff: clock.later(within, () => {
        due = null
        work()
      })
    }
  }
}

/**
 * `work`, done once nobody has asked for it for `quiet`: for what follows someone's typing.
 * @returns asks for it; `callOff`: what was asked for is not to be done any more
 */
export function onceQuiet(clock: Clock, quiet: number, work: () => void): { ask(): void; callOff(): void } {
  let callOff = () => {}
  return {
    ask() {
      callOff()
      callOff = clock.later(quiet, work)
    },
    callOff: () => callOff()
  }
}

/** `work`, at once and every second from then on, for words that count the seconds. @returns ends it */
export function everySecond(clock: Clock, work: (now: number) => void): () => void {
  let callOff = () => {}
  const tick = () => {
    callOff = clock.later(1_000, tick)
    work(clock.now())
  }
  tick()
  return () => callOff()
}

/**
 * `clock` for something that ends, as the panel does when its page is closed: `stop` calls off all that was to be done
 * later through it, and from then on it takes nothing more. So what has ended leaves nothing behind that still runs.
 */
export function stoppable(clock: Clock): Clock & { stop(): void } {
  /** How to call off each thing that is still to be done; null once it is stopped. */
  let waiting: Set<() => void> | null = new Set()
  const later: Clock['later'] = (ms, work) => {
    if (!waiting) return () => {}
    const callOff = clock.later(ms, () => {
      waiting?.delete(callOff)
      work()
    })
    waiting.add(callOff)
    return () => {
      waiting?.delete(callOff)
      callOff()
    }
  }
  return {
    now: clock.now,
    later,
    wait: (ms) => new Promise((resolve) => later(ms, resolve)),
    stop() {
      for (const callOff of waiting ?? []) callOff()
      waiting = null
    }
  }
}
