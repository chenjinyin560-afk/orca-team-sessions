/**
 * What two people have to say to each other about a session: that it is shared with somebody now, that its agent waits, or
 * a question to one of them. That somebody would like to write into it is in wishes.mjs.
 */
import { cleanTextAgain } from '../../host/clean.mjs'
import { visible } from '../../host/quotable.mjs'
import { now } from '../clock.mjs'
import { readable, Refusal } from '../http.mjs'

/** As long as a message may be, see messenger.mjs: what is asked for here is sent as one later. */
const MOST = 20_000
/** What is said along with sharing: a sentence or two. And for whom that is when it is for the whole team. */
const [MOST_NOTE, ALL] = [300, '']
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS circle_notes (session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, user_id TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (session_id, user_id));`

export const BLOCK = 'session-circle'
const sharedKey = ({ id }) => `${BLOCK} shared ${id}`
export const roleKey = ({ id }) => `${BLOCK} role ${id}`
const remindKey = ({ id }) => `${BLOCK} remind ${id}`

/** What a person or their computer says to somebody else, also beside the words themselves, such as the name of a branch: anything can be pasted there as well, and nothing is in it that whoever reads it cannot see. */
export const cleanFrom = (typed, most) => cleanTextAgain(visible(readable(typed)).trim()).slice(0, most)

/**
 * What somebody typed for somebody else to read. It is stored here and shown before it gets anywhere, so passwords and the
 * like are left out of it like out of every conversation; what is agreed to and what goes in is the same as what is shown.
 */
export function wordsFrom(typed, most = MOST) {
  const words = cleanFrom(typed)
  if (!words) throw new Refusal(400, 'bad_input', '还没有写字，写一句再发')
  if (words.length > most) throw new Refusal(400, 'bad_input', `太长了：有 ${words.length} 个字，最多 ${most} 个`)
  return words
}

/**
 * @param {{ store: import('../store.mjs').Store, inbox: ReturnType<typeof import('../inbox.mjs').createInbox>,
 *   setSharing: (user: object, session: object, access: object) => void, requireTaken: (sourceId: string, then: string) => void }} server
 */
export function createSpeaking({ store, inbox, setSharing, requireTaken }) {
  const table = store.tables(SCHEMA)
  return { accessChanged, opened, tellAgain, setRole, remind, stateChanged, write, about, closeNote }

  /**
   * Its owner decided who may open it. Those who are chosen by name hear that they are now; the whole team does not hear
   * of every session that is for everyone.
   * @param {{ userId: string, role: 'view' | 'edit' }[]} before the chosen people until now
   * @param {{ note?: string, pass?: { userId: string } }} [said] what its owner says to them with that: a note to all; and who
   *   gets the work of it is told that, which is enough
   */
  function accessChanged(session, before, { note = '', pass } = {}) {
    const { id, ownerId, visibility } = session
    const chosen = store.grantsOf(id)
    const said = cleanFrom(note, MOST_NOTE)
    if (said) keepNote(session, visibility === 'team' ? [ALL] : chosen.map(({ userId }) => userId), said)
    for (const { userId, role } of chosen) {
      const was = before.find((one) => one.userId === userId)
      if (was ? was.role !== role : visibility === 'team') tellRole(session, userId, role) // the whole team could read it already
      else if (!was && userId !== pass?.userId) tellShared(session, userId, role, said)
      if (was && said) inbox.put(userId, { key: `${BLOCK} note ${id}`, block: BLOCK, kind: 'note', by: ownerId, sessionId: id, isNews: true, text: `在「${session.title}」里给你留了一句话`, quote: `“${said}”` })
    }
    for (const { userId, role } of before) {
      if (chosen.some((one) => one.userId === userId)) continue
      inbox.done(sharedKey(session), userId)
      // It is for the whole team now, and they could write until then.
      if (role === 'edit' && store.roleOf(userId, session) === 'view') tellRole(session, userId, 'view')
      table.run('DELETE FROM circle_notes WHERE session_id = ? AND user_id = ?', id, userId)
    }
    if (visibility !== 'team') table.run('DELETE FROM circle_notes WHERE session_id = ? AND user_id = ?', id, ALL)
  }

  function tellShared(session, userId, role, note) {
    inbox.put(userId, { key: sharedKey(session), block: BLOCK, kind: 'shared', by: session.ownerId, sessionId: session.id, text: `把「${session.title}」共享给你${role === 'edit' ? '，你能看，也能发话' : ''}`, ...(note && { quote: `“${note}”` }) })
  }

  /** It stands on top of the session, until whoever it was said to has read it; what was said to all stays for all. */
  function keepNote({ id }, userIds, text) {
    for (const userId of userIds) table.run('INSERT INTO circle_notes VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET text = excluded.text, at = excluded.at', id, userId, text, now())
  }

  function noteFor({ id }, userId) {
    return table.get('SELECT text, at, user_id = ? AS isMine FROM circle_notes WHERE session_id = ? AND user_id IN (?, ?) ORDER BY isMine DESC', userId, id, userId, ALL)
  }

  function closeNote(user, { id }) {
    table.run('DELETE FROM circle_notes WHERE session_id = ? AND user_id = ?', id, user.id)
  }

  function tellRole(session, userId, role) {
    inbox.put(userId, { key: roleKey(session), block: BLOCK, kind: 'role', by: session.ownerId, sessionId: session.id, isNews: true, text: role === 'edit' ? `让你在「${session.title}」里发话了` : `把你在「${session.title}」里改成了只能看` })
  }

  /** They looked at it: that it is shared with them is no news any more. */
  function opened(user, session) {
    if (inbox.has(sharedKey(session), user.id)) inbox.done(sharedKey(session), user.id)
  }

  /** For its owner, when somebody has not looked at it yet. */
  function tellAgain(session, userId) {
    const { role } = chosen(session, userId)
    tellShared(session, userId, role, noteFor(session, userId)?.text)
  }

  function chosen(session, userId) {
    const found = store.grantsOf(session.id).find((one) => one.userId === userId)
    if (!found) throw new Refusal(404, 'not_found', '这个会话现在没有单独共享给他')
    return found
  }

  /**
   * What one person may do there from now on, and nothing else of what its owner decided. Only of somebody who may open it now:
   * whoever pressed can have had before them how it was before that was taken back, as in another window or on another computer.
   */
  function setRole(owner, session, userId, role) {
    const person = store.listUsers().find(({ id }) => id === userId)
    if (!person || userId === session.ownerId) throw new Refusal(400, 'bad_input', '要选一位还在团队里的同事')
    if (!store.roleOf(userId, session)) throw new Refusal(409, 'not_open_to_them', `${person.name} 现在看不到这个会话，权限没有改。要给他看，到“共享设置”里选他`)
    const before = store.grantsOf(session.id)
    const grants = [...before.filter((one) => one.userId !== userId), { userId, role }]
    if (role === 'edit') requireTaken(session.sourceId, '现在不能让更多人往里发话')
    const { visibility, role: all } = session
    setSharing(owner, session, visibility === 'team' ? { visibility, role: all, writers: grants.filter((one) => one.role === 'edit').map((one) => one.userId) } : { visibility: 'people', role: all, grants })
  }

  // ----- 提醒他 -----

  /** Its agent stands still until its owner allows a step or answers it. */
  function remind(user, session) {
    if (session.state !== 'waiting') throw new Refusal(409, 'not_waiting', '它现在没有在等主人了')
    if (inbox.has(remindKey(session), session.ownerId)) return // once for each time that it waits, whoever says so
    inbox.put(session.ownerId, { key: remindKey(session), block: BLOCK, kind: 'remind', by: user.id, sessionId: session.id, text: `提醒你：「${session.title}」在等你` })
  }

  /** The step was allowed, or whatever it was: nobody has to be reminded of it. */
  function stateChanged(session) {
    if (session.state !== 'waiting' && inbox.has(remindKey(session), session.ownerId)) inbox.done(remindKey(session))
  }

  // ----- 问他一句 -----

  /** @param {{ id: string, title: string } | null} session what it is about, which both may open */
  function write(user, userId, { text }, session) {
    if (!store.listUsers().some(({ id }) => id === userId) || userId === user.id) throw new Refusal(400, 'bad_input', '要选一位还在团队里的同事')
    const told = inbox.put(userId, { key: `${BLOCK} words ${user.id} ${now()}`, block: BLOCK, kind: 'words', by: user.id, sessionId: session?.id, text: session ? `问你一句，关于「${session.title}」` : '问你一句', quote: wordsFrom(text, 2_000) })
    if (told.length === 0) throw new Refusal(409, 'not_open_to_them', '他现在看不到这个会话，这句没有发。先把会话共享给他，或者在别处问他')
  }

  /** What the page of a session says of all this. */
  function about(user, session) {
    const mine = session.ownerId === user.id
    const note = mine ? undefined : noteFor(session, user.id)
    return { isReminded: inbox.has(remindKey(session), session.ownerId), note: note ? { text: note.text, at: note.at, mayClose: note.isMine === 1 } : null }
  }
}
