/**
 * What colleagues write into a session while only its owner can have the agent there go on. It waits here, behind all that
 * waits in Orca, where everybody sees it, and its author and the owner can take it out. A server that starts anew forgets
 * these messages, and their authors, who ask what became of them, have them back.
 *
 * After the owner stopped the agent in a chat, Orca would begin again with the next message, whoever wrote it, and has no way
 * to only put one into its queue then. But what was stopped is the owner's work: they have it go on with 继续, or by writing
 * something themselves, which begins a turn.
 *
 * While the agent waits for them to allow a step, or to answer, nobody's words are to be taken for that answer: in a terminal,
 * an Enter would press what is chosen there. They go in once the computer of the session has said that this is over, however the
 * owner decided; and into a terminal only when the agent rests, as it can ask the next thing at any moment.
 */
import { DECISION } from '../host/not-delivered.mjs'
import { now } from './clock.mjs'
import { Refusal } from './http.mjs'
import { goneWith } from './leaving.mjs'
import { unasked } from './unasked.mjs'

/** An Orca tells of a queue for a while after it was asked (told-queues.mjs), and what it is waited for here is that the stop is over. */
const LOOK_AGAIN = 30_000
/** An agent can have asked its owner something and be through with it before its computer told of either: then nothing says any more that the messages can go in. */
const LOOK_SOON = 3_000
/** With this code a message was not put in, as only the owner can have the agent go on. */
export const HELD = 'held'
/** What a computer says when the agent in a terminal is at something, and may ask its owner about it at any moment. */
export const AT_WORK = 'working'
/** What it says when the agent waits for its owner there, in the words of a program from before as well. */
const isDecision = ({ code, message }) => code === 'busy' && message.startsWith(DECISION.toColleague)
/** Nobody knows of these whether the message is in the session. */
const UNSURE = ['timeout', 'unsure']
/** Its computer typed it, and it did not get in: see `LOST` in host/not-delivered.mjs. */
const LOST = 'lost'
/** For queue-authors.mjs, where one is that did go. */
const WENT = { queued: 'waits', in: 'in' }

/**
 * @param {{ store: import('./store.mjs').Store, isOn: () => boolean, rules: ReturnType<typeof import('./queue-rules.mjs').createRules>,
 *   authors: ReturnType<typeof import('./queue-authors.mjs').createAuthors>, told: ReturnType<typeof import('./told-queues.mjs').createTold>, fates: ReturnType<typeof import('./queue-fates.mjs').createFates>, log: (line: string) => void }} server
 */
