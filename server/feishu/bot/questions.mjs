/**
 * What somebody writes to a bot, and where it goes: a question that a ticket answers, or one for somebody's agent. The last goes on only if whoever asks may write into that session, or its owner says yes. Whatever
 * becomes of it, the bot says so in the same place: nobody is to wonder whether it is broken.
 */
import { quotable } from '../../../host/quotable.mjs'
import { now } from '../../clock.mjs'
import { unwaited } from '../../unasked.mjs'
import { isBot, NEW } from './answerers.mjs'
import { note } from './cards.mjs'
import { messageIn, wordsIn } from './reading.mjs'
import { asksOwner, whyNotThere } from './rules.mjs'
import { asksOfTicket, fromTickets } from './ticket-words.mjs'
import { SAYS, saysWrong, short, wantsAnew, wantsHands, wantsOther } from './words.mjs'

/** What was written longer ago than this is not done any more: “发布” from noon is not to be done at six. */
const LATE = 10 * 60_000
/** Whoever is not let in hears so once in a while, and not with each word. */
const SAID_AGAIN = 3_600_000
const MOST_QUOTED = 500

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>, consents: ReturnType<typeof import('./consents.mjs').createConsents>, people: ReturnType<typeof import('./people.mjs').createPeople>, choosing: ReturnType<typeof import('./choosing.mjs').createChoosing>,
 *   answers: ReturnType<typeof import('./answers.mjs').createAnswers>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, wrongs: ReturnType<typeof import('./wrongs.mjs').createWrongs>,
 *   tickets: ReturnType<typeof import('../tickets.mjs').createTickets>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, clientOf: (botId: string) => any, onHeard: (bot: object, heard: object) => void, log: (line: string) => void }} server
 *   `onHeard`: that this bot hears what is said to it
 */
