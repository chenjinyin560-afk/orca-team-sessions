/**
 * The computers of each person: connecting one, and ending that again. A computer is what one system account on one
 * machine is to its owner. Its programs keep its id in the home folder, so whoever connects there next brings it along.
 */
import { hostProgram } from './host-files.mjs'
import { Refusal, text } from './http.mjs'

const CODE_LIFETIME = 300_000

/**
 * @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, holders: ReturnType<typeof import('./holders.mjs').createHolders>,
 *   giveUp: (hostId: string) => void, signedOut: (hostIds: string[]) => void }} server `signedOut`: a login has ended, and these are the computers whose programs had it
 */
export function createComputers({ store, live, holders, giveUp, signedOut }) {
  return { invite, signIn, signOut, register, list, remove, requireOwnHost }

  /** A code with which one of this person's computers signs in. */
  function invite(user) {
    return { code: store.addCode('host', user.id, CODE_LIFETIME) }
  }

  /** A computer that Orca reaches over SSH or WSL gets a login of its own. */
  function signIn(body) {
    const code = text(body.code, 'code')
    const { userId } = store.findCode('host', code) ?? {}
    if (!userId) throw new Refusal(403, 'bad_code', '连接码不对或已过期')
    const sameAccount = [body.id, ...othersOf(body)]
    requireFree(sameAccount, userId)
    const hostId = store.saveHost({ ...aboutFrom(body), id: holders.ownIdOf(body), sameAccount, userId })
    store.useCode('host', code)
    return { token: store.addToken(userId, 'host', hostId) }
  }

  /** This login ends, and with it the connection of the program that uses it. */
  function signOut({ token }) {
    const hostIds = store.hostsWith(token)
    store.dropToken(token)
    signedOut(hostIds)
  }

  /**
   * The program on a computer starts; the one that belongs to Orca itself uses the person's own login. An Orca has one
   * login, so whoever had `body.id` there before is not signed in there any more.
   */
  function register(user, body) {
    const isOrca = user.kind === 'app'
    if (isOrca) requireFree(othersOf(body), user.id)
    const how = isOrca ? { id: holders.ownIdOf(body), sameAccount: [body.id, ...othersOf(body)] } : { id: user.hostId }
    const id = store.saveHost({ ...aboutFrom(body), ...how, userId: user.id })
    // Not only once it listens: the server can be gone before that, and until then the system account would be nobody's.
    if (isOrca) store.noteProgram(id, { token: user.token })
    return { id, userId: user.id }
  }

  /** Nobody is pushed aside: whatever is in that system account would become somebody else's. */
  function requireFree(hostIds, userId) {
    const other = store.otherWhoUses(hostIds, userId)
    if (!other) return
    const how = other.place === 'local' ? '在这台电脑的 Orca 里退出团队' : '在“设置和成员 → 我的电脑”里断开这台电脑'
    throw new Refusal(409, 'account_in_use', `这个系统账号正由 ${other.owner} 使用，一个系统账号同一时间只能给一个人用。请用你自己的系统账号；要换人，先请 ${other.owner} ${how}`)
  }

  /** `outdated`: it runs another program than it would get here now, or one from before programs said which they are. */
  function list(user) {
    return store.hostsOf(user.id).map(({ version, ...host }) => (
      { ...host, online: live.isOpen(`host:${host.id}`), outdated: host.place !== 'local' && version !== hostProgram().version }
    ))
  }

  function remove(user, hostId) {
    requireOwnHost(user, hostId)
    store.removeHost(hostId)
    giveUp(hostId)
  }

  /** What a program says about where it runs. */
  function aboutFrom({ name, place }) {
    return { name: text(name, 'name'), place: text(place, 'place') }
  }

  /** The ids that other programs in the same home folder have. Older ones do not say. */
  function othersOf({ alsoHere = [] }) {
    return Array.isArray(alsoHere) ? alsoHere.map(String) : []
  }

  function requireOwnHost(user, hostId) {
    const isOther = user.kind === 'host' && user.hostId !== hostId
    if (!hostId || isOther || store.ownerOfHost(hostId) !== user.id) throw new Refusal(404, 'no_host', '没有找到你的这台电脑')
  }
}
