/**
 * Which computers are connected, and what that means for the sessions on them. What a computer said about a
 * session holds for as long as it is connected. After that, and after the server started, it is only what was
 * so when the computer was last heard of, until it says so again.
 */
import { NOTHING_BY_ITSELF } from './rules.mjs'
import { unasked } from './unasked.mjs'

/** How long a computer that is back may take to say which sessions are open. It says so in its first round, a second after it connected. */
const SETTLE = 10_000

/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live,
 *   holders: ReturnType<typeof import('./holders.mjs').createHolders>, tell: Function, tellOf: Function, log: (line: string) => void, settle?: number }} server */
export function createPresence({ store, live, holders, tell, tellOf, log, settle = SETTLE }) {
  /** Computer -> until when it may take. */
  const settling = new Map()
  /** The programs that listen now: for which computer, with which login, and what cuts that one off. */
  const programs = new Set()
  store.loseSessions()
  return { connect, heardFrom, giveUp, signedOut, stop }

  /** One of this person's computers listens from now on. `version` says which program it runs; with `claims`, that asks before it types a message. */
  function connect(user, hostId, response, { claims, version }) {
    const channel = `host:${hostId}`
    const endOldLogins = () => store.endOldLogins(hostId, holders.loginsOf(hostId))
    const leaves = holders.listens(user.token, hostId)
    store.noteProgram(hostId, { token: user.token, version })
    if (!live.isOpen(channel)) settleSoon(hostId)
    const wasOnline = isOnline(user.id)
    const cutOff = live.open(channel, response, () => {
      programs.delete(program)
      leaves()
      if (live.isOpen(channel)) return unasked(log, endOldLogins)
      settleNow(hostId)
      // Another program on the same computer may follow the same sessions.
      for (const { id } of store.hostsOf(user.id)) live.send(`host:${id}`, 'sessions', { sessions: store.sourcesOf(user.id) })
      tell([user.id], 'hosts')
      if (!isOnline(user.id)) tellTeam()
    }, { claims })
    const program = { hostId, login: user.token, cutOff }
    programs.add(program)
    endOldLogins()
    live.send(channel, 'rules', NOTHING_BY_ITSELF) // for a program from before
    live.send(channel, 'sessions', { sessions: store.sourcesOf(user.id) })
    tell([user.id], 'hosts')
    if (!wasOnline) tellTeam()
  }

  /** Whether a computer of this person is connected: what everyone in the team reads of each other. */
  function isOnline(userId) {
    return store.hostsOf(userId).some(({ id }) => live.isOpen(`host:${id}`))
  }

  /** Everyone may have the members on screen. They hear when the first computer of one of them is connected, and when the last one is not any more. */
  function tellTeam() {
    tell(store.listUsers().map(({ id }) => id), 'sessions')
  }

  /** A computer that wakes for a moment can send what it had to say without connecting again: that is no news for long. */
  function heardFrom(hostId) {
    if (!live.isOpen(`host:${hostId}`)) settleSoon(hostId)
  }

  /**
   * Logins have ended. A program that listens with one of them is cut off, and does not come back by itself; one that
   * listens with a login that is good goes on. Only a computer that no such program listens for is given up.
   * @param {string[]} hostIds the computers whose programs signed in with one of those logins when they connected last
   */
  function signedOut(hostIds) {
    const { out = [], staying = [] } = Object.groupBy(programs, ({ login }) => (store.whoHas(login)?.hasLeft === false ? 'staying' : 'out'))
    for (const program of out) program.cutOff()
    const kept = new Set(staying.map(({ hostId }) => hostId))
    for (const hostId of new Set([...hostIds, ...out.map(({ hostId }) => hostId)])) if (!kept.has(hostId)) giveUp(hostId)
  }

  /** It does not come back by itself: its login has ended, or it is its owner's no longer. Whoever can see its sessions hears so, open or not, also when it was away already. */
  function giveUp(hostId) {
    store.closeLostSessions(hostId)
    live.close(`host:${hostId}`)
    const sessions = store.sessionsOn(hostId)
    if (sessions.length > 0) tellOf(sessions[0], sessions.flatMap((session) => store.audienceOf(session))) // they are all of one person
  }

  function settleSoon(hostId) {
    clearTimeout(settling.get(hostId))
    settling.set(hostId, setTimeout(() => settleNow(hostId), settle).unref())
  }

  /**
   * Writes down what is so for the sessions of a computer: not known while it is away; closed, if it is there and said
   * nothing about them. Whoever sees them hears of it. What cannot be written now is tried again until it can be.
   */
  function settleNow(hostId) {
    clearTimeout(settling.get(hostId))
    settling.delete(hostId)
    unasked(log, () => {
      const changed = live.isOpen(`host:${hostId}`) ? store.closeLostSessions(hostId) : store.loseSessions(hostId)
      for (const session of changed) tellOf(session)
    }, () => settleSoon(hostId))
  }

  function stop() {
    for (const timer of settling.values()) clearTimeout(timer)
  }
}
