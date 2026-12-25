/**
 * Passwords are taken out once more where content arrives, with the rules that each computer uses before it sends
 * anything (`host/clean.mjs`): a computer with an older program has fewer of them. What the server stored before is
 * cleaned likewise, a little at a time while the server runs.
 *
 * The server only knows a password by how it is written: one that is called a password, a token by its shape, a
 * private key. What stands in a project's `.env` it cannot know, nor the account: for those, the program on the
 * computer has to be a new one.
 */
import { setImmediate as soon } from 'node:timers/promises'
import { cleanAgain } from '../host/clean.mjs'
import { unasked } from './unasked.mjs'

/** For how long the server cleans at a time, in milliseconds, before it answers whoever asked meanwhile. */
const AT_A_TIME = 25
/** When cleaning what is stored fails, as it does while the disk is full, it is tried again this much later. */
const TRY_AGAIN = 60_000
/** Once all is clean, it is looked this often whether something was deleted. */
const LOOK_AGAIN = 5_000

/**
 * What a computer brought, cleaned. All of a long session takes seconds: others get their answers in between.
 * @param {object[]} items
 */
export async function cleanedItems(items) {
  const clean = []
  let since = performance.now()
  for (const item of items) {
    clean.push(cleanAgain(item).item)
    if (performance.now() - since < AT_A_TIME) continue
    await soon()
    since = performance.now()
  }
  return clean
}

/**
 * Cleans what is stored, from when the server starts until all of it is done; and from then on sees to it that nothing is left
 * of what is deleted, see `forgetWords`.
 * @param {{ store: import('./store.mjs').Store, log: (line: string) => void }} server
 * @returns {{ stop: () => void }}
 */
export function createCleaning({ store, log }) {
  let timer = setTimeout(goOn)
  let isClean = false
  return { stop: () => clearTimeout(timer) }

  function goOn() {
    const later = (time) => {
      timer = setTimeout(goOn, time)
    }
    unasked(log, () => {
      isClean ||= !store.cleanStoredFor(AT_A_TIME)
      later(!isClean || store.forgetWords() ? AT_A_TIME : LOOK_AGAIN)
    }, () => later(TRY_AGAIN))
  }
}
