/**
 * An answer was wrong. Whoever says so writes what is so instead, and that goes to the one who knows better: the owner of the
 * session that answered, or whoever works on the ticket. Under the answer it says so from then on, for all who read it. The
 * one who knows better can answer in their own name, and that is said where it was asked: once, however often they press.
 */
import { Refusal, readable } from '../../http.mjs'
import { note, wrongCard } from './cards.mjs'
import { NotAnyMore } from './outbox.mjs'
import { LET_GO } from './standing.mjs'
import { SAYS, short } from './words.mjs'

const MOST_WORDS = 500
const keyOf = ({ id }) => `feishu wrong ${id}`

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, answers: ReturnType<typeof import('./answers.mjs').createAnswers>, people: ReturnType<typeof import('./people.mjs').createPeople>,
 *   outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, standing: ReturnType<typeof import('./standing.mjs').createStanding>, log: (line: string) => void, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, quote?: string, isNews?: boolean }) => void, done: (key: string) => void } }} server
 */
export function createWrongs({ records, answers, people, outbox, standing, log, notes }) {
  /** The questions of which somebody's own answer is on its way. */
  const bringing = new Set()
  return { report, keepBack, bringBack, bringLeft, done, cardFor }

  /** @param {object} ask @param {string} who says it @param {string} said what is so instead @returns {object | null} the question as it is now; null when it cannot be said of this one */
  function report(ask, who, said) {
    const words = readable(said).slice(0, MOST_WORDS)
    if (!ask?.answer || !ask.toId || !words) return null
    const known = records.changeAsk(ask.id, { wrong: words, wrongBy: who, wrongDone: false, back: null, backBy: null })
    const place = records.place(ask.placeId)
    const where = place?.kind === 'group' ? `在 ${place.name} ` : ''
    notes.leave(ask.toId, { key: keyOf(ask), kind: 'bot.wrong', text: `${who} 说机器人${where}答错了${ask.ticketNo ? `，${ask.ticketNo}` : ''}`, quote: words })
    if (ask.replyId) void outbox.quietly(() => outbox.change(ask.botId, ask.chatId, ask.replyId, answers.cardOf(known), standing.still(known, { evenIfChanged: true })))
    const openId = people.linkedOpenId(ask.botId, ask.toId)
    if (openId) void outbox.quietly(() => outbox.say({ botId: ask.botId, openId }, cardFor(known, { where }), { once: `${ask.id} wrong ${words}` }))
    return known
  }

  /** To whoever knows better, with what became of it. @param {{ where?: string, isOver?: string, why?: string }} [how] see `wrongCard` */
  function cardFor(ask, how = {}) {
    return wrongCard({ who: ask.wrongBy, said: ask.wrong, question: short(ask.words, 80), answer: short(ask.answer ?? '', 80), askId: ask.id, ...how })
  }

  // ----- in their own name -----

  /** What somebody answers in their own name is written down before it goes out: pressed twice, it goes once. @param {{ id: string, name: string }} user */
  function keepBack(user, ask, said) {
    const words = readable(said).slice(0, MOST_WORDS)
    requireTheirs(user, ask)
    if (!words) throw new Refusal(400, 'bad_input', '还没有写字')
    if (ask.wrongDone) throw new Refusal(409, 'settled', '这一句已经处理过了')
    if (ask.back) throw new Refusal(409, 'settled', '刚才那句正在发，等一下')
    records.changeAsk(ask.id, { back: words, backBy: user.name })
  }

  /** @returns {Promise<void>} once it stands where it was asked. When that fails, they can say it again: the same words are not there twice */
  async function bringBack({ id }) {
    bringing.add(id)
    try {
      const ask = records.ask(id)
      const text = SAYS.himself(ask.backBy, ask.back)
      const to = { botId: ask.botId, chatId: ask.chatId, under: ask.messageId, inThread: Boolean(ask.threadId ?? ask.threadMade), placeId: ask.placeId }
      await outbox.say(to, note(text), { once: `${id} back ${text}`, still: standing.still(ask, { evenIfChanged: true }), askId: id, sessionId: ask.sessionId, text })
      settled(ask)
    } catch (error) {
      records.changeAsk(id, { back: null, backBy: null })
      if (error instanceof NotAnyMore) throw new Refusal(409, 'let_go', LET_GO[error.why].says || '机器人已经不在那里了，发不过去')
      throw new Refusal(502, 'not_sent', `没有发出去：${error.message}`)
    } finally {
      bringing.delete(id)
    }
  }

  /** A bot is connected again: what was on its way when this server was started anew. */
  function bringLeft(bot) {
    for (const ask of records.asksWithBack()) {
      if (ask.botId === bot.id && !bringing.has(ask.id)) void bringBack(ask).catch(({ message }) => log(`没能替人回到飞书里：${message}`))
    }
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
