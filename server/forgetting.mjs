/** Sees to it, a little at a time while the server runs, that nothing is left of what is deleted: see `forgetWords` in store.mjs. */
import { unasked } from './unasked.mjs'

/** Between two steps the server answers whoever asked meanwhile. */
const NEXT = 25
/** When that fails, as it does while the disk is full, it is tried again this much later. */
const TRY_AGAIN = 60_000
/** Once nothing is left, it is looked this often whether something was deleted. */
const LOOK_AGAIN = 5_000

/** @param {{ store: import('./store.mjs').Store, log: (line: string) => void }} server @returns {{ stop: () => void }} */
export function createForgetting({ store, log }) {
  let timer = setTimeout(goOn)
  return { stop: () => clearTimeout(timer) }

  function goOn() {
    const later = (time) => {
      timer = setTimeout(goOn, time)
    }
    unasked(log, () => later(store.forgetWords() ? NEXT : LOOK_AGAIN), () => later(TRY_AGAIN))
  }
}
