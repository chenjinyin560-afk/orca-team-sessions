/**
 * Questions that wait behind others. Only a few from Feishu are in a session at once; the next one is kept here until it is
 * its turn, where whoever asked can still take it to a session of their own.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { NEW } from './answerers.mjs'
import { button } from './cards.mjs'
import { SAYS } from './words.mjs'

const MOST_AT_ONCE = 2

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>,
 *   people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, isReachable: (answerer: object) => boolean, bring: Function, isTooOld: (ask: object) => void }} server
 *   `bring`, `isTooOld`: of bringing.mjs
 */
export function createLine({ records, rules, answerers, people, answers, isReachable, bring, isTooOld }) {
  /** Those in line that the owner has said yes to for this once. */
  const allowedOnce = new Set()
  return { aheadOf, stand, look, bringApart }

  /** @returns {number} how many are before a question that is to go into this session; 0 when it can go at once */
  function aheadOf(key, askId) {
    const [there, waiting] = [inSession(key, askId), records.asksThat('line').filter(({ id, sessionId }) => id !== askId && sessionId === key).length]
    return there >= MOST_AT_ONCE || waiting > 0 ? there + waiting : 0
  }

  /** How many questions from Feishu are in a session now and have no answer yet. */
  function inSession(key, exceptId = '') {
    return records.asksThat('sending', 'going').filter(({ id, sessionId, way }) => id !== exceptId && sessionId === key && way === 'session').length
  }

  /** Whoever is in the team can have a session of their own answer at once instead. */
  function stand(ask, owner, count, person, isAllowed) {
    if (isAllowed) allowedOnce.add(ask.id)
    void answers.sayTo(ask, SAYS.inLine(owner, count), ...(person.user ? [button('另开一个会话马上问', { do: 'apart', ask: ask.id })] : []))
  }

  /** From time to time: the oldest in line of each session, once there is room for it. */
  function look() {
    for (const [key, asks] of Map.groupBy(records.asksThat('line'), ({ sessionId }) => sessionId)) {
      const first = asks.reduce((one, other) => (other.at < one.at ? other : one))
      if (first.until < now()) isTooOld(first)
      else if (inSession(key) < MOST_AT_ONCE) void itsTurn(records.changeAsk(first.id, { how: 'sending' })).catch(({ message }) => {
        records.changeAsk(first.id, { how: 'failed', why: message })
        void answers.giveUp(first, SAYS.notBrought(message))
      })
    }
  }

  async function itsTurn(ask) {
    const [place, answerer, isAllowed] = [records.place(ask.placeId), answerers.find(ask.sessionId), allowedOnce.delete(ask.id)]
    if (!place || !answerer) throw new Error('原来答它的会话不在了')
    const person = await people.whoIs(ask.botId, ask.openId, ask.chatId)
    if (!isAllowed && !rules.mayWrite(person, answerer)) throw new Error('他不能往这个会话里发话了')
    await bring(ask, place, answerer, person, { isAllowed, isItsTurn: true })
  }

  /** Somebody does not want to wait: a new session on their own computer answers this one question. @param {{ id: string }} member who asked */
  async function bringApart(ask, member) {
    if (ask.how !== 'line') throw new Refusal(409, 'settled', '已经轮到这一句了，不用另开')
    const [place, answerer] = [records.place(ask.placeId), answerers.find(NEW, { ownerId: member.id })]
    if (!place || !answerer) throw new Refusal(409, 'gone', '机器人已经不在那里了')
    if (!isReachable(answerer)) throw new Refusal(409, 'offline', '你的 Orca 没有开着，开不了新会话。它还在排着')
    allowedOnce.delete(ask.id)
    records.changeAsk(ask.id, { how: 'sending' })
    await bring(ask, place, answerer, await people.whoIs(ask.botId, ask.openId, ask.chatId), { isAllowed: true, isApart: true })
  }
}
