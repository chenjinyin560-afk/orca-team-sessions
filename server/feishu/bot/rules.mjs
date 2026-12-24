/**
 * Who may do what with the bots: decided here and nowhere else. That is two things. What a member of the team may change in
 * their panel; and whose words from Feishu get into a session. A person in Feishu counts as a member only once they have
 * sent a code from their own panel to the bot themselves (`people.mjs`), never because of a name.
 */
import { isClaude, sourceOf } from '../../../host/agents.mjs'
import { quotable } from '../../../host/quotable.mjs'
import { Refusal } from '../../http.mjs'
import { SAYS } from './words.mjs'

/**
 * How it is kept that somebody's agent only answers. `tools`: it is given nothing but tools that read. `sandbox`: its system
 * lets it write nothing. `asked`: there is no such way for this agent, and it is only asked not to do anything, which
 * it may not keep to: so it is with every Orca Bot. What each comes to, `host/feishu/read-only.mjs` does.
 * @param {{ at: { sourceId: string } | null }} answerer
 * @returns {'tools' | 'sandbox' | 'asked'}
 */
export function readOnlyWay({ at }) {
  if (!at) return 'asked'
  const { agent } = sourceOf(at.sourceId)
  return isClaude(agent) ? 'tools' : agent.kind === 'codex' ? 'sandbox' : 'asked'
}

/**
 * Whether this one can answer there at all, whoever wants it. Where it is only to answer, it has to be one that can be kept
 * to that: a new session never can. And to somebody outside the team only a copy speaks that can do nothing but read: what
 * they write never gets into a session.
 *
 * Whoever connects a session of theirs to a group wants its people to read what it answers, and nobody else can connect it.
 * So it does not matter for a copy with whom the session is shared, or whether it is at all. Where others write into the
 * session itself, they and the whole team can see it.
 * @param {{ kind: string, userId?: string | null, hands?: boolean }} place @param {import('./answerers.mjs').Answerer} answerer
 * @param {{ opens?: boolean }} [how] `opens`: with this, its owner opens it to the whole team
 * @returns {string} why not, for whoever chose it; '' when it can
 */
export function whyNotThere({ kind, userId, hands }, answerer, { opens = false } = {}) {
  if (kind === 'group' && answerer.kind === 'new' && !hands) return SAYS.newCanAct
  const isCopied = readOnlyWay(answerer) !== 'asked' && !(kind === 'group' ? hands : userId)
  if (kind === 'group') return isCopied || answerer.kind !== 'session' || (answerer.session && (opens || answerer.session.visibility === 'team')) ? '' : SAYS.notForTeam
  if (userId) return answerer.kind !== 'session' || answerer.session ? '' : SAYS.notShared
  return isCopied ? '' : SAYS.notForOutsiders(answerer)
}

/** Whether this server has to have the session for that: what is written into one goes through here, and what a copy answers does not. */
export const mustBeShared = (place, answerer) => answerer.kind === 'session' && !answerer.session && whyNotThere(place, answerer) !== '' && whyNotThere(place, { ...answerer, session: { visibility: 'team' } }) === ''

/**
 * Whether everybody in a group gets an answer without anybody being asked. Whoever connects a session of theirs there that
 * only answers has agreed to just that, unless they said that they want to be asked about each person first. It is so only
 * where a copy answers that can do nothing but read: one that can do something is for those alone whom its owner has let in.
 * @param {{ kind: string, hands: boolean, asksFirst: boolean }} place @param {import('./answerers.mjs').Answerer} answerer
 */
export const answersAll = ({ kind, hands, asksFirst }, answerer) => kind === 'group' && !hands && !asksFirst && readOnlyWay(answerer) !== 'asked'

/** Whether the owner is asked about somebody whom they have not let in; else such a one is told no. */
export const asksOwner = ({ kind, hands, strangers }, answerer) => kind === 'own' || strangers || (!hands && readOnlyWay(answerer) !== 'asked')

