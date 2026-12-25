/**
 * Who can answer in a place: a session on this server, one that is only on its owner's computer, one of somebody's Orca Bots,
 * or a session that does not exist yet and is begun with the first question. Wherever one is noted, that is by a key: the id
 * of a session, or a word before a colon for the others, with whose it is beside it.
 *
 * Where only a copy answers, nothing of the session is needed here, and it is not shared for that: this server knows on which
 * computer it is and by which number (`keep`), and not even its title: what it is called, its owner's own computer puts into
 * their panel (src/feishu/bot/titles.ts). Once it is shared, for whatever reason, it is that one.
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

/**
 * @typedef {object} Answerer
 * @property {string} key
 * @property {'session' | 'bot' | 'new'} kind
 * @property {string} title of a session, or the name of a Bot; '' for a session that is only on its owner's computer, and for a new one
 * @property {string} owner, ownerId whose computer and account it is, and who says who may ask it
 * @property {string} project
 * @property {string} agent
 * @property {string | null} botId as Orca calls it
 * @property {object | null} session as the store has it now; null as well for one that is only on its owner's computer
 * @property {{ hostId: string, sourceId: string } | null} at of a session: on which computer it is, and what it is called there
 */

/** @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createAnswerers({ store, records }) {
  return { find, choose, keep, lookAt, leavesServer, goesOnIn, followSharing }

  /**
   * Somebody chose a session of theirs that is on their computer and that this server does not have.
   * @param {{ id: string }} user @param {{ host: string, session: string }} chosen
   */
  function keep(user, chosen) {
    const { key, at } = lookAt(user, chosen)
    return key ? find(key) : find(records.keepHere(HERE, { ownerId: user.id, ...at }))
  }

  /** Somebody chose a session of theirs that this server has: of what is here from before and that nobody shares, it is the one on their computer, and nobody reads what it is called. @returns {Answerer | null} */
  function choose(user, id) {
    const answerer = find(id, { ownerId: user.id })
    return answerer?.session && !store.isShared(answerer.session) ? keep(user, { host: answerer.at.hostId, session: answerer.at.sourceId }) : answerer
  }

  /** The same before anything of it is written down: they may only be looking at what would come of it. @param {{ id: string }} user @param {{ host: string, session: string }} chosen @returns {Answerer} without a key as long as this server has nothing of it */
  function lookAt(user, { host, session: sourceId }) {
    if (store.ownerOfHost(host) !== user.id) throw new Refusal(403, 'forbidden', '这个会话不在你的电脑上')
    return find(records.sharedAs(user.id, sourceId)) ?? onTheirs('', store.findUser(user.id), { hostId: host, sourceId })
  }

  /** @param {{ id: string, ownerId: string, hostId: string, sourceId: string }} session about to go from this server, or not shared any more: on its owner's computer it goes on */
  function leavesServer({ id, ownerId, hostId, sourceId }) {
    records.leavesServer(HERE, { id, ownerId, hostId, sourceId })
  }

  /**
   * Whoever answers somewhere is noted as what it is now: by its id here while it is shared, and else by which one it is on its
   * owner's computer. That goes for one, too, of which this server still has something from before, for its owner alone: nothing
   * more of it comes here, and an answer would be waited for in vain.
   */
  function followSharing() {
    records.joinShared()
    for (const session of records.tiedHere()) if (!store.isShared(session)) leavesServer(session)
  }

  /** The chat of a session on this person's computer was rewound, and goes on in another one: wherever that one answers, it is this one from here on. @returns {string | null} its key */
  function goesOnIn(user, { host, before, now }) {
    if (store.ownerOfHost(host) !== user.id) throw new Refusal(403, 'forbidden', '这个会话不在你的电脑上')
    return records.goesOnIn({ ownerId: user.id, hostId: host, before, now })
  }

  function onTheirs(key, owner, { hostId, sourceId }) {
    return { key, kind: 'session', title: '', owner: owner.name, ownerId: owner.id, project: '', agent: sourceOf(sourceId).agent.name, botId: null, session: null, at: { hostId, sourceId } }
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
      return onTheirs(key, owner, here)
    }
    const session = store.getSession(key)
    if (!session) return null
    return { key, kind: 'session', title: session.title, owner: session.owner, ownerId: session.ownerId, project: session.project, agent: sourceOf(session.sourceId).agent.name, botId: null, session, at: { hostId: session.hostId, sourceId: session.sourceId } }
  }
}
