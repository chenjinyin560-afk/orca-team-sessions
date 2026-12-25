/**
 * Whether a question may still be answered where it was asked, by whoever it went to. A lot can change between a question and
 * its answer: somebody else answers there by now, the session is not shared any more, the bot was stopped, people of other
 * companies came into the group, or whoever asked in private has signed out. That is decided here and nowhere else, and
 * asked each time that something moves: when a question leaves the line, when a computer takes it, and right before each
 * word of what goes on with it, or of the answer, goes out to Feishu, however often that is tried.
 */
import { NotAnyMore } from './outbox.mjs'
import { whyNotThere } from './rules.mjs'
import { SAYS } from './words.mjs'

/** What still waits for somebody, for its turn, or for an answer. Those whose answer is there already are looked at as that is sent. */
const WAITING = ['no', 'held', 'later', 'line', 'sending', 'going']

/**
 * @typedef {'' | 'stopped' | 'gone' | 'external' | 'unclear' | 'signedOut' | 'changed'} WhyNot empty: it may. `gone`: the bot is not there any more.
 *   `unclear`: Feishu does not say who is in the group, so that nothing goes there until it does. `signedOut`: whoever asked in their own chat is not known as that member any more, or was since they asked. `changed`: somebody else
 *   answers there now, or that session is not for those who read it there any more
 */

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   places: ReturnType<typeof import('./places.mjs').createPlaces> }} server
 */
export function createStanding({ store, records, answerers, places }) {
  return { whyNot, check, still }

  /** As far as this server knows at this moment. @param {object} ask @returns {WhyNot} */
  function whyNot(ask) {
    const { botId, placeId, threadId, sessionId, sessionTitle, ownerId, tieId, openTo, isAllowed } = ask
    const [bot, place] = [records.bot(botId), records.placeIn(placeId, threadId)]
    if (!bot || !place) return 'gone'
    if (!bot.isOn) return 'stopped'
    if (place.kind === 'group' && place.isExternal !== false) return place.isExternal ? 'external' : 'unclear'
    if (place.kind === 'own' && !isStillThem(ask)) return 'signedOut'
    if (sessionId === null) return '' // nobody is to answer it yet, or a ticket does
    const answerer = answerers.find(sessionId, { title: sessionTitle, ownerId })
    if (!answerer) return 'changed'
    const { session } = answerer
    if (session?.visibility === 'private' && openTo !== 'private') return 'changed'
    // In their own chat a member changes who answers the next question, and not who answers this one. What the owner has allowed for this one holds as well.
    if (place.kind === 'own' && place.userId) return isAllowed || mayRead(place.userId, answerer) ? '' : 'changed'
    if (place.kind === 'group' && whyNotThere(place, answerer)) return 'changed' // also one that was chosen for this question alone
    return tieId === null || place.tieId === tieId ? '' : 'changed' // null: its owner has chosen this one for this question alone
  }

  /** Whoever asked a private question as a member: the answer is only for them, and for this chat only as long as it is theirs. */
  function isStillThem({ botId, openId, userId, linkNo }) {
    if (userId === null) return true
    const known = records.person(botId, openId)
    return known?.userId === userId && known.linkNo === linkNo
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

  /**
   * For whatever goes out to Feishu with something of the answer in it: asked at the last moment (`still` in outbox.mjs).
   * @param {{ as?: string, evenIfChanged?: boolean }} how `as`: what the question has to be at still; `evenIfChanged`: also when somebody else answers there now
   * @returns {() => Promise<void>} throws `NotAnyMore`
   */
  function still(ask, { as, evenIfChanged = false }) {
    return async () => {
      const why = await check(ask)
      if (why && !(why === 'changed' && evenIfChanged)) throw new NotAnyMore(why)
      if (as && records.ask(ask.id)?.how !== as) throw new NotAnyMore('changed')
    }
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
  unclear: { why: '问不到群里有没有公司外面的人', says: SAYS.unclear }, signedOut: { why: '他退出了飞书，或者换了号', says: SAYS.endSignedOut }, changed: { why: '这里已经不由它来答', says: SAYS.endChanged }
}