export function createQuestions({ store, records, rules, answerers, places, people, choosing, consents, answers, bringing, wrongs, tickets, outbox, clientOf, onHeard, log }) {
  /** Person and place -> when they were told last that they are not let in. */
  const toldNo = new Map()
  /** What was heard and is being dealt with. */
  const inHand = new Set()
  const { askToChoose, beginAnew } = choosing
  return { take, takeLeft }

  // ----- what somebody wrote -----

  /** All of it is written down before Feishu is told that it was heard; what it leads to goes on after that. @param {object} bot @param {object} event as Feishu gives it */
  function take(bot, event) {
    const heard = messageIn(event)
    if (!heard?.isPerson) return
    if (heard.isGroup && bot.openId && !heard.calls(bot.openId)) return // everybody was called, or somebody else
    if (!records.hear(heardAs(bot, heard), bot.id, event)) return
    onHeard(bot, heard)
    void unwaited(log, () => goOn(bot, heard))
  }

  /** A bot is connected again: what was heard before this server was started anew, and came to nothing by then. */
  function takeLeft(bot) {
    for (const event of records.unhandled(bot.id)) void unwaited(log, () => goOn(bot, messageIn(event)))
  }

  async function goOn(bot, heard) {
    const key = heardAs(bot, heard)
    if (inHand.has(key)) return
    inHand.add(key)
    try {
      await handle(bot, heard)
    } catch (error) {
      log(`飞书里的一句话没有处理成：${error.stack}`)
      await say(bot, heard, SAYS.notTaken)
    } finally {
      records.handled(key)
      inHand.delete(key)
    }
  }

  async function handle(bot, heard) {
    if (!bot.isOn) return say(bot, heard, SAYS.stopped)
    if (heard.isExternal) return say(bot, heard, heard.isGroup ? SAYS.external : SAYS.onlyTeam)
    if (heard.at > 0 && now() - heard.at > LATE) return say(bot, heard, SAYS.late)
    const words = wordsIn(heard, bot.openId)
    const person = await people.whoIs(bot.id, heard.openId, heard.isGroup ? heard.chatId : null)
    const place = heard.isGroup ? await places.lookAgain(places.group(bot, heard.chatId)) : places.own(person, heard.chatId)
    if (!place) return undefined // it was put out of the group meanwhile
    if (place.kind === 'group' && place.isExternal !== false) return say(bot, heard, place.isExternal ? SAYS.external : SAYS.unclear)
    if (!words) return say(bot, heard, SAYS.noText)
    if (place.kind === 'own' && wantsOther(words)) return person.user ? askToChoose(place, SAYS.chooseOther, { thread: heard.threadId, under: heard.messageId }) : say(bot, heard, SAYS.whoAreYou)
    const first = wantsAnew(words)
    const anew = first === null ? null : beginAnew(bot, place, person, heard.threadId)
    if (anew?.why || first === '') return say(bot, heard, anew.why || SAYS.anew)
    const quoted = heard.quotes ? records.said(heard.quotes) : undefined
    const wrong = quoted?.askId ? saysWrong(words) : undefined
    if (wrong) return void wrongs.report(records.ask(quoted.askId), person.name, wrong)
    const about = await quotedWords(bot, heard, quoted)
    const ask = records.together(() => {
      records.handled(heardAs(bot, heard)) // from here on, the question itself is what is not forgotten
      return records.addAsk({
        botId: bot.id, placeId: place.id, chatId: heard.chatId, messageId: heard.messageId, threadId: heard.threadId, openId: heard.openId, userId: person.user?.id ?? null, linkNo: person.user ? records.person(bot.id, heard.openId).linkNo : null, name: person.name,
        words: first || words, quoted: about, how: 'sending'
      })
    })
    if (!person.user && tickets.isThere() && asksOfTicket(ask.words)) return leaveIt(ask, '认不出是谁，没有说单子上的事', SAYS.ticketsForKnown)
    const known = person.user && await fromTickets(tickets, { words: ask.words, chat: heard.isGroup ? heard.chatId : null, person: { openId: heard.openId, name: person.name, userId: person.user.id } }, now())
    if (known) return answerFromTicket(ask, known)
    // With 新会话 before it, it is for the new one, whatever it quotes.
    await toAnswerer(bot, anew ? anew.place : wantedIn(place, heard.threadId, quoted), person, ask)
  }

  // ----- in a few words -----

  function say(bot, { chatId, messageId, threadId }, words) {
    return outbox.quietly(() => outbox.say({ botId: bot.id, chatId, under: messageId, inThread: Boolean(threadId) }, note(words), { text: words }))
  }

  /**
   * What they quote is for whoever answers: they cannot see it there, and are told so where Feishu does not give it. Of an
   * answer of the bot itself, Feishu would only say that it is a card. What else is said in a topic of a group the bot does
   * not read, as it promises, and that is said as well: nobody is to guess what “上面” was.
   */
  async function quotedWords(bot, { quotes, threadId, isGroup }, said) {
    if (!quotes || (threadId && said)) return null
    if (said) {
      const text = said.askId ? records.ask(said.askId)?.answer : said.text
      return text ? `（引用你的回答：“${quotable(short(text, MOST_QUOTED))}”）` : null
    }
    const one = await clientOf(bot.id)?.message(quotes).catch(() => null)
    const text = one && wordsIn(one, bot.openId)
    const about = text ? `（引用了这一句：“${quotable(short(text, MOST_QUOTED))}”）` : SAYS.notQuoted
    return isGroup && threadId ? `${about}\n${SAYS.inTopic}` : about
  }

  function answerFromTicket(ask, { answer, when, ticket }) {
    const fixer = ticket?.fixer ?? ticket?.waitsFor
    answers.gotIt(ask)
    const known = records.changeAsk(ask.id, { ...(ticket && { ticketNo: ticket.no, ticketLink: ticket.link }), ...(fixer?.userId && { toId: fixer.userId, toName: fixer.name }) })
    answers.answerFromTicket(known, answer, when)
  }

  function leaveIt(ask, why, words) {
    records.changeAsk(ask.id, { how: 'left', why })
    void answers.sayTo(ask, words)
  }

  // ----- who answers -----

  /** @param {object} place with whoever is to answer this question in it */
  async function toAnswerer(bot, place, person, ask) {
    const answerer = places.answererAt(place)
    if (!answerer) return nobodyAnswers(bot, place, person, ask)
    if (place.kind === 'group' && !place.hands && wantsHands(ask.words)) return leaveIt(ask, '群里只回答，不动代码', SAYS.onlyAnswers(answerer.owner))
    if (rules.mayWrite(person, answerer, place)) return bringing.bring(ask, place, answerer, person)
    if (asksOwner(place, answerer)) return consents.askOwner(bot, place, ask, answerer)
    records.changeAsk(ask.id, { how: 'left', why: `不在 ${answerer.owner} 同意过的人里`, ownerId: answerer.ownerId, sessionId: answerer.key, sessionTitle: answerer.title })
    const key = `${place.id} ${person.openId}`
    if (now() - (toldNo.get(key) ?? 0) < SAID_AGAIN) return
    toldNo.set(key, now())
    void answers.sayTo(ask, SAYS.onlyLetIn(answerer.owner))
  }

  /**
   * Whoever was chosen for the topic, or else for the whole place. In a private chat, an answer that is quoted leads to the
   * session that gave it, for this one question; and a topic there belongs to the one that answered in it first.
   */
  function wantedIn({ id, kind }, threadId, quoted) {
    const here = records.placeIn(id, threadId)
    const key = kind === 'own' && !threadId ? quoted?.sessionId : null
    return !key || key === here.sessionId || isBot(key) || key === NEW ? here : { ...here, sessionId: key, sessionTitle: null, tieId: null }
  }

  function nobodyAnswers(bot, place, person, ask) {
    if (place.kind === 'group') return leaveIt(ask, '这个群还没有接会话', SAYS.noSession(store.findUser(bot.madeBy)?.name ?? '建它的人', tickets.isThere()))
    if (person.user) {
      records.changeAsk(ask.id, { how: 'held' })
      return askToChoose(place, place.sessionId ? SAYS.goneFor(place.sessionTitle ?? '那个会话') : SAYS.notYetHeld, { thread: ask.threadId, held: ask.id, under: ask.messageId })
    }
    // Somebody who is not in the team, in their private chat: whoever made the bot says what becomes of it.
    if (bot.others === 'no') return leaveIt(ask, '只答团队里的人', consents.withHint(place, ask.openId, SAYS.onlyTeam))
    const chosen = bot.others !== 'ask' ? answerers.find(bot.others, { ownerId: bot.othersBy }) : null
    if (chosen?.session && chosen.session.visibility !== 'private' && !whyNotThere(place, chosen)) return bringing.bring(ask, place, chosen, person, { isAllowed: true })
    consents.askOwner(bot, place, ask, null)
  }
}

/** One message can be for two bots. */
const heardAs = (bot, { messageId }) => `${bot.id} ${messageId}`
