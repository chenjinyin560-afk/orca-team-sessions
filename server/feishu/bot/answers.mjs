/**
 * How an answer comes into Feishu: to the place where it was asked, in the way that is set for that place. `plain` is one
 * card once the answer is there. `steps` is a card from the beginning, which says what the agent is at and becomes the
 * answer. `stream` is likewise, and the text in it grows. A group that has no topics gets an answer that quotes instead.
 *
 * Whether it may still stand there is asked right before each of these goes out (`standing.mjs`). An answer is written down first, as one
 * that is not in Feishu yet, and is only an answer once Feishu has it: also a server that starts anew brings it then.
 */
import { cleanTextAgain } from '../../../host/clean.mjs'
import { now } from '../../clock.mjs'
import { unwaited } from '../../unasked.mjs'
import { answerCard, callFor, note, ticketCard } from './cards.mjs'
import { NotAnyMore, notConnected } from './outbox.mjs'
import { LET_GO } from './standing.mjs'
import { createWorkCards, numberNow } from './work-cards.mjs'
import { headWords, SAYS } from './words.mjs'

/** 收到, as Feishu names the sign. */
const GOT_IT = 'Get'
/** An answer that took longer calls whoever asked: a card that has become another one makes no sound. Where only answers stand, there was one only because it took long. */
const CALLS_AFTER = 60_000
/** What Feishu could not be reached with is tried again for so long. */
const UNSENT_LASTS = 2 * 3_600_000

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, standing: ReturnType<typeof import('./standing.mjs').createStanding>, clientOf: (botId: string) => any, log: (line: string) => void }} server
 */
