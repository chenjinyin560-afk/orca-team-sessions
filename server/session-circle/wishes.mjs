/**
 * 请他让我发话: whoever may only read a session writes what they would like to say there, and it goes in once the owner has
 * agreed to those very words. From then on until they are in, they are kept here: they can wait for the agent to rest, for the
 * owner to have a stopped one go on, or for a server that is started anew.
 */
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { onOneLine } from '../../host/message.mjs'
import { every, now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { BLOCK, wordsFrom } from './speaking.mjs'
import { createWishEnds, wishKey } from './wish-ends.mjs'

/** Whoever lets a message in hears how that went, if it does not take longer. */
const WAITED = 10_000
const MINUTE = 60_000
/** For how long something is waited for, from when that began; and at what the agent in a terminal rests. */
const [WAITS_FOR, AT_REST] = [24 * 60 * MINUTE, ['idle', 'closed']]
/** What was the matter when a message surely did not get in, and what is waited for then: the agent in a terminal is at something; or the computer, or the Orca that would open the session there, is not connected. */
const WAITS = { working: 'rest', offline: 'computer', closed: 'computer', not_here: 'computer', not_claimed: 'computer' }
const SAID = {
  rest: (title) => `「${title}」里的 AI 正忙，等它停下来，你的话自己送进去`,
  computer: (title) => `「${title}」那台电脑现在没有连上，连上以后，你的话自己送进去`
}
const TOO_LATE = { rest: '等了一天，AI 一直没有停下来', computer: '等了一天，那台电脑一直没有连上' }
/** With these a computer says that the words may be there all the same. */
const UNSURE = ['timeout', 'unsure']
/**
 * `state`: `asked`, it waits for the owner's consent; `let`, that is given, and it is on its way; `held`, it waits on the server
 * for the owner to have the agent go on; `waits`, for what `waits_for` says (see `WAITS`), and since when; `over`, whoever
 * wrote it is still to hear what became of it, which is in `ended`. `to_host`, `to_source`: the computer and the file there
 * that the session was at when its owner agreed. What they had before them was that, and nothing goes anywhere else.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS circle_wishes (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users,
    text TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'asked', waits_for TEXT, waits_since INTEGER, to_host TEXT, to_source TEXT, ended TEXT, UNIQUE (session_id, user_id));`
const WISHES = `SELECT w.id, w.session_id AS sessionId, s.title, w.user_id AS userId, u.name, w.text, w.state, w.waits_for AS waitsFor, w.waits_since AS waitsSince, w.to_host AS toHost, w.to_source AS toSource, w.ended,
  s.state AS sessionState, s.owner_id AS ownerId, s.host_id AS hostId, s.source_id AS sourceId
  FROM circle_wishes w JOIN sessions s ON s.id = w.session_id JOIN users u ON u.id = w.user_id`

/**
 * @param {{ store: import('../store.mjs').Store, inbox: ReturnType<typeof import('../inbox.mjs').createInbox>, log: (line: string) => void, isOpen: (channel: string) => boolean,
 *   letWrite: (owner: object, session: object, userId: string) => void,
 *   speak: (user: { id: string, name: string }, session: object, body: { text: string, messageId: string }, how: import('../messenger.mjs').How) => Promise<{ queued?: { id: string, waitsForOwner?: true } }>, isOn: () => boolean }} server `isOpen`: see `live.mjs`
 */
export function createWishes({ store, inbox, letWrite, speak, isOpen, isOn, log }) {
  const table = store.tables(SCHEMA)
  /** The words that are being put in since this server began, or wait in its memory. */
  const going = new Set()
  const { drop, settle, end, tell, tellEnd, giveBack, isKept, tryAgain } = createWishEnds({ store, inbox, table, onEnd: (id) => going.delete(id), log })
  const stop = every(MINUTE, () => isOn() && unasked(log, look))
  return { wish, takeBack, answer, listFor, accessChanged, stateChanged, leaving, left, stop }

  function wish(user, session, { text }) {
    if (session.ownerLeft) throw new Refusal(409, 'owner_left', `${session.owner} 已经离开团队，没有人能同意`)
    if (store.roleOf(user.id, session) !== 'view') throw new Refusal(409, 'may_write', '你现在可以直接往里发话，不用再请他同意')
    // Into a terminal all of it goes as one line. What the owner reads and agrees to looks just like what the agent gets.
    const words = onOneLine(wordsFrom(text))
    // Each has a name of its own: what its owner agrees to is what they had before them, and not what was written since.
    const id = randomUUID()
    table.run('INSERT OR REPLACE INTO circle_wishes (id, session_id, user_id, text, at) VALUES (?, ?, ?, ?, ?)', id, session.id, user.id, words, now())
    inbox.put(session.ownerId, { key: wishKey(session, user.id), block: BLOCK, kind: 'wish', by: user.id, sessionId: session.id, text: `想在「${session.title}」里说一句`, quote: words, about: { wish: id } })
  }

  /** Whoever wrote it does not want it in there any more, or the owner does not, who had agreed to it: as long as it only waits. */
  function takeBack(user, session, wishId) {
    const wish = table.get(`${WISHES} WHERE w.id = ? AND w.session_id = ?`, wishId, session.id)
    if (!wish || ![wish.userId, session.ownerId].includes(user.id)) return
    if (!['asked', 'waits'].includes(wish.state)) throw new Refusal(409, 'on_its_way', '这句已经在送进去的路上了')
    drop(wish)
    inbox.done(wishKey(session, wish.userId), session.ownerId)
    if (user.id !== wish.userId) tell(wish, 'refused', `不送你在「${session.title}」里那句话了`, { quote: wish.text, about: { text: wish.text } })
  }

  function forget(session, userId, ownerId) {
    table.run(`DELETE FROM circle_wishes WHERE session_id = ? AND user_id = ? AND state = 'asked'`, session.id, userId)
    inbox.done(wishKey(session, userId), ownerId)
  }

  /**
   * Its owner lets them write, and what they wrote goes in; or not, which they hear as well.
   * @returns {Promise<{ sent: 'yes' | 'held' | 'waits' | 'going' | 'no', for?: 'rest' | 'computer', why: string }>} `held`: the owner had stopped the agent, and it
   *   goes in once they have it go on. `waits`: it goes in by itself, `for`: see `WAITS`. `going`: that takes longer; whoever wrote it hears what becomes of it
   */
  async function answer(owner, session, wishId, { allow }) {
    const wish = store.inOneStep(() => decide(owner, session, wishId, allow))
    return allow ? Promise.race([begin(wish), sleep(WAITED, { sent: 'going', why: '' }, { ref: false })]) : { sent: 'no', why: '' }
  }

  function decide(owner, session, wishId, allow) {
    const wish = table.get(`${WISHES} WHERE w.id = ? AND w.session_id = ? AND w.state = 'asked'`, wishId, session.id)
    if (!wish) throw new Refusal(409, 'other_words', '他已经换了一句，或者不说了。再看一眼现在的')
    inbox.done(wishKey(session, wish.userId), owner.id)
    if (allow) {
      // Before they may write, as whoever may has nothing to ask for any more, and what they asked is forgotten then.
      table.run(`UPDATE circle_wishes SET state = 'let', to_host = ?, to_source = ? WHERE id = ?`, session.hostId, session.sourceId, wishId)
      letWrite(owner, session, wish.userId)
    } else {
      settle(wish, 'refused', `没同意你在「${session.title}」里说话`, { quote: wish.text, about: { text: wish.text } })
    }
    return table.get(`${WISHES} WHERE w.id = ?`, wishId) ?? wish
  }

  /** Nobody may wait for it as long as it takes: what fails with nobody there ends the server otherwise. */
  function begin(wish) {
    const goes = letIn(wish)
    goes.catch((error) => log(error.stack))
    return goes
  }

  /** Puts words in that its owner has agreed to. Under the same name each time, so that they are not there twice. */
  async function letIn(wish) {
    const { id, userId, name, text, title } = wish
    table.run(`UPDATE circle_wishes SET state = 'let' WHERE id = ?`, id) // from here on nobody takes it back on the page of the session
    going.add(id)
    // Into that very file on that computer, or not at all: whoever puts them in compares this with where the session is by then.
    const session = { ...store.getSession(wish.sessionId), hostId: wish.toHost, sourceId: wish.toSource }
    const { queued, error } = await speak({ id: userId, name }, session, { text, messageId: `wish ${id}` }, { isAgreed: true, became: (...how) => became(wish, ...how) }).catch((failed) => ({ error: failed }))
    if (error) {
      const { code, message } = error
      if (code === 'taken_back') return { sent: 'no', why: `${name} 自己收回了` }
      if (isKept(id) && passes(error)) return waitFor(wish, passes(error))
      // Of one that was taken out of the queue meanwhile they know, and nothing is kept; nor is it of a session that is gone, but that they hear.
      if (isKept(id) || !store.getSession(wish.sessionId)) isNotIn(wish, message, UNSURE.includes(code))
      return { sent: 'no', why: message }
    }
    if (queued?.waitsForOwner) {
      table.run(`UPDATE circle_wishes SET state = 'held' WHERE id = ?`, id)
      // Said once, also when the server was started anew meanwhile.
      if (wish.state !== 'held') tell(wish, 'granted', `同意了，但他停止了智能体：你的话等他点“继续”以后才送进「${title}」`, { isNews: true })
      return { sent: 'held', why: '' }
    }
    isIn(wish, Boolean(queued))
    return { sent: queued ? 'going' : 'yes', why: '' }
  }

  /**
   * What became of it while it waited on the server or was on its way. Whoever took it out of the queue hears that it is
   * once this is written down: a server that starts anew after that does not put it in.
   * @param {import('../messenger.mjs').Fate} fate @param {string} why '' where whoever wrote it took it out, who knows that
   * @param {{ code: string, isUnheard?: true }} [error] nobody took it out, and this is why it did not get in
   */
  function became(wish, fate, why, error) {
    if (!isKept(wish.id)) return
    if (fate === 'in' || fate === 'queued') return isIn(wish, fate === 'queued')
    if (error && passes(error)) return waitFor(wish, passes(error))
    if (error) return isNotIn(wish, why, fate === 'unknown')
    if (why) settle(wish, ...unsent(wish, why))
    else drop(wish)
  }

  /** What is waited for after this: surely it is not in, and the reason passes. A computer that did not hear of it, or was gone before it began, is one that is not connected. */
  function passes({ code, isUnheard }) {
    return isUnheard ? 'computer' : WAITS[code]
  }

  /**
   * It surely is not in, and there is a reason that passes. In a terminal nothing is typed while the agent works, as it can ask
   * its owner something at any moment. Neither of the two has to do anything; either can say that it is not to go in any more.
   */
  function waitFor(wish, what) {
    going.delete(wish.id)
    store.inOneStep(() => {
      table.run(`UPDATE circle_wishes SET state = 'waits', waits_for = ?, waits_since = coalesce(waits_since, ?) WHERE id = ?`, what, now(), wish.id)
      // Said once for each, also when the agent has begun something else by the time that it was to go in.
      if (wish.waitsFor !== what) tell(wish, 'granted', `同意了，但${SAID[what](wish.title)}`, { isNews: true })
    })
    return { sent: 'waits', for: what, why: '' }
  }

  /** `waits`: it is in the queue of its owner's Orca, which keeps it, and which goes on by itself. */
  function isIn(wish, waits = false) {
    end(wish, 'granted', `同意了，你的话${waits ? `在「${wish.title}」里排着，轮到了就送给 AI` : `送进了「${wish.title}」`}，以后能直接说`, { isNews: true })
  }

  /** @param {boolean} [isUnsure] nobody knows whether it is */
  function isNotIn(wish, why, isUnsure = false) {
    log(`the words that were let into ${wish.sessionId} did not get there: ${why}`)
    end(wish, ...unsent(wish, why, isUnsure))
  }

  function unsent({ title, text }, why, isUnsure = false) {
    return ['unsent', `同意你在「${title}」里说话了，但${isUnsure ? '不确定这一句送到没有，先去看一眼' : '这一句没有送进去'}`, { quote: why, about: { text } }]
  }

  /** What was let in and is not there: whether it is time for it, or too late. From time to time and as soon as something happens there, it is decided here. */
  function goOn(wish) {
    if (wish.state === 'over') return tellEnd(wish)
    if (going.has(wish.id)) return // it is on its way, or waits for the owner to have the agent go on
    if (wish.state === 'waits') {
      if (now() - wish.waitsSince > WAITS_FOR) return isNotIn(wish, TOO_LATE[wish.waitsFor])
      if (!isTime(wish)) return
    }
    void begin(wish) // also what a server had begun with that was started anew since
  }

  function isTime({ waitsFor, sessionState, toHost, toSource, hostId, sourceId, ownerId }) {
    if (toHost !== hostId || toSource !== sourceId) return true // whoever is to put it in says that the session is somewhere else now
    if (waitsFor === 'rest') return AT_REST.includes(sessionState)
    return isOpen(`host:${hostId}`) && (sessionState !== 'closed' || isOpen(`user:${ownerId}`)) // a closed one, its owner's Orca opens
  }

  function look() {
    tryAgain()
    for (const wish of table.all(`${WISHES} WHERE w.state != 'asked'`)) unasked(log, () => goOn(wish))
  }

  /** Nothing goes into a session that is deleted in a moment, nor is it asked for any more: whoever wrote something for it has their words back. What is being put in right now tells by itself how that goes. */
  function leaving(session, byOwner) {
    for (const wish of table.all(`${WISHES} WHERE w.session_id = ? AND w.state != 'over'`, session.id)) {
      if (wish.state !== 'let' || !going.has(wish.id)) giveBack(wish, session, byOwner)
    }
  }

  function stateChanged({ id }) {
    for (const wish of table.all(`${WISHES} WHERE w.session_id = ? AND w.state = 'waits'`, id)) goOn(wish)
  }

  /** Whoever may not open it any more has their words back, and whoever may write now need not ask. */
  function accessChanged(session) {
    for (const wish of table.all(`${WISHES} WHERE w.session_id = ? AND w.state != 'over'`, session.id)) {
      const role = store.roleOf(wish.userId, session)
      if (role === null && (wish.state !== 'let' || !going.has(wish.id))) giveBack(wish, session, true)
      else if (role !== 'view' && wish.state === 'asked') forget(session, wish.userId, session.ownerId)
    }
  }

  /** Nobody waits for them any more, nor they for anybody. */
  function left(userId) {
    for (const { id } of table.all('DELETE FROM circle_wishes WHERE user_id = ? RETURNING session_id AS id', userId)) inbox.done(wishKey({ id }, userId))
  }

  /** For its owner those of everybody, for anyone else their own. */
  function listFor(user, session) {
    return table.all(`SELECT w.id AS wish, w.user_id AS id, u.name, w.text, w.at, w.state, w.waits_for AS waitsFor FROM circle_wishes w JOIN users u ON u.id = w.user_id
      WHERE w.state IN ('asked', 'waits') AND w.session_id = ? AND (? OR w.user_id = ?) ORDER BY w.at`, session.id, session.ownerId === user.id ? 1 : 0, user.id)
  }
}
