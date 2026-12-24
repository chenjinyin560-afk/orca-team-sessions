/**
 * How an answer comes into Feishu: to the place where it was asked, in the way that is set for that place. `plain` is one
 * card once the answer is there. `steps` is a card from the beginning, which says what the agent is at and becomes the
 * answer. `stream` is likewise, and the text in it grows. A group that has no topics gets an answer that quotes instead.
 */
import { now } from '../../clock.mjs'
import { answerCard, callFor, cardNamed, GROWS, note, ticketCard } from './cards.mjs'
import { nowAt } from './steps.mjs'
import { headWords, SAYS } from './words.mjs'

/** 收到, as Feishu names the sign. */
const GOT_IT = 'Get'
/** How often a card is changed while the agent is at work, in each of the ways. */
const EVERY = { steps: 3_000, stream: 1_000 }
/** An answer that took longer calls whoever asked: a card that has become another one makes no sound. */
const CALLS_AFTER = 60_000
/** What Feishu could not be reached with is tried again for so long. */
const UNSENT_LASTS = 2 * 3_600_000
/** Each change of a growing card needs a larger number than the one before, also after the server was started anew: so it is the time, in tenths of a second since then. */
const COUNTED_FROM = Date.UTC(2026, 0, 1)
let lastNumber = 0
/** Larger each time, whatever the clock does. */
function numberNow() {
  lastNumber = Math.max(lastNumber + 1, Math.floor((Date.now() - COUNTED_FROM) / 100))
  return lastNumber
}

/**
 * @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>,
 *   answerers: ReturnType<typeof import('./answerers.mjs').createAnswerers>, outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, clientOf: (botId: string) => any, log: (line: string) => void }} server
 */
