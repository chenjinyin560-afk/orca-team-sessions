/**
 * 你问的，AI 答完了: whoever wrote into a colleague's session hears it once the agent has answered, with the first line of
 * that. What was asked is found again in the conversation by who signed it and by its words, as nothing else of it gets there.
 */
import { cleanTextAgain, readablePaths } from '../../host/clean.mjs'
import { brief } from '../../host/gist.mjs'
import { signatureOf } from '../../host/message.mjs'
import { every, now } from '../clock.mjs'
import { readable } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { BLOCK } from './speaking.mjs'

/** An agent works for hours at times; what has no answer after this many days gets none. */
const [HOUR, WAITED] = [3_600_000, 7 * 86_400_000]
/** How far back the conversation is read. What is answered later than that is not told of. */
const READ = 300
/** The longest question that is kept to be found again; and how much of the answer is told. */
const [MOST, FIRST_LINE] = [4_000, 160]
/** `item`: the message in the conversation that it is, once that is there. `is_done`: its answer was told; it is kept for a while, so that no other question is taken for the same message. */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS circle_asked (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users,
    words TEXT NOT NULL, after INTEGER NOT NULL, at INTEGER NOT NULL, item TEXT, is_done INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS circle_asked_by_session ON circle_asked (session_id);`

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const textOf = ({ blocks }) => blocks.filter(({ t }) => t === 'text').map(({ text }) => text).join('\n').trim()
const isAnswer = (item) => item.kind === 'assistant' && !item.failed && textOf(item) !== ''
const isSaid = (item) => item.kind === 'user' && !item.auto && textOf(item) !== ''

/** @param {{ store: import('../store.mjs').Store, inbox: ReturnType<typeof import('../inbox.mjs').createInbox>, log: (line: string) => void }} server */
export function createAnswers({ store, inbox, log }) {
  const table = store.tables(SCHEMA)
  const stop = every(HOUR, () => unasked(log, () => table.run('DELETE FROM circle_asked WHERE at < ?', now() - WAITED)))
  return { asking, changed, stop }

  /**
   * Somebody is about to write into a session: how far the conversation is counts from before that.
   * @returns {() => void} to be called once it is there
   */
  function asking(user, session, typed) {
    if (user.id === session.ownerId) return () => {}
    const after = store.readItems(session.id, { limit: 1 }).at(-1)?.seq ?? 0
    // As it will be stored: passwords are left out of it then.
    const words = flat(cleanTextAgain(readable(typed))).slice(0, MOST)
    // The message is in there by then, whatever becomes of this.
    return () => unasked(log, () => {
      table.run('INSERT INTO circle_asked (session_id, user_id, words, after, at) VALUES (?, ?, ?, ?, ?)', session.id, user.id, words, after, now())
      changed(session.id) // the answer can be quicker than what brings the message
    })
  }

  /** Something was said in a session, or what it is at is something else now. */
  function changed(sessionId) {
    if (!table.get('SELECT 1 FROM circle_asked WHERE session_id = ? AND is_done = 0', sessionId)) return
    const asked = table.all('SELECT a.id, a.user_id AS userId, u.name, a.words, a.after, a.item, a.is_done AS isDone FROM circle_asked a JOIN users u ON u.id = a.user_id WHERE a.session_id = ? ORDER BY a.id', sessionId)
    const session = store.getSession(sessionId)
    const items = store.readItems(sessionId, { limit: READ })
    recognise(asked, items)
    for (const one of asked.filter(({ item, isDone }) => item && !isDone)) {
      const found = answerTo(one, items, session)
      if (found) store.inOneStep(() => tellAnswer(one, session, found))
    }
  }

  /** Two questions of the same person can be answered at once, and each has a place of its own to go to. */
  function tellAnswer({ id, userId }, session, { at, answer }) {
    table.run('UPDATE circle_asked SET is_done = 1 WHERE id = ?', id)
    inbox.put(userId, {
      key: `${BLOCK} answered ${session.id} ${id}`, block: BLOCK, kind: 'answered', sessionId: session.id, isNews: true, text: `你问的，「${session.title}」里的 AI 答完了`,
      quote: brief(readablePaths(answer.split('\n').find((line) => line.trim()) ?? ''), FIRST_LINE), about: { at }
    })
  }

  /**
   * Which message in the conversation each question is: one that its author signed, with all of its words, and that is no
   * other question. The computer that brings it knows more passwords than the server, so its words can be a little
   * different: then it is the first of theirs, if they have asked nothing else meanwhile.
   */
  function recognise(asked, items) {
    const taken = new Set(asked.map(({ item }) => item).filter(Boolean))
    for (const one of asked.filter(({ item }) => !item)) {
      const theirs = items.filter((item) => item.seq > one.after && !taken.has(item.id) && isSaid(item) && signatureOf(textOf(item))?.name === one.name)
      const isOnly = asked.filter(({ item, userId }) => !item && userId === one.userId).length === 1
      const found = theirs.find((item) => flat(signatureOf(textOf(item)).words).startsWith(one.words)) ?? (isOnly ? theirs[0] : undefined)
      if (!found) continue
      one.item = found.id
      taken.add(found.id)
      table.run('UPDATE circle_asked SET item = ? WHERE id = ?', found.id, one.id)
    }
  }

  /** @returns {{ at: number, answer: string } | null} `at`: when it was asked, by which the panel finds the place; null while the agent has not answered, or goes on with it */
  function answerTo({ item }, items, { state }) {
    const at = items.findIndex(({ id }) => id === item)
    if (at === -1) return null
    const rest = items.slice(at + 1)
    // What was said while the agent was at work, it can answer together with this.
    const first = rest.findIndex(isAnswer)
    const next = first === -1 ? -1 : rest.findIndex((one, nth) => nth > first && isSaid(one))
    if (next === -1 && !['idle', 'closed'].includes(state)) return null
    // That it rests can be known here before its last words are: until then a step is what comes last.
    const answer = next === -1 ? rest.slice(-1).find(isAnswer) : rest.slice(0, next).findLast(isAnswer)
    return answer ? { at: Date.parse(items[at].at) || 0, answer: textOf(answer) } : null
  }
}