export function createUntilOwner({ store, isOn, rules, told, fates, authors, log }) {
  /** Session id -> the messages that wait here, the first one first. */
  const held = new Map()
  /** Session id -> the stop after which its owner had the agent go on. Orca tells of that stop until a turn has begun. */
  const goneOn = new Map()
  /** Session id -> the stop that was a colleague's, who may write there: it holds nobody back. */
  const colleagues = new Map()
  /** The sessions in which some wait for the end of a stop. Only an Orca that tells of the chat knows that it is over. */
  const afterStop = new Set()
  /** Session id -> what it was at when its computer did not take a message, as the agent was at work or had just asked its owner something. Until that changes, it would not take one either. */
  const refusedAt = new Map()
  /** The sessions into which these are being put right now, one after the other. */
  const sending = new Set()
  let looking = null
  /** Session id -> the timer after which its computer is asked once more, whether or not it told of anything since it refused. */
  const soon = new Map()
  return { stop, isStopped, stoppedByColleague, isAfterStop: (sessionId) => afterStop.has(sessionId), whyHeldBack, isTakenForTerminal, lookAnew, mustWait, mayWaitAfter, requireCanWait, hold, heldAs, holds, goOn, heard, stateChanged, takeOut, giveAllBack, recheck, personLeft, inOrder }

  /** Which stop is in force there, as far as their Orca told; null when none is. */
  function stopOf(sessionId) {
    const known = told.get(sessionId)
    // Gone on with outside the chat, as in a terminal: the chat only does not know of that.
    return known?.kind !== 'chat' || known.outside ? null : known.stopped ?? (known.paused === 'stopped' ? 'stopped' : null)
  }

  function isStopped(sessionId) {
    const stop = stopOf(sessionId)
    return stop !== null && ![goneOn, colleagues].some((over) => over.get(sessionId) === stop)
  }

  function stateOf(sessionId) {
    return store.getSession(sessionId)?.state
  }

  /** The agent waits there for its owner to allow a step, or to answer, as its computer said last. With this block turned off nothing can wait for that; then the computer itself refuses what comes meanwhile. */
  function isAsking(sessionId) {
    return isOn() && stateOf(sessionId) === 'waiting'
  }

  /** Nothing goes in now. */
  function mustStay(sessionId) {
    return isStopped(sessionId) || isAsking(sessionId) || (refusedAt.has(sessionId) && refusedAt.get(sessionId) === stateOf(sessionId))
  }

  function holds(sessionId) {
    return held.has(sessionId)
  }

  /** The same for what this person writes there, asked once more right before it goes in: by what is known now, however long ago it was told. @returns '' when nothing holds it back */
  function whyHeldBack(user, session) {
    if (rules.isOwner(user, session)) return ''
    if (isStopped(session.id)) return `${session.owner} 停止了智能体，要等他点“继续”`
    return waitsForAnswers(user) && isAsking(session.id) ? `智能体在等 ${session.owner} 批准或者回答` : ''
  }

  /** Whoever writes from Feishu reads there at once that the agent waits for its owner, and has a line of their own there: see bringing.mjs. */
  function waitsForAnswers(user) {
    return !user.stillOpen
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

  /** Their Orca is asked each time, also when the agent was at work a moment ago: they can have stopped it since. In a terminal nothing says so, and if it is in a chat after all, see `isTakenForTerminal`. */
  async function lookForStop(session) {
    const known = told.get(session.id)
    if (!(known?.isThere && known.until > now() && known.kind === 'terminal')) await lookAnew(session)
  }

  /** Whether what this person writes there now has to wait: for the owner, or behind what waited for them and goes in right now. */
  async function mustWait(user, session) {
    if (rules.isOwner(user, session)) return false
    if (isOn() && (holds(session.id) || sending.has(session.id))) return true
    if (waitsForAnswers(user) && isAsking(session.id)) return true
    await lookForStop(session)
    // While their Orca is away nothing is kept for them: whoever writes reads at once that it did not get there.
    // An Orca of theirs that only does not find the chat is no reason to have a stopped agent go on.
    const { isThere = false, isElsewhere = false } = told.get(session.id) ?? {}
    return isStopped(session.id) && (isThere || isElsewhere)
  }

  /**
   * Whether a message that its computer has just refused waits here for a better moment: the agent there had begun to ask its owner
   * something, which nobody had told yet; or it had waited already (`isHeld`), and the agent is at work in a terminal.
   */
  function mayWaitAfter(error, user, session, isHeld) {
    const isEarly = !rules.isOwner(user, session) && isOn() && waitsForAnswers(user) && (isDecision(error) || (isHeld && error.code === AT_WORK))
    if (!isEarly) return false
    // Of one that is at work it is known that this ends, and its computer tells of that.
    if (error.code === AT_WORK && stateOf(session.id) === 'working') refusedAt.set(session.id, stateOf(session.id))
    else waitABit(session.id)
    return true
  }

  /** Nothing goes in there until its computer tells of something else, or a moment has passed. */
  function waitABit(sessionId) {
    refusedAt.set(sessionId, stateOf(sessionId))
    clearTimeout(soon.get(sessionId))
    soon.set(sessionId, setTimeout(() => tryAgain(sessionId), LOOK_SOON).unref())
  }

  function tryAgain(sessionId) {
    clearTimeout(soon.get(sessionId))
    soon.delete(sessionId)
    refusedAt.delete(sessionId)
    if (holds(sessionId) && !afterStop.has(sessionId)) void onceDecided(held.get(sessionId)[0].session)
  }

  /** While this block is turned off nothing can wait, as nobody could see it or have it go on. That the agent stays stopped does not end with it. */
  function requireCanWait({ owner }) {
    if (!isOn()) throw new Refusal(409, 'agent_stopped', `${owner} 停止了智能体，这条没有送进去。等他让它接着做以后再发`)
  }

  /**
   * @param {() => Promise<{ queued?: { id: string } }>} send puts it into the session, or fails with the reason in words
   * @param {string} messageId the name that its author's program has for it: under that it waits here once, however often it is sent
   * @returns `waitsForOwner`: it is only here, and gone when the server starts anew; `isStopped`: until they press 继续
   */
  function hold(user, session, way, send, messageId) {
    way.waits()
    put({ id: way.id, user, session, way, send, messageId })
    looking ??= setInterval(() => unasked(log, lookAgain), LOOK_AGAIN).unref()
    if (!mustStay(session.id)) sendAll(session.id) // those before it may be through by now
    return saidOf(session.id, way.id)
  }

  /** What `hold` said of this message, if it waits here: its author did not hear that, and sent it again. */
  function heldAs(sessionId, messageId) {
    const one = held.get(sessionId)?.find((other) => other.messageId === messageId)
    return one && saidOf(sessionId, one.id)
  }

  function saidOf(sessionId, id) {
    return { id, waitsForOwner: true, ...(isStopped(sessionId) && { isStopped: true }) }
  }

  function lookAgain() {
    if (held.size === 0) {
      clearInterval(looking)
      looking = null
    }
    for (const [{ session }] of [...held.values()]) {
      if (!isOn()) giveAllBack(session.id, '团队服务器关掉了排队这一块')
      else if (afterStop.has(session.id)) void told.follow(session)
      else tryAgain(session.id)
    }
  }

  /** Its computer told that the session is at something else, or in another place. */
  function stateChanged({ id }) {
    if (refusedAt.get(id) !== stateOf(id)) refusedAt.delete(id)
    if (holds(id) && !afterStop.has(id)) void onceDecided(held.get(id)[0].session)
  }

  /** The owner has decided, or the agent rests. Whoever said no in a chat may have stopped the agent with that: then these wait on, until 继续. */
  async function onceDecided(session) {
    if (mustStay(session.id)) return
    await lookForStop(session)
    if (holds(session.id) && isStopped(session.id)) afterStop.add(session.id)
    sendAll(session.id)
  }

  /** The owner pressed 继续. */
  function goOn(session) {
    const stop = stopOf(session.id)
    if (stop) goneOn.set(session.id, stop)
    afterStop.delete(session.id)
    sendAll(session.id)
  }

  /** Their Orca can have told of this stop already, or tell of it later. @param {{ id: string }} session @param {string} turnId the turn that was stopped, as Orca calls it */
  function stoppedByColleague({ id }, turnId) {
    colleagues.set(id, turnId.slice(0, 200))
    heard(id)
  }

  /** Their Orca told of the queue: the stop may be over. */
  function heard(sessionId) {
    if (stopOf(sessionId) === null) goneOn.delete(sessionId)
    const known = told.get(sessionId)
    // Where it is in no chat any more, its owner went on with it in some other way.
    if (!holds(sessionId) || !known?.isThere || known.kind === 'none') return
    if (!isStopped(sessionId)) afterStop.delete(sessionId)
    sendAll(sessionId)
  }

  /** Nobody waits for it. */
  function sendAll(sessionId) {
    sendEach(sessionId).catch((error) => log(error.stack))
  }

  async function sendEach(sessionId) {
    if (sending.has(sessionId)) return
    sending.add(sessionId)
    try {
      while (holds(sessionId) && !mustStay(sessionId)) await sendOne(remove(held.get(sessionId)[0]))
    } finally {
      sending.delete(sessionId)
    }
  }

  async function sendOne(one) {
    const { id, user, session, way, send } = one
    let isNoted = true
    unasked(log, () => authors.begins(id, user.id), () => { isNoted = false })
    if (!isNoted) { // as on a full disk: started anew, the server would tell its author that it did not go in, though it had
      waitABit(session.id)
      return put(one)
    }
    way.sending()
    const { queued, fate, why = '', isLost, error } = await send().then(({ queued }) => (queued ? { queued, fate: 'queued' } : { fate: 'in' }), fateFrom)
    if (fate !== 'unknown') unasked(log, () => authors.wentTo(id, WENT[fate] ?? 'not', queued?.id))
    if (fate === HELD) { // once more, while it was on its way: it is the first one still
      way.waits()
      return put(one)
    }
    unasked(log, () => way.became(fate, why, error, queued?.id))
    if (queued) fates.goesOnAs(id, queued.id, user.id)
    else fates.settle(session, id, user.id, fate, why, isLost)
  }

  /** In the order in which they were sent, whenever it turned out that one has to wait, or as somebody changed it. */
  function put(one) {
    const { id } = one.session
    held.set(id, [...held.get(id) ?? [], one])
    inOrder(id)
    if (isStopped(id)) afterStop.add(id)
  }

  /** Which of them is to go first can have changed. */
  function inOrder(sessionId) {
    if (holds(sessionId)) held.set(sessionId, held.get(sessionId).toSorted((a, b) => a.way.nr - b.way.nr))
  }

  function remove(one) {
    const rest = held.get(one.session.id).filter((other) => other !== one)
    if (rest.length > 0) held.set(one.session.id, rest)
    else for (const known of [held, afterStop, refusedAt]) known.delete(one.session.id)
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

  /** The server ends. */
  function stop() {
    clearInterval(looking)
    for (const timer of soon.values()) clearTimeout(timer)
  }

  /** Somebody is no longer in the team: neither what they wrote goes in, nor what waits for them. */
  function personLeft(userId) {
    for (const one of [...held.values()].flat()) {
      if (one.user.id === userId) giveBack(one, rules.whyNot(userId, one.session))
      else if (one.session.ownerId === userId) giveBack(one, goneWith(one.session.owner))
    }
  }
}

/** That it did not go in, is said beside it. */
const withoutEnd = (why) => why.replace(/，这条没有送进去$/, '')

/** Why it did not go in, as its author reads it. */
function fateFrom(error) {
  const { code, message } = error
  if (code === HELD) return { fate: HELD }
  if (code === 'taken_back') return { fate: 'withdrawn', error }
  if (code === LOST) return { fate: 'unknown', isLost: true, why: message, error }
  return UNSURE.includes(code) ? { fate: 'unknown', why: message, error } : { fate: 'withdrawn', why: withoutEnd(message), error }
}
