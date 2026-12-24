/**
 * What colleagues write into a chat after its owner stopped the agent there. Orca would begin again with the next message,
 * whoever wrote it, and has no way to only put one into its queue then. But what was stopped is the owner's work: so what
 * others write waits here, behind all that waits in Orca, until the owner has it go on. They do with 继续, or by writing
 * something themselves, which begins a turn. A server that starts anew forgets these messages, and their authors, who ask
 * what became of them, have them back.
 */
import { now } from './clock.mjs'
import { Refusal } from './http.mjs'
import { unasked } from './unasked.mjs'

/** An Orca tells of a queue for a while after it was asked (told-queues.mjs), and what it is waited for here is that the stop is over. */
const LOOK_AGAIN = 30_000
/** With this code a message was not put in, as the owner stopped the agent. */
export const STOPPED = 'stopped'
/** Nobody knows of these whether the message is in the session. */
const UNSURE = ['timeout', 'unsure']
/** For queue-authors.mjs, where one is that did go. */
const WENT = { queued: 'waits', in: 'in' }

/**
 * @param {{ store: import('./store.mjs').Store, isOn: () => boolean, rules: ReturnType<typeof import('./queue-rules.mjs').createRules>,
 *   authors: ReturnType<typeof import('./queue-authors.mjs').createAuthors>, told: ReturnType<typeof import('./told-queues.mjs').createTold>, fates: ReturnType<typeof import('./queue-fates.mjs').createFates>, log: (line: string) => void }} server
 */
