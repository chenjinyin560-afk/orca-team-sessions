/**
 * The logins of each person: when each was used last, from where and by which program, and ending one. Only their
 * owner gets to see them. One that nobody uses any more ends by itself.
 */
import { isIP } from 'node:net'
import { PROGRAM_HEADER } from '../host/release.mjs'
import { every, now } from './clock.mjs'
import { Refusal } from './http.mjs'
import { unasked } from './unasked.mjs'

const HOUR = 3_600_000
/** A login that nobody used for this long is over, so that one on a computer that got lost does not work for good. */
const UNUSED_LIMIT = 90 * 24 * HOUR
/** A use is written down this often at most, unless it comes from somewhere else or from another program than the last. */
const NOTE_EVERY = 60_000
/** What a program says about itself: which release it is and, after a space, the names of what it can do. */
const NUMBER = /^\d{1,6}$/
const NAMES = /^[a-z0-9,-]{1,500}$/

/**
 * @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, signedOut: (hostIds: string[]) => void, log: (line: string) => void }} server
 *   `signedOut`: logins have ended, and these are the computers whose programs had them
 */
export function createLogins({ store, live, signedOut, log }) {
  /** Whoever starts the server says so where every request comes through a reverse proxy, which says where it is from. */
  const proxied = process.env.BEHIND_PROXY === '1'
  // For those that nobody asks with any more: their computers are given up, too. One that somebody asks with is judged then, in `whoHas`.
  const stop = every(HOUR, () => unasked(log, endUnused))
  /** The requests whose use was noted: a request is asked twice whose it is, before and after the rest of it came. */
  const noted = new WeakSet()
  return { whoHas, list, end, stop }

  /**
   * Whose login this is, which is used now. One that nobody used for too long is nobody's, whenever it is asked with:
   * the server may not have run when its time was up, or not have looked since. Nor does it count that it was used
   * while an older server ran on this data, which noted no use. `can`: what the program that asks says that it can do.
   * @param {import('node:http').IncomingMessage} request
   */
  function whoHas(token, request) {
    const user = store.whoHas(token)
    const last = user && store.lastUseOf(token)
    if (!last) return user
    if (last.at < unusedSince()) return void unasked(log, endUnused)
    const use = { address: addressOf(request), ...programOf(request) }
    const isNews = now() - last.at >= NOTE_EVERY || ['address', 'release', 'can'].some((key) => use[key] !== last[key])
    if (isNews && !noted.has(request)) {
      noted.add(request)
      unasked(log, () => store.noteUse(token, { ...use, at: now() }))
    }
    return { ...user, loginId: last.id, can: use.can?.split(',') ?? [] }
  }

  /** Behind a reverse proxy, that says where a request is from: it puts the address it saw at the end of this header. */
  function addressOf({ socket, headers }) {
    const said = proxied ? String(headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() : ''
    return isIP(said) ? said : socket.remoteAddress ?? null
  }

  /** Programs from before they said so are of no release. What a later one adds to these two is not for this server. */
  function programOf({ headers }) {
    const [release, can = ''] = String(headers[PROGRAM_HEADER] ?? '').split(' ')
    if (!NUMBER.test(release)) return { release: null, can: null }
    return { release: Number(release), can: NAMES.test(can) ? can : null }
  }

  /** A person's own logins. `current`: the one that asks. */
  function list(user) {
    return store.loginsOf(user.id).map(({ can, ...login }) => ({ ...login, can: can ? can.split(',') : [], current: login.id === user.loginId }))
  }

  /** Its owner ends one of their logins, like signing out where it is used. */
  function end(user, id) {
    const ended = store.endLogin(user.id, id)
    if (!ended) throw new Refusal(404, 'not_found', '没有找到你的这个登录，可能已经退出或者失效了')
    // The Orca that had it does not get back in. The person's other ones do, in a moment.
    if (ended.kind === 'app') live.close(`user:${user.id}`)
    signedOut(ended.hostIds)
  }

  /** A login that was used last before this is over. */
  function unusedSince() {
    return now() - UNUSED_LIMIT
  }

  /** No Orca is cut off here: one that is open uses its login all the time. */
  function endUnused() {
    signedOut(store.endLoginsUnusedSince(unusedSince()).flatMap(({ hostIds }) => hostIds))
  }
}