/** @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createRules({ store, records }) {
  return { mayLookAfter, mayChange, mayGiveHands, mayTie, maySee, maySeePlace, maySeeAnswerer, mayDecide, mayWrite, authorFor, requireLooksAfter, requireChanges, isIn }

  function isIn(userId) {
    const person = userId && store.findUser(userId)
    return Boolean(person) && !person.leftAt
  }

  /** The bot itself: whoever made it, and administrators. @param {{ id: string, isAdmin: boolean }} user */
  function mayLookAfter(user, bot) {
    return bot.madeBy === user.id || user.isAdmin
  }

  /**
   * How it answers in one place, and who does. In their own private chat, everybody. Elsewhere, whoever tied the session that
   * answers there, its owner, and those who look after the bot; and while nobody answers there, anyone.
   */
  function mayChange(user, place, bot) {
    if (place.kind === 'own' && place.userId) return place.userId === user.id
    return !place.sessionId || place.tiedBy === user.id || store.getSession(place.sessionId)?.ownerId === user.id || mayLookAfter(user, bot)
  }

  /** That whoever asks in a group may have the agent there do something: its owner alone says so, whose computer it is on. Anyone who may change the place can take it back. */
  function mayGiveHands(user, { sessionId, tiedBy }) {
    return Boolean(sessionId) && (store.getSession(sessionId)?.ownerId ?? tiedBy) === user.id
  }

  /**
   * Who may answer there. In a group, all of it is read by all who are in there: so only the owner can say that. In their own
   * chat somebody can have any session that they may write into anyway.
   */
  function mayTie(user, { session, ownerId }, place) {
    if (!session) return ownerId === user.id
    const role = store.roleOf(user.id, session)
    return role === 'owner' || (role === 'edit' && place.kind === 'own' && place.userId === user.id)
  }

  /** What somebody asked, and what was answered: whoever asked it, the owner of the session that it went to, and administrators; in a group, also whoever looks after the bot. */
  function maySee(user, ask, place, bot) {
    if (user.isAdmin || ask.userId === user.id || ask.ownerId === user.id || ask.toId === user.id) return true
    return place?.kind === 'group' && mayLookAfter(user, bot)
  }

  /** That somebody has a private chat with the bot, and with which session. Groups are for everyone in the team to see. */
  function maySeePlace(user, place, bot) {
    if (place.kind === 'group' || place.userId === user.id || mayLookAfter(user, bot)) return true
    return Boolean(place.sessionId) && (place.tiedBy === user.id || store.getSession(place.sessionId)?.ownerId === user.id)
  }

  /**
   * Which session that is, by its name, its project and its id: whoever may open it. That a bot is theirs lets nobody read
   * that of others, and one that is not shared is its owner's alone. The name of an Orca Bot that answers in a group is said there to everybody.
   * @param {import('./answerers.mjs').Answerer} answerer @param {boolean} isInGroup
   */
  function maySeeAnswerer(user, { kind, session, ownerId }, isInGroup) {
    return session ? store.roleOf(user.id, session) !== null : ownerId === user.id || (kind !== 'session' && isInGroup)
  }

  /** Whether somebody who is not let in gets an answer: it is the owner's computer and account, so nobody else says so, not even an administrator. */
  function mayDecide(user, ask) {
    return ask.ownerId === user.id
  }

  /**
   * Whose words get to somebody's agent without asking them. An Orca Bot is its owner's alone: nobody else can be known to
   * have been let in there, and it cannot be kept from doing something either. Where the agent may do something, only those
   * count whom its owner let in for that.
   * @param {{ botId: string, openId: string, user: { id: string } | null }} person @param {import('./answerers.mjs').Answerer} answerer @param {{ kind: string, hands: boolean, asksFirst: boolean }} place
   */
  function mayWrite({ botId, openId, user }, answerer, place) {
    const { key, session, ownerId } = answerer
    if (answersAll(place, answerer)) return true
    const member = user && isIn(user.id) ? user : null
    if (member && (session ? ['owner', 'edit'].includes(store.roleOf(member.id, session)) : ownerId === member.id)) return true
    return records.isLetIn(key, botId, openId, place.hands)
  }

  /**
   * As whom somebody's words get into a session, and with which name before them. A colleague's own is only for whoever may
   * write into it as one, so that nobody there takes the words of somebody else for theirs. Whoever else its owner has let
   * in counts as a guest of theirs: what waits there of a person who may not write there would be taken out.
   * @returns {{ id: string, name: string, guestOf?: string }} see `send` in messenger.mjs
   */
  function authorFor({ openId, user, name }, { session, ownerId }) {
    if (user && session && ['owner', 'edit'].includes(store.roleOf(user.id, session))) return user
    return { id: `feishu ${openId}`, name: `${quotable(name)}（飞书）`, guestOf: ownerId }
  }

  function requireLooksAfter(user, bot) {
    if (!mayLookAfter(user, bot)) throw new Refusal(403, 'forbidden', '只有建它的人和管理员能改')
  }

  function requireChanges(user, place, bot) {
    if (mayChange(user, place, bot)) return
    const by = store.findUser(place.tiedBy)?.name ?? '别人'
    throw new Refusal(403, 'forbidden', `${by} 接的，只有他和管理员能改`)
  }
}
