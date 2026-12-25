/**
 * Questions that did not get to whoever answers them. Nothing is brought later by itself: only if whoever asked, or the
 * session's owner, pressed for it, it goes there once the computer is on, and not after two hours any more.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { WAY } from '../../on-the-way.mjs'
import { unwaited } from '../../unasked.mjs'
import { isNew } from './answerers.mjs'
import { button } from './cards.mjs'
import { whyNotThere } from './rules.mjs'
import { LET_GO } from './standing.mjs'
import { SAYS } from './words.mjs'

/** For so long a question waits for a computer, or behind others. */
export const WAIT_LASTS = 2 * 3_600_000

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, standing: ReturnType<typeof import('./standing.mjs').createStanding>, rules: ReturnType<typeof import('./rules.mjs').createRules>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, people: ReturnType<typeof import('./people.mjs').createPeople>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>,
 *   isReachable: (answerer: object) => boolean, bring: Function, log: (line: string) => void }} server `isReachable`, `bring`: of bringing.mjs
 */
export function createAgain({ records, standing, rules, answerers, people, answers, isReachable, bring, log }) {
  /** What is to be said about questions of before the server was started, once their bot is connected. */
  const unsaid = []
  return { bringLater, bringAgain, lookForLater, isTooOld, afterRestart, sayUnsaid }

  /** Somebody pressed that it is to go there once the computer is on. */
  function bringLater(ask) {
    if (!['off', 'stale'].includes(ask.how)) throw new Refusal(409, 'settled', '这一句已经处理过了')
    requireStanding(ask)
    records.changeAsk(ask.id, { how: 'later', until: now() + WAIT_LASTS })
  }

  function requireStanding(ask) {
    const why = standing.whyNot(ask)
    if (why) throw new Refusal(409, 'let_go', LET_GO[why].says || '机器人已经不在那里了')
  }

  /** Somebody pressed that it is to go there now, or to another one. @param {import('./answerers.mjs').Answerer | null} [other] whom its owner chose instead */
  async function bringAgain(ask, other = null) {
    if (!['off', 'stale', 'later', 'failed', 'held'].includes(ask.how)) throw new Refusal(409, 'settled', '这一句已经处理过了')
    if (!other) requireStanding(ask)
    const place = records.placeIn(ask.placeId, ask.threadId)
    const answerer = other ?? answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId })
    if (!place || !answerer) throw new Refusal(409, 'gone', '原来答它的会话不在了，换一个')
    const unfit = whyNotThere(place, answerer)
    if (unfit) throw new Refusal(409, 'only_answers', unfit)
    records.changeAsk(ask.id, { how: 'sending', replyId: null, cardId: null }) // nobody else brings it from here on
    const person = await people.whoIs(ask.botId, ask.openId, ask.chatId)
    if (!other && !ask.isAllowed && !rules.mayWrite(person, answerer, place)) {
      records.changeAsk(ask.id, { how: 'failed', why: '他不能往这个会话里发话了' })
      throw new Refusal(403, 'forbidden', '他不能往这个会话里发话了')
    }
    await bring(ask, place, answerer, person, { isAllowed: Boolean(other) || Boolean(ask.isAllowed) })
  }

  /** From time to time. */
  function lookForLater() {
    for (const ask of records.asksThat('later')) {
      const answerer = answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId })
      if (ask.until < now()) isTooOld(ask)
      else if (answerer && !standing.whyNot(ask) && isReachable(answerer)) {
        void answers.sayTo(ask, SAYS.brought)
        void unwaited(log, () => bringAgain(ask).catch(({ message }) => records.changeAsk(ask.id, { how: 'failed', why: message })))
      }
    }
  }

  /** What has waited for so long is not brought any more unless somebody still wants it. */
  function isTooOld(ask) {
    const hours = Math.floor((now() - ask.at) / 3_600_000)
    records.changeAsk(ask.id, { how: 'stale', why: `放了 ${hours} 个多小时，没有自己送进去` })
    if (records.place(ask.placeId)?.kind === 'own') void answers.sayTo(ask, SAYS.tooOld(hours), button('现在送', { do: 'now', ask: ask.id }, 'primary'), button('不用了', { do: 'drop', ask: ask.id }))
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
      unsaid.push({ ask, words: isMaybeThere ? SAYS.unsure : SAYS.restarted })
    }
  }

  function sayUnsaid(botId) {
    for (const one of unsaid.filter(({ ask }) => ask.botId === botId)) {
      unsaid.splice(unsaid.indexOf(one), 1)
      void answers.giveUp(one.ask, one.words)
    }
  }
}
