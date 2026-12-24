/**
 * Who can answer in a place: a session on this server, one of somebody's Orca Bots, or a session that does not exist yet and
 * is begun with the first question. Wherever one is noted, that is by a key: the id of a session, or a word before a colon
 * for the others, with whose it is beside it.
 */
import { sourceOf } from '../../../host/agents.mjs'

const BOT = 'orca-bot:'
/** A new session, once somebody asks something. */
export const NEW = 'new:'
export const keyOfBot = (botId) => `${BOT}${botId}`
/** An Orca Bot lives on its owner's computer, and only their Orca knows it. */
export const isBot = (key) => key?.startsWith(BOT) ?? false
export const isNew = (key) => key === NEW

/**
 * @typedef {object} Answerer
 * @property {string} key
 * @property {'session' | 'bot' | 'new'} kind
 * @property {string} title of a session, or the name of a Bot
 * @property {string} owner, ownerId whose computer and account it is, and who says who may ask it
 * @property {string} project
 * @property {string} agent
 * @property {string | null} botId as Orca calls it
 * @property {object | null} session as the store has it now
 */

/** @param {import('../../store.mjs').Store} store */
export function createAnswerers(store) {
  return { find }

  /**
   * @param {string | null} key @param {{ title?: string | null, ownerId?: string | null }} [noted] what is known of one that is no session
   * @returns {Answerer | null} null when it is not there any more, or its owner has left
   */
  function find(key, { title = null, ownerId = null } = {}) {
    if (!key) return null
    if (isBot(key) || isNew(key)) {
      const owner = ownerId && store.findUser(ownerId)
      if (!owner || owner.leftAt) return null
      const kind = isBot(key) ? 'bot' : 'new'
      return { key, kind, title: title ?? '', owner: owner.name, ownerId, project: '', agent: kind === 'bot' ? 'Orca Bot' : 'AI', botId: kind === 'bot' ? key.slice(BOT.length) : null, session: null }
    }
    const session = store.getSession(key)
    if (!session || session.ownerLeft) return null
    return { key, kind: 'session', title: session.title, owner: session.owner, ownerId: session.ownerId, project: session.project, agent: sourceOf(session.sourceId).agent.name, botId: null, session }
  }
}