export function createAnswers({ records, answerers, outbox, standing, clientOf, log }) {
  /** The questions whose answers are on the way. */
  const bringing = new Set()
  const { begin, progress, trying, first: firstCard, isOver, lookForSlow } = createWorkCards({ records, outbox, standing, clientOf, log, headOf, whereTo, keepTopic })
  return { sayTo, giveUp, letGo, gotIt, begin, progress, trying, lookForSlow, finish, answerFromTicket, cardOf, bringUnsent }

  function whereTo(ask, place) {
    return { botId: ask.botId, chatId: ask.chatId, under: ask.messageId, placeId: place.id, inThread: Boolean(ask.threadId) || (place.reply === 'thread' && place.hasTopics) }
  }

  /** A few words of the bot under a question. @param {object[]} buttons */
  function sayTo(ask, words, ...buttons) {
    const place = records.place(ask.placeId)
    return place ? outbox.quietly(() => outbox.say(whereTo(ask, place), note(words, ...buttons), { askId: ask.id, sessionId: ask.sessionId, text: words })) : null
  }

  /** Why there is no answer: in the place of the card that said that it was worked on, if there is one. */
  function giveUp({ id }, words, ...buttons) {
    isOver(id)
    return outbox.quietly(async () => {
      await firstCard(id)
      const ask = records.ask(id)
      if (ask?.replyId) return put(ask, note(words, ...buttons))
      return sayTo(ask, words, ...buttons)
    })
  }

  /**
   * It is not answered any more where it was asked: nothing is kept of an answer that is there already, and whoever asked hears so.
   * @param {import('./standing.mjs').WhyNot} why @param {object[]} [others] of the same place, for which it is said together with this one
   */
  function letGo(ask, why, others = []) {
    const [all, { why: noted, says }] = [[ask, ...others], LET_GO[why]]
    for (const { id } of all) records.changeAsk(id, { how: why === 'unclear' ? 'failed' : 'left', why: noted, answer: null, steps: null, queuedAs: null })
    if (says) void giveUp(ask, others.length > 0 ? `${says}（${[...new Set(all.map(({ name }) => name))].join('、')} 问的，一共 ${all.length} 句）` : says)
  }

  function gotIt(ask) {
    void outbox.quietly(() => clientOf(ask.botId)?.react(ask.messageId, GOT_IT))
  }

  // ----- the card -----

  /** Whose agent it is stands over an answer also once the session is gone. */
  function headOf(ask, place) {
    return headWords(place.head, answerers.find(ask.sessionId, { title: ask.sessionTitle, ownerId: ask.ownerId }) ?? { owner: ask.toName ?? '', title: ask.sessionTitle ?? '', project: '', agent: 'AI' })
  }

  /** @param {{ isAsking?: boolean, notes?: string[] }} [how] see `footOf` in cards.mjs */
  function cardOf(ask, how = {}) {
    if (ask.way === 'ticket') return ticketCard(ask.answer, ask, { from: SAYS.fromTicket(ask.why || '刚刚'), ...how })
    const place = records.place(ask.placeId) ?? { style: 'plain', color: 'blue', head: '{会话名}' }
    return answerCard(place, { head: headOf(ask, place), text: ask.answer, steps: JSON.parse(ask.steps ?? 'null'), ask, foot: { from: SAYS.byAgent(ask.toName), ...how } })
  }

  /** In a member's private chat each topic has a session of its own: the one that answered there first. In a group it is still the one of the whole group. With an Orca Bot, each topic is a chat of its own. */
  function keepTopic(place, ask, { threadId }) {
    if (!threadId || !ask.sessionId) return
    if (place.userId && records.tieRow(place.id, threadId)?.session_id !== ask.sessionId) {
      records.tie(place.id, threadId, { sessionId: ask.sessionId, sessionTitle: ask.sessionTitle, sessionOwner: ask.toName, tiedBy: ask.ownerId })
    }
    const { orcaChat } = records.changeAsk(ask.id, { threadMade: threadId })
    if (orcaChat) records.keepChat(place.id, threadId, ask.sessionId, orcaChat)
  }

  // ----- once it is there -----

  /**
   * One answer, which can be for several questions that reached the agent together. It says something about each of them, so
   * only those who read the first one may read it: where the others were asked in the same place, it stands there once, and
   * whoever asked somewhere else asks again.
   * @param {object[]} asks the earliest first @param {{ text: string, steps?: object | null }} answer
   */
  function finish(asks, { text, steps = null }) {
    const open = asks.filter(({ id }) => ['sending', 'going', 'unsure'].includes(records.ask(id)?.how)) // one can have been let go meanwhile
    if (open.length === 0) return
    const [first, ...others] = open
    const isWithFirst = ({ placeId, threadId }) => placeId === first.placeId && threadId === first.threadId
    const answered = (ask, how) => {
      isOver(ask.id)
      records.changeAsk(ask.id, { how, why: '', answer: cleanTextAgain(text), took: now() - ask.at, queuedAs: null, ...(steps && { steps: JSON.stringify(steps) }) })
    }
    answered(first, 'unsent')
    const together = others.filter(isWithFirst)
    void unwaited(log, () => bring(first, together.length > 0 ? [SAYS.forSeveral([first, ...together].map(({ name }) => name))] : []))
    for (const ask of together) {
      answered(ask, 'ok')
      void outbox.quietly(async () => {
        await firstCard(ask.id)
        const known = records.ask(ask.id)
        if (known?.replyId) await put(known, note(SAYS.withAnother(first.name)))
      })
    }
    for (const ask of others) {
      if (isWithFirst(ask)) continue
      records.changeAsk(ask.id, { how: 'left', why: '和别人问的一起答了，没有单独的回答', queuedAs: null })
      void giveUp(ask, SAYS.askAgain)
    }
  }

  async function bring({ id }, notes = []) {
    if (bringing.has(id)) return
    bringing.add(id)
    try {
      await firstCard(id)
      const ask = records.ask(id)
      const place = ask && records.place(ask.placeId)
      if (place && ask.how === 'unsent') await bringInto(place, ask, notes)
    } finally {
      bringing.delete(id)
    }
  }

  /** Never fails: what became of it stands with the question. */
  async function bringInto(place, ask, notes) {
    // Whoever is not in the team is told once who reads what they ask.
    const isFirst = place.kind === 'own' && !place.userId && records.lastAnswered(place.id, ask.sessionId, ask.threadId, 1).length === 0
    // A member hears with their first answer that they can begin anew; in a group only the one who can.
    const isNewHere = ask.userId !== null && ask.way !== 'ticket' && (place.kind === 'own' || (ask.userId === ask.ownerId && (place.hands || ask.way === 'bot'))) && records.answersFor(ask.botId, ask.openId) === 0
    const done = ask.way === 'ticket' ? { how: 'ticket' } : { how: 'ok', why: '' }
    const message = cardOf(ask, { notes: [...notes, ...(isFirst ? [SAYS.whoSees(ask.toName)] : []), ...(isNewHere ? [place.kind === 'own' ? SAYS.canAnew : SAYS.canAnewInGroup] : [])] })
    const still = standing.still(ask, { as: 'unsent' })
    try {
      if (!ask.replyId) {
        const sent = await outbox.say(whereTo(ask, place), message, { once: `${ask.id} answer`, still, askId: ask.id, sessionId: ask.sessionId })
        keepTopic(place, ask, sent)
        records.changeAsk(ask.id, { ...done, replyId: sent.messageId })
        return
      }
      await put(ask, message, still)
      records.changeAsk(ask.id, done)
      if (ask.took > CALLS_AFTER || place.style === 'plain') await outbox.say(whereTo(ask, place), callFor(ask.openId, SAYS.answered), { once: `${ask.id} call`, askId: ask.id, sessionId: ask.sessionId })
    } catch (error) {
      if (error instanceof NotAnyMore) return error.why === 'unclear' || records.ask(ask.id)?.how !== 'unsent' ? undefined : letGo(ask, error.why) // unclear: it is tried again
      log(`机器人没能把答案发到飞书：${error.message}`)
      if (!['network', 'busy', 'quota'].includes(error.kind)) records.changeAsk(ask.id, { how: 'failed', why: `答了，但没能发到飞书：${error.message}` })
    }
  }

  /** Takes the place of what stood there while it was worked on. @param {() => unknown} [still] for an answer, see outbox.mjs */
  async function put(ask, message, still) {
    if (!ask.cardId) return outbox.change(ask.botId, ask.chatId, ask.replyId, message, still)
    const client = clientOf(ask.botId)
    if (!client) throw notConnected()
    await client.putCard(ask.cardId, message.content, numberNow(), still)
    // It stays one that grows until that is ended, and cannot be passed on as long.
    await outbox.quietly(() => client.endStream(ask.cardId, numberNow()))
  }

  /** From time to time: what does not stand in Feishu yet, as that could not be reached, or this server was started anew before it was. */
  function bringUnsent() {
    for (const ask of records.asksThat('unsent')) {
      if (now() - ask.at - (ask.took ?? 0) > UNSENT_LASTS) records.changeAsk(ask.id, { how: 'failed', why: '答了，但飞书一直连不上，没有发出去' })
      else if (clientOf(ask.botId)) void unwaited(log, () => bring(ask))
    }
  }

  /** @param {string} when how old what is said is */
  function answerFromTicket(ask, words, when) {
    records.changeAsk(ask.id, { how: 'unsent', way: 'ticket', why: when, answer: cleanTextAgain(words) })
    void unwaited(log, () => bring(ask))
  }
}
