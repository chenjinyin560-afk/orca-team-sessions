/**
 * What somebody writes to a bot, and where it goes: a question that a ticket answers, or one for somebody's agent. The last goes on only if whoever asks may write into that session, or its owner says yes. Whatever
 * becomes of it, the bot says so in the same place: nobody is to wonder whether it is broken.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { isBot, NEW } from './answerers.mjs'
import { consentCard, note } from './cards.mjs'
import { messageIn, wordsIn } from './reading.mjs'
import { asksOfTicket, fromTickets } from './ticket-words.mjs'
import { nameOf, SAYS, saysWrong, short, wantsAnew, wantsHands, wantsOther } from './words.mjs'

/** What was written longer ago than this is not done any more: “发布” from noon is not to be done at six. */
const LATE = 10 * 60_000
/** For how long the owner is waited for. */
const CONSENT_LASTS = 24 * 3_600_000
/** Whoever is not let in hears so once in a while, and not with each word. */
const [SAID_AGAIN, HINTED_AGAIN] = [3_600_000, 24 * 3_600_000]
const MOST_QUOTED = 500
const keyOf = ({ id }) => `feishu ask ${id}`

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, places: ReturnType<typeof import('./places.mjs').createPlaces>, people: ReturnType<typeof import('./people.mjs').createPeople>, choosing: ReturnType<typeof import('./choosing.mjs').createChoosing>,
 *   answers: ReturnType<typeof import('./answers.mjs').createAnswers>, bringing: ReturnType<typeof import('./bringing.mjs').createBringing>, wrongs: ReturnType<typeof import('./wrongs.mjs').createWrongs>,
 *   tickets: ReturnType<typeof import('../tickets.mjs').createTickets>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, clientOf: (botId: string) => any, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, quote?: string, isNews?: boolean }) => void, done: (key: string) => void }, onHeard: (bot: object, heard: object) => void }} server
 *   `notes`: what waits for a member until they have done something about it, also while their Orca is closed. `onHeard`: that this bot hears what is said to it
 */
