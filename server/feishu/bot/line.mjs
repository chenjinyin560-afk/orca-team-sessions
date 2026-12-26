/**
 * Questions that wait behind others. A session has one question from Feishu at a time: of two, the agent would say one
 * thing, and whoever asked in a group would read what somebody else asked in private. The next one is kept here until it is
 * its turn, where whoever asked can still take it to a session of their own. Where a new session is to answer, the first
 * question begins it, and the others wait for that: they go into the same one.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { unwaited } from '../../unasked.mjs'
import { isNew, NEW } from './answerers.mjs'
import { button, sendAgain } from './cards.mjs'
import { SAYS } from './words.mjs'

/** For so long a question waits behind others. */
export const WAIT_LASTS = 2 * 3_600_000
/**
 * One in a session keeps the others waiting for so long at most. Its answer can still come after that; but where its owner does not decide
 * something, or their computer went away in the middle, nothing comes for hours. The next one goes on its way then, and whoever asked hears why it does not get in.
 */
const HOLDS = 30 * 60_000
/** From so many before them on, somebody is asked whether they want one of their own. */
const MANY = 2
/** Those that go one after the other: all that are for one session, or for the one that is begun in this place. */
const laneOf = ({ sessionId, placeId }) => (isNew(sessionId) ? `${sessionId} ${placeId}` : sessionId)

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, isReachable: (answerer: object) => boolean, bring: Function, log: (line: string) => void }} server
 *   `bring`: of bringing.mjs
 */
export function createLine({ records, answerers, people, answers, isReachable, bring, log }) {
  return { aheadOf, stand, look, goOn, bringApart }

  /** @param {{ id: string, sessionId: string, placeId: string }} ask with the session that it is to go into @returns {number} how many are before it; 0 when it can go at once */
  function aheadOf(ask) {
    return atIt(laneOf(ask), ask.id) + records.asksThat('line').filter((one) => one.id !== ask.id && laneOf(one) === laneOf(ask)).length
  }

  /** How many questions from Feishu are in a session now and have no answer yet. */
  function atIt(lane, exceptId = '') {
    return records.asksThat('sending', 'going').filter((one) => one.id !== exceptId && one.way === 'session' && laneOf(one) === lane && now() - one.at < HOLDS).length
  }

  /** @param {boolean} mayGoApart whether a session of their own may answer it there: only in their own chat, as what is said in it is for nobody else yet */
  function stand(ask, count, mayGoApart) {
    // That it was heard, the sign on their message says. Only where there is something to choose is it worth a message.
    if (mayGoApart && count >= MANY) void answers.sayTo(ask, SAYS.inLine(ask.toName, count), button('另开一个会话马上问', { do: 'apart', ask: ask.id }))
  }

  /** From time to time: the oldest in line of each session, once there is room for it. Whether it may still go there, `bring` asks. */
  function look() {
    for (const [lane, asks] of Map.groupBy(records.asksThat('line'), laneOf)) {
      const first = asks.reduce((one, other) => (other.at < one.at ? other : one))
      if (first.until < now()) waitedTooLong(first)
      else if (atIt(lane) === 0) goOn(first)
    }
  }

  function waitedTooLong(ask) {
    const why = '前面的一直没有答完，排了两个小时'
    records.changeAsk(ask.id, { how: 'failed', why })
    void answers.giveUp(ask, SAYS.notBrought(why), sendAgain(ask))
  }

  /** It goes on its way, by what holds there now. */
  function goOn(ask) {
    void unwaited(log, () => itsTurn(records.changeAsk(ask.id, { how: 'sending' })).catch(({ message }) => {
      records.changeAsk(ask.id, { how: 'failed', why: message })
      void answers.giveUp(ask, SAYS.notBrought(message))
    }))
  }

  async function itsTurn(ask) {
    const [place, answerer] = [records.placeIn(ask.placeId, ask.threadId), answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId })]
    if (!place || !answerer) throw new Error('原来答它的会话不在了')
    // It keeps the tie by which it was asked: that of now can be another one, with the same session.
    await bring(ask, { ...place, sessionId: ask.sessionId, tieId: ask.tieId }, answerer, await people.whoIs(ask.botId, ask.openId, ask.chatId), { isAllowed: ask.isAllowed, isItsTurn: true })
  }

  /** Somebody does not want to wait: a new session on their own computer answers this one question. @param {{ id: string }} member who asked */
  async function bringApart(ask, member) {
    if (ask.how !== 'line') throw new Refusal(409, 'settled', '已经轮到这一句了，不用另开')
    const [place, answerer] = [records.placeIn(ask.placeId, ask.threadId), answerers.find(NEW, { ownerId: member.id })]
    if (!place || !answerer) throw new Refusal(409, 'gone', '机器人已经不在那里了')
    if (place.kind === 'group') throw new Refusal(409, 'not_there', '群里不能另开，它还在排着')
    if (!isReachable(answerer)) throw new Refusal(409, 'offline', '你的 Orca 没有开着，开不了新会话。它还在排着')
    records.changeAsk(ask.id, { how: 'sending' })
    await bring(ask, place, answerer, await people.whoIs(ask.botId, ask.openId, ask.chatId), { isAllowed: true, isApart: true })
  }
}
