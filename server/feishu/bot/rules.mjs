/**
 * Who may do what with the bots: decided here and nowhere else. That is two things. What a member of the team may change in
 * their panel; and whose words from Feishu get into a session. A person in Feishu counts as a member only once they have
 * sent a code from their own panel to the bot themselves (`people.mjs`), never because of a name.
 */
import { isClaude, sourceOf } from '../../../host/agents.mjs'
import { Refusal } from '../../http.mjs'

/**
 * How it is kept that somebody's agent only answers. `tools`: it is given nothing but tools that read. `sandbox`: its system
 * lets it write nothing. `asked`: there is no such way for this agent, and it is only asked not to do anything, which
 * it may not keep to: so it is with every Orca Bot. What each comes to, `host/feishu/read-only.mjs` does.
 * @param {{ session: { sourceId: string } | null }} answerer
 * @returns {'tools' | 'sandbox' | 'asked'}
 */
export function readOnlyWay({ session }) {
  if (!session) return 'asked'
  const { agent } = sourceOf(session.sourceId)
  return isClaude(agent) ? 'tools' : agent.kind === 'codex' ? 'sandbox' : 'asked'
}

/** @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createRules({ store, records }) {
  return { mayLookAfter, mayChange, mayTie, maySee, maySeePlace, mayDecide, mayWrite, signedIn, requireLooksAfter, requireChanges, isIn }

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

  /** Whether somebody who is not let in gets an answer: it is the owner's computer and account, so nobody else says so, not even an administrator. */
  function mayDecide(user, ask) {
    return ask.ownerId === user.id
  }

  /**
   * Whose words get to somebody's agent without asking them. An Orca Bot is its owner's alone: nobody else can be known to
   * have been let in there, and it cannot be kept from doing something either.
   * @param {{ botId: string, openId: string, user: { id: string } | null }} person @param {import('./answerers.mjs').Answerer} answerer
   */
  function mayWrite({ botId, openId, user }, { key, session, ownerId }) {
    const member = user && isIn(user.id) ? user : null
    if (member && (session ? ['owner', 'edit'].includes(store.roleOf(member.id, session)) : ownerId === member.id)) return true
    return records.isLetIn(key, botId, openId)
  }

  /**
   * The name that stands before their words in a session. A colleague's own is only for whoever may write into it as one,
   * so that nobody there takes the words of somebody else for theirs.
   */
  function signedIn({ user, name }, { session }) {
    return user && session && ['owner', 'edit'].includes(store.roleOf(user.id, session)) ? user.name : `${name}（飞书）`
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
