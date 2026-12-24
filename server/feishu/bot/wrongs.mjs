/**
 * An answer was wrong. Whoever says so writes what is so instead, and that goes to the one who knows better: the owner of the
 * session that answered, or whoever works on the ticket. Under the answer it says so from then on, for all who read it. The
 * one who knows better can answer in their own name, and that is said where it was asked.
 */
import { Refusal, readable } from '../../http.mjs'
import { note, wrongCard } from './cards.mjs'
import { SAYS, short } from './words.mjs'

const MOST_WORDS = 500
const keyOf = ({ id }) => `feishu wrong ${id}`

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, people: ReturnType<typeof import('./people.mjs').createPeople>,
 *   outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, quote?: string, isNews?: boolean }) => void, done: (key: string) => void } }} server
 */
export function createWrongs({ records, answers, people, outbox, notes }) {
  return { report, answerBack, done }

  /** @param {object} ask @param {string} who says it @param {string} said what is so instead @returns {object | null} the question as it is now; null when it cannot be said of this one */
  function report(ask, who, said) {
    const words = readable(said).slice(0, MOST_WORDS)
    if (!ask?.answer || !ask.toId || !words) return null
    const known = records.changeAsk(ask.id, { wrong: words, wrongBy: who, wrongDone: false })
    const place = records.place(ask.placeId)
    const where = place?.kind === 'group' ? `在 ${place.name} ` : ''
    notes.leave(ask.toId, { key: keyOf(ask), kind: 'bot.wrong', text: `${who} 说机器人${where}答错了${ask.ticketNo ? `，${ask.ticketNo}` : ''}`, quote: words })
    if (ask.replyId) void outbox.quietly(() => outbox.change(ask.botId, ask.chatId, ask.replyId, answers.cardOf(known)))
    const openId = people.linkedOpenId(ask.botId, ask.toId)
    if (openId) void outbox.quietly(() => outbox.say({ botId: ask.botId, openId }, wrongCard({ who, where, said: words, question: short(ask.words, 80), answer: short(ask.answer, 80), askId: ask.id })))
    return known
  }

  /** Says something where it was asked, in the name of whoever knows better. @param {{ id: string, name: string }} user */
  async function answerBack(user, ask, said) {
    const words = readable(said).slice(0, MOST_WORDS)
    requireTheirs(user, ask)
    if (!words) throw new Refusal(400, 'bad_input', '还没有写字')
    const place = records.place(ask.placeId)
    if (!place) throw new Refusal(409, 'gone', '机器人已经不在那里了，发不过去')
    const to = { botId: ask.botId, chatId: ask.chatId, under: ask.messageId, inThread: Boolean(ask.threadId ?? ask.threadMade), placeId: place.id }
    const text = SAYS.himself(user.name, words)
    await outbox.say(to, note(text), { askId: ask.id, sessionId: ask.sessionId, text }).catch(({ message }) => {
      throw new Refusal(502, 'not_sent', `没有发出去：${message}`)
    })
    settled(ask)
  }

  function done(user, ask) {
    requireTheirs(user, ask)
    settled(ask)
  }

  function settled(ask) {
    records.changeAsk(ask.id, { wrongDone: true })
    notes.done(keyOf(ask))
  }

  function requireTheirs(user, ask) {
    if (!ask?.wrong || ask.toId !== user.id) throw new Refusal(403, 'forbidden', '这不是等你处理的')
  }
}
