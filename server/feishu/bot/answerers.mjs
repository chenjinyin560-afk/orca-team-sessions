/**
 * Who can answer in a place: a session on this server, one that is only on its owner's computer, one of somebody's Orca Bots,
 * or a session that does not exist yet and is begun with the first question. Wherever one is noted, that is by a key: the id
 * of a session, or a word before a colon for the others, with whose it is beside it.
 *
 * Where only a copy answers, nothing of the session is needed here, and it is not shared for that: this server knows on which
 * computer it is, how it is called there, and its title (`keep`). Once it is shared, for whatever reason, it is that one.
 */
import { sourceOf } from '../../../host/agents.mjs'
import { Refusal } from '../../http.mjs'

const BOT = 'orca-bot:'
/** A new session, once somebody asks something. */
export const NEW = 'new:'
export const keyOfBot = (botId) => `${BOT}${botId}`
/** An Orca Bot lives on its owner's computer, and only their Orca knows it. */
export const isBot = (key) => key?.startsWith(BOT) ?? false
export const isNew = (key) => key === NEW
const HERE = 'here:'
/** A session that is only on its owner's computer. */
export const isHere = (key) => key?.startsWith(HERE) ?? false
const MOST_TITLE = 300

/**
 * @typedef {object} Answerer
 * @property {string} key
 * @property {'session' | 'bot' | 'new'} kind
 * @property {string} title of a session, or the name of a Bot
 * @property {string} owner, ownerId whose computer and account it is, and who says who may ask it
 * @property {string} project
 * @property {string} agent
 * @property {string | null} botId as Orca calls it
 * @property {object | null} session as the store has it now; null as well for one that is only on its owner's computer
 * @property {{ hostId: string, sourceId: string } | null} at of a session: on which computer it is, and what it is called there
 */

/** @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createAnswerers({ store, records }) {
  return { find, keep }

  /**
   * Somebody chose a session of theirs that is on their computer and that this server does not have.
   * @param {{ id: string }} user @param {{ host: string, session: string, title: string }} chosen
   */
  function keep(user, { host, session: sourceId, title }) {
    if (store.ownerOfHost(host) !== user.id) throw new Refusal(403, 'forbidden', '这个会话不在你的电脑上')
    return find(records.sharedAs(user.id, sourceId) ?? records.keepHere(HERE, { ownerId: user.id, hostId: host, sourceId, title: title.slice(0, MOST_TITLE) }))
  }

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
      return { key, kind, title: title ?? '', owner: owner.name, ownerId, project: '', agent: kind === 'bot' ? 'Orca Bot' : 'AI', botId: kind === 'bot' ? key.slice(BOT.length) : null, session: null, at: null }
    }
    if (isHere(key)) {
      const here = records.here(key)
      const owner = here && store.findUser(here.ownerId)
      if (!owner || owner.leftAt || store.ownerOfHost(here.hostId) !== owner.id) return null
      const { hostId, sourceId } = here
      return { key, kind: 'session', title: here.title, owner: owner.name, ownerId: owner.id, project: '', agent: sourceOf(sourceId).agent.name, botId: null, session: null, at: { hostId, sourceId } }
    }
    const session = store.getSession(key)
    if (!session || session.ownerLeft) return null
    return { key, kind: 'session', title: session.title, owner: session.owner, ownerId: session.ownerId, project: session.project, agent: sourceOf(session.sourceId).agent.name, botId: null, session, at: { hostId: session.hostId, sourceId: session.sourceId } }
  }
}
