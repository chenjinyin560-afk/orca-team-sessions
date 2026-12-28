/**
 * Questions that did not get to whoever answers them. Nothing is brought later by itself: whoever asked, or the session's
 * owner, sends it once more.
 */
import { Refusal } from '../../http.mjs'
import { WAY } from '../../on-the-way.mjs'
import { isNew } from './answerers.mjs'
import { sendAgain } from './cards.mjs'
import { whyNotThere } from './rules.mjs'
import { LET_GO } from './standing.mjs'
import { SAYS } from './words.mjs'

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, standing: ReturnType<typeof import('./standing.mjs').createStanding>, rules: ReturnType<typeof import('./rules.mjs').createRules>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>,
 *   bring: Function }} server `bring`: of bringing.mjs
 */
export function createAgain({ records, standing, rules, answerers, people, answers, bring }) {
  /** What is to be said about questions of before the server was started, once their bot is connected. */
  const unsaid = []
  return { bringAgain, afterRestart, sayUnsaid }

  function requireStanding(ask) {
    const why = standing.whyNot(ask)
    if (why) throw new Refusal(409, 'let_go', LET_GO[why].says || '机器人已经不在那里了')
  }

  /** Somebody pressed that it is to go there now, or to another one. @param {import('./answerers.mjs').Answerer | null} [other] whom its owner chose instead @param {string | null} [replyId] the message whose place the answer takes */
  async function bringAgain(ask, other = null, replyId = null) {
    const wasNobodys = ask.how === 'left' && ask.ownerId === null // it was asked where nobody answered then
    if (!wasNobodys && !['off', 'failed', 'held', 'unsure'].includes(ask.how)) throw new Refusal(409, 'settled', '这一句已经处理过了')
    if (!other) requireStanding(ask)
    const place = records.placeIn(ask.placeId, ask.threadId)
    const answerer = other ?? answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId })
    if (!place || !answerer) throw new Refusal(409, 'gone', '原来答它的会话不在了，换一个')
    const unfit = whyNotThere(place, answerer)
    if (unfit) throw new Refusal(409, 'only_answers', unfit)
    records.changeAsk(ask.id, { how: 'sending', replyId, cardId: null }) // nobody else brings it from here on
    const person = await people.whoIs(ask.botId, ask.openId, ask.chatId)
    if (!other && !ask.isAllowed && rules.howFor(person, answerer, place) === 'no') {
      records.changeAsk(ask.id, { how: 'failed', why: '他不能往这个会话里发话了' })
      throw new Refusal(403, 'forbidden', '他不能往这个会话里发话了')
    }
    await bring(ask, place, answerer, person, { isAllowed: Boolean(other) || Boolean(ask.isAllowed) })
  }

  /**
   * The server was started anew: of what was on its way then nobody heard how it went, and a copy or a Bot cannot be waited
   * for any more. What waited on this server itself, as the owner had stopped their agent, is gone, unless it went on before.
   */
  function afterRestart() {
    for (const ask of records.asksThat('sending', 'going')) {
      if (ask.way === 'session' && ask.how === 'going' && !ask.queuedAs?.startsWith(WAY)) continue // its answer is still found in the session
      const isMaybeThere = ask.way === 'session' && ask.afterSeq !== null && !isNew(ask.sessionId)
      records.changeAsk(ask.id, isMaybeThere ? { how: 'unsure', why: '不确定送到没有', queuedAs: null } : { how: 'failed', why: '团队服务器重启了，没有答完' })
      unsaid.push({ ask, words: isMaybeThere ? SAYS.unsure : SAYS.restarted, buttons: isMaybeThere ? [sendAgain(ask, SAYS.onceMore)] : [] })
    }
  }

  function sayUnsaid(botId) {
    for (const one of unsaid.filter(({ ask }) => ask.botId === botId)) {
      unsaid.splice(unsaid.indexOf(one), 1)
      void answers.giveUp(one.ask, one.words, ...one.buttons)
    }
  }
}
