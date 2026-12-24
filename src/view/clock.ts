/** The time, and doing something later: from one place, so that a test can move it on without waiting. */

export type Clock = {
  now(): number
  /** @returns calls it off */
  later(ms: number, work: () => void): () => void
  wait(ms: number): Promise<void>
}

export const realClock: Clock = {
  now: () => Date.now(),
  later(ms, work) {
    const timer = setTimeout(work, ms)
    return () => clearTimeout(timer)
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
}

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