export function createAfterStop({ store, isOn, rules, told, fates, authors, log }) {
  /** Session id -> the messages that wait here, the first one first. */
  const held = new Map()
  /** Session id -> the stop after which its owner had the agent go on. Orca tells of that stop until a turn has begun. */
  const goneOn = new Map()
  /** The sessions into which these are being put right now, one after the other. */
  const sending = new Set()
  let looking = null
  return { isStopped, isHeldBack, isTakenForTerminal, lookAnew, mustWait, requireCanWait, hold, heldAs, holds, goOn, heard, takeOut, giveAllBack, recheck, personLeft }

  /** Which stop is in force there, as far as their Orca told; null when none is. */
  function stopOf(sessionId) {
    const known = told.get(sessionId)
    // Gone on with outside the chat, as in a terminal: the chat only does not know of that.
    return known?.kind !== 'chat' || known.outside ? null : known.stopped ?? (known.paused === 'stopped' ? 'stopped' : null)
  }

  function isStopped(sessionId) {
    const stop = stopOf(sessionId)
    return stop !== null && goneOn.get(sessionId) !== stop
  }

  function holds(sessionId) {
    return held.has(sessionId)
  }

  /** The same for what this person writes there, asked once more right before it goes in: by what is known now, however long ago it was told. */
  function isHeldBack(user, session) {
    return !rules.isOwner(user, session) && isStopped(session.id)
  }

  /**
   * By what was told a while ago it goes on in a terminal, where nobody says of anything that it was stopped. Its owner can have it
   * in a chat again since, and have stopped it there: where a message goes, only its computer knows, once it is about to put it there.
   */
  function isTakenForTerminal(sessionId) {
    return told.get(sessionId)?.kind === 'terminal'
  }

  function lookAnew(session) {
    return told.follow(session, { evenOff: true })
  }

  /** Whether what this person writes there now has to wait: for the owner, or behind what waited for them and goes in right now. */
  async function mustWait(user, session) {
    if (rules.isOwner(user, session)) return false
    if (isOn() && (holds(session.id) || sending.has(session.id))) return true
    const known = told.get(session.id)
    // Their Orca is asked each time, also when the agent was at work a moment ago: they can have stopped it since. In a terminal nothing says so, and if it is in a chat after all, see `isTakenForTerminal`.
    if (!(known?.isThere && known.until > now() && known.kind === 'terminal')) await lookAnew(session)
    // While their Orca is away nothing is kept for them: whoever writes reads at once that it did not get there.
    // An Orca of theirs that only does not find the chat is no reason to have a stopped agent go on.
    const { isThere = false, isElsewhere = false } = told.get(session.id) ?? {}
    return isStopped(session.id) && (isThere || isElsewhere)
  }

  /** While this block is turned off nothing can wait, as nobody could see it or have it go on. That the agent stays stopped does not end with it. */
  function requireCanWait({ owner }) {
    if (!isOn()) throw new Refusal(409, 'agent_stopped', `${owner} 停止了智能体，这条没有送进去。等他让它接着做以后再发`)
  }

  /**
   * @param {() => Promise<{ queued?: { id: string } }>} send puts it into the session, or fails with the reason in words
   * @param {string} messageId the name that its author's program has for it: under that it waits here once, however often it is sent
   * @returns `waitsForOwner`: it is only here, and gone when the server starts anew
   */
  function hold(user, session, way, send, messageId) {
    way.waits()
    put({ id: way.id, user, session, way, send, messageId })
    looking ??= setInterval(() => unasked(log, lookAgain), LOOK_AGAIN).unref()
    if (!isStopped(session.id)) sendAll(session.id) // those before it may be through by now
    return { id: way.id, waitsForOwner: true }
  }

  /** What `hold` said of this message, if it waits here: its author did not hear that, and sent it again. */
  function heldAs(sessionId, messageId) {
    const one = held.get(sessionId)?.find((other) => other.messageId === messageId)
    return one && { id: one.id, waitsForOwner: true }
  }

  function lookAgain() {
    if (held.size === 0) {
      clearInterval(looking)
      looking = null
    }
    for (const [{ session }] of [...held.values()]) {
      if (isOn()) void told.follow(session)
      else giveAllBack(session.id, '团队服务器关掉了排队这一块')
    }
  }

  /** The owner pressed 继续. */
  function goOn(session) {
    const stop = stopOf(session.id)
    if (stop) goneOn.set(session.id, stop)
    sendAll(session.id)
  }

  /** Their Orca told of the queue: the stop may be over. */
  function heard(sessionId) {
    if (stopOf(sessionId) === null) goneOn.delete(sessionId)
    const known = told.get(sessionId)
    // Where it is in no chat any more, its owner went on with it in some other way.
    if (holds(sessionId) && known?.isThere && known.kind !== 'none') sendAll(sessionId)
  }

  /** Nobody waits for it. */
  function sendAll(sessionId) {
    sendEach(sessionId).catch((error) => log(error.stack))
  }

  async function sendEach(sessionId) {
    if (sending.has(sessionId)) return
    sending.add(sessionId)
    try {
      while (holds(sessionId) && !isStopped(sessionId)) await sendOne(remove(held.get(sessionId)[0]))
    } finally {
      sending.delete(sessionId)
    }
  }

  async function sendOne(one) {
    const { id, user, session, way, send } = one
    way.sending()
    // That it goes, and where, stays true also where nothing can be written down.
    unasked(log, () => authors.begins(id))
    const { queued, fate, why = '', error } = await send().then(({ queued }) => (queued ? { queued, fate: 'queued' } : { fate: 'in' }), fateFrom)
    if (fate !== 'unknown') unasked(log, () => authors.wentTo(id, WENT[fate] ?? 'not', queued?.id))
    if (fate === STOPPED) { // once more, while it was on its way: it is the first one still
      way.waits()
      return put(one)
    }
    unasked(log, () => way.became(fate, why, error, queued?.id))
    if (queued) fates.goesOnAs(id, queued.id, user.id)
    else fates.settle(session, id, user.id, fate, why)
  }

  /** In the order in which they were sent, whenever it turned out that one has to wait. */
  function put(one) {
    held.set(one.session.id, [...held.get(one.session.id) ?? [], one].toSorted((a, b) => a.way.nr - b.way.nr))
  }

  function remove(one) {
    const rest = held.get(one.session.id).filter((other) => other !== one)
    if (rest.length > 0) held.set(one.session.id, rest)
    else held.delete(one.session.id)
    return one
  }

  /** Somebody took it out. @param {string} why '' when its author did */
  function takeOut(session, id, why) {
    const one = held.get(session.id)?.find((other) => other.id === id)
    if (one) giveBack(one, why)
  }

  function giveBack(one, why) {
    one.way.became('withdrawn', why)
    const { id, user, session, way } = remove(one)
    way.leave()
    fates.settle(session, id, user.id, 'withdrawn', why)
  }

  function giveAllBack(sessionId, why) {
    for (const one of held.get(sessionId) ?? []) giveBack(one, why)
  }

  /** Who may write there may have changed. */
  function recheck(session) {
    for (const one of held.get(session.id) ?? []) {
      const why = whyNotAnyMore(one.user, session)
      if (why) giveBack(one, why)
    }
  }

  /** '' for whoever may. Of somebody who writes from Feishu and is not in the team, whoever let them in says it: see `send` in messenger.mjs. */
  function whyNotAnyMore(user, session) {
    if (!user.stillOpen) {
      const today = store.getSession(session.id)
      return today && rules.mayWrite(user.id, today) ? '' : rules.whyNot(user.id, session)
    }
    try {
      user.stillOpen(session.id)
      return ''
    } catch ({ message }) {
      return withoutEnd(message)
    }
  }

  /** Somebody is no longer in the team: neither what they wrote goes in, nor what waits for them. */
  function personLeft(userId) {
    for (const one of [...held.values()].flat()) {
      if (one.user.id === userId) giveBack(one, rules.whyNot(userId, one.session))
      else if (one.session.ownerId === userId) giveBack(one, `${one.session.owner} 离开了团队`)
    }
  }
}

/** That it did not go in, is said beside it. */
const withoutEnd = (why) => why.replace(/，这条没有送进去$/, '')

/** Why it did not go in, as its author reads it. */
function fateFrom(error) {
  const { code, message } = error
  if (code === STOPPED) return { fate: STOPPED }
  if (code === 'taken_back') return { fate: 'withdrawn', error }
  return UNSURE.includes(code) ? { fate: 'unknown', why: message, error } : { fate: 'withdrawn', why: withoutEnd(message), error }
}
