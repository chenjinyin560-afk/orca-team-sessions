/**
 * What people did: who, when, which kind of thing, with which session, and what. All of it is written down in one
 * list, which only grows; what is older than 180 days goes. It says how much somebody wrote into a session, never
 * what, and not where anybody was when they did something.
 */
import { every, now } from './clock.mjs'
import { pageSize } from './http.mjs'
import { DEEDS_KEPT } from './store.mjs'
import { unasked } from './unasked.mjs'

const HOUR = 3_600_000
const MOST_AT_ONCE = 200

/** @param {{ store: import('./store.mjs').Store, log: (line: string) => void }} server */
export function createDeeds({ store, log }) {
  const stop = every(HOUR, () => unasked(log, () => store.forgetDeedsBefore(now() - DEEDS_KEPT)))
  return { list, stop }

  /** The newest first; `before` is the `id` of the oldest one that whoever asks already has. What others did with what is theirs alone is not in it, nor anything about a session that they may not open. */
  function list(user, { before, limit }) {
    return store.readDeeds({ userId: user.id, before: Number(before) || null, limit: pageSize(limit, MOST_AT_ONCE) })
  }
}
