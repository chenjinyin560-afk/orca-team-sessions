/**
 * What somebody writes to a bot, and where it goes: to the agent that answers there, whatever it says, also that an answer was wrong. Nobody is asked first. Whatever
 * becomes of it, the bot says so in the same place: nobody is to wonder whether it is broken.
 */
import { quotable } from '../../../host/quotable.mjs'
import { now } from '../../clock.mjs'
import { unwaited } from '../../unasked.mjs'
import { isBot, NEW } from './answerers.mjs'
import { note } from './cards.mjs'
import { messageIn, wordsIn } from './reading.mjs'
import { waitsForOk } from './rules.mjs'
import { SAYS, short, wantsAnew, wantsOther } from './words.mjs'

/** What was written longer ago than this is not done any more: “发布” from noon is not to be done at six. */
const LATE = 10 * 60_000
/** Whoever is not let in hears so once in a while, and not with each word. */
const SAID_AGAIN = 3_600_000
const MOST_QUOTED = 500
const WAITED = 24 * 3_600_000

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>,
 *   places: ReturnType<typeof import('./places.mjs').createPlaces>, people: ReturnType<typeof import('./people.mjs').createPeople>, choosing: ReturnType<typeof import('./choosing.mjs').createChoosing>,
 *   answers: ReturnType<typeof import('./answers.mjs').createAnswers>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>,
 *   outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, clientOf: (botId: string) => any, onHeard: (bot: object, heard: object) => void, notes: { done: (key: string) => void }, log: (line: string) => void }} server
 *   `onHeard`: that this bot hears what is said to it
 */
export function createQuestions({ store, records, rules, places, people, choosing, answers, bringing, outbox, clientOf, onHeard, notes, log }) {
  /** Person and place -> when they were told last that they are not let in. */
  const toldNo = new Map()
  /** What was heard and is being dealt with. */
  const inHand = new Set()
  const { askToChoose, beginAnew } = choosing
  return { take, takeLeft, answerWhoWaited }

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

  /**
   * A server of before had some of them wait for the owner to say yes. Nobody is asked any more: those of the last day are
   * answered like any other, once the computer is there. From time to time.
   */
  function answerWhoWaited() {
    for (const ask of records.asksThat('no')) {
      notes.done(`feishu ask ${ask.id}`)
      const [bot, place] = [records.bot(ask.botId), records.placeIn(ask.placeId, ask.threadId)]
      const answerer = place && places.answererAt(place)
      if (!bot?.isOn || now() - ask.at > WAITED) records.changeAsk(ask.id, { how: 'left', why: '放了一天，没有答' })
      else if (answerer && bringing.isReachable(answerer)) {
        records.changeAsk(ask.id, { how: 'sending' })
        void unwaited(log, async () => toAnswerer(bot, place, await people.whoIs(ask.botId, ask.openId, ask.chatId), ask))
      }
    }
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
    if (heard.isExternal && !heard.isGroup) return say(bot, heard, SAYS.onlyTeam)
    if (heard.company && bot.company !== heard.company) records.changeBot(bot.id, { company: heard.company })
    if (Boolean(records.person(bot.id, heard.openId)?.isOutside) !== heard.isExternal) records.noteOutside(bot.id, heard.openId, heard.isExternal)
    if (heard.at > 0 && now() - heard.at > LATE) return say(bot, heard, SAYS.late)
    const words = wordsIn(heard, bot.openId)
    const person = await people.whoIs(bot.id, heard.openId, heard.isGroup ? heard.chatId : null)
    const place = heard.isGroup ? await places.lookAgain(places.group(bot, heard.chatId)) : places.own(person, heard.chatId)
    if (!place) return undefined // it was put out of the group meanwhile
    if (waitsForOk(place)) return say(bot, heard, SAYS.external)
    if (!words) return say(bot, heard, SAYS.noText)
    const mayChoose = rules.mayChoose(person, bot, place, places.answererAt(records.placeIn(place.id, heard.threadId)))
    if (mayChoose && place.kind === 'own' && wantsOther(words)) return askToChoose(place, SAYS.chooseOther, { thread: heard.threadId, under: heard.messageId })
    const first = mayChoose ? wantsAnew(words) : null
    const anew = first === null ? null : beginAnew(bot, place, person, heard.threadId)
    if (anew?.why || first === '') return say(bot, heard, anew.why || SAYS.anew)
    const quoted = heard.quotes ? records.said(heard.quotes) : undefined
    const about = await quotedWords(bot, heard, quoted)
    const ask = records.together(() => {
      records.handled(heardAs(bot, heard)) // from here on, the question itself is what is not forgotten
      return records.addAsk({
        botId: bot.id, placeId: place.id, chatId: heard.chatId, messageId: heard.messageId, threadId: heard.threadId, openId: heard.openId, userId: person.user?.id ?? null, linkNo: person.user ? records.person(bot.id, heard.openId).linkNo : null, name: person.name,
        words: first || words, quoted: about, how: 'sending'
      })
    })
    // With 新会话 before it, it is for the new one, whatever it quotes.
    await toAnswerer(bot, anew ? anew.place : wantedIn(place, heard.threadId, mayChoose ? quoted : null), person, ask)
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

  function leaveIt(ask, why, words) {
    records.changeAsk(ask.id, { how: 'left', why })
    void answers.sayTo(ask, words)
  }

  // ----- who answers -----

  /** @param {object} place with whoever is to answer this question in it */
  async function toAnswerer(bot, place, person, ask) {
    const answerer = places.answererAt(place)
    if (!answerer) return nobodyAnswers(bot, place, person, ask)
    if (rules.howFor(person, answerer, place) !== 'no') return bringing.bring(ask, place, answerer, person)
    records.changeAsk(ask.id, { how: 'left', why: `它只答 ${answerer.owner} 点名的人`, ownerId: answerer.ownerId, sessionId: answerer.key, sessionTitle: answerer.title })
    const key = `${place.id} ${person.openId}`
    if (now() - (toldNo.get(key) ?? 0) < SAID_AGAIN) return
    toldNo.set(key, now())
    void answers.sayTo(ask, SAYS.onlyLetIn)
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
    if (place.kind === 'group') return leaveIt(ask, '这个群还没有接会话', SAYS.noSession(store.findUser(bot.madeBy)?.name ?? '建它的人'))
    if (person.user?.id === bot.madeBy) {
      records.changeAsk(ask.id, { how: 'held' })
      return askToChoose(place, place.sessionId ? SAYS.goneFor(place.sessionTitle) : SAYS.notYetHeld, { thread: ask.threadId, held: ask.id, under: ask.messageId })
    }
    leaveIt(ask, '机器人还没有绑会话', SAYS.notConnectedYet)
  }
}

/** One message can be for two bots. */
const heardAs = (bot, { messageId }) => `${bot.id} ${messageId}`