export function createQuestions({ store, records, rules, answerers, places, people, choosing, answers, bringing, wrongs, tickets, outbox, clientOf, notes, onHeard }) {
  /** Person and place -> when they were told last that they are not let in. */
  const toldNo = new Map()
  /** The same of how a member shows who they are. */
  const hinted = new Map()
  const { askToChoose, beginAnew } = choosing
  return { take, decide, lookForConsents }

  /** @param {object} bot @param {object} event as Feishu gives it. What it does with it goes on after it was heard */
  async function take(bot, event) {
    const heard = messageIn(event)
    if (!heard?.isPerson || !records.isNew(heard.messageId)) return
    if (heard.isGroup && bot.openId && !heard.calls(bot.openId)) return // everybody was called, or somebody else
    onHeard(bot, heard)
    if (!bot.isOn) return say(bot, heard, SAYS.stopped)
    if (heard.isExternal) return say(bot, heard, heard.isGroup ? SAYS.external : SAYS.onlyTeam)
    if (heard.at > 0 && now() - heard.at > LATE) return say(bot, heard, SAYS.late)
    const words = wordsIn(heard, bot.openId)
    const person = await people.whoIs(bot.id, heard.openId, heard.isGroup ? heard.chatId : null)
    const place = heard.isGroup ? places.group(bot, heard.chatId) : places.own(person, heard.chatId)
    if (place.isExternal) return say(bot, heard, SAYS.external)
    if (!words) return say(bot, heard, SAYS.noText)
    if (place.kind === 'own' && wantsOther(words)) return person.user ? askToChoose(place, SAYS.chooseOther, { thread: heard.threadId, under: heard.messageId }) : say(bot, heard, SAYS.whoAreYou)
    const first = wantsAnew(words)
    if (first !== null) {
      const why = beginAnew(bot, place, person, heard.threadId)
      if (why || !first) return say(bot, heard, why || SAYS.anew)
    }
    const quoted = heard.quotes ? records.said(heard.quotes) : undefined
    const wrong = quoted?.askId ? saysWrong(words) : undefined
    if (wrong) return void wrongs.report(records.ask(quoted.askId), person.name, wrong)
    const ask = records.addAsk({
      botId: bot.id, placeId: place.id, chatId: heard.chatId, messageId: heard.messageId, threadId: heard.threadId, openId: heard.openId, userId: person.user?.id ?? null, name: person.name,
      words: first || words, quoted: await quotedWords(bot, heard, quoted), how: 'sending'
    })
    if (!person.user && tickets.isThere() && asksOfTicket(ask.words)) return leaveIt(ask, '认不出是谁，没有说单子上的事', SAYS.ticketsForKnown)
    const known = person.user && await fromTickets(tickets, { words: ask.words, chat: heard.isGroup ? heard.chatId : null, person: { openId: heard.openId, name: person.name, userId: person.user.id } }, now())
    if (known) return answerFromTicket(ask, known)
    await toAnswerer(bot, place, person, ask, { threadId: heard.threadId, quoted })
  }

  // ----- in a few words -----

  function say(bot, { chatId, messageId, threadId }, words) {
    void outbox.quietly(() => outbox.say({ botId: bot.id, chatId, under: messageId, inThread: Boolean(threadId) }, note(words), { text: words }))
  }

  /** To somebody in their private chat whom the bot does not know. They may be in the team all the same: once in a while they hear how to say so. */
  function withHint(place, openId, words) {
    const key = `${place.id} ${openId}`
    if (place.kind !== 'own' || now() - (hinted.get(key) ?? 0) < HINTED_AGAIN) return words
    hinted.set(key, now())
    return `${words}\n\n${SAYS.ifInTeam}`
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
      return text ? `（引用你的回答：“${short(text, MOST_QUOTED)}”）` : null
    }
    const one = await clientOf(bot.id)?.message(quotes).catch(() => null)
    const text = one && wordsIn(one, bot.openId)
    const about = text ? `（引用了这一句：“${short(text, MOST_QUOTED)}”）` : SAYS.notQuoted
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
    if (ask.how === 'no') notes.done(keyOf(ask))
    void answers.sayTo(ask, words)
  }

  // ----- who answers -----

  async function toAnswerer(bot, place, person, ask, { threadId, quoted }) {
    const wanted = place.kind === 'own' ? wantedIn(place, threadId, quoted) : place
    const answerer = places.answererAt(wanted)
    if (!answerer) return nobodyAnswers(bot, place, person, ask, wanted)
    if (place.kind === 'group' && !place.hands && wantsHands(ask.words)) return leaveIt(ask, '群里只回答，不动代码', SAYS.onlyAnswers(answerer.owner))
    if (rules.mayWrite(person, answerer)) return bringing.bring(ask, place, answerer, person)
    if (place.kind === 'own' || place.strangers) return askOwner(bot, place, ask, answerer)
    records.changeAsk(ask.id, { how: 'left', why: `不在 ${answerer.owner} 同意过的人里`, ownerId: answerer.ownerId, sessionId: answerer.key, sessionTitle: answerer.title })
    const key = `${place.id} ${person.openId}`
    if (now() - (toldNo.get(key) ?? 0) < SAID_AGAIN) return
    toldNo.set(key, now())
    void answers.sayTo(ask, SAYS.onlyLetIn(answerer.owner))
  }

  /**
   * In a private chat, an answer that is quoted leads to the session that gave it, for this one question; a topic belongs to
   * the one that answered there first; everything else is for the one that was chosen.
   */
  function wantedIn(place, threadId, quoted) {
    const key = (!threadId && quoted?.sessionId) || (threadId && records.topic(place.botId, threadId)) || place.sessionId
    return key === place.sessionId || isBot(key) || key === NEW ? place : { ...place, sessionId: key, sessionTitle: null }
  }

  function nobodyAnswers(bot, place, person, ask, wanted) {
    if (place.kind === 'group') return leaveIt(ask, '这个群还没有接会话', SAYS.noSession(store.findUser(bot.madeBy)?.name ?? '建它的人', tickets.isThere()))
    if (person.user) {
      records.changeAsk(ask.id, { how: 'held' })
      const isGone = Boolean(wanted.sessionId)
      return askToChoose(place, isGone ? SAYS.goneFor(wanted.sessionTitle ?? '那个会话') : SAYS.notYetHeld, { thread: ask.threadId, held: ask.id, under: ask.messageId })
    }
    // Somebody who is not in the team, in their private chat: whoever made the bot says what becomes of it.
    if (bot.others === 'no') return leaveIt(ask, '只答团队里的人', withHint(place, ask.openId, SAYS.onlyTeam))
    const chosen = bot.others !== 'ask' ? answerers.find(bot.others, { ownerId: bot.othersBy }) : null
    if (chosen?.session && chosen.session.visibility !== 'private') return bringing.bring(ask, place, chosen, person, { isAllowed: true })
    askOwner(bot, place, ask, null)
  }

  // ----- the owner's yes -----

  /** @param {import('./answerers.mjs').Answerer | null} answerer null: nobody knows whom to ask but whoever made the bot */
  function askOwner(bot, place, ask, answerer) {
    const owner = answerer ? { id: answerer.ownerId, name: answerer.owner } : store.findUser(bot.madeBy)
    if (!owner) return leaveIt(ask, '没有人能点头', SAYS.onlyTeam)
    // In a private chat, the last word is the one that counts.
    if (place.kind === 'own') for (const old of records.asksThat('no')) {
      if (old.placeId !== place.id) continue
      records.changeAsk(old.id, { how: 'left', why: '又问了一句，以后面那句为准' })
      notes.done(keyOf(old))
    }
    const waiting = records.changeAsk(ask.id, {
      how: 'no', until: now() + CONSENT_LASTS, ownerId: owner.id, toId: owner.id, toName: owner.name, ...(answerer && { sessionId: answerer.key, sessionTitle: answerer.title })
    })
    void answers.sayTo(waiting, withHint(place, ask.openId, SAYS.askedOwner(owner.name, place.kind === 'group')))
    const where = place.kind === 'group' ? `在 ${place.name}` : '私聊机器人'
    notes.leave(owner.id, { key: keyOf(ask), kind: 'bot.asks', text: `${ask.name} ${where}，想问你的 AI 一句。在“飞书 → 机器人”里点头，或者在飞书里点`, quote: ask.words })
    const openId = people.linkedOpenId(bot.id, owner.id)
    if (openId) void outbox.quietly(() => outbox.say({ botId: bot.id, openId }, consentCard({ who: ask.name, where, words: ask.words, name: answerer ? nameOf(answerer.title || '新会话', 10) : null, askId: ask.id })))
  }

  /**
   * The owner has decided, in their panel or in Feishu.
   * @param {{ id: string, isAdmin?: boolean }} user @param {{ how: 'always' | 'once' | 'no', key?: string | null }} said `key`: whom they chose for it, if not the one it was for
   */
  async function decide(user, ask, { how, key = null }) {
    if (ask.how !== 'no') throw new Refusal(409, 'settled', '这一句已经处理过了')
    if (!rules.mayDecide(user, ask)) throw new Refusal(403, 'forbidden', '只有会话的主人能点头')
    const owner = store.findUser(user.id)
    if (how === 'no') return leaveIt(ask, '没理', SAYS.ownerSaidNo(owner.name))
    const place = records.place(ask.placeId)
    const answerer = answerers.find(key ?? ask.sessionId, { title: key === NEW ? '' : ask.sessionTitle, ownerId: user.id })
    if (!place) throw new Refusal(409, 'gone', '机器人已经不在那里了')
    if (!answerer) throw new Refusal(409, 'no_answerer', '先选一个会话来答他')
    if (answerer.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只能让你自己的会话来答')
    const person = await people.whoIs(ask.botId, ask.openId, ask.chatId)
    if (records.ask(ask.id)?.how !== 'no') throw new Refusal(409, 'settled', '这一句已经处理过了') // pressed twice, or in both places
    notes.done(keyOf(ask))
    if (how === 'always') {
      if (answerer.key !== NEW) records.letIn(answerer.key, ask.botId, ask.openId, user.id)
      if (place.kind === 'own' && !place.userId && place.sessionId !== answerer.key) places.tie(user, place, answerer)
    }
    void bringing.bring(ask, records.place(place.id), answerer, person, { isAllowed: true, letsIn: how === 'always' ? user.id : null })
  }

  /** From time to time: an owner who has said nothing for a day. */
  function lookForConsents() {
    for (const ask of records.asksThat('no')) if (ask.until < now()) leaveIt(ask, '一天没有点头，没再等', SAYS.ownerDidNotSay(ask.toName))
  }
}
