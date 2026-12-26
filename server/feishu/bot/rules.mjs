/**
 * Who may do what with the bots: decided here and nowhere else. A bot is its maker's alone, also for administrators: nobody
 * else reads who answers for it, where, or what it was asked, and of all that administrators only learn that there is one, whose it is, and
 * whether it works (`overview.mjs`); whoever speaks with it in Feishu is answered all the
 * same. That is two things. What a member of the team may change in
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

/** Whether whoever asks there gets an answer: of an agent that nothing keeps to answering only where all of the group may have it do something. */
export const answersEverybody = (answerer, { canAct, actAll }) => readOnlyWay(answerer) !== 'asked' || Boolean(canAct && actAll)

/**
 * Whether this one can answer there at all, whoever wants it. A new session can never be kept to answering.
 *
 * Whoever connects a session of theirs wants the people there to read what it answers, and nobody else can connect it. So it
 * does not matter with whom the session is shared, or whether it is at all, also where they may have it do something.
 * @param {{ kind: string, canAct?: boolean | null }} place @param {import('./answerers.mjs').Answerer} answerer
 * @returns {string} why not, for whoever chose it; '' when it can
 */
export const whyNotThere = ({ kind, canAct }, answerer) => (kind === 'group' && answerer.kind === 'new' && !canAct ? SAYS.newCanAct : '')

/** Whether people of other companies are in this group, and its owner has not said that it answers there all the same. Where Feishu does not say who is in it, it answers: their panel says that nobody knows. */
export const waitsForOk = ({ kind, isExternal, outsideOk }) => kind === 'group' && isExternal === true && !outsideOk

export const notThere = () => new Refusal(404, 'not_found', '没有找到，可能刚刚删掉了')

/** @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createRules({ store, records }) {
  return { mayLookAfter, mayGiveHands, mayTie, maySee, maySeeAnswerer, mayChoose, howFor, authorFor, requireLooksAfter, isIn }

  function isIn(userId) {
    const person = userId && store.findUser(userId)
    return Boolean(person) && !person.leftAt
  }

  /** The bot itself, and each place that it is in, whether somebody answers there or not. @param {{ id: string }} user */
  function mayLookAfter(user, bot) {
    return bot.madeBy === user.id
  }

  /** Whether “换会话” and “新会话” mean that, and are no question: in a private chat, for whoever made the bot; in a group, for whoever's session answers there. */
  function mayChoose({ user }, bot, { kind }, answerer) {
    return user !== null && user.id === (kind === 'own' ? bot.madeBy : answerer?.ownerId)
  }

  /** That whoever asks in a group may have the agent there do something: its owner alone says so, whose computer it is on. Anyone who may change the place can take it back. */
  function mayGiveHands(user, { sessionId, tiedBy }) {
    return Boolean(sessionId) && (store.getSession(sessionId)?.ownerId ?? tiedBy) === user.id
  }

  /** Who may answer for a bot, or in one place of it: everybody who is there reads it, on the account of its owner. So it is they who say so, and of a bot of theirs. @param {import('./answerers.mjs').Answerer} answerer */
  function mayTie(user, { ownerId }, bot) {
    return ownerId === user.id && bot.madeBy === user.id
  }

  /** What somebody asked, and what was answered, of a bot of this person's: what was asked in a group, and in private, what they asked themselves, what went to a session of theirs, or to nobody, as there was none. */
  function maySee(user, ask, place, bot) {
    if (ask.userId === user.id || ask.ownerId === user.id) return true
    return (place?.kind === 'group' || ask.ownerId === null) && mayLookAfter(user, bot)
  }

  /**
   * Which session that is, by its name, its project and its id: whoever may open it. That a bot is theirs lets nobody read
   * that of others, and one that is not shared is its owner's alone. The name of an Orca Bot that answers in a group is said there to everybody.
   * @param {import('./answerers.mjs').Answerer} answerer @param {boolean} isInGroup
   */
  function maySeeAnswerer(user, { kind, session, ownerId }, isInGroup) {
    return session ? store.roleOf(user.id, session) !== null : ownerId === user.id || (kind !== 'session' && isInGroup)
  }

  /**
   * What becomes of somebody's words. Whoever gets as far as a bot is answered, and nobody is asked first: whoever connected it has agreed to that.
   *
   * `into`: they go into the session itself, which may do something for it. So it is for its owner, in their private chat and
   * where they have said that the group may have it do something; and for whomever they have named there, or in private said it
   * of. That somebody is named in a group is nothing for their private chat, nor the other way round. `copy`: a copy answers
   * that can do nothing else, for everybody else. `no`: nothing keeps this agent from doing more than answering, so it is only
   * there for its owner and those whom they have named; whoever else asks is told so.
   * @param {{ botId: string, openId: string, user: { id: string } | null }} person @param {import('./answerers.mjs').Answerer} answerer
   * @param {import('./records.mjs').Place} place @returns {'into' | 'copy' | 'no'}
   */
  function howFor({ botId, openId, user }, answerer, place) {
    const canOnlyLook = readOnlyWay(answerer) !== 'asked'
    if (user?.id === answerer.ownerId && isIn(user.id)) return place.kind === 'own' || place.canAct || !canOnlyLook ? 'into' : 'copy'
    // Somebody of another company cannot be named, and is none of those in the group who can all have it do something.
    const isNamed = place.canAct && place.actBy === answerer.ownerId && !records.person(botId, openId)?.isOutside && (place.kind === 'own' || place.actAll || records.isActor(place.id, openId))
    return isNamed ? 'into' : canOnlyLook ? 'copy' : 'no'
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

  /** Whoever asks by its number hears the same as of one that is not there. */
  function requireLooksAfter(user, bot) {
    if (!mayLookAfter(user, bot)) throw notThere()
  }
}
