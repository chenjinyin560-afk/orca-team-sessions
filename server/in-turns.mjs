/** For what takes the server longer than others should wait. */
import { setImmediate as soon } from 'node:timers/promises'

/** For how long it goes on at a time, in milliseconds, before the server answers whoever asked meanwhile. */
const AT_A_TIME = 25

/** Like `map`, but others get their answers in between. @template T, R @param {T[]} all @param {(one: T) => R} work @returns {Promise<R[]>} */
export async function inTurns(all, work) {
  const done = []
  let since = performance.now()
  for (const one of all) {
    done.push(work(one))
    if (performance.now() - since < AT_A_TIME) continue
    await soon()
    since = performance.now()
  }
  return done
}