export function createAnswers({ records, answerers, outbox, clientOf, log }) {
  /** Question -> when its card was changed last, what it says, and what it is to say next. */
  const shown = new Map()
  /** Question -> its first card on the way: an answer that is faster waits for it, or there would be two. */
  const beginning = new Map()
  /** The questions whose answers are on the way. */
  const bringing = new Set()
  /** The bots that may not make cards that grow. */
  const cannotStream = new Set()
  return { sayTo, giveUp, gotIt, begin, progress, finish, answerFromTicket, cardOf, bringUnsent }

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
    clearTimeout(shown.get(id)?.timer)
    shown.delete(id)
    return outbox.quietly(async () => {
      await beginning.get(id)
      const ask = records.ask(id)
      if (ask?.replyId) return put(ask, note(words, ...buttons))
      return sayTo(ask, words, ...buttons)
    })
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
    if (ask.how === 'ticket') return ticketCard(ask.answer, ask, { from: SAYS.fromTicket(ask.why || '刚刚'), ...how })
    const place = records.place(ask.placeId) ?? { style: 'plain', color: 'blue', head: '{会话名}' }
    return answerCard(place, { head: headOf(ask, place), text: ask.answer, steps: JSON.parse(ask.steps ?? 'null'), ask, foot: { from: SAYS.byAgent(ask.toName), ...how } })
  }

  function workCard(ask, place, words, steps = null, grows = false) {
    return answerCard(place, { head: headOf(ask, place), text: words, steps, ask, foot: null, isAtWork: true, grows })
  }

  // ----- while it is worked on -----

  /** The question is where it is answered. @param {string} [words] what the agent is at first */
  function begin(ask, place, words = nowAt(null)) {
    if (place.style === 'plain') return
    beginning.set(ask.id, makeFirst(ask, place, words).finally(() => beginning.delete(ask.id)))
  }

  async function makeFirst(ask, place, words) {
    const cardId = place.style === 'stream' && !cannotStream.has(ask.botId) ? await growing(ask, place, words) : null
    const message = cardId ? cardNamed(cardId) : workCard(ask, { ...place, style: 'steps' }, words)
    const sent = await outbox.quietly(() => outbox.say(whereTo(ask, place), message, { once: `${ask.id} card`, askId: ask.id, sessionId: ask.sessionId }))
    if (!sent) return
    keepTopic(place, ask, sent)
    records.changeAsk(ask.id, { replyId: sent.messageId, ...(cardId && { cardId }) })
  }

  /** Without the right to it, such an answer comes as one of the kind `steps`. */
  async function growing(ask, place, words) {
    try {
      return await clientOf(ask.botId)?.makeCard(workCard(ask, place, words, null, true).content)
    } catch (error) {
      if (error.kind === 'scope') cannotStream.add(ask.botId)
      log(`没能建流式卡片，改用分步折叠：${error.message}`)
      return null
    }
  }

  /** In a private chat each topic has a session of its own: the one that answered there first. With an Orca Bot, each topic is a chat of its own. */
  function keepTopic(place, ask, { threadId }) {
    if (!threadId || !ask.sessionId) return
    if (place.kind === 'own') records.keepTopic(ask.botId, threadId, ask.sessionId)
    const { orcaChat } = records.changeAsk(ask.id, { threadMade: threadId })
    if (orcaChat) records.keepChat(place.id, threadId, ask.sessionId, orcaChat)
  }

  /** @param {{ text: string, use: object | null, steps: { count: number, lines: string[] }, isWaiting: boolean }} at */
  function progress(ask, { text, use, steps, isWaiting }) {
    const place = records.place(ask.placeId)
    if (!place || !ask.replyId) return
    const words = isWaiting ? SAYS.waitsForOwner(ask.toName) : (ask.cardId && text) || nowAt(use)
    const known = shown.get(ask.id) ?? { at: 0, words: '', timer: null }
    if (known.words === words) return
    clearTimeout(known.timer)
    const draw = () => {
      shown.set(ask.id, { at: Date.now(), words, timer: null })
      if (records.ask(ask.id)?.how !== 'going') return
      void outbox.quietly(() => (ask.cardId
        ? clientOf(ask.botId)?.putText(ask.cardId, GROWS, words, numberNow())
        : outbox.change(ask.botId, ask.chatId, ask.replyId, workCard(ask, { ...place, style: 'steps' }, words, steps))))
    }
    const wait = known.at + EVERY[ask.cardId ? 'stream' : 'steps'] - Date.now()
    if (wait <= 0) draw()
    else shown.set(ask.id, { ...known, timer: setTimeout(draw, wait).unref() })
  }

  // ----- once it is there -----

  /**
   * One answer, which can be for several questions that reached the agent together: where they were asked in one place, it stands there once.
   * @param {object[]} asks the earliest first @param {{ text: string, steps?: object | null }} answer
   */
  function finish(asks, { text, steps = null }) {
    for (const same of Map.groupBy(asks, ({ placeId, threadId }) => `${placeId} ${threadId ?? ''}`).values()) {
      const [first, ...others] = same
      const done = same.map((ask) => {
        clearTimeout(shown.get(ask.id)?.timer)
        shown.delete(ask.id)
        return records.changeAsk(ask.id, { how: 'ok', why: '', answer: text, took: now() - ask.at, ...(steps && { steps: JSON.stringify(steps) }) })
      })
      void bring(done[0], others.length > 0 ? [SAYS.forSeveral(same.map(({ name }) => name))] : [])
      for (const { id } of others) {
        void outbox.quietly(async () => {
          await beginning.get(id)
          const ask = records.ask(id)
          if (ask?.replyId) await put(ask, note(SAYS.withAnother(first.name)))
        })
      }
    }
  }

  async function bring({ id }, notes = []) {
    if (bringing.has(id)) return
    bringing.add(id)
    await beginning.get(id)
    const ask = records.ask(id)
    const place = ask && records.place(ask.placeId)
    if (place) await bringInto(place, ask, notes)
    bringing.delete(id)
  }

  /** Never fails: what became of it stands with the question. */
  async function bringInto(place, ask, notes) {
    // Whoever is not in the team is told once who reads what they ask.
    const isFirst = place.kind === 'own' && !place.userId && records.lastAnswered(place.id, ask.sessionId, ask.threadId, 2).length < 2
    // A member hears with their first answer that they can begin anew; in a group only the one who can.
    const isNewHere = ask.userId !== null && (place.kind === 'own' || ask.userId === ask.ownerId) && records.answersFor(ask.botId, ask.openId) < 2
    const message = cardOf(ask, { notes: [...notes, ...(isFirst ? [SAYS.whoSees(ask.toName)] : []), ...(isNewHere ? [place.kind === 'own' ? SAYS.canAnew : SAYS.canAnewInGroup] : [])] })
    try {
      if (!ask.replyId) {
        const sent = await outbox.say(whereTo(ask, place), message, { once: `${ask.id} answer`, askId: ask.id, sessionId: ask.sessionId })
        keepTopic(place, ask, sent)
        records.changeAsk(ask.id, { how: 'ok', why: '', replyId: sent.messageId })
        return
      }
      await put(ask, message)
      records.changeAsk(ask.id, { how: 'ok', why: '' })
      if (ask.took > CALLS_AFTER) await outbox.say(whereTo(ask, place), callFor(ask.openId, SAYS.answered), { once: `${ask.id} call`, askId: ask.id, sessionId: ask.sessionId })
    } catch (error) {
      log(`机器人没能把答案发到飞书：${error.message}`)
      if (['network', 'busy', 'quota'].includes(error.kind)) records.changeAsk(ask.id, { how: 'unsent', why: '答了，飞书现在连不上，连上就发' })
      else records.changeAsk(ask.id, { how: 'failed', why: `答了，但没能发到飞书：${error.message}` })
    }
  }

  /** The answer takes the place of what stood there while it was worked on. */
  async function put(ask, message) {
    if (!ask.cardId) return outbox.change(ask.botId, ask.chatId, ask.replyId, message)
    const client = clientOf(ask.botId)
    await client?.putCard(ask.cardId, message.content, numberNow())
    // It stays one that grows until that is ended, and cannot be passed on as long.
    await outbox.quietly(() => client?.endStream(ask.cardId, numberNow()))
  }

  /** From time to time: what Feishu could not be reached with. */
  function bringUnsent() {
    for (const ask of records.asksThat('unsent')) {
      if (now() - ask.at - (ask.took ?? 0) > UNSENT_LASTS) records.changeAsk(ask.id, { how: 'failed', why: '答了，但飞书一直连不上，没有发出去' })
      else if (clientOf(ask.botId)) void bring(ask)
    }
  }

  /** @param {string} when how old what is said is */
  function answerFromTicket(ask, words, when) {
    const done = records.changeAsk(ask.id, { how: 'ticket', why: when, answer: words })
    const place = records.place(ask.placeId)
    void outbox.quietly(async () => {
      const sent = await outbox.say(whereTo(ask, place), cardOf(done), { once: `${ask.id} answer`, askId: ask.id, text: words })
      records.changeAsk(ask.id, { replyId: sent.messageId })
    })
  }
}
