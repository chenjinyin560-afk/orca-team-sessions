/**
 * Windows refuses to rename or to open a file for a moment, whenever another program has it open: one that looks for
 * viruses, an editor, a second Orca. It is no error yet: whatever is done here is tried again for a while.
 */
import { setTimeout as sleep } from 'node:timers/promises'

const WAITS = [50, 100, 200, 400, 800]
/** Where nothing else goes on meanwhile, it is not waited for that long. */
const SHORT_WAITS = [20, 50, 100, 200]
const IN_USE = ['EPERM', 'EACCES', 'EBUSY']

/** Elsewhere these say that it is not allowed, which waiting does not change. */
export const isInUse = (error, platform = process.platform) => platform === 'win32' && IN_USE.includes(error.code)

/**
 * @template T @param {() => Promise<T>} work can be done more than once @param {NodeJS.Platform} [platform]
 * @returns {Promise<T>}
 */
export async function onceFree(work, platform = process.platform) {
  for (let tried = 0; ; tried++) {
    try {
      return await work()
    } catch (error) {
      if (!isInUse(error, platform) || tried === WAITS.length) throw error
      await sleep(WAITS[tried])
    }
  }
}

/** The same for what cannot wait for a promise. @template T @param {() => T} work @param {NodeJS.Platform} [platform] @returns {T} */
export function onceFreeNow(work, platform = process.platform) {
  for (let tried = 0; ; tried++) {
    try {
      return work()
    } catch (error) {
      if (!isInUse(error, platform) || tried === SHORT_WAITS.length) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SHORT_WAITS[tried])
    }
  }
}
