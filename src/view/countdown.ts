/** Things that go away by themselves when they have been there long enough, and whose time stands still while somebody is at them. */
import type { Clock } from './clock'

/** `lasting`: how long each of them is there. `end` is told which one has had its time. */
export function createCountdown(clock: Clock, lasting: number, end: (id: number) => void) {
  /** What each has left, counted from `since`. */
  const running = new Map<number, { left: number; since: number; callOff: () => void }>()
  let isHeld = false

  function run(id: number, left: number): void {
    const callOff = isHeld ? () => {} : clock.later(left, () => {
      running.delete(id)
      end(id)
    })
    running.set(id, { left, since: clock.now(), callOff })
  }

  return {
    begin: (id: number) => run(id, lasting),
    /** For all of them together: they go on from where they were. */
    hold(on: boolean): void {
      if (on === isHeld) return
      isHeld = on
      for (const [id, { left, since, callOff }] of [...running]) {
        callOff()
        run(id, on ? left - (clock.now() - since) : left)
      }
    }
  }
}
