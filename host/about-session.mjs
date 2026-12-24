/**
 * A few words about one session, for whoever unfolds its row in “我的”: from both ends of its file alone, however long it
 * is, and cleaned like everything that leaves this computer. Of a session on another computer they go through the team
 * server to its owner's panel, which stores nothing of them.
 */
import { cleanersFor, cleanTextAgain } from './clean.mjs'
import { brief } from './gist.mjs'
import { readSession } from './sessions.mjs'

const MAX_TEXT = 300
export const nothingRead = () => new Error('没有读到这个会话的内容：这台电脑上没有它的记录，或者里面还没有人说过话')

/** @param {string} id what the session is called on the server, see agents.mjs; of an agent that this program reads */
export async function aboutSession(id) {
  const session = await readSession(id)
  if (!session) throw nothingRead()
  return inFewWords(session)
}

/**
 * @param {{ file: string, cwd: string, folder: string, folders: string[], first: string | null, last: { from: 'person' | 'agent', text: string }[], model: string, accountRecords: object[] }} session as `describe` gives it
 * @returns {Promise<{ folder: string, first: string | null, last: { who: 'person' | 'agent', text: string }[], model: string | null }>}
 */
export async function inFewWords(session) {
  const cleaner = (await cleanersFor([session])).get(session.cwd)
  const shown = (text) => brief(cleaner.cleanText(text), MAX_TEXT)
  return {
    folder: cleanTextAgain(session.folder), first: session.first && shown(session.first),
    last: session.last.map(({ from, text }) => ({ who: from, text: shown(text) })), model: session.model || null
  }
}
