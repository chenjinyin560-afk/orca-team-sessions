/**
 * Before something is done that gives or takes a right, or that deletes: what is on screen can be what was read the last time
 * (`isLast` in store.ts), and nobody is to decide by that. It is read anew first, and done only where it is still what they saw.
 */
import type { Failure } from '../protocol'

const CHANGED: Failure = { ok: false, kind: 'refused', text: '刚读到的和你刚才看到的不一样，所以没有做。看一眼现在的，还要的话再按一次' }
const NOT_READ: Failure = { ok: false, kind: 'unreachable', text: '没读到现在是什么样，所以没有做。过一会儿再按一次' }

/**
 * @param seen what it is decided by, as it is on screen, and whether that is of the last time
 * @param read reads it anew
 * @returns why it is not to be done; null when nothing is in the way
 */
export async function notSo(seen: () => { isLast?: boolean; what: unknown }, read: () => Promise<unknown>): Promise<Failure | null> {
  const { isLast, what } = seen()
  if (!isLast) return null
  const before = JSON.stringify(what)
  await read()
  const now = seen()
  return now.isLast ? NOT_READ : JSON.stringify(now.what) === before ? null : CHANGED
}
