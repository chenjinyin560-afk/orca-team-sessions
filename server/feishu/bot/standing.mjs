/**
 * Whether a question may still be answered where it was asked, by whoever it went to. A lot can change between a question and
 * its answer: somebody else answers there by now, the session is not shared any more, the bot was stopped, people of other
 * companies came into the group. That is decided here and nowhere else, and asked each time that something moves: when a
 * question leaves the line, when a computer takes it, before each word of what goes on with it stands in Feishu, before the
 * answer does, and when that is tried again.
 */
import { SAYS } from './words.mjs'

/** What still waits for somebody, for its turn, or for an answer. Those whose answer is there already are looked at as that is sent. */
const WAITING = ['no', 'held', 'later', 'line', 'sending', 'going']

/**
 * @typedef {'' | 'stopped' | 'gone' | 'external' | 'unclear' | 'changed'} WhyNot empty: it may. `gone`: the bot is not there any more.
 *   `unclear`: Feishu does not say who is in the group, so that nothing goes there until it does. `changed`: somebody else
 *   answers there now, or that session is not for those who read it there any more
 */

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   places: ReturnType<typeof import('./places.mjs').createPlaces> }} server
 */
export function createStanding({ store, records, answerers, places }) {
  return { whyNot, check }

  /** As far as this server knows at this moment. @param {object} ask @returns {WhyNot} */
  function whyNot({ botId, placeId, threadId, sessionId, sessionTitle, ownerId, tieId, openTo, isAllowed }) {
    const [bot, place] = [records.bot(botId), records.placeIn(placeId, threadId)]
    if (!bot || !place) return 'gone'
    if (!bot.isOn) return 'stopped'
    if (place.kind === 'group' && place.isExternal !== false) return place.isExternal ? 'external' : 'unclear'
    if (sessionId === null) return '' // nobody is to answer it yet, or a ticket does
    const answerer = answerers.find(sessionId, { title: sessionTitle, ownerId })
    if (!answerer) return 'changed'
    const { session } = answerer
    if (session?.visibility === 'private' && openTo !== 'private') return 'changed'
    // In their own chat a member changes who answers the next question, and not who answers this one. What the owner has allowed for this one holds as well.
    if (place.kind === 'own' && place.userId) return isAllowed || mayRead(place.userId, answerer) ? '' : 'changed'
    if (tieId === null) return '' // its owner has chosen this session for this question alone
    if (place.tieId !== tieId) return 'changed'
    return place.kind === 'group' && session && session.visibility !== 'team' ? 'changed' : ''
  }

  function mayRead(userId, { session, ownerId }) {
    return session ? ['owner', 'edit'].includes(store.roleOf(userId, session)) : ownerId === userId
  }

  /** The same, with Feishu asked who is in the group, where that was some time ago. @returns {Promise<WhyNot>} */
  async function check(ask) {
    const place = records.place(ask.placeId)
    if (place?.kind === 'group') await places.lookAgain(place)
    return whyNot(records.ask(ask.id) ?? ask)
  }
}

/**
 * Ends what waits and may not be answered any more: once, and for all that is so for in one place, with one sentence there.
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, standing: ReturnType<typeof createStanding>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, onEnded: (ask: object) => void }} server
 */
export function createSweep({ records, standing, answers, onEnded }) {
  /** From time to time. */
  return function sweep() {
    const ended = records.asksThat(...WAITING).map((ask) => ({ ask, why: standing.whyNot(ask) })).filter(({ why }) => why !== '' && why !== 'unclear')
    for (const same of Map.groupBy(ended, ({ ask, why }) => `${ask.placeId} ${why}`).values()) {
      const asks = same.map(({ ask }) => ask)
      const { why } = same[0]
      for (const ask of asks) onEnded(ask)
      // A card that says that it is worked on says so in every place where it stands; the others hear it together.
      const [shown, others] = [asks.filter(({ replyId }) => replyId), asks.filter(({ replyId }) => !replyId)]
      for (const ask of shown) answers.letGo(ask, why)
      if (others.length > 0) answers.letGo(others[0], why, others.slice(1))
    }
  }
}

/** Why it is not answered, for the panel, and for whoever asked: with nothing of the session in it. */
export const LET_GO = {
  stopped: { why: '机器人停了', says: SAYS.endStopped }, gone: { why: '机器人不在那里了', says: '' }, external: { why: '群里有公司外面的人', says: SAYS.external },
  unclear: { why: '问不到群里有没有公司外面的人', says: SAYS.unclear }, changed: { why: '这里已经不由它来答', says: SAYS.endChanged }
}
