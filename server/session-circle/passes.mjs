/**
 * 交给同事: somebody gives the work of one of their sessions to a colleague, who goes on with it in a session of their own
 * and gives the result back, as one line and the branch. Each step is told to the other of the two, and where nothing
 * happens they are reminded. The session itself stays its owner's all the time. Once they have left the team, what comes of
 * it goes to whoever has the session in their care; to take it back, and to say who may open the session, was the owner's alone.
 *
 * `sent`: not taken yet, and can be taken back, also while a computer of the colleague's makes the copy, which can come to
 * nothing. `taken`: there is a copy, and the colleague goes on in it. `given`: the result is there, and its owner has not
 * taken it in. Anything else is over, and not kept.
 */
import { randomUUID } from 'node:crypto'
import { every, now } from '../clock.mjs'
import { Refusal, text } from '../http.mjs'
import { listFrom } from '../shares.mjs'
import { unasked } from '../unasked.mjs'
import { createPassNotes } from './pass-notes.mjs'
import { cleanFrom, wordsFrom } from './speaking.mjs'

const [HOUR, DAY] = [3_600_000, 86_400_000]
/** After so long without a step both are told once more. */
const QUIET = { sent: DAY, taken: 3 * DAY }
const MOST = { words: 4_000, goes: 200, branch: 200 }
/** For so long one computer makes the copy that it goes on in, and no other does: it is given up by then. Once an agent is begun in it (`is_begun`), that holds for good. */
const COPYING = 10 * 60_000
/** It names a session and does not go with it: whoever works in a copy of it by then still gives back what comes of that. */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS circle_passes (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL UNIQUE, from_id TEXT NOT NULL REFERENCES users, to_id TEXT NOT NULL REFERENCES users,
    title TEXT NOT NULL, words TEXT NOT NULL, goes TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, poked_at INTEGER, reminded INTEGER NOT NULL DEFAULT 0,
    gave TEXT NOT NULL, decision INTEGER NOT NULL, copy_id TEXT, permit TEXT, permitted_at INTEGER, permitted_to TEXT, is_begun INTEGER NOT NULL DEFAULT 0, line TEXT NOT NULL DEFAULT '', branch TEXT NOT NULL DEFAULT '');`
/** Until 0.2.0 it went with the session: what is in such a table goes into one as above. */
const FROM_BEFORE = `
  ALTER TABLE circle_passes RENAME TO circle_passes_before; ${SCHEMA}
  INSERT INTO circle_passes SELECT * FROM circle_passes_before; DROP TABLE circle_passes_before;`
/** Who has the session `s` in their care: its owner, or whoever got it once they had left. What comes of its work is theirs; of one that is not on the server any more, whoever gave it. */
const KEEPER = 'coalesce(s.keeper_id, s.owner_id, p.from_id)'
/**
 * `isGone`: the session is not on the server any more.
 * `titleThen`: as it was called when it was given, which is all that a colleague gets to read who may not open the session any more.
 * `decision`: which of its owner's decisions about who may open the session it was given with, and `decisionNow` which one holds.
 */
const FIELDS = `p.id, p.session_id AS sessionId, s.id IS NULL AS isGone, s.title, p.title AS titleThen, p.from_id AS fromId, f.name AS fromName, p.to_id AS toId, t.name AS toName, ${KEEPER} AS keeperId, p.words, p.goes, p.state, p.at,
  p.poked_at AS pokedAt, p.reminded, p.gave, p.decision, s.decision AS decisionNow, p.copy_id AS copyId, p.permit, p.permitted_at AS permittedAt, p.permitted_to AS permittedTo, p.is_begun AS isBegun, p.line, p.branch
  FROM circle_passes p LEFT JOIN sessions s ON s.id = p.session_id JOIN users f ON f.id = p.from_id JOIN users t ON t.id = p.to_id`

/**
 * @param {{ store: import('../store.mjs').Store, inbox: ReturnType<typeof import('../inbox.mjs').createInbox>, tellOf: Function, log: (line: string) => void,
 *   setSharing: (user: object, session: object, access: object) => void, isOn: () => boolean }} server
 */
export function createPasses({ store, inbox, tellOf: toldOf, setSharing, isOn, log }) {
  const table = store.tables(SCHEMA)
  if (table.get(`SELECT 1 FROM pragma_foreign_key_list('circle_passes') WHERE "table" = 'sessions'`)) store.inOneStep(() => store.tables(FROM_BEFORE))
  const notes = createPassNotes(inbox)
  const shown = (found, user) => shownFrom(store, found, user)
  const stop = every(HOUR, () => isOn() && unasked(log, look))
  return { pass, check, begin, recall, poke, take, noteCopy, refuse, giveBack, accept, listFor, accessChanged, leaving, left, stop }

  /** Whoever has the session before them sees what became of its work. */
  function tellOf(sessionId) {
    const session = store.getSession(sessionId)
    if (session) toldOf(session)
  }

  /**
   * What is wanted, once it is sure that it can be done: before anything is opened to the colleague for it.
   * @param {{ userId: string, words: string, goes?: string[] }} wanted `words`: what is still to do, as its owner says it.
   *   `goes`: what goes along, for the colleague to read
   */
  function check(user, { userId, words, goes = [] }) {
    if (!store.listUsers().some(({ id }) => id === userId) || userId === user.id) throw new Refusal(400, 'bad_input', '要选一位还在团队里的同事')
    return { userId, words: wordsFrom(words, MOST.words), goes: listFrom(goes).slice(0, 8).map((one) => cleanFrom(one, MOST.goes)).filter(Boolean) }
  }

  /** The colleague has to be able to read it: that is opened to them in the same step, or not at all. */
  function pass(user, session, asked) {
    const wanted = check(user, asked)
    if (store.roleOf(wanted.userId, session)) begin(user, session, wanted, '')
    else setSharing(user, session, { visibility: 'people', role: session.role, grants: [...store.grantsOf(session.id), { userId: wanted.userId, role: 'view' }], pass: wanted })
    return shown(passOf(session.id), user)
  }

  /**
   * @param {'' | 'one' | 'all'} gave what was opened for it, and is closed again when it is taken back: nothing, to this one person, or the session to anybody at all
   * @returns its id
   */
  function begin(user, session, { userId, words, goes }, gave) {
    const before = passOf(session.id)
    if (before) throw new Refusal(409, 'passed', before.state === 'given' ? `${before.toName} 已经交回来了，先收下` : `已经交给 ${before.toName} 了，先收回再交给别人`)
    const id = randomUUID()
    table.run(`INSERT INTO circle_passes (id, session_id, from_id, to_id, title, words, goes, state, at, gave, decision) SELECT ?, id, ?, ?, title, ?, ?, 'sent', ?, ?, decision FROM sessions WHERE id = ?`,
      id, user.id, userId, words, JSON.stringify(goes), now(), gave, session.id)
    notes.sent(one(id))
    tellOf(session.id)
    return id
  }

  /** While nobody has begun with it. */
  function recall(user, id) {
    const found = mine(user, id, 'fromId', ['sent'], '他已经接手了，收不回来了')
    end(found)
    notes.settled(found)
    closeAgain(user, found, true)
    return { stays: store.getSession(found.sessionId) !== undefined && store.roleOf(found.toId, { id: found.sessionId }) !== null }
  }

  /**
   * What was opened for it is closed again, and nothing else: once its owner has decided anew who may open the session,
   * that holds, whoever is in it. `isOver`: it is not to go to somebody else next; what was only here for it leaves the server then.
   */
  function closeAgain(user, { sessionId, toId, gave, decision, decisionNow }, isOver) {
    if (gave === '' || decision !== decisionNow) return
    const session = store.getSession(sessionId)
    setSharing(user, session, gave === 'all' && isOver ? { visibility: 'private' } : { ...session, grants: store.grantsOf(sessionId).filter(({ userId }) => userId !== toId) })
  }

  function poke(user, id) {
    const found = mine(user, id, 'keeperId', ['sent', 'taken'], '他已经交回来了')
    table.run('UPDATE circle_passes SET poked_at = ? WHERE id = ?', now(), id)
    notes.read(found, user.id)
    if (found.state === 'sent') return notes.sent(found)
    notes.due(found, user.id)
  }

  /**
   * The colleague is about to go on with it, in one copy, whichever of their computers they press at. Whoever gave it sees
   * that; it is taken only once that computer has a copy (`noteCopy`).
   * @param {{ computer?: string }} [at] where they press: the same one can begin again at once, as when it could not say what became of its first try
   * @returns the hand-over; with a `permit`, that computer is the one to make the copy, and says with it which one that is. Without, there is one already
   */
  function take(user, id, { computer } = {}) {
    const found = mine(user, id, 'toId', ['sent', 'taken'], '这件事已经不用你接了')
    if (found.copyId) return shown(found, user)
    if (!store.roleOf(user.id, { id: found.sessionId })) throw new Refusal(409, 'closed', '主人已经不再把这个会话共享给你，接不了了')
    if (found.isBegun) throw new Refusal(409, 'begun', '已经在接着做了，在你点过“接着做”的那台电脑上，还没查到是哪个会话。做完了在“待办”里点“交回”；那边没有开起来的话，用“复制会话”再开一份')
    const isSame = Boolean(computer) && found.permittedTo === computer
    if (isCopying(found) && !isSame) throw new Refusal(409, 'copying', '已经在复制了，可能是你的另一台电脑在做。等一会儿再点，好了就直接打开那一份')
    const permit = (isSame && found.permit) || randomUUID()
    table.run('UPDATE circle_passes SET permit = ?, permitted_at = ?, permitted_to = ? WHERE id = ?', permit, now(), computer ? text(computer, 'computer') : null, id)
    tellOf(found.sessionId)
    return { ...shown(one(id), user), permit }
  }

  /**
   * Said before anything is opened in the copy: from then on no other computer makes one. `sourceId`: the session of theirs
   * that it is, as their computer calls it; that one has the button to give it back. `begins`: an agent begins anew there, and
   * its session has a name only later. With neither there is no copy after all: they can begin again, and whoever gave it can take it back.
   */
  function noteCopy(user, id, { sourceId, permit, begins = false }) {
    const found = mine(user, id, 'toId', ['sent', 'taken'], '这件事已经不用你接了')
    if (!found.permit || found.permit !== permit) throw new Refusal(409, 'copied', '你的另一台电脑已经接着做了，这一份不算')
    if (begins) table.run('UPDATE circle_passes SET is_begun = 1 WHERE id = ?', id)
    else table.run('UPDATE circle_passes SET copy_id = ?, permit = NULL, is_begun = 0 WHERE id = ?', sourceId ? text(sourceId, 'sourceId') : null, id)
    const state = begins || sourceId ? 'taken' : 'sent'
    if (state !== found.state) becomes(state, found)
    tellOf(found.sessionId)
  }

  function becomes(state, found) {
    table.run('UPDATE circle_passes SET state = ?, at = ?, poked_at = NULL, reminded = 0 WHERE id = ?', state, now(), found.id)
    if (state === 'sent') {
      notes.read(found) // that they had taken it
      return notes.sent(found)
    }
    notes.settled(found)
    notes.taken(found)
  }

  function refuse(user, id) {
    const found = mine(user, id, 'toId', ['sent', 'taken'], '这件事已经不用你接了')
    end(found)
    notes.settled(found)
    if (found.state === 'sent') closeAgain({ id: found.fromId }, found, false)
    notes.refused(found)
  }

  function giveBack(user, id, { line, branch = '' }) {
    const found = mine(user, id, 'toId', ['taken'], '这件事已经不用你交回了')
    const said = wordsFrom(line, MOST.words)
    table.run(`UPDATE circle_passes SET state = 'given', at = ?, line = ?, branch = ? WHERE id = ?`, now(), said, cleanFrom(branch, MOST.branch), id)
    notes.settled(found)
    notes.given(one(id))
    tellOf(found.sessionId)
  }

  /** What came back is where its owner wants it: said once that is so, and said again as often as nobody heard the answer. */
  function accept(user, id) {
    if (!one(id)) return
    const found = mine(user, id, 'keeperId', ['given'], '他还没有交回来')
    end(found)
    notes.read(found)
  }

  function end({ id, sessionId }) {
    table.run('DELETE FROM circle_passes WHERE id = ?', id)
    tellOf(sessionId)
  }

  /** All that this person gave away or was given, or that comes back to them, and that is not over. */
  function listFor(user) {
    return table.all(`SELECT ${FIELDS} WHERE ? IN (p.from_id, p.to_id, ${KEEPER}) ORDER BY p.at DESC`, user.id).filter((found) => found.toId === user.id || mayKeep(user.id, found)).map((found) => shown(found, user))
  }

  /** Who has a session in their care reads of its work only what they may read of the session: one that was not shared when its owner left, nobody opens. */
  function mayKeep(userId, { fromId, keeperId, sessionId }) {
    return userId === fromId || (userId === keeperId && store.roleOf(userId, { id: sessionId }) !== null)
  }

  function one(id) {
    return table.get(`SELECT ${FIELDS} WHERE p.id = ?`, id)
  }

  function passOf(sessionId) {
    return table.get(`SELECT ${FIELDS} WHERE p.session_id = ?`, sessionId)
  }

  function mine(user, id, whose, states, over) {
    const found = one(id)
    if (found?.[whose] !== user.id || (whose === 'keeperId' && !mayKeep(user.id, found))) throw new Refusal(404, 'not_found', '这件事已经不在了，可能收回了或者交回了')
    if (!states.includes(found.state)) throw new Refusal(409, 'over', over)
    return found
  }

  /** Its owner decided who may open it. What nobody has begun with goes with the right to read it; who has, works in a copy of their own, and can give that back. */
  function accessChanged(session) {
    const found = passOf(session.id)
    if (!found || found.state !== 'sent' || store.roleOf(found.toId, session)) return
    table.run('DELETE FROM circle_passes WHERE id = ?', found.id)
    notes.settled(found)
  }

  /**
   * The session goes from the server. Whoever goes on with its work has a copy of their own, which stays, and gives that back;
   * and what they gave back is still to be read. Only to go into the session it cannot any more. What nobody has begun with
   * goes with the session, and so does all of it where whoever gave it has left.
   */
  function leaving(session) {
    const found = passOf(session.id)
    if (!found) return
    if (found.state !== 'sent' && !session.ownerLeft) {
      table.run('UPDATE circle_passes SET reminded = 0 WHERE id = ?', found.id) // what reminded of it goes with the session
      return notes.withoutSession(found)
    }
    table.run('DELETE FROM circle_passes WHERE id = ?', found.id)
    notes.settled(found)
  }

  /** Whoever got the sessions of somebody who left hears what came back meanwhile. What they were given themselves is in their hands by that; and what comes of a session that they may not open, nobody takes in. */
  function left() {
    for (const found of table.all(`SELECT ${FIELDS} WHERE ${KEEPER} != p.from_id OR (s.id IS NULL AND f.left_at IS NOT NULL)`)) {
      if (found.isGone || found.toId === found.keeperId || !mayKeep(found.keeperId, found)) {
        end(found)
        notes.settled(found)
      } else if (found.state === 'given' && !notes.isTold(found)) notes.given(found)
    }
    look()
  }

  /** Nothing happened for a while: whoever has the next step hears it again, and the other what they can do. Once for each step. Whoever left does not take anything. */
  function look() {
    for (const found of table.all(`SELECT ${FIELDS}`)) {
      const { id, state, at, toId, reminded, isGone } = found
      if (isGone && state === 'sent') { // deleted while this block was turned off
        end(found)
        continue
      }
      if (state !== 'given' && store.findUser(toId)?.leftAt) {
        end(found)
        notes.without(found)
        continue
      }
      if (reminded || !QUIET[state] || now() - at < QUIET[state]) continue
      table.run('UPDATE circle_passes SET reminded = 1 WHERE id = ?', id)
      if (state === 'sent') notes.sent(found)
      notes.quiet(found)
    }
  }
}

/** One of their computers is making the copy. */
const isCopying = ({ permit, permittedAt }) => permit !== null && now() - permittedAt < COPYING

/**
 * `mine`: it comes back to this person, `mayRecall`: who gave it as well, and `back`: to whom it comes back. `isTaking`: it is
 * not taken yet, and a computer of the colleague's is making the copy. `isGone`: the session is not on the server any more.
 * `copyId`: the session that the colleague goes on in, by what the server calls it, for whoever may open that.
 */
function shownFrom(store, found, user) {
  const { id, sessionId, isGone, title: titleNow, titleThen, fromId, fromName, toId, toName, keeperId, words, goes, state, at, pokedAt, copyId, line, branch } = found
  const copy = copyId && store.findSession(toId, copyId)
  const title = store.roleOf(user.id, { id: sessionId }) ? titleNow : titleThen
  return {
    id, sessionId, ...(isGone && { isGone: true }), title, from: { id: fromId, name: fromName }, to: { id: toId, name: toName }, back: { id: keeperId, name: store.findUser(keeperId).name },
    mine: keeperId === user.id, mayRecall: fromId === user.id, words, goes: JSON.parse(goes), state, ...(state === 'sent' && isCopying(found) && { isTaking: true }), at, isPoked: pokedAt !== null, line, branch,
    ...(user.id === toId && { sourceId: copyId }), copyId: copy && store.roleOf(user.id, copy) ? copy.id : null
  }
}
